// Recherche, filtres et lots de la marketplace, de bout en bout contre la base locale.
// Lancer : npm test (la base locale doit tourner : npm run base-locale)
//
// Les tests créent leurs propres comptes (adresses en @example.invalid, aucun
// e-mail ne part) et leurs propres annonces, toutes marquées « Zzqx » pour ne
// jamais croiser les vraies. Tout est supprimé à la fin, même en cas d'échec.
import 'dotenv/config'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { pool } from '../server/db.js'
import { signToken } from '../server/auth.js'
import { marketRouter, ensureMarketTables, produitKey } from '../server/marketplace.js'
import { stripeRouter, STRIPE_ACTIF } from '../server/stripe.js'

const PREFIXE = 'zz-test-mk-'
const TAG = 'zzqx'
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
  await pool.query(`DELETE FROM message WHERE conversation_id IN (SELECT id FROM conversation WHERE vendeur_id = ANY($1) OR acheteur_id = ANY($1))`, [u])
  await pool.query(`DELETE FROM conversation WHERE vendeur_id = ANY($1) OR acheteur_id = ANY($1)`, [u])
  await pool.query(`DELETE FROM vente WHERE vendeur_id = ANY($1) OR acheteur_id = ANY($1)`, [u])
  await pool.query(`DELETE FROM lot WHERE vendeur_id = ANY($1) OR acheteur_id = ANY($1)`, [u])
  await pool.query(`DELETE FROM user_account WHERE id = ANY($1)`, [u])
}

async function membre(nom, vendeur) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO user_account (email, pseudo, is_vendeur, vendeur_depuis, notif_email)
     VALUES ($1, $2, $3, CASE WHEN $3 THEN now() END, false) RETURNING id`,
    [`${PREFIXE}${nom}@example.invalid`, `Test ${nom}`, vendeur])
  ids[nom] = u.id
  jetons[nom] = signToken({ id: u.id, email: `${PREFIXE}${nom}@example.invalid` })
}

async function annonce(cle, vendeur, a) {
  const champs = { categorie: 'Carte', etat: 'Near Mint', set_extension: null, langue: 'Français', livraisons: ['lettre_suivie', 'point_relais', 'colissimo'], ...a }
  const { rows: [x] } = await pool.query(
    `INSERT INTO annonce (user_id, nom, categorie, etat, set_extension, prix, langue, livraisons, produit_key, statut)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'active') RETURNING id`,
    [ids[vendeur], champs.nom, champs.categorie, champs.etat, champs.set_extension, champs.prix, champs.langue, champs.livraisons, produitKey(champs)])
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
const chercher = async (requete, qui = null) => (await appel(qui, 'GET', `/api/annonces?${requete}`)).data
const noms = (r) => r.annonces.map((a) => a.nom.replace(/ Zzqx$/, ''))
const statutAnnonces = async (cles) =>
  (await pool.query('SELECT id, statut FROM annonce WHERE id = ANY($1) ORDER BY id', [cles.map((c) => annonces[c])])).rows.map((r) => r.statut)

const ADRESSE = { nom: 'Test Lot', ligne1: '1 rue des Tests', code_postal: '75001', ville: 'Paris', telephone: '0612345678' }

before(async () => {
  if (!baseDisponible) return
  await ensureMarketTables()
  await nettoyer()
  await membre('vendeur', true)
  await membre('vendeur2', true)
  await membre('acheteur', false)
  await annonce('dracaufeu', 'vendeur', { nom: 'Dracaufeu Zzqx', set_extension: 'Évolutions Prismatiques', prix: 10 })
  await annonce('pikachu', 'vendeur', { nom: 'Pikachu Zzqx', etat: 'Excellent', set_extension: '151', prix: 20, langue: 'Anglais' })
  await annonce('etb', 'vendeur', { nom: 'ETB Zzqx', categorie: 'ETB', etat: 'Neuf scellé', set_extension: '151', prix: 60, livraisons: ['colissimo', 'main_propre'] })
  await annonce('mew', 'vendeur2', { nom: 'Mew Zzqx', prix: 5 })
  // Une vente conclue à 15 € fixe le cours du Dracaufeu : son annonce à 10 € est « sous la cote ».
  await pool.query(
    `INSERT INTO vente (annonce_id, vendeur_id, acheteur_id, produit_key, nom, prix, statut, conclue_at, langue)
     SELECT NULL, $1, $2, produit_key, nom, 15, 'conclue', now(), 'Français' FROM annonce WHERE id = $3`,
    [ids.vendeur2, ids.acheteur, annonces.dracaufeu])
  const app = express()
  app.use(express.json())
  app.use(marketRouter)
  app.use(stripeRouter)
  await new Promise((ok) => { serveur = app.listen(0, ok) })
  base = `http://localhost:${serveur.address().port}`
})

after(async () => {
  if (!baseDisponible) return
  await nettoyer()
  serveur?.close()
  await pool.end()
})

// ─── Recherche ───────────────────────────────────────────────────────────────

test('recherche : trouve les annonces par un mot, sans tenir compte des majuscules', opts, async () => {
  assert.equal((await chercher(`q=${TAG}`)).total, 4)
  assert.deepEqual(noms(await chercher('q=ZZQX dracaufeu')), ['Dracaufeu'])
})

test('recherche : ignore les accents (« evolutions » trouve « Évolutions »)', opts, async () => {
  assert.deepEqual(noms(await chercher(`q=evolutions ${TAG}`)), ['Dracaufeu'])
  assert.deepEqual(noms(await chercher(`q=${encodeURIComponent('ÉVOLUTIONS')} ${TAG}`)), ['Dracaufeu'])
})

test('recherche : comprend le nom anglais d\'un Pokémon (« charizard » trouve Dracaufeu)', opts, async (t) => {
  const { rows } = await pool.query(`SELECT 1 FROM pokemon WHERE name = 'charizard' AND name_fr IS NOT NULL`)
  if (!rows.length) return t.skip('table pokemon sans Dracaufeu')
  assert.deepEqual(noms(await chercher(`q=charizard ${TAG}`)), ['Dracaufeu'])
})

test('recherche : chaque mot tapé doit correspondre', opts, async () => {
  assert.equal((await chercher(`q=pikachu dracaufeu ${TAG}`)).total, 0)
})

test('recherche : les caractères spéciaux sont ignorés et ne cassent rien', opts, async () => {
  // « % » et « _ » ne doivent pas servir de jokers, ni une apostrophe casser la requête.
  const r = await appel(null, 'GET', `/api/annonces?q=${encodeURIComponent(`%_\\'"; ${TAG}`)}`)
  assert.equal(r.status, 200)
  assert.equal(r.data.total, 4)
  assert.equal((await chercher('q=%25%25%25')).total, (await chercher('')).total, 'que des symboles : comme une recherche vide')
})

// ─── Filtres ─────────────────────────────────────────────────────────────────

test('filtre catégorie', opts, async () => {
  assert.deepEqual(noms(await chercher(`q=${TAG}&cat=ETB`)), ['ETB'])
})

test('filtre état (plusieurs à la fois)', opts, async () => {
  const r = await chercher(`q=${TAG}&etat=${encodeURIComponent('Near Mint,Excellent')}&tri=prix_asc`)
  assert.deepEqual(noms(r), ['Mew', 'Dracaufeu', 'Pikachu'])
})

test('filtre langue', opts, async () => {
  assert.deepEqual(noms(await chercher(`q=${TAG}&langue=Anglais`)), ['Pikachu'])
})

test('filtre extension', opts, async () => {
  assert.deepEqual(noms(await chercher(`q=${TAG}&ext=151&tri=prix_asc`)), ['Pikachu', 'ETB'])
})

test('filtre prix minimum et maximum', opts, async () => {
  assert.deepEqual(noms(await chercher(`q=${TAG}&prix_min=6&prix_max=30&tri=prix_asc`)), ['Dracaufeu', 'Pikachu'])
})

test('filtre mode de livraison', opts, async () => {
  assert.deepEqual(noms(await chercher(`q=${TAG}&livraison=main_propre`)), ['ETB'])
})

test('filtre « sous la cote »', opts, async () => {
  assert.deepEqual(noms(await chercher(`q=${TAG}&sous_cote=1`)), ['Dracaufeu'])
})

test('filtre vendeur', opts, async () => {
  assert.deepEqual(noms(await chercher(`q=${TAG}&vendeur=${ids.vendeur2}`)), ['Mew'])
})

test('filtre « mes likes » : réservé aux membres connectés', opts, async () => {
  assert.equal((await appel(null, 'GET', `/api/annonces?q=${TAG}&favoris=1`)).status, 401)
  await pool.query('INSERT INTO favori (user_id, annonce_id) VALUES ($1, $2)', [ids.acheteur, annonces.pikachu])
  assert.deepEqual(noms(await chercher(`q=${TAG}&favoris=1`, 'acheteur')), ['Pikachu'])
})

test('tris : prix croissant et décroissant', opts, async () => {
  assert.deepEqual(noms(await chercher(`q=${TAG}&tri=prix_asc`)), ['Mew', 'Dracaufeu', 'Pikachu', 'ETB'])
  assert.deepEqual(noms(await chercher(`q=${TAG}&tri=prix_desc`)), ['ETB', 'Pikachu', 'Dracaufeu', 'Mew'])
})

test('pagination : pages de taille choisie, total et nombre de pages', opts, async () => {
  const p1 = await chercher(`q=${TAG}&tri=prix_asc&par_page=3`)
  const p2 = await chercher(`q=${TAG}&tri=prix_asc&par_page=3&page=2`)
  assert.equal(p1.total, 4)
  assert.equal(p1.pages, 2)
  assert.deepEqual(noms(p1), ['Mew', 'Dracaufeu', 'Pikachu'])
  assert.deepEqual(noms(p2), ['ETB'])
})

test('facettes : les choix proposés dans les filtres', opts, async () => {
  const { facettes } = await chercher(`q=${TAG}`)
  assert.ok(facettes.categories.some((c) => c.valeur === 'ETB'))
  assert.ok(facettes.langues.some((c) => c.valeur === 'Anglais'))
  assert.ok(facettes.extensions.some((c) => c.valeur === 'Évolutions Prismatiques'))
  assert.ok(facettes.livraisons.some((l) => l.id === 'main_propre'))
  assert.ok(facettes.prix_max >= 60)
})

// ─── Lots ────────────────────────────────────────────────────────────────────

test('réductions de lot : le vendeur les règle, dans les limites', opts, async () => {
  const ok = await appel('vendeur', 'PATCH', '/api/vendeur/reductions-lot', { reductions: { 2: 5, 3: 10 } })
  assert.equal(ok.status, 200)
  assert.deepEqual(ok.data.reductions_lot, { 2: 5, 3: 10 })
  assert.equal((await appel('vendeur', 'PATCH', '/api/vendeur/reductions-lot', { reductions: { 2: 80 } })).status, 400)
  assert.equal((await appel('acheteur', 'PATCH', '/api/vendeur/reductions-lot', { reductions: { 2: 5 } })).status, 403)
  const page = await appel(null, 'GET', `/api/annonces/${annonces.dracaufeu}`)
  assert.deepEqual(page.data.vendeur.reductions_lot, { 2: 5, 3: 10 })
})

test('lot : les commandes impossibles sont refusées', opts, async () => {
  const lot = (qui, cles, extra = {}) => appel(qui, 'POST', '/api/lots',
    { annonces: cles.map((c) => annonces[c]), livraison: 'lettre_suivie', adresse: ADRESSE, engagement_video: true, ...extra })
  assert.equal((await lot('acheteur', ['dracaufeu'])).status, 400, 'un seul article')
  assert.equal((await lot('acheteur', ['dracaufeu', 'mew'])).status, 400, 'deux vendeurs')
  assert.equal((await lot('vendeur', ['dracaufeu', 'pikachu'])).status, 400, 'ses propres annonces')
  assert.equal((await lot('acheteur', ['dracaufeu', 'pikachu'], { engagement_video: false })).status, 400, 'sans engagement vidéo')
  assert.equal((await lot('acheteur', ['dracaufeu', 'etb'])).status, 400, 'livraison non proposée pour tous')
  assert.equal((await lot('acheteur', ['dracaufeu', 'pikachu'], { adresse: { ...ADRESSE, code_postal: '123' } })).status, 400, 'adresse invalide')
  assert.equal((await lot(null, ['dracaufeu', 'pikachu'])).status, 401, 'sans être connecté')
  assert.deepEqual(await statutAnnonces(['dracaufeu', 'pikachu']), ['active', 'active'], 'rien n\'a été réservé')
})

test('lot : un seul port, la réduction du vendeur, et un total juste', opts, async () => {
  const r = await appel('acheteur', 'POST', '/api/lots',
    { annonces: [annonces.dracaufeu, annonces.pikachu], livraison: 'lettre_suivie', adresse: ADRESSE, engagement_video: true })
  assert.equal(r.status, 201, r.data.error)
  const { lot, ventes } = r.data
  assert.equal(lot.nb, 2)
  assert.equal(lot.reduction_pct, 5)
  assert.equal(Number(lot.sous_total), 30)
  assert.equal(Number(lot.reduction), 1.5)
  assert.equal(Number(lot.frais_port), 2.99, 'le port est compté une seule fois')
  assert.deepEqual(ventes.map((v) => Number(v.prix)).sort((a, b) => a - b), [9.5, 19])
  assert.deepEqual(ventes.map((v) => Number(v.prix_annonce)).sort((a, b) => a - b), [10, 20])
  const somme = Math.round(ventes.reduce((s, v) => s + Number(v.total), 0) * 100) / 100
  assert.equal(somme, Number(lot.total), 'les commandes du lot font exactement le total')
  assert.ok(ventes.every((v) => v.lot_id === lot.id))
  assert.equal(r.data.paiement, STRIPE_ACTIF ? 'a_payer' : 'bloque')
  assert.deepEqual(await statutAnnonces(['dracaufeu', 'pikachu']), ['reservee', 'reservee'])
  // Les articles réservés disparaissent de la recherche.
  assert.deepEqual(noms(await chercher(`q=${TAG}&vendeur=${ids.vendeur}`)), ['ETB'])
})

test('lot : un article déjà réservé ne peut pas entrer dans un autre lot', opts, async () => {
  const r = await appel('acheteur', 'POST', '/api/lots',
    { annonces: [annonces.dracaufeu, annonces.etb], livraison: 'colissimo', adresse: ADRESSE, engagement_video: true })
  assert.equal(r.status, 409)
  assert.deepEqual(await statutAnnonces(['etb']), ['active'])
})

test('lot : un seul paiement Stripe pour tous les articles', { ...opts, skip: opts.skip || (!STRIPE_ACTIF && 'Stripe non configuré') }, async () => {
  const { rows: [v] } = await pool.query('SELECT id, lot_id FROM vente WHERE acheteur_id = $1 AND lot_id IS NOT NULL ORDER BY id LIMIT 1', [ids.acheteur])
  const r = await appel('acheteur', 'POST', `/api/ventes/${v.id}/payer`)
  assert.equal(r.status, 200, r.data.error)
  assert.match(r.data.url, /^https:\/\/checkout\.stripe\.com\//)
  const { rows } = await pool.query('SELECT DISTINCT stripe_session_id FROM vente WHERE lot_id = $1', [v.lot_id])
  assert.equal(rows.length, 1, 'tous les articles du lot partagent la même page de paiement')
  assert.ok(rows[0].stripe_session_id)
})

test('lot : annuler avant paiement annule tout le lot et remet les articles en vente', opts, async () => {
  const { rows: ventes } = await pool.query('SELECT id, paiement FROM vente WHERE acheteur_id = $1 AND lot_id IS NOT NULL ORDER BY id', [ids.acheteur])
  const r = await appel('acheteur', 'POST', `/api/ventes/${ventes[0].id}/annuler`)
  assert.equal(r.status, 200, r.data.error)
  const { rows: apres } = await pool.query('SELECT statut FROM vente WHERE id = ANY($1)', [ventes.map((v) => v.id)])
  if (ventes[0].paiement === 'a_payer') {
    // Un seul paiement pour le lot : tant qu'il n'est pas fait, tout part ensemble.
    assert.deepEqual(apres.map((v) => v.statut), ['annulee', 'annulee'])
    assert.deepEqual(await statutAnnonces(['dracaufeu', 'pikachu']), ['active', 'active'])
  } else {
    // Sans Stripe (paiement simulé, déjà « payé ») : seul l'article annulé repart en vente.
    assert.deepEqual(apres.map((v) => v.statut).sort(), ['annulee', 'en_attente'])
  }
})
