// Messagerie entre acheteur et vendeur, offres de prix et favoris.
//
// Une conversation relie un acheteur et le vendeur autour d'une annonce (une
// seule par couple annonce/acheteur). On y échange des messages et des offres :
//
//   l'acheteur propose un prix ─▶ en_attente ─┬─▶ acceptee ─▶ (achat au prix) ─▶ utilisee
//                                             ├─▶ refusee
//                                             └─▶ annulee (retirée par son auteur, ou remplacée)
//
// Le vendeur peut répondre par une contre-offre : c'est une offre dont il est
// l'auteur, que l'acheteur accepte ou refuse à son tour. Une offre acceptée
// reste valable 48 h ; l'achat au prix convenu passe par la route d'achat
// habituelle (offre_id), qui la marque utilisée.
import { Router } from 'express'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { envoyerEmail, urlSite } from './email.js'
import { notifier } from './notifications.js'

export const messagerieRouter = Router()

// Une offre ne peut pas descendre sous ce pourcentage du prix affiché.
export const OFFRE_MIN = 0.4
export const OFFRE_VALIDITE_H = 48

export async function ensureMessagerieTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS conversation (
      id          serial PRIMARY KEY,
      annonce_id  integer NOT NULL REFERENCES annonce(id) ON DELETE CASCADE,
      acheteur_id integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      vendeur_id  integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now(),
      UNIQUE (annonce_id, acheteur_id)
    );
    CREATE INDEX IF NOT EXISTS conversation_acheteur_idx ON conversation(acheteur_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS conversation_vendeur_idx ON conversation(vendeur_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS offre (
      id              serial PRIMARY KEY,
      conversation_id integer NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
      auteur_id       integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      montant         numeric(10,2) NOT NULL CHECK (montant > 0),
      statut          varchar(20) NOT NULL DEFAULT 'en_attente'
                      CHECK (statut IN ('en_attente', 'acceptee', 'refusee', 'annulee', 'utilisee')),
      created_at      timestamptz NOT NULL DEFAULT now(),
      repondue_at     timestamptz
    );
    CREATE INDEX IF NOT EXISTS offre_conversation_idx ON offre(conversation_id, created_at);

    CREATE TABLE IF NOT EXISTS message (
      id              serial PRIMARY KEY,
      conversation_id integer NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
      auteur_id       integer REFERENCES user_account(id) ON DELETE SET NULL,
      type            varchar(10) NOT NULL DEFAULT 'texte' CHECK (type IN ('texte', 'offre', 'systeme')),
      contenu         text,
      offre_id        integer REFERENCES offre(id) ON DELETE CASCADE,
      created_at      timestamptz NOT NULL DEFAULT now(),
      lu_at           timestamptz
    );
    CREATE INDEX IF NOT EXISTS message_conversation_idx ON message(conversation_id, created_at);

    CREATE TABLE IF NOT EXISTS favori (
      user_id    integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      annonce_id integer NOT NULL REFERENCES annonce(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, annonce_id)
    );
  `)
}

class HttpError extends Error { constructor(status, message) { super(message); this.status = status } }
function fail(res, err, fallback) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  console.error('[messagerie]', err)
  res.status(500).json({ error: fallback })
}

// Message automatique dans la conversation d'une annonce (commande, vente…),
// s'il en existe une entre ces deux membres. `db` : la transaction en cours.
export async function messageSysteme(db, annonceId, acheteurId, texte) {
  // Un acheteur qui commande sans avoir écrit au vendeur n'a pas encore de
  // conversation : elle est ouverte ici, sinon le suivi de sa commande se perdrait.
  const { rows: [c] } = await db.query(
    `INSERT INTO conversation (annonce_id, acheteur_id, vendeur_id)
     SELECT a.id, $2, a.user_id FROM annonce a WHERE a.id = $1
     ON CONFLICT (annonce_id, acheteur_id) DO UPDATE SET annonce_id = EXCLUDED.annonce_id RETURNING id`,
    [annonceId, acheteurId])
  if (!c) return
  await db.query(`INSERT INTO message (conversation_id, type, contenu) VALUES ($1, 'systeme', $2)`, [c.id, texte])
  await db.query('UPDATE conversation SET updated_at = now() WHERE id = $1', [c.id])
  // La cloche des deux membres : suivi de la commande, comme sur Vinted.
  const { rows: [conv] } = await db.query(
    `SELECT c.acheteur_id, c.vendeur_id, a.nom FROM conversation c JOIN annonce a ON a.id = c.annonce_id WHERE c.id = $1`, [c.id])
  for (const uid of [conv.acheteur_id, conv.vendeur_id]) {
    await notifier(db, uid, { type: 'commande', texte: `« ${conv.nom} » : ${texte}`, lien: `/messages/${c.id}` })
  }
  // Suivi par e-mail : acheteur et vendeur sont prévenus, sauf s'ils l'ont
  // désactivé dans « Mon compte ». L'envoi n'est pas attendu.
  try {
    const { rows } = await db.query(
      `SELECT u.email, a.nom FROM conversation c JOIN annonce a ON a.id = c.annonce_id
       JOIN user_account u ON u.id IN (c.acheteur_id, c.vendeur_id)
       WHERE c.id = $1 AND u.notif_email AND u.supprime_at IS NULL`, [c.id])
    for (const r of rows) {
      envoyerEmail({ a: r.email, sujet: `PokeStars : du nouveau sur « ${r.nom} »`,
        texte: `${texte}\n\nVoir la conversation : ${urlSite()}/messages/${c.id}` })
    }
  } catch (err) { console.error('[email] suivi :', err.message) }
}

// E-mail à l'autre membre de la conversation quand on lui écrit ou qu'on lui
// fait une offre. Pour ne pas le submerger pendant un échange, un message
// texte ne déclenche un e-mail que s'il n'avait rien de non lu dans ce fil ;
// une offre ou une réponse à une offre prévient toujours. N'est pas attendu.
export async function prevenirDestinataire(conversationId, auteurId, { sujet, texte, toujours = false }) {
  try {
    const { rows: [r] } = await pool.query(
      `SELECT u.id, u.email, u.notif_email, a.nom, aut.pseudo AS auteur,
              (SELECT count(*)::int FROM message m WHERE m.conversation_id = c.id AND m.lu_at IS NULL
                 AND m.auteur_id IS DISTINCT FROM u.id) AS non_lus
       FROM conversation c JOIN annonce a ON a.id = c.annonce_id
       JOIN user_account u ON u.id = CASE WHEN c.acheteur_id = $2 THEN c.vendeur_id ELSE c.acheteur_id END
       LEFT JOIN user_account aut ON aut.id = $2
       WHERE c.id = $1 AND u.supprime_at IS NULL`, [conversationId, auteurId])
    if (!r) return
    const qui = r.auteur || 'Un membre'
    // Offre ou réponse à une offre : aussi dans la cloche (un message texte a déjà son compteur).
    if (toujours) await notifier(pool, r.id, { type: 'offre', texte: texte(qui, r.nom), lien: `/messages/${conversationId}` })
    if (!r.notif_email) return
    // Le message qui vient d'être écrit compte déjà parmi les non lus.
    if (!toujours && r.non_lus > 1) return
    await envoyerEmail({
      a: r.email,
      sujet: `PokeStars : ${sujet(qui, r.nom)}`,
      texte: `${texte(qui, r.nom)}\n\nRépondre : ${urlSite()}/messages/${conversationId}`,
    })
  } catch (err) { console.error('[email] message :', err.message) }
}

const euroTexte = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`

// ── Blocage ──────────────────────────────────────────────────────────────────

// Vrai si l'un des deux membres a bloqué l'autre. `db` : pool ou transaction.
export async function blocageEntre(db, a, b) {
  const { rows } = await db.query(
    `SELECT 1 FROM blocage WHERE (user_id = $1 AND bloque_id = $2) OR (user_id = $2 AND bloque_id = $1) LIMIT 1`, [a, b])
  return rows.length > 0
}
export const MSG_BLOCAGE = 'Tu ne peux plus échanger avec ce membre.'

messagerieRouter.get('/api/blocages', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT b.bloque_id AS id, u.pseudo, b.created_at FROM blocage b JOIN user_account u ON u.id = b.bloque_id
       WHERE b.user_id = $1 ORDER BY b.created_at DESC`, [req.user.id])
    res.json(rows)
  } catch (err) { fail(res, err, 'Impossible de charger les membres bloqués.') }
})

messagerieRouter.post('/api/membres/:id/bloquer', authMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) throw new HttpError(404, 'Membre introuvable.')
    if (id === req.user.id) throw new HttpError(400, 'Tu ne peux pas te bloquer toi-même.')
    const { rows: [u] } = await pool.query('SELECT id FROM user_account WHERE id = $1', [id])
    if (!u) throw new HttpError(404, 'Membre introuvable.')
    await pool.query(`INSERT INTO blocage (user_id, bloque_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [req.user.id, id])
    // Ses offres en attente avec ce membre tombent : elles ne pourront plus aboutir.
    await pool.query(
      `UPDATE offre o SET statut = 'annulee', repondue_at = now() FROM conversation c
       WHERE c.id = o.conversation_id AND o.statut IN ('en_attente', 'acceptee')
         AND ((c.acheteur_id = $1 AND c.vendeur_id = $2) OR (c.acheteur_id = $2 AND c.vendeur_id = $1))`, [req.user.id, id])
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible de bloquer ce membre.') }
})

messagerieRouter.delete('/api/membres/:id/bloquer', authMiddleware, async (req, res) => {
  try {
    await pool.query('DELETE FROM blocage WHERE user_id = $1 AND bloque_id = $2', [req.user.id, Number(req.params.id) || 0])
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible de débloquer ce membre.') }
})

// Offre acceptée encore utilisable par cet acheteur pour cette annonce.
export async function offreValable(db, offreId, annonceId, acheteurId) {
  const { rows: [o] } = await db.query(
    `SELECT o.* FROM offre o JOIN conversation c ON c.id = o.conversation_id
     WHERE o.id = $1 AND c.annonce_id = $2 AND c.acheteur_id = $3 AND o.statut = 'acceptee'
       AND o.repondue_at > now() - interval '${OFFRE_VALIDITE_H} hours'
     FOR UPDATE OF o`, [offreId, annonceId, acheteurId])
  return o || null
}

async function conversationDe(id, userId) {
  const { rows: [c] } = await pool.query(
    'SELECT * FROM conversation WHERE id = $1 AND (acheteur_id = $2 OR vendeur_id = $2)', [id, userId])
  if (!c) throw new HttpError(404, 'Conversation introuvable.')
  return c
}

// ── Conversations ────────────────────────────────────────────────────────────

const CONVERSATION_SELECT = `
  SELECT c.*, a.nom AS annonce_nom, a.prix AS annonce_prix, COALESCE(a.photos[1], a.image_url) AS annonce_image, a.statut AS annonce_statut,
         a.categorie AS annonce_categorie, a.livraisons AS annonce_livraisons,
         ach.pseudo AS acheteur_pseudo, ven.pseudo AS vendeur_pseudo,
         (SELECT row_to_json(m) FROM (SELECT type, contenu, auteur_id, created_at, offre_id FROM message
           WHERE conversation_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1) m) AS dernier,
         (SELECT count(*)::int FROM message WHERE conversation_id = c.id AND lu_at IS NULL
           AND (auteur_id IS DISTINCT FROM $1)) AS non_lus
  FROM conversation c
  JOIN annonce a ON a.id = c.annonce_id
  JOIN user_account ach ON ach.id = c.acheteur_id
  JOIN user_account ven ON ven.id = c.vendeur_id`

messagerieRouter.get('/api/conversations', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `${CONVERSATION_SELECT} WHERE c.acheteur_id = $1 OR c.vendeur_id = $1 ORDER BY c.updated_at DESC`, [req.user.id])
    res.json(rows)
  } catch (err) { fail(res, err, 'Impossible de charger tes messages.') }
})

// Pastille de l'en-tête : messages reçus non lus, toutes conversations confondues.
messagerieRouter.get('/api/conversations/non-lus', authMiddleware, async (req, res) => {
  try {
    const { rows: [r] } = await pool.query(
      `SELECT count(*)::int AS n FROM message m JOIN conversation c ON c.id = m.conversation_id
       WHERE (c.acheteur_id = $1 OR c.vendeur_id = $1) AND m.lu_at IS NULL AND m.auteur_id IS DISTINCT FROM $1`, [req.user.id])
    res.json({ n: r.n })
  } catch (err) { fail(res, err, 'Impossible de compter tes messages.') }
})

// Ouvre (ou retrouve) la conversation de l'acheteur avec le vendeur d'une annonce.
messagerieRouter.post('/api/annonces/:id/conversation', authMiddleware, async (req, res) => {
  try {
    const { rows: [a] } = await pool.query('SELECT id, user_id, statut FROM annonce WHERE id = $1', [req.params.id])
    if (!a) throw new HttpError(404, 'Cette annonce n\'existe plus.')
    if (a.user_id === req.user.id) throw new HttpError(400, 'C\'est ton annonce : les acheteurs t\'écriront ici.')
    if (await blocageEntre(pool, a.user_id, req.user.id)) throw new HttpError(403, MSG_BLOCAGE)
    const { rows: [c] } = await pool.query(
      `INSERT INTO conversation (annonce_id, acheteur_id, vendeur_id) VALUES ($1, $2, $3)
       ON CONFLICT (annonce_id, acheteur_id) DO UPDATE SET annonce_id = EXCLUDED.annonce_id RETURNING id`,
      [a.id, req.user.id, a.user_id])
    res.json({ id: c.id })
  } catch (err) { fail(res, err, 'Impossible d\'ouvrir la conversation.') }
})

// Conversations d'une annonce, pour son vendeur (nombre d'acheteurs intéressés).
messagerieRouter.get('/api/annonces/:id/conversations', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `${CONVERSATION_SELECT} WHERE c.annonce_id = $2 AND c.vendeur_id = $1 ORDER BY c.updated_at DESC`, [req.user.id, req.params.id])
    res.json(rows)
  } catch (err) { fail(res, err, 'Impossible de charger les conversations.') }
})

// Le fil complet. L'ouvrir marque comme lus les messages reçus.
messagerieRouter.get('/api/conversations/:id', authMiddleware, async (req, res) => {
  try {
    await conversationDe(req.params.id, req.user.id)
    await pool.query(
      `UPDATE message SET lu_at = now() WHERE conversation_id = $1 AND lu_at IS NULL AND auteur_id IS DISTINCT FROM $2`,
      [req.params.id, req.user.id])
    const [conv, messages, offres] = await Promise.all([
      pool.query(`${CONVERSATION_SELECT} WHERE c.id = $2`, [req.user.id, req.params.id]),
      pool.query('SELECT * FROM message WHERE conversation_id = $1 ORDER BY created_at, id', [req.params.id]),
      pool.query(
        `SELECT *, (statut = 'acceptee' AND repondue_at > now() - interval '${OFFRE_VALIDITE_H} hours') AS utilisable
         FROM offre WHERE conversation_id = $1 ORDER BY created_at`, [req.params.id]),
    ])
    const conv0 = conv.rows[0]
    const { rows: [bl] } = await pool.query(
      `SELECT EXISTS (SELECT 1 FROM blocage WHERE user_id = $1 AND bloque_id = $2) AS par_moi,
              EXISTS (SELECT 1 FROM blocage WHERE user_id = $2 AND bloque_id = $1) AS par_lui`,
      [req.user.id, conv0.acheteur_id === req.user.id ? conv0.vendeur_id : conv0.acheteur_id])
    res.json({ ...conv0, bloque_par_moi: bl.par_moi, bloque: bl.par_moi || bl.par_lui, messages: messages.rows, offres: offres.rows, offre_min: OFFRE_MIN, offre_validite_h: OFFRE_VALIDITE_H })
  } catch (err) { fail(res, err, 'Impossible de charger la conversation.') }
})

messagerieRouter.post('/api/conversations/:id/messages', authMiddleware, async (req, res) => {
  const contenu = String(req.body?.contenu || '').trim().slice(0, 2000)
  try {
    const c = await conversationDe(req.params.id, req.user.id)
    if (!contenu) throw new HttpError(400, 'Écris un message avant d\'envoyer.')
    if (await blocageEntre(pool, c.acheteur_id, c.vendeur_id)) throw new HttpError(403, MSG_BLOCAGE)
    const { rows: [m] } = await pool.query(
      `INSERT INTO message (conversation_id, auteur_id, type, contenu) VALUES ($1, $2, 'texte', $3) RETURNING *`,
      [c.id, req.user.id, contenu])
    await pool.query('UPDATE conversation SET updated_at = now() WHERE id = $1', [c.id])
    res.status(201).json(m)
    prevenirDestinataire(c.id, req.user.id, {
      sujet: (qui, nom) => `nouveau message de ${qui} sur « ${nom} »`,
      texte: (qui, nom) => `${qui} t'a écrit à propos de « ${nom} » :\n\n« ${contenu.slice(0, 500)} »`,
    })
  } catch (err) { fail(res, err, 'Le message n\'a pas pu être envoyé.') }
})

// ── Offres ───────────────────────────────────────────────────────────────────

async function enTransaction(work) {
  const db = await pool.connect()
  try { await db.query('BEGIN'); const out = await work(db); await db.query('COMMIT'); return out }
  catch (err) { await db.query('ROLLBACK'); throw err }
  finally { db.release() }
}

// Proposer un prix : l'acheteur fait une offre, le vendeur une contre-offre.
// Une nouvelle offre remplace celle encore en attente dans la conversation.
messagerieRouter.post('/api/conversations/:id/offres', authMiddleware, async (req, res) => {
  const montant = Math.round(Number(String(req.body?.montant ?? '').replace(',', '.')) * 100) / 100
  try {
    const offre = await enTransaction(async (db) => {
      const { rows: [c] } = await db.query(
        `SELECT c.*, a.prix, a.statut AS annonce_statut,
                (v.en_vacances AND (v.vacances_retour IS NULL OR v.vacances_retour >= current_date)) AS vendeur_absent
         FROM conversation c JOIN annonce a ON a.id = c.annonce_id JOIN user_account v ON v.id = c.vendeur_id
         WHERE c.id = $1 AND (c.acheteur_id = $2 OR c.vendeur_id = $2) FOR UPDATE OF c`, [req.params.id, req.user.id])
      if (!c) throw new HttpError(404, 'Conversation introuvable.')
      if (c.annonce_statut !== 'active') throw new HttpError(409, 'Cette annonce n\'est plus en vente.')
      if (await blocageEntre(db, c.acheteur_id, c.vendeur_id)) throw new HttpError(403, MSG_BLOCAGE)
      if (c.vendeur_absent) throw new HttpError(409, 'Le vendeur est en vacances : les offres reprendront à son retour.')
      const prix = Number(c.prix)
      if (!(montant > 0)) throw new HttpError(400, 'Indique un montant.')
      if (montant >= prix) throw new HttpError(400, `L'offre doit être inférieure au prix affiché (${prix.toFixed(2).replace('.', ',')} €).`)
      if (montant < prix * OFFRE_MIN) {
        throw new HttpError(400, `L'offre ne peut pas descendre sous ${Math.round(OFFRE_MIN * 100)} % du prix, soit ${(Math.ceil(prix * OFFRE_MIN * 100) / 100).toFixed(2).replace('.', ',')} €.`)
      }
      await db.query(
        `UPDATE offre SET statut = 'annulee', repondue_at = now() WHERE conversation_id = $1 AND statut = 'en_attente'`, [c.id])
      const { rows: [o] } = await db.query(
        `INSERT INTO offre (conversation_id, auteur_id, montant) VALUES ($1, $2, $3) RETURNING *`, [c.id, req.user.id, montant])
      await db.query(
        `INSERT INTO message (conversation_id, auteur_id, type, offre_id) VALUES ($1, $2, 'offre', $3)`, [c.id, req.user.id, o.id])
      await db.query('UPDATE conversation SET updated_at = now() WHERE id = $1', [c.id])
      return o
    })
    res.status(201).json(offre)
    prevenirDestinataire(offre.conversation_id, req.user.id, {
      toujours: true,
      sujet: (qui, nom) => `${qui} te propose ${euroTexte(offre.montant)} pour « ${nom} »`,
      texte: (qui, nom) => `${qui} propose ${euroTexte(offre.montant)} pour « ${nom} ». Tu peux accepter, refuser ou faire une contre-offre.`,
    })
  } catch (err) { fail(res, err, 'L\'offre n\'a pas pu être envoyée.') }
})

// Répondre à une offre de l'autre membre : accepter ou refuser.
messagerieRouter.post('/api/offres/:id/repondre', authMiddleware, async (req, res) => {
  const action = req.body?.action
  try {
    if (!['accepter', 'refuser'].includes(action)) throw new HttpError(400, 'Réponse inconnue.')
    const offre = await enTransaction(async (db) => {
      const { rows: [o] } = await db.query(
        `SELECT o.*, c.acheteur_id, c.vendeur_id, c.annonce_id, a.statut AS annonce_statut FROM offre o
         JOIN conversation c ON c.id = o.conversation_id JOIN annonce a ON a.id = c.annonce_id
         WHERE o.id = $1 AND (c.acheteur_id = $2 OR c.vendeur_id = $2) FOR UPDATE OF o`, [req.params.id, req.user.id])
      if (!o) throw new HttpError(404, 'Offre introuvable.')
      if (o.auteur_id === req.user.id) throw new HttpError(400, 'Tu ne peux pas répondre à ta propre offre.')
      if (await blocageEntre(db, o.acheteur_id, o.vendeur_id)) throw new HttpError(403, MSG_BLOCAGE)
      if (o.statut !== 'en_attente') throw new HttpError(409, 'Cette offre a déjà reçu une réponse.')
      if (action === 'accepter' && o.annonce_statut !== 'active') throw new HttpError(409, 'Cette annonce n\'est plus en vente.')
      const statut = action === 'accepter' ? 'acceptee' : 'refusee'
      const { rows: [maj] } = await db.query(
        `UPDATE offre SET statut = $2, repondue_at = now() WHERE id = $1 RETURNING *`, [o.id, statut])
      const montant = Number(o.montant).toFixed(2).replace('.', ',')
      const texte = action === 'accepter'
        ? `Offre de ${montant} € acceptée. L'acheteur peut commander à ce prix pendant ${OFFRE_VALIDITE_H} h.`
        : `Offre de ${montant} € refusée.`
      await db.query(`INSERT INTO message (conversation_id, auteur_id, type, contenu, offre_id) VALUES ($1, $2, 'systeme', $3, $4)`,
        [o.conversation_id, req.user.id, texte, o.id])
      await db.query('UPDATE conversation SET updated_at = now() WHERE id = $1', [o.conversation_id])
      return maj
    })
    res.json(offre)
    const acceptee = offre.statut === 'acceptee'
    prevenirDestinataire(offre.conversation_id, req.user.id, {
      toujours: true,
      sujet: (qui, nom) => `offre ${acceptee ? 'acceptée' : 'refusée'} pour « ${nom} »`,
      texte: (qui, nom) => acceptee
        ? `${qui} a accepté ton offre de ${euroTexte(offre.montant)} pour « ${nom} ». Elle reste valable ${OFFRE_VALIDITE_H} h.`
        : `${qui} a refusé ton offre de ${euroTexte(offre.montant)} pour « ${nom} ». Tu peux en proposer une autre.`,
    })
  } catch (err) { fail(res, err, 'La réponse n\'a pas pu être envoyée.') }
})

// Retirer sa propre offre tant qu'elle n'a pas de réponse.
messagerieRouter.post('/api/offres/:id/annuler', authMiddleware, async (req, res) => {
  try {
    const { rows: [o] } = await pool.query(
      `UPDATE offre SET statut = 'annulee', repondue_at = now() WHERE id = $1 AND auteur_id = $2 AND statut = 'en_attente' RETURNING *`,
      [req.params.id, req.user.id])
    if (!o) throw new HttpError(404, 'Offre introuvable ou déjà traitée.')
    await pool.query(`INSERT INTO message (conversation_id, auteur_id, type, contenu, offre_id) VALUES ($1, $2, 'systeme', $3, $4)`,
      [o.conversation_id, req.user.id, `Offre de ${Number(o.montant).toFixed(2).replace('.', ',')} € retirée.`, o.id])
    res.json(o)
  } catch (err) { fail(res, err, 'L\'offre n\'a pas pu être retirée.') }
})

// ── Favoris ──────────────────────────────────────────────────────────────────

messagerieRouter.get('/api/favoris', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT annonce_id FROM favori WHERE user_id = $1', [req.user.id])
    res.json(rows.map((r) => r.annonce_id))
  } catch (err) { fail(res, err, 'Impossible de charger tes favoris.') }
})

messagerieRouter.post('/api/annonces/:id/favori', authMiddleware, async (req, res) => {
  try {
    const { rows: [a] } = await pool.query('SELECT id, user_id, nom FROM annonce WHERE id = $1', [req.params.id])
    if (!a) throw new HttpError(404, 'Cette annonce n\'existe plus.')
    if (a.user_id === req.user.id) throw new HttpError(400, 'Tu ne peux pas mettre ta propre annonce en favori.')
    const { rowCount } = await pool.query('INSERT INTO favori (user_id, annonce_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.user.id, req.params.id])
    res.json({ favori: true })
    // Comme sur Vinted, le vendeur voit qui aime son article. Un like retiré puis
    // remis le même jour ne le prévient pas deux fois.
    if (rowCount) {
      const { rows: [u] } = await pool.query('SELECT pseudo FROM user_account WHERE id = $1', [req.user.id])
      const texteNotif = `${u?.pseudo || 'Un membre'} a ajouté « ${a.nom} » à ses favoris.`
      const { rows: deja } = await pool.query(
        `SELECT 1 FROM notification WHERE user_id = $1 AND type = 'favori' AND texte = $2 AND created_at > now() - interval '1 day'`,
        [a.user_id, texteNotif])
      if (!deja.length) await notifier(pool, a.user_id, { type: 'favori', texte: texteNotif, lien: `/annonce/${a.id}` })
    }
  } catch (err) { fail(res, err, 'Impossible d\'ajouter ce favori.') }
})

messagerieRouter.delete('/api/annonces/:id/favori', authMiddleware, async (req, res) => {
  try {
    await pool.query('DELETE FROM favori WHERE user_id = $1 AND annonce_id = $2', [req.user.id, req.params.id])
    res.json({ favori: false })
  } catch (err) { fail(res, err, 'Impossible de retirer ce favori.') }
})
