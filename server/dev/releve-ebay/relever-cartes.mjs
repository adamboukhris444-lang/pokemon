// Enregistre les ventes eBay relevées pour les cartes d'une extension, comme le
// bouton de relevé groupé des cartes (/api/cartes/releve-ebay-lot) :
//   - chaque vente est rattachée à la carte dont le numéro complet (« 136/103 »)
//     est dans le titre, avec les filtres du site (français, non gradée…) ;
//   - seules les ventes pas encore enregistrées pour cette carte sont ajoutées.
// Le prix affiché reste la médiane des 3 ventes les plus récentes.
// Usage (depuis C:\pokestars) :
//   node server/dev/releve-ebay/relever-cartes.mjs donnees/ventes-regne-delta.json me06 [--ecrire]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import 'dotenv/config'
import { pool } from '../../db.js'
import { attribuerVentesCartes, lirePrixEuro } from '../../cartes.js'
import * as ebay from '../../sources/ebay.js'
import { REIMPRESSIONS } from '../../reimpressions.js'

const ici = path.dirname(fileURLToPath(import.meta.url))
const [fichier, setId] = process.argv.slice(2)
const ecrire = process.argv.includes('--ecrire')
if (!fichier || !setId) { console.error('Usage : relever-cartes.mjs <fichier> <set TCGdex> [--ecrire]'); process.exit(1) }

const brutes = JSON.parse(fs.readFileSync(path.resolve(ici, fichier), 'utf8'))
const set = await fetch(`https://api.tcgdex.net/v2/fr/sets/${encodeURIComponent(setId)}`).then((r) => r.json())
const total = set.cardCount?.official
// Réimpressions (Collection Classique 30ᵉ Anniversaire…) : rattachées par le
// numéro de la carte d'origine, voir server/reimpressions.js.
const reimp = REIMPRESSIONS[setId]
// Cartes à lettre seule (Mew « B », « G », « R » de 30ᵉ Anniversaire) écartées :
// une lettre isolée dans un titre ne désigne pas sûrement la carte.
const cartes = set.cards.filter((c) => !/^[A-Za-z]$/.test(c.localId) && (!reimp || reimp.numeros[c.localId]))
  .map((c) => ({ id: c.id, nom: c.name,
    numero: reimp ? reimp.numeros[c.localId] : /^\d+$/.test(c.localId) && total ? `${c.localId}/${total}` : c.localId }))

const cle = (v) => `${v.titre}|${Number(v.prix)}|${v.date}`
const lues = brutes.map((v) => ({ titre: String(v.titre || '').slice(0, 200), prix: lirePrixEuro(v.prix), date: v.date ? String(v.date).slice(0, 40) : null }))
  .filter((v) => v.prix)
  // Variantes promo tamponnées ou sous blister, vendues bien plus cher que la
  // carte (Mewtwo 063/128 de 30ᵉ Anniversaire : ~2,50 €, la promo scellée
  // « Stamp » ~150 €). Gardées pour les sets de promos eux-mêmes.
  .filter((v) => /^(svp|mep|swshp|smp|xyp|bwp|hgssp|dpp|np|basep|wp)$/i.test(setId)
    || !/(?<![\p{L}\d])(promos?|stamp\p{L}*|tampon\p{L}*|scell\p{L}*|sealed|blister)(?![\p{L}\d])/iu.test(v.titre))
  .filter((v) => !reimp || reimp.marque.test(v.titre))
const parCarte = attribuerVentesCartes(lues, cartes)

const ids = cartes.map((c) => c.id)
const { rows: anciens } = await pool.query(
  `SELECT carte_id, ventes, created_at FROM ebay_releve WHERE carte_id = ANY($1) AND gradation IS NULL ORDER BY created_at DESC, id DESC`, [ids])
const deja = new Map()
for (const r of anciens) for (const v of r.ventes || []) (deja.get(r.carte_id) || deja.set(r.carte_id, new Set()).get(r.carte_id)).add(cle(v))

let ajoutees = 0
const lignes = []
for (const c of cartes) {
  const toutes = parCarte.get(c.id) || []
  const nouvelles = toutes.filter((v) => !deja.get(c.id)?.has(cle(v)))
  const avant = anciens.filter((r) => r.carte_id === c.id)
  const d = ebay.dernieresVentes([{ ventes: nouvelles, created_at: new Date() }, ...avant])
  if (d) lignes.push(`${c.numero.padEnd(8)} ${c.nom.padEnd(28)} ${String(toutes.length).padStart(3)} ventes  médiane 3 dernières : ${d.mediane.toFixed(2)} €`)
  if (!nouvelles.length) continue
  ajoutees += nouvelles.length
  if (ecrire) {
    const { prix, retenus } = ebay.medianeRobuste(nouvelles.map((v) => v.prix))
    await pool.query(
      `INSERT INTO ebay_releve (carte_id, user_id, mediane, nb, min, max, ecartees, ventes) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7)`,
      [c.id, prix.toFixed(2), retenus.length, retenus[0], retenus.at(-1), nouvelles.length - retenus.length, JSON.stringify(nouvelles)])
  }
}
console.log(lignes.join('\n'))
console.log(`${lues.length} ventes lues, ${[...parCarte.values()].flat().length} rattachées à ${parCarte.size} cartes sur ${cartes.length}, ${ajoutees} nouvelles${ecrire ? ' enregistrées' : ' (essai : --ecrire pour enregistrer)'}.`)
await pool.end()
