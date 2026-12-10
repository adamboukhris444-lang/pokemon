// Compte du membre : mot de passe oublié, réglages, export et suppression de
// ses données (RGPD), signalement d'annonces (DSA) et limites contre les abus.
import { Router } from 'express'
import crypto from 'node:crypto'
import { pool } from './db.js'
import { authMiddleware, hashPassword, checkPassword, comptesSupprimes } from './auth.js'
import { requireAdmin } from './marketplace.js'
import { envoyerEmail, urlSite } from './email.js'

export const compteRouter = Router()

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
function fail(res, err, defaut) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  console.error(err)
  res.status(500).json({ error: defaut })
}

// ─── Limite de tentatives ────────────────────────────────────────────────────
// Freine les essais de mots de passe et l'envoi d'e-mails en rafale : au plus
// `max` requêtes par adresse IP et par route sur la fenêtre donnée.
export function limite({ max, minutes, message = 'Trop de tentatives. Réessaie dans quelques minutes.' }) {
  const compteurs = new Map()
  setInterval(() => {
    const maintenant = Date.now()
    for (const [k, c] of compteurs) if (c.fin < maintenant) compteurs.delete(k)
  }, 60000).unref()
  return (req, res, next) => {
    const cle = `${req.ip}|${req.baseUrl}${req.path}`
    const maintenant = Date.now()
    let c = compteurs.get(cle)
    if (!c || c.fin < maintenant) { c = { n: 0, fin: maintenant + minutes * 60000 }; compteurs.set(cle, c) }
    c.n += 1
    if (c.n > max) {
      res.set('Retry-After', String(Math.ceil((c.fin - maintenant) / 1000)))
      return res.status(429).json({ error: message })
    }
    next()
  }
}

export async function ensureCompteTables() {
  await pool.query(`
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS notif_email boolean NOT NULL DEFAULT true;
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS cgu_acceptees_at timestamptz;
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS supprime_at timestamptz;
    CREATE TABLE IF NOT EXISTS reset_mdp (
      jeton_hash  char(64) PRIMARY KEY,
      user_id     integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      expire_at   timestamptz NOT NULL,
      utilise_at  timestamptz
    );
    CREATE TABLE IF NOT EXISTS signalement (
      id           serial PRIMARY KEY,
      annonce_id   integer NOT NULL REFERENCES annonce(id) ON DELETE CASCADE,
      auteur_id    integer REFERENCES user_account(id) ON DELETE SET NULL,
      motif        varchar(30) NOT NULL,
      details      text,
      statut       varchar(20) NOT NULL DEFAULT 'ouvert' CHECK (statut IN ('ouvert', 'retiree', 'rejete')),
      decision_note text,
      decide_par   integer REFERENCES user_account(id) ON DELETE SET NULL,
      created_at   timestamptz NOT NULL DEFAULT now(),
      decide_at    timestamptz,
      UNIQUE (annonce_id, auteur_id)
    );`)
  const { rows } = await pool.query('SELECT id FROM user_account WHERE supprime_at IS NOT NULL')
  for (const r of rows) comptesSupprimes.add(r.id)
}

const hacher = (jeton) => crypto.createHash('sha256').update(jeton).digest('hex')
const MDP_MIN = 8
function verifierMdp(mdp) {
  if (typeof mdp !== 'string' || mdp.length < MDP_MIN) throw new HttpError(400, `Mot de passe trop court (${MDP_MIN} caractères minimum).`)
  if (mdp.length > 200) throw new HttpError(400, 'Mot de passe trop long.')
}

// ─── Mot de passe oublié ─────────────────────────────────────────────────────
// La réponse est la même que l'adresse existe ou non : on ne révèle pas qui a
// un compte. Le lien est valable une heure et ne sert qu'une fois.
compteRouter.post('/api/auth/mot-de-passe-oublie', limite({ max: 5, minutes: 15 }), async (req, res) => {
  const email = String(req.body?.email || '').toLowerCase().trim()
  try {
    const { rows: [u] } = await pool.query('SELECT id, email FROM user_account WHERE email = $1 AND supprime_at IS NULL', [email])
    if (u) {
      const jeton = crypto.randomBytes(32).toString('hex')
      await pool.query('DELETE FROM reset_mdp WHERE user_id = $1', [u.id])
      await pool.query(`INSERT INTO reset_mdp (jeton_hash, user_id, expire_at) VALUES ($1, $2, now() + interval '1 hour')`, [hacher(jeton), u.id])
      envoyerEmail({
        a: u.email,
        sujet: 'PokeStars : choisis un nouveau mot de passe',
        texte: `Bonjour,\n\nTu as demandé à changer le mot de passe de ton compte PokeStars. Ouvre ce lien pour en choisir un nouveau (valable une heure) :\n\n${urlSite()}/reinitialiser/${jeton}\n\nSi tu n'as rien demandé, ignore cet e-mail : ton mot de passe reste le même.`,
      })
    }
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible d\'envoyer le lien pour le moment.') }
})

compteRouter.post('/api/auth/reinitialiser', limite({ max: 10, minutes: 15 }), async (req, res) => {
  const { jeton, password } = req.body || {}
  try {
    verifierMdp(password)
    const { rows: [r] } = await pool.query(
      `UPDATE reset_mdp SET utilise_at = now()
       WHERE jeton_hash = $1 AND utilise_at IS NULL AND expire_at > now() RETURNING user_id`, [hacher(String(jeton || ''))])
    if (!r) throw new HttpError(400, 'Ce lien n\'est plus valable. Redemande un lien depuis la page de connexion.')
    await pool.query('UPDATE user_account SET password_hash = $1 WHERE id = $2', [await hashPassword(password), r.user_id])
    await pool.query('DELETE FROM reset_mdp WHERE user_id = $1', [r.user_id])
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible de changer le mot de passe.') }
})

// ─── Mon compte ──────────────────────────────────────────────────────────────
compteRouter.get('/api/compte', authMiddleware, async (req, res) => {
  const { rows: [u] } = await pool.query(
    `SELECT id, email, pseudo, created_at, is_vendeur, notif_email, cgu_acceptees_at, adresse_livraison,
            password_hash IS NOT NULL AS a_mot_de_passe
     FROM user_account WHERE id = $1`, [req.user.id])
  if (!u) return res.status(404).json({ error: 'Compte introuvable.' })
  res.json(u)
})

compteRouter.post('/api/compte/mot-de-passe', authMiddleware, limite({ max: 10, minutes: 15 }), async (req, res) => {
  const { actuel, nouveau } = req.body || {}
  try {
    verifierMdp(nouveau)
    const { rows: [u] } = await pool.query('SELECT password_hash FROM user_account WHERE id = $1', [req.user.id])
    // Compte créé avec Google : pas d'ancien mot de passe, il en choisit un.
    if (u?.password_hash && !(await checkPassword(String(actuel || ''), u.password_hash))) {
      throw new HttpError(400, 'Mot de passe actuel incorrect.')
    }
    await pool.query('UPDATE user_account SET password_hash = $1 WHERE id = $2', [await hashPassword(nouveau), req.user.id])
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible de changer le mot de passe.') }
})

compteRouter.patch('/api/compte', authMiddleware, async (req, res) => {
  try {
    if (typeof req.body?.notif_email === 'boolean') {
      await pool.query('UPDATE user_account SET notif_email = $1 WHERE id = $2', [req.body.notif_email, req.user.id])
    }
    if (req.body?.adresse_livraison === null) {
      await pool.query('UPDATE user_account SET adresse_livraison = NULL WHERE id = $1', [req.user.id])
    }
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible d\'enregistrer.') }
})

// Toutes les données du membre, en un fichier JSON (droit d'accès et de portabilité).
compteRouter.get('/api/compte/export', authMiddleware, async (req, res) => {
  const id = req.user.id
  const requetes = {
    compte: ['SELECT id, email, pseudo, created_at, is_vendeur, vendeur_depuis, vendeur_bio, vendeur_ville, adresse_livraison, notif_email, cgu_acceptees_at FROM user_account WHERE id = $1'],
    collection: ['SELECT * FROM item WHERE user_id = $1 ORDER BY id'],
    operations: ['SELECT t.* FROM transaction t JOIN item i ON i.id = t.item_id WHERE i.user_id = $1 ORDER BY t.id'],
    annonces: ['SELECT * FROM annonce WHERE user_id = $1 ORDER BY id'],
    ventes: ['SELECT * FROM vente WHERE vendeur_id = $1 ORDER BY id'],
    achats: ['SELECT * FROM vente WHERE acheteur_id = $1 ORDER BY id'],
    messages_envoyes: ['SELECT m.id, m.conversation_id, m.type, m.contenu, m.created_at FROM message m WHERE m.auteur_id = $1 ORDER BY m.id'],
    avis_donnes: ['SELECT * FROM avis WHERE auteur_id = $1'],
    avis_recus: ['SELECT * FROM avis WHERE cible_id = $1'],
    litiges: ['SELECT * FROM litige WHERE ouvert_par = $1'],
    favoris: ['SELECT * FROM favori WHERE user_id = $1'],
    alertes_recherche: ['SELECT * FROM recherche WHERE user_id = $1'],
    rachats: ['SELECT * FROM rachat WHERE user_id = $1'],
    signalements: ['SELECT id, annonce_id, motif, details, statut, created_at FROM signalement WHERE auteur_id = $1'],
  }
  const donnees = { exporte_le: new Date().toISOString() }
  for (const [cle, [sql]] of Object.entries(requetes)) {
    try { donnees[cle] = (await pool.query(sql, [id])).rows } catch (err) { donnees[cle] = `indisponible (${err.message})` }
  }
  res.set('Content-Disposition', `attachment; filename="pokestars-mes-donnees-${new Date().toISOString().slice(0, 10)}.json"`)
  res.type('application/json').send(JSON.stringify(donnees, null, 2))
})

// Suppression du compte. Les ventes passées restent (obligations comptables
// et historique de la Bourse) mais ne sont plus reliées à une personne : le
// compte est vidé de ses données personnelles, puis fermé.
compteRouter.post('/api/compte/supprimer', authMiddleware, limite({ max: 5, minutes: 15 }), async (req, res) => {
  const id = req.user.id
  const client = await pool.connect()
  try {
    const { rows: [u] } = await client.query('SELECT password_hash FROM user_account WHERE id = $1 AND supprime_at IS NULL', [id])
    if (!u) throw new HttpError(404, 'Compte introuvable.')
    if (u.password_hash) {
      if (!(await checkPassword(String(req.body?.password || ''), u.password_hash))) throw new HttpError(400, 'Mot de passe incorrect.')
    } else if (req.body?.confirmation !== 'SUPPRIMER') {
      throw new HttpError(400, 'Écris SUPPRIMER pour confirmer.')
    }
    const { rows: [enCours] } = await client.query(
      `SELECT count(*)::int AS n FROM vente v
       WHERE (v.vendeur_id = $1 OR v.acheteur_id = $1)
         AND (v.statut = 'en_attente' OR (v.statut = 'conclue' AND v.paiement IN ('a_payer', 'bloque'))
              OR EXISTS (SELECT 1 FROM litige l WHERE l.vente_id = v.id AND l.statut = 'ouvert'))`, [id])
    if (enCours.n) {
      throw new HttpError(409, `Tu as ${enCours.n} commande${enCours.n > 1 ? 's' : ''} en cours. Termine-la${enCours.n > 1 ? 's' : ''} (ou annule-la${enCours.n > 1 ? 's' : ''}) avant de supprimer ton compte.`)
    }
    await client.query('BEGIN')
    await client.query(`UPDATE annonce SET statut = 'retiree', updated_at = now() WHERE user_id = $1 AND statut IN ('active', 'reservee')`, [id])
    await client.query('DELETE FROM favori WHERE user_id = $1', [id])
    await client.query('DELETE FROM recherche WHERE user_id = $1', [id])
    await client.query('DELETE FROM reset_mdp WHERE user_id = $1', [id])
    // La collection part, sauf les exemplaires liés à une vente conclue.
    await client.query(
      `DELETE FROM item i WHERE i.user_id = $1 AND NOT EXISTS (
         SELECT 1 FROM transaction t JOIN vente v ON v.transaction_id = t.id WHERE t.item_id = i.id)`, [id])
    await client.query(
      `UPDATE user_account SET email = 'supprime-' || id || '@pokestars.invalid', pseudo = 'Membre supprimé',
         password_hash = NULL, adresse_livraison = NULL, vendeur_bio = NULL, vendeur_ville = NULL,
         is_vendeur = false, notif_email = false, supprime_at = now()
       WHERE id = $1`, [id])
    await client.query('COMMIT')
    comptesSupprimes.add(id)
    res.clearCookie('token')
    res.json({ ok: true })
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    fail(res, err, 'Impossible de supprimer le compte.')
  } finally { client.release() }
})

// ─── Signalement d'annonces ──────────────────────────────────────────────────
export const MOTIFS_SIGNALEMENT = {
  contrefacon: 'Contrefaçon ou fausse carte',
  trompeuse: 'Annonce trompeuse (photos, état, description)',
  hors_site: 'Paiement ou contact demandé hors de PokeStars',
  interdit: 'Article interdit ou sans rapport avec Pokémon',
  autre: 'Autre problème',
}

compteRouter.get('/api/signalements/motifs', (req, res) => res.json(MOTIFS_SIGNALEMENT))

compteRouter.post('/api/annonces/:id/signaler', authMiddleware, limite({ max: 20, minutes: 60 }), async (req, res) => {
  const motif = String(req.body?.motif || '')
  const details = String(req.body?.details || '').trim().slice(0, 2000)
  try {
    if (!MOTIFS_SIGNALEMENT[motif]) throw new HttpError(400, 'Choisis un motif.')
    if (motif === 'autre' && details.length < 10) throw new HttpError(400, 'Décris le problème en quelques mots.')
    const { rows: [a] } = await pool.query('SELECT user_id FROM annonce WHERE id = $1', [req.params.id])
    if (!a) throw new HttpError(404, 'Cette annonce n\'existe plus.')
    if (a.user_id === req.user.id) throw new HttpError(400, 'Tu ne peux pas signaler ta propre annonce.')
    await pool.query(
      `INSERT INTO signalement (annonce_id, auteur_id, motif, details) VALUES ($1, $2, $3, $4)
       ON CONFLICT (annonce_id, auteur_id) DO UPDATE SET motif = EXCLUDED.motif, details = EXCLUDED.details,
         statut = 'ouvert', created_at = now(), decide_at = NULL, decision_note = NULL`,
      [req.params.id, req.user.id, motif, details || null])
    res.status(201).json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible d\'envoyer le signalement.') }
})

compteRouter.get('/api/admin/signalements', authMiddleware, requireAdmin, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT s.*, a.nom, a.prix, a.statut AS annonce_statut, a.image_url, v.pseudo AS vendeur, au.pseudo AS auteur,
            (SELECT count(*)::int FROM signalement s2 WHERE s2.annonce_id = s.annonce_id) AS nb_signalements
     FROM signalement s JOIN annonce a ON a.id = s.annonce_id
     JOIN user_account v ON v.id = a.user_id LEFT JOIN user_account au ON au.id = s.auteur_id
     ORDER BY (s.statut = 'ouvert') DESC, s.created_at DESC LIMIT 200`)
  res.json(rows.map((r) => ({ ...r, motif_label: MOTIFS_SIGNALEMENT[r.motif] || r.motif })))
})

// Décision de l'admin : retirer l'annonce (tous ses signalements sont clos) ou
// rejeter ce signalement.
compteRouter.post('/api/admin/signalements/:id', authMiddleware, requireAdmin, async (req, res) => {
  const { decision, note } = req.body || {}
  try {
    if (!['retiree', 'rejete'].includes(decision)) throw new HttpError(400, 'Décision inconnue.')
    const { rows: [s] } = await pool.query('SELECT annonce_id FROM signalement WHERE id = $1', [req.params.id])
    if (!s) throw new HttpError(404, 'Signalement introuvable.')
    if (decision === 'retiree') {
      await pool.query(`UPDATE annonce SET statut = 'retiree', updated_at = now() WHERE id = $1 AND statut = 'active'`, [s.annonce_id])
      await pool.query(
        `UPDATE signalement SET statut = 'retiree', decision_note = $2, decide_par = $3, decide_at = now()
         WHERE annonce_id = $1 AND statut = 'ouvert'`, [s.annonce_id, note || null, req.user.id])
    } else {
      await pool.query(
        `UPDATE signalement SET statut = 'rejete', decision_note = $2, decide_par = $3, decide_at = now() WHERE id = $1`,
        [req.params.id, note || null, req.user.id])
    }
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible d\'enregistrer la décision.') }
})
