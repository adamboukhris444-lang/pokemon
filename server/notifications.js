// Notifications sur le site (la cloche de l'en-tête), vues des annonces et
// alerte de baisse de prix sur les articles likés.
//
// Une notification résume un événement qui concerne un membre : commande,
// offre, vente, alerte de recherche, baisse de prix… Elle pointe vers la page
// où agir. La messagerie garde son propre compteur : un simple message texte
// ne crée pas de notification, pour ne pas compter deux fois la même chose.
import { Router } from 'express'
import crypto from 'node:crypto'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { envoyerEmail, urlSite } from './email.js'

export const notificationsRouter = Router()

// Au-delà, les plus anciennes notifications d'un membre sont effacées.
const GARDER = 100

export async function ensureNotificationsTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notification (
      id         serial PRIMARY KEY,
      user_id    integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      type       varchar(30) NOT NULL,
      texte      text NOT NULL,
      lien       varchar(300),
      lu_at      timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS notification_user_idx ON notification(user_id, created_at DESC);

    -- Vues des annonces : une par visiteur et par jour (un rechargement ne compte pas).
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS nb_vues integer NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS annonce_vue (
      annonce_id integer NOT NULL REFERENCES annonce(id) ON DELETE CASCADE,
      visiteur   varchar(40) NOT NULL,
      jour       date NOT NULL DEFAULT current_date,
      PRIMARY KEY (annonce_id, visiteur, jour)
    );
  `)
  // Le détail des vues ne sert qu'à dédoublonner la journée : on ne le garde pas.
  const purger = () => pool.query(`DELETE FROM annonce_vue WHERE jour < current_date - 1`).catch(console.error)
  await purger()
  setInterval(purger, 6 * 3600 * 1000).unref()
}

// Crée une notification. `db` : la transaction en cours, ou le pool. Ne lève
// jamais : une notification ratée ne doit pas faire échouer l'action.
export async function notifier(db, userId, { type, texte, lien = null }) {
  if (!userId) return
  // Dans une transaction, une erreur l'annulerait tout entière (la commande
  // avec) : le point de sauvegarde limite l'échec à la seule notification.
  const enTransaction = db !== pool
  try {
    if (enTransaction) await db.query('SAVEPOINT notification')
    await db.query(`INSERT INTO notification (user_id, type, texte, lien) VALUES ($1, $2, $3, $4)`,
      [userId, type, String(texte).slice(0, 500), lien])
    if (enTransaction) await db.query('RELEASE SAVEPOINT notification')
  } catch (err) {
    console.error('[notification]', err.message)
    if (enTransaction) await db.query('ROLLBACK TO SAVEPOINT notification').catch(() => {})
  }
}

// ── Vues ─────────────────────────────────────────────────────────────────────

// Compte une vue de l'annonce, sauf celles de son vendeur. Le visiteur est son
// identifiant de membre, ou une empreinte anonyme de son adresse et navigateur.
export async function compterVue(req, annonce, membre) {
  if (membre?.id === annonce.user_id) return
  try {
    const visiteur = membre ? `m${membre.id}`
      : crypto.createHash('sha256').update(`${req.ip}|${req.headers['user-agent'] || ''}`).digest('hex').slice(0, 32)
    const { rowCount } = await pool.query(
      `INSERT INTO annonce_vue (annonce_id, visiteur) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [annonce.id, visiteur])
    if (rowCount) await pool.query('UPDATE annonce SET nb_vues = nb_vues + 1 WHERE id = $1', [annonce.id])
  } catch (err) { console.error('[vues]', err.message) }
}

// ── Baisse de prix ───────────────────────────────────────────────────────────

const euro = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`

// Le vendeur a baissé le prix d'une annonce en ligne : chaque membre qui l'a
// likée est prévenu sur le site, et par e-mail s'il garde les e-mails de suivi.
export async function prevenirBaissePrix(annonce, ancienPrix) {
  const nouveau = Number(annonce.prix), ancien = Number(ancienPrix)
  if (!(nouveau < ancien) || annonce.statut !== 'active') return 0
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.notif_email FROM favori f JOIN user_account u ON u.id = f.user_id
       WHERE f.annonce_id = $1 AND u.id <> $2 AND u.supprime_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM blocage b WHERE (b.user_id = u.id AND b.bloque_id = $2) OR (b.user_id = $2 AND b.bloque_id = u.id))`,
      [annonce.id, annonce.user_id])
    const pct = Math.round((1 - nouveau / ancien) * 100)
    const texte = `« ${annonce.nom} » que tu as liké passe de ${euro(ancien)} à ${euro(nouveau)}${pct >= 1 ? ` (-${pct} %)` : ''}.`
    const lien = `/annonce/${annonce.id}`
    for (const u of rows) {
      await notifier(pool, u.id, { type: 'baisse_prix', texte, lien })
      if (u.notif_email) {
        envoyerEmail({ a: u.email, sujet: `PokeStars : baisse de prix sur « ${annonce.nom} »`, texte: `${texte}\n\nVoir l'annonce : ${urlSite()}${lien}` })
      }
    }
    return rows.length
  } catch (err) { console.error('[baisse de prix]', err.message); return 0 }
}

// ── Routes ───────────────────────────────────────────────────────────────────

notificationsRouter.get('/api/notifications', authMiddleware, async (req, res) => {
  try {
    const [{ rows }, { rows: [n] }] = await Promise.all([
      pool.query(`SELECT id, type, texte, lien, lu_at, created_at FROM notification WHERE user_id = $1
                  ORDER BY created_at DESC, id DESC LIMIT 30`, [req.user.id]),
      pool.query('SELECT count(*)::int AS n FROM notification WHERE user_id = $1 AND lu_at IS NULL', [req.user.id]),
    ])
    res.json({ notifications: rows, non_lues: n.n })
  } catch (err) {
    console.error('[notifications]', err)
    res.status(500).json({ error: 'Impossible de charger tes notifications.' })
  }
})

// Tout marquer comme lu (à l'ouverture de la cloche), ou une seule ({ id }).
notificationsRouter.post('/api/notifications/lues', authMiddleware, async (req, res) => {
  try {
    const id = Number(req.body?.id)
    if (Number.isInteger(id) && id > 0) {
      await pool.query('UPDATE notification SET lu_at = now() WHERE id = $1 AND user_id = $2 AND lu_at IS NULL', [id, req.user.id])
    } else {
      await pool.query('UPDATE notification SET lu_at = now() WHERE user_id = $1 AND lu_at IS NULL', [req.user.id])
    }
    // Ménage : seules les plus récentes sont gardées.
    await pool.query(
      `DELETE FROM notification WHERE user_id = $1 AND id NOT IN (
         SELECT id FROM notification WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT ${GARDER})`, [req.user.id])
    res.json({ ok: true })
  } catch (err) {
    console.error('[notifications]', err)
    res.status(500).json({ error: 'Impossible de mettre à jour tes notifications.' })
  }
})
