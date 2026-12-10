// Vidéos des colis : obligation de filmer pour le vendeur ET l'acheteur.
//
//   - « emballage » : le vendeur filme l'article puis le colis qu'il ferme,
//     avant de pouvoir déclarer l'envoi (numéro de suivi).
//   - « ouverture » : l'acheteur filme l'ouverture du colis en une seule prise,
//     avant de pouvoir confirmer la réception ou signaler un problème.
//
// Les vidéos sont des preuves privées : rangées hors du dossier public
// (videos-colis/, jamais servi en statique) et visibles seulement par le
// vendeur, l'acheteur de la vente et l'équipe PokeStars.
import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { createWriteStream, mkdirSync, existsSync } from 'node:fs'
import { open, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { messageSysteme } from './messagerie.js'

const DOSSIER = process.env.VIDEOS_COLIS_DIR
  || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'videos-colis')
mkdirSync(DOSSIER, { recursive: true })

export const TAILLE_MAX_VIDEO = Number(process.env.VIDEO_TAILLE_MAX_MO || 500) * 1024 * 1024
const NOM = /^[0-9a-f-]{36}\.(mp4|mov|webm)$/
export const ROLES_VIDEO = { emballage: 'vendeur', ouverture: 'acheteur' }

export async function ensureVideosTables() {
  await pool.query(`
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS video_emballage varchar(60);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS video_emballage_at timestamptz;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS video_ouverture varchar(60);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS video_ouverture_at timestamptz;
  `)
}

// Format d'après les premiers octets : MP4 / MOV (iPhone) / WebM (Android, navigateurs).
function formatVideo(buf) {
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    return buf.toString('ascii', 8, 10) === 'qt' ? 'mov' : 'mp4'
  }
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return 'webm'
  return null
}
const TYPE = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }

class Refus extends Error { constructor(status, message) { super(message); this.status = status } }
const echec = (res, e, msg) => {
  if (e instanceof Refus) return res.status(e.status).json({ error: e.message })
  console.error('[videos]', e)
  res.status(500).json({ error: msg })
}

// Qui peut envoyer quelle vidéo, et à quel moment de la vente.
function peutEnvoyer(v, role, userId) {
  if (role === 'emballage') {
    if (v.vendeur_id !== userId) throw new Refus(403, 'Seul le vendeur filme l\'emballage.')
    if (v.etape !== 'envoi_vendeur') throw new Refus(409, 'Le colis a déjà été déclaré : la vidéo d\'emballage ne peut plus être changée.')
  } else {
    if (v.acheteur_id !== userId) throw new Refus(403, 'Seul l\'acheteur filme l\'ouverture du colis.')
    if (v.etape !== 'expedie' || v.paiement !== 'bloque') throw new Refus(409, 'Le colis n\'est pas en attente d\'ouverture.')
    if (v.video_ouverture) throw new Refus(409, 'La vidéo d\'ouverture est déjà envoyée : elle ne peut pas être remplacée.')
  }
}

export const videosRouter = Router()

// Envoi d'une vidéo (corps brut, lu en flux jusqu'à la taille maximale).
videosRouter.post('/api/ventes/:id/video/:role', authMiddleware, async (req, res) => {
  const role = req.params.role
  if (!ROLES_VIDEO[role]) return res.status(404).json({ error: 'Vidéo inconnue.' })
  const temp = path.join(DOSSIER, `envoi-${randomUUID()}.part`)
  try {
    const { rows: [v] } = await pool.query('SELECT * FROM vente WHERE id = $1', [req.params.id])
    if (!v || (v.vendeur_id !== req.user.id && v.acheteur_id !== req.user.id)) throw new Refus(404, 'Commande introuvable.')
    peutEnvoyer(v, role, req.user.id)
    if (Number(req.get('content-length')) > TAILLE_MAX_VIDEO) throw new Refus(413, `Vidéo trop lourde (${TAILLE_MAX_VIDEO / 1024 / 1024} Mo au plus).`)

    // Écriture en flux : la vidéo n'est jamais gardée entière en mémoire.
    let recu = 0
    await new Promise((ok, ko) => {
      const sortie = createWriteStream(temp)
      req.on('data', (morceau) => {
        recu += morceau.length
        if (recu > TAILLE_MAX_VIDEO) { req.unpipe(sortie); sortie.destroy(); req.resume(); ko(new Refus(413, `Vidéo trop lourde (${TAILLE_MAX_VIDEO / 1024 / 1024} Mo au plus).`)) }
      })
      req.on('error', ko)
      sortie.on('error', ko)
      sortie.on('finish', ok)
      req.pipe(sortie)
    })
    if (recu < 10_000) throw new Refus(400, 'Aucune vidéo reçue.')

    const f = await open(temp, 'r')
    const tete = Buffer.alloc(16)
    await f.read(tete, 0, 16, 0)
    await f.close()
    const ext = formatVideo(tete)
    if (!ext) throw new Refus(415, 'Ce fichier n\'est pas une vidéo (formats acceptés : MP4, MOV, WebM).')

    const nom = `${randomUUID()}.${ext}`
    await rename(temp, path.join(DOSSIER, nom))
    const col = `video_${role}`
    // Revérifie l'état au moment d'écrire (la vente a pu avancer pendant l'envoi).
    const { rows: [u] } = await pool.query(
      `UPDATE vente SET ${col} = $1, ${col}_at = now() WHERE id = $2
         AND ${role === 'emballage' ? `vendeur_id = $3 AND etape = 'envoi_vendeur'` : `acheteur_id = $3 AND etape = 'expedie' AND paiement = 'bloque' AND video_ouverture IS NULL`}
       RETURNING id, annonce_id, acheteur_id, ${col}_at AS at`,
      [nom, v.id, req.user.id])
    if (!u) { await unlink(path.join(DOSSIER, nom)).catch(() => {}); throw new Refus(409, 'La commande a changé d\'étape pendant l\'envoi. Recharge la page.') }
    // Vidéo d'emballage remplacée : l'ancienne est supprimée.
    if (v[col] && v[col] !== nom && NOM.test(v[col])) await unlink(path.join(DOSSIER, v[col])).catch(() => {})
    if (v.annonce_id && !v[`${col}_at`]) {
      await messageSysteme(pool, v.annonce_id, v.acheteur_id, role === 'emballage'
        ? 'Le vendeur a filmé l\'emballage du colis : la vidéo est enregistrée chez PokeStars.'
        : 'L\'acheteur a filmé l\'ouverture du colis : la vidéo est enregistrée chez PokeStars.').catch(() => {})
    }
    res.status(201).json({ role, at: u.at })
  } catch (e) {
    await unlink(temp).catch(() => {})
    echec(res, e, 'Impossible d\'enregistrer la vidéo.')
  }
})

// Lecture : vendeur, acheteur ou équipe PokeStars (sendFile gère la lecture par morceaux).
videosRouter.get('/api/ventes/:id/video/:role', authMiddleware, async (req, res) => {
  const role = req.params.role
  if (!ROLES_VIDEO[role]) return res.status(404).json({ error: 'Vidéo inconnue.' })
  try {
    const { rows: [v] } = await pool.query(
      `SELECT v.vendeur_id, v.acheteur_id, v.video_${role} AS nom, u.is_admin
       FROM vente v, user_account u WHERE v.id = $1 AND u.id = $2`, [req.params.id, req.user.id])
    if (!v || !(v.is_admin || v.vendeur_id === req.user.id || v.acheteur_id === req.user.id)) throw new Refus(404, 'Vidéo introuvable.')
    if (!v.nom || !NOM.test(v.nom) || !existsSync(path.join(DOSSIER, v.nom))) throw new Refus(404, 'Aucune vidéo pour cette commande.')
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.type(TYPE[v.nom.split('.').pop()])
    res.sendFile(v.nom, { root: DOSSIER, dotfiles: 'deny' })
  } catch (e) { echec(res, e, 'Impossible de lire la vidéo.') }
})
