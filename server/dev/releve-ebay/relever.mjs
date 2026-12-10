// Enregistre les ventes eBay relevées pour une catégorie de produits, comme le
// bouton « Relever les prix eBay » (/api/catalogue/releve-ebay-lot) :
//   - liste des produits = base (referentiel) + produits ajoutés par la page Catalogue ;
//   - chaque vente est rattachée au bon produit, avec les filtres FR du site ;
//   - seules les ventes pas encore enregistrées pour ce produit sont ajoutées.
// Le prix affiché reste la médiane des 3 ventes les plus récentes : une vente
// nouvelle fait sortir la plus ancienne des trois.
// Usage (depuis C:\pokestars) :
//   node server/dev/releve-ebay/relever.mjs donnees/ventes.json [--ecrire] [--categorie UPC] [--sets ^sv]
// --categorie : ETB par défaut. --sets : n'enregistre que les produits dont
// l'extension (tcg_set_id) correspond (ex. ^sv pour Écarlate et Violet) ; les
// ventes sont tout de même réparties entre tous les produits de la catégorie.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import 'dotenv/config'
import { pool } from '../../db.js'
import { attribuerVentes, venteProduitRetenue, prixPlausible } from '../../catalogue-prix.js'
import { lirePrixEuro } from '../../cartes.js'
import * as ebay from '../../sources/ebay.js'

const ici = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const option = (nom) => (args.includes(nom) ? args[args.indexOf(nom) + 1] : null)
const fichier = args[0]
const ecrire = args.includes('--ecrire')
const categorie = option('--categorie') || 'ETB'
const sets = option('--sets') ? new RegExp(option('--sets')) : null
const brutes = JSON.parse(fs.readFileSync(path.resolve(ici, fichier), 'utf8'))

// Tous les produits de la catégorie affichés par le catalogue.
const page = fs.readFileSync(path.join(ici, '../../../src/CataloguePage.jsx'), 'utf8')
const ajoutes = [...page.matchAll(/nom:\s*'((?:[^'\\]|\\.)*)'\s*,\s*categorie:\s*'([^']+)'/g)].filter((m) => m[2] === categorie).map((m) => m[1].replace(/\\'/g, "'"))
const { rows: base } = await pool.query(`SELECT nom, tcg_set_id FROM referentiel WHERE categorie = $1`, [categorie])
const noms = [...new Set([...base.map((r) => r.nom), ...ajoutes])]
const cibles = new Set(sets ? base.filter((r) => sets.test(r.tcg_set_id || '')).map((r) => r.nom) : noms)

const cle = (v) => `${v.titre}|${Number(v.prix)}|${v.date}`
const lues = brutes.map((v) => ({ titre: String(v.titre || '').slice(0, 200), prix: lirePrixEuro(v.prix), date: v.date ? String(v.date).slice(0, 40) : null }))
  .filter((v) => v.prix)
const parNom = attribuerVentes(lues, noms)

// Produits communs à Foudre Noire et Flamme Blanche (coffret Victini, mini tins
// Unys) : une vente rattachée à l'un vaut pour l'autre, si le filtre du site
// l'accepte aussi pour lui (titre qui cite les deux sets).
for (const n of noms) {
  if (!/ — Foudre Noire$/.test(n)) continue
  const jumeau = n.replace(/Foudre Noire$/, 'Flamme Blanche')
  if (!noms.includes(jumeau)) continue
  const union = [...(parNom.get(n) || []), ...(parNom.get(jumeau) || [])]
  for (const p of [n, jumeau]) {
    const vs = union.filter((v) => venteProduitRetenue(v.titre, p))
    if (vs.length) parNom.set(p, vs)
  }
}

const { rows: dejaRows } = await pool.query(`SELECT nom, ventes FROM produit_releve WHERE nom = ANY($1)`, [noms])
const deja = new Map()
for (const r of dejaRows) for (const v of r.ventes || []) (deja.get(r.nom) || deja.set(r.nom, new Set()).get(r.nom)).add(cle(v))

const changes = []
for (const [nom, ventes] of parNom) {
  if (!cibles.has(nom)) continue
  const vues = new Set()
  const nouvelles = ventes.filter((v) => { const k = cle(v); if (deja.get(nom)?.has(k) || vues.has(k)) return false; vues.add(k); return true })
  if (!nouvelles.length) continue
  changes.push({ nom, nouvelles })
  if (!ecrire) continue
  const { prix, retenus } = ebay.medianeRobuste(nouvelles.map((v) => v.prix))
  await pool.query(
    `INSERT INTO produit_releve (nom, user_id, mediane, nb, min, max, ventes) VALUES ($1,NULL,$2,$3,$4,$5,$6)`,
    [nom, prix.toFixed(2), retenus.length, retenus[0], retenus.at(-1), JSON.stringify(nouvelles)])
}

// Prix retenu après coup : 3 dernières ventes, tous relevés confondus.
const { rows } = await pool.query(`SELECT nom, ventes, created_at FROM produit_releve WHERE nom = ANY($1) ORDER BY created_at DESC, id DESC`, [noms])
const rel = {}
for (const r of rows) (rel[r.nom] ||= []).push({ ...r, ventes: (r.ventes || []).filter((v) => venteProduitRetenue(v.titre, r.nom) && prixPlausible(r.nom, v.prix)) })
const avec3 = [...cibles].filter((n) => (rel[n] && ebay.dernieresVentes(rel[n])?.nb) >= 3).length

console.log(`${ecrire ? 'Enregistré' : 'Simulation'} : ${lues.length} ventes lues, ${changes.reduce((s, c) => s + c.nouvelles.length, 0)} nouvelles, ${changes.length} produits concernés.`)
for (const c of changes) {
  const d = rel[c.nom] ? ebay.dernieresVentes(rel[c.nom]) : null
  console.log(`  ${c.nom} : +${c.nouvelles.length} vente(s)${ecrire && d ? ` → ${d.mediane} € (${d.nb} ventes)` : ''}`)
}
console.log(`${categorie}${sets ? ` (${sets.source})` : ''} avec au moins 3 ventes FR : ${avec3} / ${cibles.size}`)
await pool.end()
