// Rachat de collection : un membre propose sa collection à PokeStars.
//
// Chaque demande est un fil entre le membre et l'équipe PokeStars (les comptes
// admin) : messages, photos de la collection et offres de prix. Une offre en
// attente à la fois ; l'autre partie l'accepte, la refuse ou fait une
// contre-offre (qui remplace la précédente). Une offre acceptée fixe le prix
// convenu et clôt la négociation : la collection part alors au centre de
// vérification, comme les ventes de la marketplace.
//
//   ouverte ──(offre acceptée)──▶ acceptee
//      ├──(le membre retire sa demande)──▶ annulee
//      └──(PokeStars décline)──▶ refusee
import { Router } from 'express'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { requireAdmin } from './marketplace.js'
import { photosValides, MAX_PHOTOS } from './photos.js'
import { alerterRachat, envoyerWhatsApp, whatsappActif } from './whatsapp.js'

const euros = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`
const extrait = (t) => (t.length > 300 ? `${t.slice(0, 300)}…` : t)

export const rachatRouter = Router()
const MAX_PHOTOS_MESSAGE = MAX_PHOTOS
const MAX_TEXTE = 4000

export async function ensureRachatTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rachat (
      id            serial PRIMARY KEY,
      user_id       integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      titre         varchar(150) NOT NULL,
      statut        varchar(20) NOT NULL DEFAULT 'ouverte'
                    CHECK (statut IN ('ouverte', 'acceptee', 'refusee', 'annulee')),
      prix_convenu  numeric(10,2),
      lu_membre_at  timestamptz,
      lu_equipe_at  timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now(),
      updated_at    timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS rachat_message (
      id            serial PRIMARY KEY,
      rachat_id     integer NOT NULL REFERENCES rachat(id) ON DELETE CASCADE,
      auteur_id     integer REFERENCES user_account(id) ON DELETE SET NULL,
      cote          varchar(10) NOT NULL CHECK (cote IN ('membre', 'equipe', 'systeme')),
      type          varchar(10) NOT NULL CHECK (type IN ('texte', 'photos', 'offre', 'systeme')),
      contenu       text,
      photos        text[] NOT NULL DEFAULT '{}',
      montant       numeric(10,2),
      offre_statut  varchar(20) CHECK (offre_statut IN ('en_attente', 'acceptee', 'refusee', 'remplacee')),
      created_at    timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS rachat_message_rachat ON rachat_message (rachat_id, id);
  `)
}

class HttpError extends Error { constructor(status, message) { super(message); this.status = status } }
function fail(res, err, fallback) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  console.error(err)
  res.status(500).json({ error: fallback })
}
async function enTransaction(travail) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const r = await travail(db)
    await db.query('COMMIT')
    return r
  } catch (e) { await db.query('ROLLBACK'); throw e } finally { db.release() }
}

const estAdmin = async (userId) => !!(await pool.query('SELECT is_admin FROM user_account WHERE id = $1', [userId])).rows[0]?.is_admin

// Demande accessible au membre qui l'a créée, ou à l'équipe.
async function demandePour(db, id, user, verrou = false) {
  const { rows: [r] } = await db.query(`SELECT * FROM rachat WHERE id = $1 ${verrou ? 'FOR UPDATE' : ''}`, [id])
  if (!r) throw new HttpError(404, 'Demande introuvable.')
  const equipe = await estAdmin(user.id)
  if (r.user_id !== user.id && !equipe) throw new HttpError(404, 'Demande introuvable.')
  return { r, cote: r.user_id === user.id ? 'membre' : 'equipe' }
}

const LISTE = `
  SELECT r.*, u.pseudo, u.email,
         (SELECT row_to_json(m) FROM (SELECT type, cote, contenu, montant, created_at FROM rachat_message
            WHERE rachat_id = r.id ORDER BY id DESC LIMIT 1) m) AS dernier,
         (SELECT photos[1] FROM rachat_message WHERE rachat_id = r.id AND cardinality(photos) > 0 ORDER BY id LIMIT 1) AS couverture,
         (SELECT count(*)::int FROM rachat_message WHERE rachat_id = r.id AND cote = 'equipe'
            AND created_at > COALESCE(r.lu_membre_at, 'epoch')) AS non_lus_membre,
         (SELECT count(*)::int FROM rachat_message WHERE rachat_id = r.id AND cote = 'membre'
            AND created_at > COALESCE(r.lu_equipe_at, 'epoch')) AS non_lus_equipe
  FROM rachat r JOIN user_account u ON u.id = r.user_id`

// Mes demandes (membre).
rachatRouter.get('/api/rachats/mes', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(`${LISTE} WHERE r.user_id = $1 ORDER BY r.updated_at DESC`, [req.user.id])
    res.json(rows.map(({ email, non_lus_equipe, ...r }) => r))
  } catch (err) { fail(res, err, 'Impossible de charger tes demandes.') }
})

// Toutes les demandes (équipe).
rachatRouter.get('/api/admin/rachats', authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(`${LISTE} ORDER BY (r.statut = 'ouverte') DESC, r.updated_at DESC LIMIT 300`)
    res.json(rows)
  } catch (err) { fail(res, err, 'Impossible de charger les demandes.') }
})

// Nouvelle demande : un titre, une description, les photos, un prix souhaité facultatif.
rachatRouter.post('/api/rachats', authMiddleware, async (req, res) => {
  const titre = String(req.body?.titre || '').trim().slice(0, 150)
  const description = String(req.body?.description || '').trim().slice(0, MAX_TEXTE)
  const photos = photosValides(req.body?.photos)
  const prix = req.body?.prix === undefined || req.body?.prix === '' || req.body?.prix === null ? null : Number(req.body.prix)
  try {
    if (!titre) throw new HttpError(400, 'Donne un titre à ta demande (ex. : « Collection Écarlate et Violet, 400 cartes »).')
    if (!description) throw new HttpError(400, 'Décris ta collection : séries, nombre de cartes, état, cartes phares.')
    if (!photos) throw new HttpError(400, `Photos invalides : ${MAX_PHOTOS} au maximum, envoyées depuis le formulaire.`)
    if (!photos.length) throw new HttpError(400, 'Ajoute au moins une photo de ta collection.')
    if (prix !== null && !(prix > 0)) throw new HttpError(400, 'Le prix souhaité doit être supérieur à 0 €.')
    const r = await enTransaction(async (db) => {
      const { rows: [r] } = await db.query(
        'INSERT INTO rachat (user_id, titre, lu_membre_at) VALUES ($1, $2, now()) RETURNING *', [req.user.id, titre])
      await db.query(`INSERT INTO rachat_message (rachat_id, auteur_id, cote, type, contenu) VALUES ($1, $2, 'membre', 'texte', $3)`,
        [r.id, req.user.id, description])
      await db.query(`INSERT INTO rachat_message (rachat_id, auteur_id, cote, type, photos) VALUES ($1, $2, 'membre', 'photos', $3)`,
        [r.id, req.user.id, photos])
      if (prix) {
        await db.query(`INSERT INTO rachat_message (rachat_id, auteur_id, cote, type, montant, offre_statut)
                        VALUES ($1, $2, 'membre', 'offre', $3, 'en_attente')`, [r.id, req.user.id, prix])
      }
      await db.query(`INSERT INTO rachat_message (rachat_id, cote, type, contenu) VALUES ($1, 'systeme', 'systeme', $2)`,
        [r.id, 'Demande reçue. L\'équipe PokeStars étudie ta collection et te répond ici.'])
      return r
    })
    res.status(201).json(r)
    alerterRachat(r.id, `Nouvelle demande de rachat (${photos.length} photo${photos.length > 1 ? 's' : ''}${prix ? `, prix souhaité ${euros(prix)}` : ''}) :\n${extrait(description)}`)
  } catch (err) { fail(res, err, 'Impossible d\'envoyer ta demande.') }
})

// Une demande et son fil. Ouvrir le fil le marque comme lu pour celui qui le lit.
rachatRouter.get('/api/rachats/:id', authMiddleware, async (req, res) => {
  try {
    const { r, cote } = await demandePour(pool, req.params.id, req.user)
    await pool.query(`UPDATE rachat SET ${cote === 'membre' ? 'lu_membre_at' : 'lu_equipe_at'} = now() WHERE id = $1`, [r.id])
    const [{ rows: messages }, { rows: [membre] }] = await Promise.all([
      pool.query(`SELECT m.*, u.pseudo AS auteur_pseudo FROM rachat_message m LEFT JOIN user_account u ON u.id = m.auteur_id
                  WHERE m.rachat_id = $1 ORDER BY m.id`, [r.id]),
      pool.query('SELECT id, pseudo, email, created_at FROM user_account WHERE id = $1', [r.user_id]),
    ])
    res.json({ ...r, cote, membre: cote === 'equipe' ? membre : { pseudo: membre.pseudo }, messages })
  } catch (err) { fail(res, err, 'Impossible de charger cette demande.') }
})

const ouverte = (r) => { if (r.statut !== 'ouverte') throw new HttpError(409, 'Cette demande est close : la négociation est terminée.') }
const toucher = (db, r, cote) => db.query(
  `UPDATE rachat SET updated_at = now(), ${cote === 'membre' ? 'lu_membre_at' : 'lu_equipe_at'} = now() WHERE id = $1`, [r.id])

// Message texte et/ou photos.
rachatRouter.post('/api/rachats/:id/messages', authMiddleware, async (req, res) => {
  const texte = String(req.body?.texte || '').trim().slice(0, MAX_TEXTE)
  const photos = photosValides(req.body?.photos)
  try {
    if (!photos || photos.length > MAX_PHOTOS_MESSAGE) throw new HttpError(400, `Photos invalides : ${MAX_PHOTOS} au maximum par message.`)
    if (!texte && !photos.length) throw new HttpError(400, 'Message vide.')
    const msg = await enTransaction(async (db) => {
      const { r, cote } = await demandePour(db, req.params.id, req.user, true)
      ouverte(r)
      const { rows: [m] } = await db.query(
        `INSERT INTO rachat_message (rachat_id, auteur_id, cote, type, contenu, photos) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [r.id, req.user.id, cote, photos.length ? 'photos' : 'texte', texte || null, photos])
      await toucher(db, r, cote)
      return m
    })
    res.status(201).json(msg)
    if (msg.cote === 'membre') {
      alerterRachat(msg.rachat_id, [texte && `Message : ${extrait(texte)}`, photos.length && `${photos.length} photo${photos.length > 1 ? 's' : ''} envoyée${photos.length > 1 ? 's' : ''}`].filter(Boolean).join('\n'))
    }
  } catch (err) { fail(res, err, 'Impossible d\'envoyer le message.') }
})

// Proposer un prix. Remplace l'offre encore en attente, quel qu'en soit l'auteur.
rachatRouter.post('/api/rachats/:id/offres', authMiddleware, async (req, res) => {
  const montant = Math.round(Number(req.body?.montant) * 100) / 100
  try {
    if (!(montant > 0) || montant > 1_000_000) throw new HttpError(400, 'Indique un prix valable.')
    const msg = await enTransaction(async (db) => {
      const { r, cote } = await demandePour(db, req.params.id, req.user, true)
      ouverte(r)
      await db.query(`UPDATE rachat_message SET offre_statut = 'remplacee' WHERE rachat_id = $1 AND offre_statut = 'en_attente'`, [r.id])
      const { rows: [m] } = await db.query(
        `INSERT INTO rachat_message (rachat_id, auteur_id, cote, type, montant, offre_statut)
         VALUES ($1, $2, $3, 'offre', $4, 'en_attente') RETURNING *`, [r.id, req.user.id, cote, montant])
      await toucher(db, r, cote)
      return m
    })
    res.status(201).json(msg)
    if (msg.cote === 'membre') alerterRachat(msg.rachat_id, `Prix proposé : ${euros(montant)}`)
  } catch (err) { fail(res, err, 'Impossible d\'envoyer l\'offre.') }
})

// Répondre à l'offre de l'autre partie : accepter clôt la négociation au prix proposé.
rachatRouter.post('/api/rachats/:id/offres/:oid/repondre', authMiddleware, async (req, res) => {
  const accepter = req.body?.accepter === true
  try {
    const r2 = await enTransaction(async (db) => {
      const { r, cote } = await demandePour(db, req.params.id, req.user, true)
      ouverte(r)
      const { rows: [o] } = await db.query(
        `SELECT * FROM rachat_message WHERE id = $1 AND rachat_id = $2 AND type = 'offre' FOR UPDATE`, [req.params.oid, r.id])
      if (!o || o.offre_statut !== 'en_attente') throw new HttpError(409, 'Cette offre n\'est plus en attente.')
      if (o.cote === cote) throw new HttpError(403, 'Tu ne peux pas répondre à ta propre offre.')
      await db.query('UPDATE rachat_message SET offre_statut = $1 WHERE id = $2', [accepter ? 'acceptee' : 'refusee', o.id])
      const prix = Number(o.montant).toFixed(2).replace('.', ',')
      let texte
      if (accepter) {
        await db.query(`UPDATE rachat SET statut = 'acceptee', prix_convenu = $1 WHERE id = $2`, [o.montant, r.id])
        texte = `Offre de ${prix} € acceptée. Prochaine étape : l'envoi de la collection au centre de vérification PokeStars, `
          + 'emballage filmé en une seule prise. Elle y est contrôlée sous caméra, puis le paiement est versé.'
      } else {
        texte = `Offre de ${prix} € refusée. Vous pouvez continuer à échanger et proposer un autre prix.`
      }
      await db.query(`INSERT INTO rachat_message (rachat_id, cote, type, contenu) VALUES ($1, 'systeme', 'systeme', $2)`, [r.id, texte])
      await toucher(db, r, cote)
      return { ...r, statut: accepter ? 'acceptee' : r.statut, cote, montant: o.montant }
    })
    const { cote, montant, ...r3 } = r2
    res.json(r3)
    if (cote === 'membre') alerterRachat(r3.id, accepter ? `✅ Le vendeur ACCEPTE ton offre de ${euros(montant)}.` : `❌ Le vendeur refuse ton offre de ${euros(montant)}.`)
  } catch (err) { fail(res, err, 'Impossible de répondre à l\'offre.') }
})

// Clore sans accord : le membre retire sa demande, ou l'équipe la décline.
rachatRouter.post('/api/rachats/:id/clore', authMiddleware, async (req, res) => {
  const motif = String(req.body?.motif || '').trim().slice(0, 500)
  try {
    const r2 = await enTransaction(async (db) => {
      const { r, cote } = await demandePour(db, req.params.id, req.user, true)
      ouverte(r)
      const statut = cote === 'membre' ? 'annulee' : 'refusee'
      await db.query(`UPDATE rachat_message SET offre_statut = 'remplacee' WHERE rachat_id = $1 AND offre_statut = 'en_attente'`, [r.id])
      await db.query('UPDATE rachat SET statut = $1, updated_at = now() WHERE id = $2', [statut, r.id])
      const texte = cote === 'membre' ? 'Demande retirée par le membre.' : `PokeStars ne donne pas suite à cette demande.${motif ? ` ${motif}` : ''}`
      await db.query(`INSERT INTO rachat_message (rachat_id, cote, type, contenu) VALUES ($1, 'systeme', 'systeme', $2)`, [r.id, texte])
      return { ...r, statut }
    })
    res.json(r2)
    if (r2.statut === 'annulee') alerterRachat(r2.id, 'Le vendeur a retiré sa demande.')
  } catch (err) { fail(res, err, 'Impossible de clore la demande.') }
})

// Test des alertes WhatsApp (équipe) : envoie un message d'essai sur le téléphone.
rachatRouter.post('/api/admin/whatsapp/test', authMiddleware, requireAdmin, async (req, res) => {
  if (!whatsappActif()) return res.status(400).json({ error: 'WhatsApp non configuré : renseigne WHATSAPP_TELEPHONE et WHATSAPP_CLE dans .env, puis redémarre le serveur.' })
  const ok = await envoyerWhatsApp('✅ PokeStars : les alertes de rachat de collection arrivent bien sur ce téléphone.')
  res.status(ok ? 200 : 502).json(ok ? { ok } : { error: 'CallMeBot a refusé l\'envoi : vérifie le numéro et la clé (détails dans la console du serveur).' })
})
