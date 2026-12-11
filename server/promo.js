// Codes promo, comme les bons de réduction de Vinted : une remise en euros, un
// pourcentage des articles, ou la livraison offerte.
//
// La remise est prise en charge par PokeStars : le vendeur reçoit toujours le
// prix de son article. Elle porte donc sur la livraison et la protection
// acheteur, et ne peut pas dépasser leur montant. C'est aussi ce qui garde le
// paiement Stripe juste : l'acheteur paie toujours au moins le prix des
// articles, d'où part le virement au vendeur.
//
// Un code s'utilise une fois par membre. Une utilisation dont toutes les
// commandes ont été annulées ne compte plus : le membre peut le réutiliser.
import { Router } from 'express'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { requireAdmin } from './marketplace.js'

export const promoRouter = Router()

export const TYPES_CODE = {
  montant: 'Remise en euros',
  pourcent: 'Pourcentage des articles',
  livraison: 'Livraison offerte',
}

export async function ensurePromoTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS code_promo (
      code              varchar(30) PRIMARY KEY,
      type              varchar(20) NOT NULL CHECK (type IN ('montant', 'pourcent', 'livraison')),
      valeur            numeric(10,2) NOT NULL DEFAULT 0,
      min_commande      numeric(10,2) NOT NULL DEFAULT 0,
      fin               timestamptz,
      max_utilisations  integer,
      premiere_commande boolean NOT NULL DEFAULT false,
      description       varchar(200),
      actif             boolean NOT NULL DEFAULT true,
      created_at        timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS code_promo_utilisation (
      id         serial PRIMARY KEY,
      code       varchar(30) NOT NULL REFERENCES code_promo(code) ON DELETE CASCADE,
      user_id    integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      vente_ids  integer[] NOT NULL,
      remise     numeric(10,2) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS code_promo_utilisation_idx ON code_promo_utilisation(code, user_id);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS remise numeric(10,2) NOT NULL DEFAULT 0;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS code_promo varchar(30);
  `)
}

export class ErreurCode extends Error { constructor(message) { super(message); this.status = 400 } }

const arrondi = (n) => Math.round(Number(n) * 100) / 100
const euro = (n) => `${arrondi(n).toFixed(2).replace('.', ',')} €`
export const normaliserCode = (c) => String(c ?? '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 30)

// Une utilisation compte tant qu'au moins une de ses commandes n'est pas annulée.
const UTILISATION_ACTIVE = `EXISTS (SELECT 1 FROM vente v WHERE v.id = ANY(u.vente_ids) AND v.statut <> 'annulee')`

// Remise que vaut un code pour une commande : { articles, port, commission } en
// euros, articles = prix payé pour les articles (après offre ou réduction de lot).
// Lève ErreurCode avec un message à montrer à l'acheteur. `db` : la transaction
// de la commande (le code y est verrouillé), ou le pool pour un simple aperçu.
export async function calculerRemise(db, codeBrut, userId, { articles, port, commission }) {
  const code = normaliserCode(codeBrut)
  if (!code) throw new ErreurCode('Saisis un code promo.')
  const { rows: [c] } = await db.query('SELECT * FROM code_promo WHERE code = $1 FOR UPDATE', [code])
  if (!c || !c.actif) throw new ErreurCode('Ce code promo n\'existe pas ou n\'est plus actif.')
  if (c.fin && new Date(c.fin) < new Date()) throw new ErreurCode('Ce code promo a expiré.')
  if (Number(articles) < Number(c.min_commande)) {
    throw new ErreurCode(`Ce code s'applique dès ${euro(c.min_commande)} d'articles.`)
  }
  const { rows: [u] } = await db.query(
    `SELECT count(*) FILTER (WHERE u.user_id = $2)::int AS par_moi, count(*)::int AS total
     FROM code_promo_utilisation u WHERE u.code = $1 AND ${UTILISATION_ACTIVE}`, [code, userId])
  if (u.par_moi > 0) throw new ErreurCode('Tu as déjà utilisé ce code promo.')
  if (c.max_utilisations && u.total >= c.max_utilisations) throw new ErreurCode('Ce code promo a atteint son nombre d\'utilisations.')
  if (c.premiere_commande) {
    const { rows: [d] } = await db.query(
      `SELECT count(*)::int AS n FROM vente WHERE acheteur_id = $1 AND statut <> 'annulee'`, [userId])
    if (d.n > 0) throw new ErreurCode('Ce code est réservé à ta première commande.')
  }
  const frais = arrondi(Number(port) + Number(commission))
  const brut = c.type === 'montant' ? Number(c.valeur)
    : c.type === 'pourcent' ? Number(articles) * Number(c.valeur) / 100
      : Number(port)
  const remise = arrondi(Math.min(brut, frais))
  if (!(remise > 0)) {
    throw new ErreurCode(c.type === 'livraison' ? 'Ce code offre la livraison : choisis un mode d\'envoi payant.' : 'Ce code ne s\'applique pas à cette commande.')
  }
  const libelle = c.type === 'livraison' ? 'Livraison offerte'
    : c.type === 'pourcent' ? `-${Number(c.valeur)} %` : `-${euro(c.valeur)}`
  return { code, remise, libelle, plafonnee: remise < arrondi(brut) }
}

// Inscrit la remise sur les commandes (une seule, ou celles d'un lot) : chacune
// reçoit sa part, au prorata et sans dépasser ses propres frais, pour qu'un
// remboursement article par article reste juste. Met à jour leur total.
export async function appliquerRemise(db, { code, remise }, userId, ventes) {
  const frais = ventes.map((v) => arrondi(Number(v.frais_port) + Number(v.commission)))
  const totalFrais = frais.reduce((s, x) => s + x, 0)
  const parts = frais.map((f) => arrondi(Math.min(f, remise * f / totalFrais)))
  // L'arrondi peut laisser quelques centimes : ils vont à la première commande qui a de la marge.
  let reste = arrondi(remise - parts.reduce((s, x) => s + x, 0))
  for (let i = 0; reste !== 0 && i < parts.length; i++) {
    const ajout = arrondi(Math.max(-parts[i], Math.min(frais[i] - parts[i], reste)))
    parts[i] = arrondi(parts[i] + ajout); reste = arrondi(reste - ajout)
  }
  for (const [i, v] of ventes.entries()) {
    const { rows: [maj] } = await db.query(
      `UPDATE vente SET remise = $2, code_promo = $3, total = total - $2 WHERE id = $1 RETURNING *`, [v.id, parts[i], code])
    Object.assign(v, maj)
  }
  await db.query(`INSERT INTO code_promo_utilisation (code, user_id, vente_ids, remise) VALUES ($1, $2, $3, $4)`,
    [code, userId, ventes.map((v) => v.id), remise])
  return parts
}

// ── Routes ───────────────────────────────────────────────────────────────────

// Aperçu dans la fenêtre d'achat (le serveur recalcule tout à la commande).
promoRouter.post('/api/codes-promo/verifier', authMiddleware, async (req, res) => {
  try {
    const b = req.body || {}
    const r = await calculerRemise(pool, b.code, req.user.id, {
      articles: Number(b.articles) || 0, port: Number(b.port) || 0, commission: Number(b.commission) || 0 })
    res.json(r)
  } catch (err) {
    if (err instanceof ErreurCode) return res.status(400).json({ error: err.message })
    console.error('[promo]', err)
    res.status(500).json({ error: 'Impossible de vérifier ce code.' })
  }
})

promoRouter.get('/api/admin/codes-promo', authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT c.*, to_char(c.fin, 'YYYY-MM-DD') AS fin_jour,
             (SELECT count(*)::int FROM code_promo_utilisation u WHERE u.code = c.code AND ${UTILISATION_ACTIVE}) AS nb_utilisations,
             (SELECT COALESCE(sum(u.remise), 0) FROM code_promo_utilisation u WHERE u.code = c.code AND ${UTILISATION_ACTIVE}) AS total_remises
      FROM code_promo c ORDER BY c.created_at DESC`)
    res.json({ codes: rows, types: TYPES_CODE })
  } catch (err) {
    console.error('[promo]', err)
    res.status(500).json({ error: 'Impossible de charger les codes promo.' })
  }
})

promoRouter.post('/api/admin/codes-promo', authMiddleware, requireAdmin, async (req, res) => {
  const b = req.body || {}
  const code = normaliserCode(b.code)
  const valeur = Number(String(b.valeur ?? 0).replace(',', '.'))
  const min = Number(String(b.min_commande ?? 0).replace(',', '.')) || 0
  const max = b.max_utilisations ? Math.floor(Number(b.max_utilisations)) : null
  try {
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new ErreurCode('Le code fait de 3 à 30 caractères : lettres, chiffres, tirets.')
    if (!TYPES_CODE[b.type]) throw new ErreurCode('Choisis le type de remise.')
    if (b.type === 'montant' && !(valeur > 0 && valeur <= 100)) throw new ErreurCode('La remise va de 0,01 à 100 €.')
    if (b.type === 'pourcent' && !(valeur > 0 && valeur <= 100)) throw new ErreurCode('Le pourcentage va de 1 à 100.')
    if (min < 0) throw new ErreurCode('Le minimum de commande ne peut pas être négatif.')
    if (max !== null && !(max > 0)) throw new ErreurCode('Le nombre d\'utilisations doit être positif.')
    let fin = null
    if (b.fin) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.fin))) throw new ErreurCode('Date de fin invalide.')
      fin = `${b.fin}T23:59:59`
    }
    const { rows: [c] } = await pool.query(
      `INSERT INTO code_promo (code, type, valeur, min_commande, fin, max_utilisations, premiere_commande, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (code) DO NOTHING RETURNING *`,
      [code, b.type, b.type === 'livraison' ? 0 : valeur, min, fin, max, Boolean(b.premiere_commande), String(b.description || '').slice(0, 200) || null])
    if (!c) throw new ErreurCode('Ce code existe déjà.')
    res.status(201).json(c)
  } catch (err) {
    if (err instanceof ErreurCode) return res.status(400).json({ error: err.message })
    console.error('[promo]', err)
    res.status(500).json({ error: 'Impossible de créer ce code.' })
  }
})

// Activer ou désactiver un code (on ne le supprime pas : ses utilisations restent).
promoRouter.patch('/api/admin/codes-promo/:code', authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { rows: [c] } = await pool.query('UPDATE code_promo SET actif = $2 WHERE code = $1 RETURNING *',
      [normaliserCode(req.params.code), req.body?.actif === true])
    if (!c) return res.status(404).json({ error: 'Code introuvable.' })
    res.json(c)
  } catch (err) {
    console.error('[promo]', err)
    res.status(500).json({ error: 'Impossible de modifier ce code.' })
  }
})
