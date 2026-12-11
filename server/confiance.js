// Confiance sur la marketplace : séquestre, litiges, avis, alertes de recherche
// et suivi des seuils DAC7.
//
// Séquestre (simulé tant qu'aucun prestataire de paiement n'est branché) :
//   commande ──▶ bloque ──(l'acheteur confirme la réception, ou 7 jours après
//   l'expédition sans litige)──▶ libere
//              └──(annulation, refus du centre, litige gagné)──▶ rembourse
// L'argent n'est versé au vendeur qu'à la libération : c'est ce qui protège
// l'acheteur, et c'est la colonne `paiement` de `vente` qui le décrit.
import { Router } from 'express'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { recomputeItem } from './recompute.js'
import { messageSysteme } from './messagerie.js'
import { envoyerEmail, urlSite } from './email.js'
import { notifier } from './notifications.js'

export const confianceRouter = Router()

// Un nouveau vendeur est plafonné tant qu'il n'a pas assez de ventes finalisées.
export const PLAFOND_NOUVEAU = Number(process.env.PLAFOND_NOUVEAU_VENDEUR ?? 150)
export const VENTES_POUR_LEVER_PLAFOND = Number(process.env.VENTES_POUR_LEVER_PLAFOND ?? 3)
// Libération automatique du paiement après l'expédition à l'acheteur.
export const JOURS_LIBERATION = Number(process.env.JOURS_LIBERATION ?? 7)
// Comme sur Vinted : l'acheteur qui n'a pas noté le vendeur JOURS_AVIS jours
// après la fin de la commande lui laisse automatiquement 5 étoiles. Seules les
// commandes terminées depuis la mise en place comptent (DEBUT_AVIS_AUTO) : on
// ne gonfle pas d'un coup la note des vendeurs avec leurs anciennes ventes.
export const JOURS_AVIS = Number(process.env.JOURS_AVIS ?? 7)
const DEBUT_AVIS_AUTO = '2026-12-11'
// Délais du vendeur, une fois la commande payée : la confirmer, puis l'envoyer
// au centre. Passé le délai, la commande est annulée et l'acheteur remboursé.
// Un rappel part dans la messagerie un jour avant chaque échéance.
export const JOURS_CONFIRMATION = Number(process.env.JOURS_CONFIRMATION ?? 3)
export const JOURS_ENVOI = Number(process.env.JOURS_ENVOI ?? 5)
// Seuils DAC7 : au-delà, la plateforme déclare le vendeur à l'administration fiscale.
export const DAC7 = { ventes: 30, montant: 2000 }

export const MOTIFS_LITIGE = {
  non_recu: 'Colis non reçu',
  endommage: 'Article abîmé pendant le transport',
  non_conforme: 'Article différent de l\'annonce',
  autre: 'Autre problème',
}

export async function ensureConfianceTables() {
  await pool.query(`
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS paiement varchar(20);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS paiement_at timestamptz;
    CREATE TABLE IF NOT EXISTS litige (
      id            serial PRIMARY KEY,
      vente_id      integer NOT NULL UNIQUE REFERENCES vente(id) ON DELETE CASCADE,
      ouvert_par    integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      motif         varchar(30) NOT NULL,
      description   text NOT NULL,
      reponse_vendeur text,
      statut        varchar(20) NOT NULL DEFAULT 'ouvert' CHECK (statut IN ('ouvert', 'rembourse', 'rejete')),
      decision_note text,
      decide_par    integer REFERENCES user_account(id) ON DELETE SET NULL,
      created_at    timestamptz NOT NULL DEFAULT now(),
      decide_at     timestamptz
    );
    CREATE TABLE IF NOT EXISTS avis (
      id          serial PRIMARY KEY,
      vente_id    integer NOT NULL UNIQUE REFERENCES vente(id) ON DELETE CASCADE,
      auteur_id   integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      cible_id    integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      note        smallint NOT NULL CHECK (note BETWEEN 1 AND 5),
      commentaire text,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS avis_cible_idx ON avis(cible_id);
    ALTER TABLE avis ADD COLUMN IF NOT EXISTS automatique boolean NOT NULL DEFAULT false;
    CREATE TABLE IF NOT EXISTS recherche (
      id            serial PRIMARY KEY,
      user_id       integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      terme         varchar(150) NOT NULL,
      set_extension varchar(150),
      prix_max      numeric(10,2),
      langue        varchar(20),
      vue_at        timestamptz NOT NULL DEFAULT now(),
      created_at    timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS recherche_user_idx ON recherche(user_id);
  `)
  // Ventes passées avant le séquestre : on déduit l'état du paiement de leur avancement.
  await pool.query(`
    UPDATE vente SET paiement = CASE
      WHEN statut = 'annulee' THEN 'rembourse'
      WHEN statut = 'conclue' AND (etape IS NULL OR etape = 'livre') THEN 'libere'
      ELSE 'bloque' END,
      paiement_at = COALESCE(conclue_at, created_at)
    WHERE paiement IS NULL`)
  await pool.query(`ALTER TABLE vente ALTER COLUMN paiement SET DEFAULT 'bloque'`)
  await pool.query(`
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS rappel_confirmation_at timestamptz;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS rappel_envoi_at timestamptz;`)
  const echeances = () => Promise.all([libererEcheances(), echeancesVendeur()]).then(avisAutomatiques)
  await echeances()
  setInterval(() => echeances().catch(console.error), 3600 * 1000).unref()
  // Alertes de recherche par e-mail. Les alertes déjà là au déploiement
  // partent de maintenant, pour ne pas renvoyer tout le catalogue d'un coup.
  const { rows: [col] } = await pool.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name = 'recherche' AND column_name = 'email_at'`)
  if (!col) await pool.query(`ALTER TABLE recherche ADD COLUMN email_at timestamptz; UPDATE recherche SET email_at = now();`)
  setInterval(() => envoyerAlertesEmail().catch(console.error), 15 * 60 * 1000).unref()
}

const jours = (n) => `${n} jour${n > 1 ? 's' : ''}`

// Vendeur qui ne donne pas suite à une commande payée : rappel la veille de
// l'échéance, puis annulation et remboursement (fait par Stripe au passage
// suivant, voir server/stripe.js). Une commande en litige n'est jamais touchée.
export async function echeancesVendeur() {
  const sansLitige = `NOT EXISTS (SELECT 1 FROM litige l WHERE l.vente_id = v.id AND l.statut = 'ouvert')`

  // 1. Commande payée, pas encore confirmée par le vendeur.
  const { rows: aRappelerC } = await pool.query(`
    UPDATE vente v SET rappel_confirmation_at = now()
    WHERE v.statut = 'en_attente' AND v.paiement = 'bloque' AND v.rappel_confirmation_at IS NULL
      AND COALESCE(v.paiement_at, v.created_at) < now() - make_interval(days => $1) + interval '1 day' AND ${sansLitige}
    RETURNING v.annonce_id, v.acheteur_id`, [JOURS_CONFIRMATION])
  for (const v of aRappelerC) {
    if (v.annonce_id) await messageSysteme(pool, v.annonce_id, v.acheteur_id,
      `Rappel au vendeur : cette commande est payée et attend ta confirmation. Sans confirmation d'ici 24 h, elle sera annulée et l'acheteur remboursé.`)
  }
  const { rows: expireesC } = await pool.query(`
    UPDATE vente v SET statut = 'annulee', paiement = 'rembourse', paiement_at = now()
    WHERE v.statut = 'en_attente' AND v.paiement = 'bloque'
      AND COALESCE(v.paiement_at, v.created_at) < now() - make_interval(days => $1) AND ${sansLitige}
    RETURNING v.id, v.annonce_id, v.acheteur_id`, [JOURS_CONFIRMATION])
  for (const v of expireesC) {
    if (!v.annonce_id) continue
    await pool.query(`UPDATE annonce SET statut = 'active', updated_at = now() WHERE id = $1 AND statut = 'reservee'`, [v.annonce_id])
    await messageSysteme(pool, v.annonce_id, v.acheteur_id,
      `Commande annulée : le vendeur ne l'a pas confirmée sous ${jours(JOURS_CONFIRMATION)}. Tu es remboursé intégralement.`)
  }

  // 2. Vente confirmée, colis pas encore envoyé au centre.
  const { rows: aRappelerE } = await pool.query(`
    UPDATE vente v SET rappel_envoi_at = now()
    WHERE v.statut = 'conclue' AND v.etape = 'envoi_vendeur' AND v.paiement = 'bloque' AND v.rappel_envoi_at IS NULL
      AND v.etape_at < now() - make_interval(days => $1) + interval '1 day' AND ${sansLitige}
    RETURNING v.annonce_id, v.acheteur_id`, [JOURS_ENVOI])
  for (const v of aRappelerE) {
    if (v.annonce_id) await messageSysteme(pool, v.annonce_id, v.acheteur_id,
      `Rappel au vendeur : l'article n'a pas encore été envoyé au centre de vérification. Sans envoi déclaré d'ici 24 h, la vente sera annulée et l'acheteur remboursé.`)
  }
  const { rows: expireesE } = await pool.query(`
    UPDATE vente v SET statut = 'annulee', paiement = 'rembourse', paiement_at = now(), etape = NULL, etape_at = now()
    WHERE v.statut = 'conclue' AND v.etape = 'envoi_vendeur' AND v.paiement = 'bloque'
      AND v.etape_at < now() - make_interval(days => $1) AND ${sansLitige}
    RETURNING v.id, v.annonce_id, v.acheteur_id, v.transaction_id`, [JOURS_ENVOI])
  for (const v of expireesE) {
    // La vente n'a pas eu lieu : hors de la Bourse, stock du vendeur rétabli.
    if (v.transaction_id) {
      const { rows: [t] } = await pool.query('DELETE FROM transaction WHERE id = $1 RETURNING item_id', [v.transaction_id])
      if (t?.item_id) await recomputeItem(t.item_id)
    }
    if (!v.annonce_id) continue
    await pool.query(`UPDATE annonce SET statut = 'retiree', updated_at = now() WHERE id = $1`, [v.annonce_id])
    await messageSysteme(pool, v.annonce_id, v.acheteur_id,
      `Vente annulée : le vendeur n'a pas envoyé l'article sous ${jours(JOURS_ENVOI)}. Tu es remboursé intégralement.`)
  }
  return expireesC.length + expireesE.length
}

// Colis expédiés depuis plus de JOURS_LIBERATION jours, sans litige : réputés reçus.
export async function libererEcheances() {
  const { rows } = await pool.query(`
    UPDATE vente v SET etape = 'livre', etape_at = now(), paiement = 'libere', paiement_at = now()
    WHERE v.etape = 'expedie' AND v.paiement = 'bloque'
      AND v.etape_at < now() - make_interval(days => $1)
      AND NOT EXISTS (SELECT 1 FROM litige l WHERE l.vente_id = v.id AND l.statut = 'ouvert')
    RETURNING v.id, v.annonce_id, v.acheteur_id`, [JOURS_LIBERATION])
  for (const v of rows) {
    if (v.annonce_id) {
      await messageSysteme(pool, v.annonce_id, v.acheteur_id,
        `Sans signalement de ta part ${JOURS_LIBERATION} jours après l'expédition, la commande est considérée comme reçue : le paiement a été versé au vendeur.`)
    }
  }
  return rows.length
}

// Commandes terminées sans note de l'acheteur : 5 étoiles au bout de JOURS_AVIS jours.
// Pas d'avis automatique si l'acheteur a ouvert un litige sur la commande.
export async function avisAutomatiques() {
  const { rows } = await pool.query(`
    INSERT INTO avis (vente_id, auteur_id, cible_id, note, automatique)
    SELECT v.id, v.acheteur_id, v.vendeur_id, 5, true FROM vente v
    WHERE v.paiement = 'libere' AND v.statut <> 'annulee' AND v.acheteur_id IS NOT NULL
      AND v.paiement_at < now() - make_interval(days => $1) AND v.paiement_at >= $2::date
      AND NOT EXISTS (SELECT 1 FROM avis a WHERE a.vente_id = v.id)
      AND NOT EXISTS (SELECT 1 FROM litige l WHERE l.vente_id = v.id)
    ON CONFLICT (vente_id) DO NOTHING RETURNING id`, [JOURS_AVIS, DEBUT_AVIS_AUTO])
  return rows.length
}

// Réputation affichée partout où apparaît un vendeur.
export const REPUTATION_SQL = (col) => `
  (SELECT round(avg(note)::numeric, 1) FROM avis WHERE cible_id = ${col}) AS note_moyenne,
  (SELECT count(*)::int FROM avis WHERE cible_id = ${col}) AS nb_avis,
  (SELECT count(*)::int FROM vente WHERE vendeur_id = ${col} AND paiement = 'libere') AS nb_finalisees,
  (SELECT count(*)::int FROM litige l JOIN vente v ON v.id = l.vente_id
    WHERE v.vendeur_id = ${col} AND l.statut = 'rembourse') AS nb_litiges_perdus`

// Prix maximum qu'un vendeur peut afficher, ou null s'il n'est plus plafonné.
export async function plafondVendeur(userId, db = pool) {
  const { rows: [r] } = await db.query(
    `SELECT count(*)::int AS n FROM vente WHERE vendeur_id = $1 AND paiement = 'libere'`, [userId])
  return r.n >= VENTES_POUR_LEVER_PLAFOND ? null : PLAFOND_NOUVEAU
}

// ─── Utilitaires ─────────────────────────────────────────────────────────────

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
function fail(res, err, fallback) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  console.error(err)
  res.status(500).json({ error: fallback })
}
async function inTransaction(work) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const out = await work(db)
    await db.query('COMMIT')
    return out
  } catch (err) {
    await db.query('ROLLBACK')
    throw err
  } finally { db.release() }
}
async function requireAdmin(req, res, next) {
  const { rows } = await pool.query('SELECT is_admin FROM user_account WHERE id = $1', [req.user.id])
  if (!rows[0]?.is_admin) return res.status(403).json({ error: 'Réservé aux administrateurs.' })
  next()
}
const texte = (x, max) => String(x || '').trim().slice(0, max)
function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

// La commande peut-elle encore être contestée par l'acheteur ? Oui tant que
// l'argent est bloqué et que l'article est parti vers lui (ou remis en main propre).
const contestable = (v) => v.statut === 'conclue' && v.paiement === 'bloque'
  && (v.etape === 'expedie' || (v.etape === null && v.mode_livraison === 'main_propre'))

// ─── Litiges ─────────────────────────────────────────────────────────────────

confianceRouter.post('/api/ventes/:id/litige', authMiddleware, async (req, res) => {
  const motif = req.body?.motif
  const description = texte(req.body?.description, 2000)
  try {
    if (!MOTIFS_LITIGE[motif]) throw new HttpError(400, 'Choisis le motif du problème.')
    if (description.length < 20) throw new HttpError(400, 'Décris le problème en quelques phrases (20 caractères au moins).')
    const litige = await inTransaction(async (db) => {
      const { rows: [v] } = await db.query('SELECT * FROM vente WHERE id = $1 AND acheteur_id = $2 FOR UPDATE', [req.params.id, req.user.id])
      if (!v) throw new HttpError(404, 'Commande introuvable.')
      if (!contestable(v)) throw new HttpError(409, 'Cette commande ne peut plus être contestée.')
      // Pas de réclamation sur un colis expédié sans la vidéo de son ouverture.
      if (v.etape === 'expedie' && !v.video_ouverture) throw new HttpError(409, "Envoie d'abord la vidéo de l'ouverture du colis : elle sert de preuve.")
      const { rows: [l] } = await db.query(
        `INSERT INTO litige (vente_id, ouvert_par, motif, description) VALUES ($1, $2, $3, $4)
         ON CONFLICT (vente_id) DO NOTHING RETURNING *`, [v.id, req.user.id, motif, description])
      if (!l) throw new HttpError(409, 'Un signalement est déjà ouvert pour cette commande.')
      if (v.annonce_id) {
        await messageSysteme(db, v.annonce_id, v.acheteur_id,
          `Problème signalé par l'acheteur : ${MOTIFS_LITIGE[motif]}. Le paiement reste bloqué chez PokeStars le temps qu'un membre de l'équipe examine le dossier. `
          + 'Vendeur, tu peux donner ta version depuis ton espace vendeur.')
      }
      return l
    })
    res.status(201).json(litige)
  } catch (err) { fail(res, err, 'Impossible d\'ouvrir le signalement.') }
})

confianceRouter.post('/api/ventes/:id/litige/reponse', authMiddleware, async (req, res) => {
  const reponse = texte(req.body?.reponse, 2000)
  try {
    if (reponse.length < 10) throw new HttpError(400, 'Écris ta réponse en quelques phrases.')
    const { rows: [l] } = await pool.query(
      `UPDATE litige l SET reponse_vendeur = $1 FROM vente v
       WHERE l.vente_id = v.id AND v.id = $2 AND v.vendeur_id = $3 AND l.statut = 'ouvert' RETURNING l.*`,
      [reponse, req.params.id, req.user.id])
    if (!l) throw new HttpError(404, 'Aucun signalement ouvert sur cette vente.')
    res.json(l)
  } catch (err) { fail(res, err, 'Impossible d\'enregistrer ta réponse.') }
})

confianceRouter.get('/api/admin/litiges', authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT l.*, v.nom, v.prix, v.total, v.image_url, v.categorie, v.etat, v.mode_livraison, v.suivi_acheteur,
             v.verification_note, v.annonce_id, v.etape, v.video_emballage_at, v.video_ouverture_at, ve.pseudo AS vendeur_pseudo, ac.pseudo AS acheteur_pseudo, d.pseudo AS decideur
      FROM litige l JOIN vente v ON v.id = l.vente_id
      JOIN user_account ve ON ve.id = v.vendeur_id JOIN user_account ac ON ac.id = v.acheteur_id
      LEFT JOIN user_account d ON d.id = l.decide_par
      ORDER BY (l.statut = 'ouvert') DESC, l.created_at DESC LIMIT 200`)
    res.json(rows)
  } catch (err) { fail(res, err, 'Impossible de charger les litiges.') }
})

// Arbitrage : rembourser l'acheteur (la vente sort de la Bourse) ou donner raison au vendeur.
confianceRouter.post('/api/admin/litiges/:id/decider', authMiddleware, requireAdmin, async (req, res) => {
  const { decision } = req.body || {}
  const note = texte(req.body?.note, 1000)
  try {
    if (!['rembourser', 'rejeter'].includes(decision)) throw new HttpError(400, 'Décision inconnue.')
    if (!note) throw new HttpError(400, 'Explique la décision : elle est envoyée aux deux membres.')
    const out = await inTransaction(async (db) => {
      const { rows: [l] } = await db.query(`SELECT * FROM litige WHERE id = $1 FOR UPDATE`, [req.params.id])
      if (!l) throw new HttpError(404, 'Litige introuvable.')
      if (l.statut !== 'ouvert') throw new HttpError(409, 'Ce litige est déjà tranché.')
      const { rows: [v] } = await db.query(
        `SELECT v.*, a.item_id FROM vente v LEFT JOIN annonce a ON a.id = v.annonce_id WHERE v.id = $1 FOR UPDATE OF v`, [l.vente_id])
      const statut = decision === 'rembourser' ? 'rembourse' : 'rejete'
      await db.query(`UPDATE litige SET statut = $1, decision_note = $2, decide_par = $3, decide_at = now() WHERE id = $4`,
        [statut, note, req.user.id, l.id])
      const dire = (t) => (v.annonce_id ? messageSysteme(db, v.annonce_id, v.acheteur_id, t) : null)
      if (decision === 'rembourser') {
        await db.query(`UPDATE vente SET statut = 'annulee', paiement = 'rembourse', paiement_at = now() WHERE id = $1`, [v.id])
        if (v.transaction_id && v.item_id) {
          await db.query('DELETE FROM transaction WHERE id = $1', [v.transaction_id])
          await recomputeItem(v.item_id, db)
        }
        await dire(`Litige tranché en faveur de l'acheteur : ${note}. L'acheteur est remboursé et la vente est retirée de la Bourse.`)
      } else {
        await db.query(`UPDATE vente SET etape = CASE WHEN etape IS NULL THEN NULL ELSE 'livre' END, etape_at = now(),
                        paiement = 'libere', paiement_at = now() WHERE id = $1`, [v.id])
        await dire(`Litige tranché en faveur du vendeur : ${note}. Le paiement a été versé au vendeur.`)
      }
      return { ok: true, statut }
    })
    res.json(out)
  } catch (err) { fail(res, err, 'Impossible d\'enregistrer la décision.') }
})

// ─── Avis ────────────────────────────────────────────────────────────────────

confianceRouter.post('/api/ventes/:id/avis', authMiddleware, async (req, res) => {
  const note = Number(req.body?.note)
  const commentaire = texte(req.body?.commentaire, 600) || null
  try {
    if (!Number.isInteger(note) || note < 1 || note > 5) throw new HttpError(400, 'Choisis une note de 1 à 5 étoiles.')
    const { rows: [v] } = await pool.query('SELECT * FROM vente WHERE id = $1 AND acheteur_id = $2', [req.params.id, req.user.id])
    if (!v) throw new HttpError(404, 'Commande introuvable.')
    if (v.paiement !== 'libere') throw new HttpError(409, 'Tu pourras noter le vendeur une fois la commande reçue.')
    const { rows: [a] } = await pool.query(
      `INSERT INTO avis (vente_id, auteur_id, cible_id, note, commentaire) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (vente_id) DO NOTHING RETURNING *`, [v.id, req.user.id, v.vendeur_id, note, commentaire])
    if (!a) throw new HttpError(409, 'Tu as déjà noté cette commande.')
    res.status(201).json(a)
  } catch (err) { fail(res, err, 'Impossible d\'enregistrer ton avis.') }
})

confianceRouter.get('/api/vendeurs/:id/avis', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT a.note, a.commentaire, a.automatique, a.created_at, u.pseudo AS auteur, v.nom
      FROM avis a JOIN user_account u ON u.id = a.auteur_id JOIN vente v ON v.id = a.vente_id
      WHERE a.cible_id = $1 ORDER BY a.created_at DESC LIMIT 100`, [req.params.id])
    res.json(rows)
  } catch (err) { fail(res, err, 'Impossible de charger les avis.') }
})

// ─── Alertes de recherche (« je cherche… ») ──────────────────────────────────

function correspond(r, a) {
  if (!norm(a.nom).includes(norm(r.terme))) return false
  if (r.set_extension && !norm(a.set_extension).includes(norm(r.set_extension))) return false
  if (r.prix_max && Number(a.prix) > Number(r.prix_max)) return false
  if (r.langue && (a.langue || 'Français') !== r.langue) return false
  return true
}

async function annoncesActives(exclureUser) {
  const { rows } = await pool.query(`
    SELECT a.*, u.pseudo, u.vendeur_ville,
           (SELECT round(avg(note)::numeric, 1) FROM avis WHERE cible_id = a.user_id) AS vendeur_note,
           (SELECT count(*)::int FROM avis WHERE cible_id = a.user_id) AS vendeur_nb_avis
    FROM annonce a JOIN user_account u ON u.id = a.user_id
    WHERE a.statut = 'active' AND a.user_id <> $1
      AND NOT (u.en_vacances AND (u.vacances_retour IS NULL OR u.vacances_retour >= current_date)) ORDER BY a.created_at DESC LIMIT 2000`, [exclureUser ?? 0])
  return rows
}

// E-mail des alertes : une fois par passage, chaque membre reçoit un seul
// e-mail qui liste les annonces mises en ligne depuis le dernier envoi et qui
// correspondent à l'une de ses alertes. `email_at` sert de repère : une alerte
// qui vient d'être créée ne renvoie pas les annonces déjà en ligne.
export async function envoyerAlertesEmail() {
  const { rows: recherches } = await pool.query(`
    SELECT r.*, u.email, u.notif_email FROM recherche r JOIN user_account u ON u.id = r.user_id
    WHERE u.supprime_at IS NULL`)
  if (!recherches.length) return 0
  const annonces = await annoncesActives(0)
  const parMembre = new Map()
  for (const r of recherches) {
    const depuis = new Date(r.email_at || r.created_at)
    for (const a of annonces) {
      if (a.user_id === r.user_id || new Date(a.created_at) <= depuis || !correspond(r, a)) continue
      if (!parMembre.has(r.user_id)) parMembre.set(r.user_id, { email: r.email, notif_email: r.notif_email, annonces: new Map(), ids: [] })
      const m = parMembre.get(r.user_id)
      m.annonces.set(a.id, { a, terme: r.terme })
      m.ids.push(r.id)
    }
  }
  for (const [userId, m] of parMembre) {
    const liste = [...m.annonces.values()].slice(0, 20)
    const lignes = liste.map(({ a, terme }) =>
      `• ${a.nom}${a.set_extension ? ` (${a.set_extension})` : ''} : ${Number(a.prix).toFixed(2).replace('.', ',')} €, alerte « ${terme} »\n  ${urlSite()}/annonce/${a.id}`)
    const n = m.annonces.size
    const premiere = liste[0].a
    await notifier(pool, userId, {
      type: 'alerte',
      texte: n > 1 ? `${n} nouvelles annonces pour tes alertes, dont « ${premiere.nom} ».` : `Nouvelle annonce pour ton alerte « ${liste[0].terme} » : « ${premiere.nom} ».`,
      lien: n > 1 ? '/vendeur/alertes' : `/annonce/${premiere.id}`,
    })
    if (m.notif_email) await envoyerEmail({
      a: m.email,
      sujet: `PokeStars : ${n} nouvelle${n > 1 ? 's' : ''} annonce${n > 1 ? 's' : ''} pour tes alertes`,
      texte: `Des annonces correspondent à ce que tu cherches :\n\n${lignes.join('\n')}${n > liste.length ? `\n\n… et ${n - liste.length} autres.` : ''}\n\nGérer tes alertes : ${urlSite()}/marketplace`,
    })
    await pool.query('UPDATE recherche SET email_at = now() WHERE user_id = $1', [userId])
  }
  return parMembre.size
}

export async function nbAlertesNouvelles(userId) {
  const { rows: recherches } = await pool.query('SELECT * FROM recherche WHERE user_id = $1', [userId])
  if (!recherches.length) return 0
  const annonces = await annoncesActives(userId)
  const ids = new Set()
  for (const r of recherches) for (const a of annonces) if (new Date(a.created_at) > new Date(r.vue_at) && correspond(r, a)) ids.add(a.id)
  return ids.size
}

confianceRouter.get('/api/recherches', authMiddleware, async (req, res) => {
  try {
    const { rows: recherches } = await pool.query('SELECT * FROM recherche WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id])
    const annonces = await annoncesActives(req.user.id)
    res.json(recherches.map((r) => {
      const trouvees = annonces.filter((a) => correspond(r, a))
      return { ...r, annonces: trouvees.slice(0, 12), nb: trouvees.length,
        nouvelles: trouvees.filter((a) => new Date(a.created_at) > new Date(r.vue_at)).length }
    }))
  } catch (err) { fail(res, err, 'Impossible de charger tes alertes.') }
})

confianceRouter.post('/api/recherches', authMiddleware, async (req, res) => {
  const terme = texte(req.body?.terme, 150)
  const set_extension = texte(req.body?.set_extension, 150) || null
  const prix_max = Number(req.body?.prix_max) > 0 ? Number(req.body.prix_max) : null
  const langue = texte(req.body?.langue, 20) || null
  try {
    if (norm(terme).length < 3) throw new HttpError(400, 'Indique au moins 3 lettres du nom recherché.')
    const { rows: [{ n }] } = await pool.query('SELECT count(*)::int AS n FROM recherche WHERE user_id = $1', [req.user.id])
    if (n >= 20) throw new HttpError(400, 'Tu as déjà 20 alertes : supprime-en une pour en créer une autre.')
    // vue_at dans le passé : les annonces déjà en ligne comptent comme nouvelles pour cette alerte.
    const { rows: [r] } = await pool.query(
      `INSERT INTO recherche (user_id, terme, set_extension, prix_max, langue, vue_at)
       VALUES ($1, $2, $3, $4, $5, '1970-01-01') RETURNING *`, [req.user.id, terme, set_extension, prix_max, langue])
    res.status(201).json(r)
  } catch (err) { fail(res, err, 'Impossible de créer l\'alerte.') }
})

confianceRouter.delete('/api/recherches/:id', authMiddleware, async (req, res) => {
  try {
    await pool.query('DELETE FROM recherche WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id])
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible de supprimer l\'alerte.') }
})

confianceRouter.post('/api/recherches/vues', authMiddleware, async (req, res) => {
  try {
    await pool.query('UPDATE recherche SET vue_at = now() WHERE user_id = $1', [req.user.id])
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible de mettre à jour tes alertes.') }
})

// Pour le vendeur qui publie : combien de membres cherchent ce produit, et jusqu'à quel prix.
confianceRouter.get('/api/recherches/demande', async (req, res) => {
  const annonce = { nom: String(req.query.nom || ''), set_extension: String(req.query.set_extension || ''), langue: String(req.query.langue || 'Français'), prix: 0 }
  if (norm(annonce.nom).length < 3) return res.json({ nb: 0, prix_max: null })
  try {
    const { rows } = await pool.query('SELECT * FROM recherche')
    const qui = rows.filter((r) => correspond({ ...r, prix_max: null }, annonce))
    const prix = qui.map((r) => Number(r.prix_max)).filter((p) => p > 0)
    res.json({ nb: new Set(qui.map((r) => r.user_id)).size, prix_max: prix.length ? Math.max(...prix) : null })
  } catch (err) { fail(res, err, 'Impossible de mesurer la demande.') }
})

// ─── DAC7 ────────────────────────────────────────────────────────────────────

confianceRouter.get('/api/admin/dac7', authMiddleware, requireAdmin, async (req, res) => {
  const annee = Number(req.query.annee) || new Date().getFullYear()
  try {
    const { rows } = await pool.query(`
      SELECT u.id, u.pseudo, u.email, count(*)::int AS nb_ventes, sum(v.prix) AS montant
      FROM vente v JOIN user_account u ON u.id = v.vendeur_id
      WHERE v.paiement = 'libere' AND extract(year FROM v.paiement_at) = $1
      GROUP BY u.id, u.pseudo, u.email ORDER BY sum(v.prix) DESC`, [annee])
    res.json({
      annee, seuils: DAC7,
      vendeurs: rows.map((r) => ({ ...r, a_declarer: r.nb_ventes >= DAC7.ventes || Number(r.montant) >= DAC7.montant,
        proche: r.nb_ventes >= DAC7.ventes * 0.8 || Number(r.montant) >= DAC7.montant * 0.8 })),
    })
  } catch (err) { fail(res, err, 'Impossible de calculer le suivi DAC7.') }
})
