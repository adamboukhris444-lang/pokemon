// Boost payant des annonces, de bout en bout contre la base locale.
// Lancer : npm test (la base locale doit tourner : npm run base-locale)
//
// Comptes de test en @example.invalid et annonces marquées « Zzbo », supprimés
// à la fin, même en cas d'échec. Le paiement Stripe (mode test) n'est essayé
// que si une clé de test est configurée : la session ouverte est aussitôt expirée.
import 'dotenv/config'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { pool } from '../server/db.js'
import { signToken } from '../server/auth.js'
import { marketRouter, ensureMarketTables, produitKey } from '../server/marketplace.js'
import { stripeRouter, STRIPE_ACTIF } from '../server/stripe.js'
import { activerBoost, BOOSTS, formuleBoost } from '../server/boost.js'

const PREFIXE = 'zz-test-bo-'
let base, serveur
const ids = {}
const jetons = {}
const annonces = {}

const baseDisponible = await pool.query('SELECT 1').then(() => true, () => false)
const opts = { skip: baseDisponible ? false : 'base locale arrêtée (npm run base-locale)' }

async function nettoyer() {
  const { rows } = await pool.query(`SELECT id FROM user_account WHERE email LIKE $1`, [`${PREFIXE}%@example.invalid`])
  const u = rows.map((r) => r.id)
  if (!u.length) return
  await pool.query(`DELETE FROM boost WHERE user_id = ANY($1)`, [u])
  await pool.query(`DELETE FROM annonce WHERE user_id = ANY($1)`, [u])
  await pool.query(`DELETE FROM user_account WHERE id = ANY($1)`, [u])
}

async function membre(nom) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO user_account (email, pseudo, is_vendeur, vendeur_depuis, notif_email)
     VALUES ($1, $2, true, now(), false) RETURNING id`,
    [`${PREFIXE}${nom}@example.invalid`, `Test ${nom}`])
  ids[nom] = u.id
  jetons[nom] = signToken({ id: u.id, email: `${PREFIXE}${nom}@example.invalid` })
}

async function annonce(cle, vendeur, nom, { statut = 'active', ilYa = 0 } = {}) {
  const a = { nom, categorie: 'Carte', set_extension: null, langue: 'Français' }
  const { rows: [x] } = await pool.query(
    `INSERT INTO annonce (user_id, nom, categorie, etat, prix, langue, livraisons, produit_key, statut, created_at)
     VALUES ($1, $2, 'Carte', 'Near Mint', 10, 'Français', $3, $4, $5, now() - make_interval(hours => $6)) RETURNING id`,
    [ids[vendeur], nom, ['lettre_suivie'], produitKey(a), statut, ilYa])
  annonces[cle] = x.id
}

async function appel(qui, method, chemin, body) {
  const r = await fetch(base + chemin, {
    method,
    headers: { 'Content-Type': 'application/json', ...(qui ? { Authorization: `Bearer ${jetons[qui]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: r.status, data: await r.json().catch(() => ({})) }
}

// Crée un boost « à payer » directement en base, comme le ferait la route de paiement.
async function boostAPayer(cle, formule = '7j') {
  const f = formuleBoost(formule)
  const { rows: [b] } = await pool.query(
    `INSERT INTO boost (annonce_id, user_id, formule, jours, montant) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [annonces[cle], ids.vendeur, f.id, f.jours, f.prix])
  return b.id
}
const finBoost = async (cle) => (await pool.query('SELECT boost_jusqu_a FROM annonce WHERE id = $1', [annonces[cle]])).rows[0].boost_jusqu_a
const JOUR = 24 * 3600 * 1000

before(async () => {
  if (!baseDisponible) return
  await ensureMarketTables()
  await nettoyer()
  await membre('vendeur')
  await membre('autre')
  await annonce('ancienne', 'vendeur', 'Ancienne Zzbo', { ilYa: 48 })
  await annonce('recente', 'vendeur', 'Récente Zzbo', { ilYa: 1 })
  await annonce('retiree', 'vendeur', 'Retirée Zzbo', { statut: 'retiree' })
  const app = express()
  app.use(express.json())
  app.use(marketRouter)
  app.use(stripeRouter)
  await new Promise((ok) => { serveur = app.listen(0, ok) })
  base = `http://127.0.0.1:${serveur.address().port}`
})

after(async () => {
  if (!baseDisponible) return
  await nettoyer()
  serveur?.close()
  await pool.end()
})

test('les formules de boost sont proposées avec leur prix', opts, async () => {
  const { data } = await appel(null, 'GET', '/api/frais')
  assert.deepEqual(data.boosts.map((b) => b.id), BOOSTS.map((b) => b.id))
  assert.ok(data.boosts.every((b) => b.prix > 0 && b.jours > 0))
})

test('booster : refus pour une formule inconnue, l\'annonce d\'un autre ou une annonce retirée', opts, async () => {
  assert.equal((await appel('vendeur', 'POST', `/api/annonces/${annonces.recente}/booster`, { formule: '99j' })).status, 400)
  assert.equal((await appel('autre', 'POST', `/api/annonces/${annonces.recente}/booster`, { formule: '7j' })).status, 404)
  assert.equal((await appel('vendeur', 'POST', `/api/annonces/${annonces.retiree}/booster`, { formule: '7j' })).status, 409)
  assert.equal((await appel(null, 'POST', `/api/annonces/${annonces.recente}/booster`, { formule: '7j' })).status, 401)
})

test('un boost payé met l\'annonce en avant pour la durée achetée, une seule fois', opts, async () => {
  const id = await boostAPayer('ancienne', '7j')
  const b = await activerBoost(id)
  assert.equal(b.statut, 'paye')
  const fin = await finBoost('ancienne')
  assert.ok(Math.abs(fin - Date.now() - 7 * JOUR) < 60_000, 'fin dans 7 jours')
  assert.equal(await activerBoost(id), null, 'un second passage ne rajoute rien')
  assert.equal(+(await finBoost('ancienne')), +fin)
})

test('un nouveau boost s\'ajoute à la suite de celui en cours', opts, async () => {
  const avant = await finBoost('ancienne')
  await activerBoost(await boostAPayer('ancienne', '3j'))
  assert.ok(Math.abs((await finBoost('ancienne')) - avant - 3 * JOUR) < 1000)
})

test('l\'annonce boostée passe en tête avec la mention sponsorisée, puis redescend à la fin du boost', opts, async () => {
  let { data } = await appel(null, 'GET', '/api/annonces?q=zzbo')
  assert.deepEqual(data.annonces.map((a) => a.nom), ['Ancienne Zzbo', 'Récente Zzbo'])
  assert.deepEqual(data.annonces.map((a) => a.sponsorise), [true, false])
  // Les autres tris (prix…) ne sont pas faussés par le boost.
  await pool.query(`UPDATE annonce SET boost_jusqu_a = now() - interval '1 minute' WHERE id = $1`, [annonces.ancienne])
  ;({ data } = await appel(null, 'GET', '/api/annonces?q=zzbo'))
  assert.deepEqual(data.annonces.map((a) => a.nom), ['Récente Zzbo', 'Ancienne Zzbo'])
  assert.ok(data.annonces.every((a) => !a.sponsorise))
})

test('booster ouvre un paiement Stripe pour le vendeur', { skip: !baseDisponible ? opts.skip : !STRIPE_ACTIF && 'Stripe non configuré' }, async () => {
  const r = await appel('vendeur', 'POST', `/api/annonces/${annonces.recente}/booster`, { formule: '7j' })
  assert.equal(r.status, 200, JSON.stringify(r.data))
  assert.match(r.data.url, /^https:\/\/checkout\.stripe\.com\//)
  const { rows: [b] } = await pool.query('SELECT * FROM boost WHERE id = $1', [r.data.boost_id])
  assert.equal(b.statut, 'a_payer')
  assert.equal(Number(b.montant), formuleBoost('7j').prix)
  assert.ok(b.stripe_session_id)
  // Tant que rien n'est payé, la vérification ne met rien en avant.
  const v = await appel('vendeur', 'POST', `/api/boosts/${b.id}/verifier`)
  assert.equal(v.data.statut, 'a_payer')
  assert.equal(await finBoost('recente'), null)
  const cle = process.env.STRIPE_SECRET_KEY
  await fetch(`https://api.stripe.com/v1/checkout/sessions/${b.stripe_session_id}/expire`, { method: 'POST', headers: { Authorization: `Bearer ${cle}` } })
})
