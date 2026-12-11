// Paiements réels par Stripe (mode test d'abord), sans SDK : l'API REST suffit.
//
//   Acheteur : Stripe Checkout (page de paiement hébergée par Stripe). L'argent
//              arrive sur le compte de la plateforme PokeStars : c'est le séquestre.
//   Vendeur  : compte Stripe Connect Express. Stripe se charge de l'inscription,
//              de la vérification d'identité (KYC) et des virements bancaires.
//   Libération du séquestre  → virement (transfer) vers le compte du vendeur.
//   Remboursement            → refund sur le paiement de l'acheteur.
//
// Sans STRIPE_SECRET_KEY dans .env, rien de tout cela n'est actif : le séquestre
// reste simulé, comme avant. Une clé live (sk_live_…) est refusée tant que
// STRIPE_AUTORISER_LIVE=oui n'est pas posé, pour ne jamais encaisser par erreur.
//
// Plutôt que de semer des appels Stripe dans chaque étape d'une vente, une seule
// fonction, synchroniserStripe(), rapproche la base et Stripe : paiements
// abandonnés, remboursements et virements dus. Elle tourne après chaque action
// sur une vente et toutes les minutes, et reprend d'elle-même après une panne.
import { Router } from 'express'
import crypto from 'node:crypto'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { messageSysteme } from './messagerie.js'
import { activerBoost, formuleBoost } from './boost.js'

export const stripeRouter = Router()

const CLE = process.env.STRIPE_SECRET_KEY || ''
const LIVE_AUTORISE = process.env.STRIPE_AUTORISER_LIVE === 'oui'
export const STRIPE_ACTIF = CLE.startsWith('sk_test_') || (CLE.startsWith('sk_live_') && LIVE_AUTORISE)
if (CLE && !STRIPE_ACTIF) console.warn('[stripe] Clé live refusée : pose STRIPE_AUTORISER_LIVE=oui pour l\'utiliser. Paiements simulés.')
if (STRIPE_ACTIF) console.log(`[stripe] Paiements Stripe actifs (${CLE.startsWith('sk_test_') ? 'mode test' : 'MODE LIVE'}).`)

// Délai pour payer une commande avant qu'elle soit annulée et l'annonce remise en vente.
const MINUTES_POUR_PAYER = 35

const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '')
const ORIGINE_LOCALE = /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|100\.\d+\.\d+\.\d+):5173$/
// Adresse du site pour les retours de Stripe : l'origine de la page si elle est connue.
function site(req) {
  const o = req.get('origin')
  if (o && (o === PUBLIC_URL || ORIGINE_LOCALE.test(o))) return o
  return PUBLIC_URL || 'http://localhost:5173'
}

const centimes = (euros) => Math.round(Number(euros) * 100)

// Encodage application/x-www-form-urlencoded avec objets et tableaux imbriqués (format Stripe).
function encoder(obj, prefixe = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue
    const cle = prefixe ? `${prefixe}[${k}]` : k
    if (typeof v === 'object') encoder(v, cle, out)
    else out.append(cle, String(v))
  }
  return out
}

export class StripeErreur extends Error {}

// `compte` : agir au nom du compte Stripe d'un vendeur (son solde, ses virements bancaires).
async function stripe(method, chemin, params, idempotence, compte) {
  const url = `https://api.stripe.com/v1${chemin}`
  const corps = params && method !== 'GET' ? encoder(params).toString() : undefined
  const r = await fetch(method === 'GET' && params ? `${url}?${encoder(params)}` : url, {
    method,
    headers: {
      Authorization: `Bearer ${CLE}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(idempotence && { 'Idempotency-Key': idempotence }),
      ...(compte && { 'Stripe-Account': compte }),
    },
    body: corps,
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new StripeErreur(data.error?.message || `Stripe a répondu ${r.status}`)
  return data
}

// API v2 (JSON) : Stripe impose les « Accounts v2 » pour créer les comptes vendeurs
// des nouvelles plateformes. Version épinglée : les plus récentes refusent que la
// plateforme porte les pertes d'un compte « recipient » tant que son profil Connect
// n'est pas finalisé. Les comptes v2 restent utilisables par les routes v1
// (account_links, accounts, transfers, login_links).
const VERSION_V2 = process.env.STRIPE_VERSION_V2 || '2025-12-15.preview'
async function stripeV2(method, chemin, corps, idempotence) {
  const r = await fetch(`https://api.stripe.com/v2${chemin}`, {
    method,
    headers: {
      Authorization: `Bearer ${CLE}`,
      'Stripe-Version': VERSION_V2,
      'Content-Type': 'application/json',
      ...(idempotence && { 'Idempotency-Key': idempotence }),
    },
    body: corps ? JSON.stringify(corps) : undefined,
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new StripeErreur(data.error?.message || `Stripe a répondu ${r.status}`)
  return data
}

export async function ensureStripeTables() {
  await pool.query(`
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS stripe_account_id varchar(60);
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS stripe_pret boolean NOT NULL DEFAULT false;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS stripe_session_id varchar(100);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS stripe_payment_intent varchar(60);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS stripe_charge varchar(60);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS stripe_transfer varchar(60);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS stripe_refund varchar(60);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS stripe_erreur text;
  `)
  if (STRIPE_ACTIF) {
    synchroniserStripe().catch(console.error)
    setInterval(() => synchroniserStripe().catch(console.error), 60 * 1000).unref()
  }
}

// ─── Rapprochement base ↔ Stripe ─────────────────────────────────────────────

// Une session Checkout payée : la vente passe au séquestre.
async function enregistrerPaiement(venteId, session) {
  const pi = await stripe('GET', `/payment_intents/${session.payment_intent}`)
  const { rows: [v] } = await pool.query(
    `UPDATE vente SET paiement = 'bloque', paiement_at = now(), stripe_payment_intent = $2, stripe_charge = $3, stripe_erreur = NULL
     WHERE id = $1 AND paiement = 'a_payer' RETURNING *`, [venteId, pi.id, pi.latest_charge])
  if (v?.annonce_id) {
    await messageSysteme(pool, v.annonce_id, v.acheteur_id,
      'Paiement reçu par PokeStars : il reste bloqué jusqu\'à la réception de l\'article. Le vendeur peut confirmer la vente.')
  }
  return v
}

// Une session peut couvrir plusieurs commandes (un lot) : toutes passent au séquestre.
async function enregistrerSession(session) {
  const { rows } = await pool.query(
    `SELECT id FROM vente WHERE stripe_session_id = $1 AND paiement = 'a_payer' ORDER BY id`, [session.id])
  let premiere = null
  for (const { id } of rows) premiere ||= await enregistrerPaiement(id, session)
  return premiere
}

let enCours = null
export function synchroniserStripe() {
  if (!STRIPE_ACTIF) return Promise.resolve()
  // Un seul passage à la fois : les actions rapprochées se rejoignent.
  enCours ||= (async () => {
    try { await passage() } finally { enCours = null }
  })()
  return enCours
}

async function passage() {
  // 1. Commandes en attente de paiement depuis trop longtemps : payées entre-temps, ou abandonnées.
  const { rows: attente } = await pool.query(
    `SELECT id, annonce_id, acheteur_id, stripe_session_id FROM vente
     WHERE paiement = 'a_payer' AND created_at < now() - make_interval(mins => $1)`, [MINUTES_POUR_PAYER])
  for (const v of attente) {
    try {
      const s = v.stripe_session_id ? await stripe('GET', `/checkout/sessions/${v.stripe_session_id}`) : null
      if (s?.payment_status === 'paid') { await enregistrerSession(s); continue }
      if (s && s.status === 'open') await stripe('POST', `/checkout/sessions/${s.id}/expire`).catch(() => {})
      await pool.query(`UPDATE vente SET statut = 'annulee', paiement = 'non_paye', paiement_at = now() WHERE id = $1 AND paiement = 'a_payer'`, [v.id])
      if (v.annonce_id) {
        await pool.query(`UPDATE annonce SET statut = 'active', updated_at = now() WHERE id = $1 AND statut = 'reservee'`, [v.annonce_id])
        await messageSysteme(pool, v.annonce_id, v.acheteur_id, 'Commande annulée faute de paiement : l\'article est de nouveau en vente.')
      }
    } catch (e) { await noterErreur(v.id, e) }
  }

  // 1 bis. Boosts restés à payer : payés entre-temps (activés), ou abandonnés.
  const { rows: boostsEnAttente } = await pool.query(
    `SELECT id, stripe_session_id FROM boost
     WHERE statut = 'a_payer' AND created_at < now() - make_interval(mins => $1)`, [MINUTES_POUR_PAYER])
  for (const b of boostsEnAttente) {
    try {
      const s = b.stripe_session_id ? await stripe('GET', `/checkout/sessions/${b.stripe_session_id}`) : null
      if (s?.payment_status === 'paid') { await activerBoost(b.id); continue }
      if (s && s.status === 'open') await stripe('POST', `/checkout/sessions/${s.id}/expire`).catch(() => {})
      await pool.query(`UPDATE boost SET statut = 'annule' WHERE id = $1 AND statut = 'a_payer'`, [b.id])
    } catch (e) { console.error(`[stripe] boost ${b.id} :`, e.message) }
  }

  // 2. Remboursements dus (annulation, refus du centre, litige gagné par l'acheteur).
  const { rows: aRembourser } = await pool.query(
    `SELECT id, stripe_payment_intent, lot_id, total FROM vente
     WHERE paiement = 'rembourse' AND stripe_payment_intent IS NOT NULL AND stripe_refund IS NULL`)
  for (const v of aRembourser) {
    try {
      // Article d'un lot : le paiement couvre tout le lot, on ne rembourse que sa part.
      const params = { payment_intent: v.stripe_payment_intent, metadata: { vente_id: v.id } }
      if (v.lot_id && v.total) params.amount = centimes(v.total)
      const r = await stripe('POST', '/refunds', params, `refund-vente-${v.id}`)
      await pool.query('UPDATE vente SET stripe_refund = $2, stripe_erreur = NULL WHERE id = $1', [v.id, r.id])
    } catch (e) { await noterErreur(v.id, e) }
  }

  // 3. Virements dus aux vendeurs dont le compte Stripe est prêt.
  const { rows: aVerser } = await pool.query(
    `SELECT v.id, v.prix, v.stripe_charge, u.stripe_account_id FROM vente v JOIN user_account u ON u.id = v.vendeur_id
     WHERE v.paiement = 'libere' AND v.stripe_charge IS NOT NULL AND v.stripe_transfer IS NULL
       AND u.stripe_account_id IS NOT NULL AND u.stripe_pret`)
  for (const v of aVerser) {
    try {
      // source_transaction : le virement part dès que le paiement de l'acheteur est encaissé.
      const t = await stripe('POST', '/transfers', {
        amount: centimes(v.prix), currency: 'eur', destination: v.stripe_account_id,
        source_transaction: v.stripe_charge, transfer_group: `vente-${v.id}`, metadata: { vente_id: v.id },
      }, `transfer-vente-${v.id}`)
      await pool.query('UPDATE vente SET stripe_transfer = $2, stripe_erreur = NULL WHERE id = $1', [v.id, t.id])
    } catch (e) { await noterErreur(v.id, e) }
  }
}

async function noterErreur(venteId, e) {
  console.error(`[stripe] vente ${venteId} :`, e.message)
  await pool.query('UPDATE vente SET stripe_erreur = $2 WHERE id = $1', [venteId, String(e.message).slice(0, 500)]).catch(() => {})
}

// Après toute action sur une vente, on rapproche (sans faire attendre la réponse).
export function apresAction(req, res, next) {
  if (STRIPE_ACTIF && req.method === 'POST' && /^\/api\/(ventes|admin)\//.test(req.path)) {
    res.on('finish', () => { if (res.statusCode < 400) synchroniserStripe().catch(console.error) })
  }
  next()
}

// ─── Routes ──────────────────────────────────────────────────────────────────

const erreur = (res, e, msg) => {
  console.error('[stripe]', e.message)
  res.status(e instanceof StripeErreur ? 502 : 500).json({ error: e instanceof StripeErreur ? `Stripe : ${e.message}` : msg })
}

stripeRouter.get('/api/stripe/etat', (req, res) => res.json({ actif: STRIPE_ACTIF, test: CLE.startsWith('sk_test_') }))

// L'acheteur part payer sa commande sur la page Stripe.
stripeRouter.post('/api/ventes/:id/payer', authMiddleware, async (req, res) => {
  if (!STRIPE_ACTIF) return res.status(400).json({ error: 'Le paiement en ligne n\'est pas activé.' })
  try {
    const { rows: [v] } = await pool.query(
      `SELECT v.*, u.email FROM vente v JOIN user_account u ON u.id = v.acheteur_id
       WHERE v.id = $1 AND v.acheteur_id = $2`, [req.params.id, req.user.id])
    if (!v) return res.status(404).json({ error: 'Commande introuvable.' })
    if (v.paiement !== 'a_payer') return res.status(409).json({ error: 'Cette commande est déjà payée ou annulée.' })
    const base = site(req)
    // Un lot se paie en une fois : tous ses articles encore à payer.
    const ventes = v.lot_id
      ? (await pool.query(`SELECT * FROM vente WHERE lot_id = $1 AND acheteur_id = $2 AND paiement = 'a_payer' AND statut = 'en_attente' ORDER BY id`, [v.lot_id, req.user.id])).rows
      : [v]
    const somme = (k) => ventes.reduce((s, x) => s + Number(x[k] || 0), 0)
    const lignes = ventes.map((x) => ({ nom: x.nom, montant: x.prix }))
    const remise = somme('remise')
    if (remise > 0) {
      // Code promo : il porte sur la livraison et la protection, jamais sur le prix des articles.
      const nets = Math.round((somme('frais_port') + somme('commission') - remise) * 100) / 100
      if (nets > 0) lignes.push({ nom: `Livraison et protection acheteur (code ${v.code_promo} : -${remise.toFixed(2).replace('.', ',')} €)`, montant: nets })
    } else {
      if (somme('frais_port') > 0) lignes.push({ nom: 'Livraison', montant: somme('frais_port') })
      if (somme('commission') > 0) lignes.push({ nom: 'Protection acheteur PokeStars', montant: somme('commission') })
    }
    const s = await stripe('POST', '/checkout/sessions', {
      mode: 'payment',
      customer_email: v.email,
      locale: 'fr',
      line_items: lignes.map((l) => ({ quantity: 1, price_data: { currency: 'eur', unit_amount: centimes(l.montant), product_data: { name: l.nom } } })),
      payment_intent_data: { transfer_group: v.lot_id ? `lot-${v.lot_id}` : `vente-${v.id}`, metadata: { vente_id: v.id, ...(v.lot_id ? { lot_id: v.lot_id } : {}) } },
      metadata: { vente_id: v.id, ...(v.lot_id ? { lot_id: v.lot_id } : {}) },
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${base}/vendeur/achats?paiement=ok&vente=${v.id}`,
      cancel_url: `${base}/vendeur/achats?paiement=annule&vente=${v.id}`,
    })
    await pool.query('UPDATE vente SET stripe_session_id = $2 WHERE id = ANY($1)', [ventes.map((x) => x.id), s.id])
    res.json({ url: s.url })
  } catch (e) { erreur(res, e, 'Impossible d\'ouvrir le paiement.') }
})

// Au retour de Stripe : la page demande si le paiement est passé (pas de webhook en local).
stripeRouter.post('/api/ventes/:id/verifier-paiement', authMiddleware, async (req, res) => {
  if (!STRIPE_ACTIF) return res.json({ paiement: null })
  try {
    const { rows: [v] } = await pool.query('SELECT * FROM vente WHERE id = $1 AND acheteur_id = $2', [req.params.id, req.user.id])
    if (!v) return res.status(404).json({ error: 'Commande introuvable.' })
    if (v.paiement === 'a_payer' && v.stripe_session_id) {
      const s = await stripe('GET', `/checkout/sessions/${v.stripe_session_id}`)
      if (s.payment_status === 'paid') return res.json({ paiement: (await enregistrerSession(s))?.paiement || 'bloque' })
    }
    res.json({ paiement: v.paiement })
  } catch (e) { erreur(res, e, 'Impossible de vérifier le paiement.') }
})

// ─── Boost d'annonces ────────────────────────────────────────────────────────
// Le vendeur paie un boost (voir server/boost.js) : l'argent revient entièrement
// à PokeStars. L'annonce est mise en avant dès que Stripe confirme le paiement.
stripeRouter.post('/api/annonces/:id/booster', authMiddleware, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Annonce introuvable.' })
  try {
    const f = formuleBoost(req.body?.formule)
    if (!f) return res.status(400).json({ error: 'Choisis une durée de boost.' })
    const { rows: [a] } = await pool.query(
      `SELECT a.id, a.nom, a.statut, a.user_id, u.email FROM annonce a JOIN user_account u ON u.id = a.user_id WHERE a.id = $1`, [req.params.id])
    if (!a || a.user_id !== req.user.id) return res.status(404).json({ error: 'Annonce introuvable.' })
    if (a.statut !== 'active') return res.status(409).json({ error: 'Seule une annonce en vente peut être boostée.' })
    if (!STRIPE_ACTIF) return res.status(400).json({ error: 'Le paiement en ligne n\'est pas activé.' })
    const { rows: [b] } = await pool.query(
      `INSERT INTO boost (annonce_id, user_id, formule, jours, montant) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [a.id, req.user.id, f.id, f.jours, f.prix])
    const base = site(req)
    const s = await stripe('POST', '/checkout/sessions', {
      mode: 'payment',
      customer_email: a.email,
      locale: 'fr',
      line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: centimes(f.prix), product_data: { name: `Boost ${f.label} : ${a.nom}`.slice(0, 250) } } }],
      payment_intent_data: { metadata: { boost_id: b.id } },
      metadata: { boost_id: b.id },
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${base}/vendeur/annonces?boost=ok&boost_id=${b.id}`,
      cancel_url: `${base}/vendeur/annonces?boost=annule`,
    })
    await pool.query('UPDATE boost SET stripe_session_id = $2 WHERE id = $1', [b.id, s.id])
    res.json({ url: s.url, boost_id: b.id })
  } catch (e) { erreur(res, e, 'Impossible d\'ouvrir le paiement du boost.') }
})

// Au retour de Stripe : le boost est-il payé ? (pas de webhook en local)
stripeRouter.post('/api/boosts/:id/verifier', authMiddleware, async (req, res) => {
  try {
    const { rows: [b] } = await pool.query('SELECT * FROM boost WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id])
    if (!b) return res.status(404).json({ error: 'Boost introuvable.' })
    if (b.statut === 'a_payer' && b.stripe_session_id && STRIPE_ACTIF) {
      const s = await stripe('GET', `/checkout/sessions/${b.stripe_session_id}`)
      if (s.payment_status === 'paid') {
        const x = (await activerBoost(b.id)) || (await pool.query('SELECT * FROM boost WHERE id = $1', [b.id])).rows[0]
        return res.json({ statut: x.statut, fin: x.fin })
      }
    }
    res.json({ statut: b.statut, fin: b.fin })
  } catch (e) { erreur(res, e, 'Impossible de vérifier le paiement du boost.') }
})

// Profil d'activité du vendeur, pré-rempli comme chez Vinted : un particulier qui
// revend sa collection sur PokeStars n'a ni nom de société ni site à lui.
function profilVendeur(u) {
  const site = (process.env.PUBLIC_URL || '').replace(/\/$/, '')
  return {
    business_url: site.startsWith('https://') ? site : 'https://pokestars.fr',
    doing_business_as: u.pseudo || 'Vendeur PokeStars',
    product_description: 'Particulier qui vend des cartes et produits Pokémon de sa collection personnelle sur la marketplace PokeStars.',
  }
}

// Vendeur : créer (ou reprendre) son compte Stripe Connect et passer l'inscription chez Stripe.
stripeRouter.post('/api/stripe/compte/inscription', authMiddleware, async (req, res) => {
  if (!STRIPE_ACTIF) return res.status(400).json({ error: 'Le paiement en ligne n\'est pas activé.' })
  try {
    const { rows: [u] } = await pool.query('SELECT id, email, pseudo, is_vendeur, stripe_account_id FROM user_account WHERE id = $1', [req.user.id])
    if (!u?.is_vendeur) return res.status(403).json({ error: 'Active d\'abord ton profil vendeur.' })
    let compte = u.stripe_account_id
    if (!compte) {
      // Compte « recipient » : il reçoit des virements de la plateforme et les vire
      // vers sa banque ; tableau de bord Express ; vérifications collectées par Stripe.
      const a = await stripeV2('POST', '/core/accounts', {
        contact_email: u.email,
        display_name: u.pseudo || undefined,
        identity: { country: 'fr', entity_type: 'individual' },
        configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } } },
        dashboard: 'express',
        defaults: { profile: profilVendeur(u), responsibilities: { fees_collector: 'application', losses_collector: 'application' } },
        metadata: { user_id: String(u.id) },
      }, `compte-vendeur-${u.id}`)
      compte = a.id
      await pool.query('UPDATE user_account SET stripe_account_id = $2 WHERE id = $1', [u.id, compte])
      // Le vendeur encaisse quand il veut depuis son portefeuille (bouton « Encaisser »).
      await virementsALaDemande(compte).catch((e) => console.error('[stripe] virements à la demande :', e.message))
    } else {
      // Comptes créés avant le pré-remplissage : on complète leur profil.
      await stripeV2('POST', `/core/accounts/${compte}`, { defaults: { profile: profilVendeur(u) } })
        .catch((e) => console.error('[stripe] profil vendeur :', e.message))
    }
    const base = site(req)
    const lien = await stripe('POST', '/account_links', {
      account: compte, type: 'account_onboarding',
      refresh_url: `${base}/vendeur?stripe=reprendre`,
      return_url: `${base}/vendeur?stripe=retour`,
    })
    res.json({ url: lien.url })
  } catch (e) { erreur(res, e, 'Impossible d\'ouvrir l\'inscription Stripe.') }
})

// État du compte du vendeur, relu chez Stripe (et virements en attente relancés s'il est prêt).
stripeRouter.get('/api/stripe/compte', authMiddleware, async (req, res) => {
  try {
    const { rows: [u] } = await pool.query('SELECT stripe_account_id, stripe_pret FROM user_account WHERE id = $1', [req.user.id])
    const { rows: [att] } = await pool.query(
      `SELECT COALESCE(sum(prix), 0) AS montant, count(*)::int AS nb FROM vente
       WHERE vendeur_id = $1 AND paiement = 'libere' AND stripe_charge IS NOT NULL AND stripe_transfer IS NULL`, [req.user.id])
    if (!STRIPE_ACTIF || !u?.stripe_account_id) {
      return res.json({ actif: STRIPE_ACTIF, configure: false, pret: false, en_attente: att })
    }
    const a = await stripe('GET', `/accounts/${u.stripe_account_id}`)
    const pret = a.details_submitted && a.capabilities?.transfers === 'active'
    if (pret !== u.stripe_pret) {
      await pool.query('UPDATE user_account SET stripe_pret = $2 WHERE id = $1', [req.user.id, pret])
      if (pret) synchroniserStripe().catch(console.error)
    }
    res.json({ actif: true, configure: true, pret, details_soumis: a.details_submitted, en_attente: att })
  } catch (e) { erreur(res, e, 'Impossible de lire ton compte Stripe.') }
})

// Portefeuille du membre : ses gains de vendeur, l'argent bloqué en séquestre,
// ses achats et remboursements, et l'historique des mouvements.
stripeRouter.get('/api/portefeuille', authMiddleware, async (req, res) => {
  try {
    const id = req.user.id
    const { rows: [s] } = await pool.query(`
      SELECT
        COALESCE(sum(prix) FILTER (WHERE vendeur_id = $1 AND paiement = 'libere' AND (stripe_charge IS NULL OR stripe_transfer IS NOT NULL)), 0) AS verse,
        COALESCE(sum(prix) FILTER (WHERE vendeur_id = $1 AND paiement = 'libere' AND stripe_charge IS NOT NULL AND stripe_transfer IS NULL), 0) AS a_virer,
        COALESCE(sum(prix) FILTER (WHERE vendeur_id = $1 AND paiement = 'bloque' AND statut <> 'annulee'), 0) AS sequestre,
        count(*) FILTER (WHERE vendeur_id = $1 AND paiement = 'bloque' AND statut <> 'annulee')::int AS nb_sequestre,
        COALESCE(sum(prix) FILTER (WHERE vendeur_id = $1 AND paiement = 'a_payer' AND statut <> 'annulee'), 0) AS attente_paiement,
        COALESCE(sum(COALESCE(total, prix)) FILTER (WHERE acheteur_id = $1 AND paiement IN ('bloque', 'libere')), 0) AS depense,
        COALESCE(sum(COALESCE(total, prix)) FILTER (WHERE acheteur_id = $1 AND paiement = 'rembourse'), 0) AS rembourse
      FROM vente WHERE vendeur_id = $1 OR acheteur_id = $1`, [id])
    const { rows: mouvements } = await pool.query(`
      SELECT v.id, v.nom, v.image_url, v.categorie, v.prix, COALESCE(v.total, v.prix) AS total, v.statut, v.paiement,
             (v.stripe_transfer IS NOT NULL) AS vire, (v.stripe_charge IS NOT NULL) AS par_stripe,
             COALESCE(v.paiement_at, v.created_at) AS date,
             CASE WHEN v.vendeur_id = $1 THEN 'vente' ELSE 'achat' END AS sens,
             COALESCE(u.pseudo, split_part(u.email, '@', 1)) AS autre
      FROM vente v JOIN user_account u ON u.id = CASE WHEN v.vendeur_id = $1 THEN v.acheteur_id ELSE v.vendeur_id END
      WHERE (v.vendeur_id = $1 OR v.acheteur_id = $1) AND v.paiement IS DISTINCT FROM 'non_paye'
      ORDER BY COALESCE(v.paiement_at, v.created_at) DESC LIMIT 100`, [id])
    const { rows: [u] } = await pool.query('SELECT stripe_account_id, stripe_pret FROM user_account WHERE id = $1', [id])
    let solde = null
    if (STRIPE_ACTIF && u?.stripe_account_id) {
      solde = await soldeVendeur(u.stripe_account_id).catch((e) => ({ erreur: e.message }))
    }
    res.json({ stripe: STRIPE_ACTIF, ...s, solde, mouvements })
  } catch (e) { erreur(res, e, 'Impossible de charger ton portefeuille.') }
})

// Les virements vers la banque du vendeur partent quand il clique sur « Encaisser »,
// et non plus automatiquement chaque jour.
async function virementsALaDemande(compte) {
  await stripe('POST', `/accounts/${compte}`, { settings: { payouts: { schedule: { interval: 'manual' } } } })
}

const euros = (c) => (Number(c) || 0) / 100
const enEuros = (liste) => euros((liste || []).filter((b) => b.currency === 'eur').reduce((t, b) => t + b.amount, 0))

// Solde Stripe du vendeur : encaissable maintenant, en cours d'arrivée, et derniers virements vers sa banque.
async function soldeVendeur(compte) {
  const [b, a, p] = await Promise.all([
    stripe('GET', '/balance', undefined, undefined, compte),
    stripe('GET', `/accounts/${compte}`),
    stripe('GET', '/payouts', { limit: 10 }, undefined, compte),
  ])
  const banque = a.external_accounts?.data?.find((e) => e.default_for_currency) || a.external_accounts?.data?.[0]
  return {
    disponible: enEuros(b.available),
    en_arrivee: enEuros(b.pending),
    peut_encaisser: Boolean(a.payouts_enabled),
    banque: banque ? { nom: banque.bank_name || 'Compte bancaire', fin: banque.last4 } : null,
    virements: (p.data || []).map((v) => ({
      id: v.id, montant: euros(v.amount), statut: v.status,
      date: new Date(v.created * 1000).toISOString(), arrivee: new Date(v.arrival_date * 1000).toISOString(),
    })),
  }
}

// « Encaisser » : vire tout le solde disponible du vendeur vers son compte bancaire.
stripeRouter.post('/api/portefeuille/encaisser', authMiddleware, async (req, res) => {
  try {
    const { rows: [u] } = await pool.query('SELECT stripe_account_id FROM user_account WHERE id = $1', [req.user.id])
    if (!STRIPE_ACTIF || !u?.stripe_account_id) {
      return res.status(400).json({ error: 'Configure d\'abord ton compte de paiement avec Stripe.' })
    }
    const compte = u.stripe_account_id
    const s = await soldeVendeur(compte)
    if (!s.peut_encaisser || !s.banque) return res.status(409).json({ error: 'Termine ton inscription Stripe (IBAN) pour encaisser.' })
    if (s.disponible <= 0) {
      return res.status(409).json({ error: s.en_arrivee > 0
        ? `Rien à encaisser pour l'instant : ${s.en_arrivee.toFixed(2).replace('.', ',')} € sont encore en cours d'arrivée chez Stripe.`
        : 'Rien à encaisser pour l\'instant.' })
    }
    // Comptes créés avant le bouton : ils étaient en virements automatiques.
    await virementsALaDemande(compte)
    const montant = centimes(s.disponible)
    // Clé d'idempotence par minute : un double clic ne crée pas deux virements.
    const v = await stripe('POST', '/payouts', {
      amount: montant, currency: 'eur', statement_descriptor: 'POKESTARS', metadata: { user_id: String(req.user.id) },
    }, `encaisser-${req.user.id}-${montant}-${Math.floor(Date.now() / 60000)}`, compte)
    res.json({ montant: euros(v.amount), arrivee: new Date(v.arrival_date * 1000).toISOString(), banque: s.banque })
  } catch (e) { erreur(res, e, 'Impossible d\'encaisser pour l\'instant.') }
})

// Tableau de bord Stripe Express du vendeur (solde, virements vers sa banque).
stripeRouter.post('/api/stripe/compte/tableau', authMiddleware, async (req, res) => {
  try {
    const { rows: [u] } = await pool.query('SELECT stripe_account_id FROM user_account WHERE id = $1', [req.user.id])
    if (!STRIPE_ACTIF || !u?.stripe_account_id) return res.status(400).json({ error: 'Aucun compte Stripe.' })
    const l = await stripe('POST', `/accounts/${u.stripe_account_id}/login_links`)
    res.json({ url: l.url })
  } catch (e) { erreur(res, e, 'Impossible d\'ouvrir ton tableau Stripe.') }
})

// Annulation d'une commande : que faire du paiement ? Ne touche pas à la base
// (la vente est verrouillée par la transaction de l'appelant, qui écrit le résultat).
// Pas encore payée : la page de paiement est fermée. Payée juste avant : à rembourser.
export async function solderSessionAvantAnnulation(v) {
  if (v.paiement !== 'a_payer') return { paiement: 'rembourse' }
  if (!STRIPE_ACTIF || !v.stripe_session_id) return { paiement: 'non_paye' }
  const s = await stripe('GET', `/checkout/sessions/${v.stripe_session_id}`)
  if (s.payment_status === 'paid') {
    const pi = await stripe('GET', `/payment_intents/${s.payment_intent}`)
    return { paiement: 'rembourse', pi: pi.id, charge: pi.latest_charge }
  }
  if (s.status === 'open') await stripe('POST', `/checkout/sessions/${s.id}/expire`).catch(() => {})
  return { paiement: 'non_paye' }
}

// ─── Webhook : Stripe prévient le site tout de suite ─────────────────────────
// Sans webhook, le site interroge Stripe toutes les minutes (synchroniserStripe)
// et au retour de la page de paiement : ça marche, mais un acheteur qui ferme
// l'onglet pendant le paiement attend jusqu'au passage suivant. Le webhook
// accélère, le rapprochement reste le filet de sécurité.
//
// Dans le tableau de bord Stripe (Développeurs → Webhooks), ajouter l'adresse
//   https://pokestars.fr/api/stripe/webhook
// avec « Écouter les événements des comptes connectés » coché, et les événements :
//   checkout.session.completed, checkout.session.async_payment_succeeded,
//   account.updated, charge.dispute.created
// puis copier sa clé de signature (whsec_…) dans .env : STRIPE_WEBHOOK_SECRET.
// Monté avant express.json() : la signature se vérifie sur le corps brut.

const SECRET_WEBHOOK = process.env.STRIPE_WEBHOOK_SECRET || ''
const TOLERANCE_S = 300

export function signatureStripeValide(brut, entete, secret = SECRET_WEBHOOK, maintenant = Date.now()) {
  if (!secret || !entete) return false
  const champs = String(entete).split(',').map((x) => x.split('='))
  const t = champs.find(([k]) => k === 't')?.[1]
  const signatures = champs.filter(([k]) => k === 'v1').map(([, v]) => v)
  if (!t || !signatures.length || Math.abs(maintenant / 1000 - Number(t)) > TOLERANCE_S) return false
  const attendue = crypto.createHmac('sha256', secret).update(`${t}.${brut}`).digest('hex')
  return signatures.some((s) => s.length === attendue.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(attendue)))
}

export async function webhookStripe(req, res) {
  const brut = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''
  if (!STRIPE_ACTIF || !SECRET_WEBHOOK) return res.status(503).json({ error: 'Webhook Stripe non configuré.' })
  if (!signatureStripeValide(brut, req.get('stripe-signature'))) return res.status(400).json({ error: 'Signature invalide.' })
  let ev
  try { ev = JSON.parse(brut) } catch { return res.status(400).json({ error: 'Corps illisible.' }) }
  try {
    const o = ev.data?.object || {}
    if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
      // Seules les commandes qui ont enregistré cette session comptent (une, ou tout un lot).
      if (o.id && o.payment_status === 'paid') await enregistrerSession(o)
      // Boost d'annonce payé : seule la session enregistrée pour ce boost l'active.
      const boostId = Number(o.metadata?.boost_id)
      if (boostId && o.payment_status === 'paid') {
        const { rows: [b] } = await pool.query('SELECT stripe_session_id FROM boost WHERE id = $1', [boostId])
        if (b && b.stripe_session_id === o.id) await activerBoost(boostId)
      }
    } else if (ev.type === 'account.updated') {
      const pret = Boolean(o.details_submitted && o.capabilities?.transfers === 'active')
      const { rowCount } = await pool.query(
        'UPDATE user_account SET stripe_pret = $2 WHERE stripe_account_id = $1 AND stripe_pret <> $2', [o.id, pret])
      if (rowCount && pret) synchroniserStripe().catch(console.error)
    } else if (ev.type === 'charge.dispute.created') {
      // Contestation bancaire de l'acheteur : visible par l'admin sur la vente.
      const { rows: [v] } = await pool.query('SELECT id FROM vente WHERE stripe_charge = $1', [o.charge])
      if (v) await noterErreur(v.id, new Error(`Contestation bancaire ouverte par l'acheteur (${o.reason || 'motif non précisé'}), ${(o.amount || 0) / 100} €. À traiter dans le tableau de bord Stripe.`))
    }
    res.json({ recu: true })
  } catch (e) {
    // 500 : Stripe renverra l'événement plus tard.
    console.error('[stripe] webhook :', e.message)
    res.status(500).json({ error: 'Erreur de traitement.' })
  }
}
