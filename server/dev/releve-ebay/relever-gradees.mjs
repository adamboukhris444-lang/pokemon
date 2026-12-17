// Cotes gradées (PSA 10, PSA 9, PCA 9,5, CGC 10…) des cartes des collections :
// une recherche eBay par carte ramène ses ventes conclues gradées, toutes
// sociétés et notes confondues ; chaque vente est rangée dans sa note d'après
// son titre, et chaque note de chaque carte a sa propre cote (médiane de ses
// 3 dernières ventes françaises).
//
// 1. Recherches à faire :
//      node server/dev/releve-ebay/relever-gradees.mjs --cibles | tail -1
//    → JSON [{ carte_id, nom, numero, recherche }] ; passer les recherches à
//      extraire-cartes-navigateur.js avec window.__releve = { recherches, gradee: true }.
// 2. Enregistrement des ventes reçues (fichier écrit par recepteur.cjs) :
//      node server/dev/releve-ebay/relever-gradees.mjs donnees/<fichier> [--ecrire]
//    Option --catalogue=20 (aux deux étapes) : ajoute les cartes du catalogue
//    cotées 20 € ou plus sur Cardmarket ; --alternatives : seulement les cartes
//    alternatives du catalogue.
//    Seules les ventes pas encore enregistrées sont ajoutées, puis les cotes des
//    exemplaires gradés des collections sont recalculées.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import 'dotenv/config'
import { pool } from '../../db.js'
import { prixCarte, venteRetenue, lirePrixEuro, infosRarete } from '../../cartes.js'
import { syncCotesCollection } from '../../sync-cotes.js'
import * as ebay from '../../sources/ebay.js'

const ici = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const ecrire = args.includes('--ecrire')
const SOCIETES = '(PSA,CGC,PCA,BGS,Aura,SGC,Ace)' // « ou » d'eBay

// Toutes les cartes possédées par un membre (brutes ou gradées) : sa cote
// gradée lui montre ce que vaudrait sa carte une fois notée.
async function cibles() {
  if (args.includes('--alternatives')) return alternatives()
  const { rows } = await pool.query(
    `SELECT DISTINCT carte_id FROM item WHERE type = 'carte' AND carte_id IS NOT NULL AND quantite > 0 ORDER BY carte_id`)
  const out = []
  for (const { carte_id } of rows) {
    try {
      const c = await prixCarte(carte_id)
      if (!c.numero) continue
      // « Dracaufeu-ex » s'écrit le plus souvent « Dracaufeu ex » dans les titres.
      out.push({ carte_id: c.id, nom: c.nom, numero: c.numero, recherche: `${c.nom.replace(/[-\u2010\u2011]/g, ' ')} ${c.numero} ${SOCIETES}` })
    } catch (err) { console.error(`[gradées] ${carte_id} : ${err.message}`) }
  }
  // --catalogue=20 : ajoute les cartes du catalogue (déjà consultées, donc en
  // cache) dont la cote Cardmarket atteint 20 € : en dessous, une carte est
  // rarement gradée et revendue.
  const optCat = args.find((a) => a.startsWith('--catalogue'))
  if (optCat) {
    const min = Number(optCat.split('=')[1]) || 20
    const deja = new Set(out.map((c) => c.carte_id))
    const { rows: cat } = await pool.query(
      `SELECT id, data->>'nom' AS nom, data->>'numero' AS numero FROM carte_prix
        WHERE (data->'cardmarket'->>'actuel')::numeric >= $1 AND data->>'numero' IS NOT NULL ORDER BY id`, [min])
    for (const c of cat) {
      if (deja.has(c.id)) continue
      out.push({ carte_id: c.id, nom: c.nom, numero: c.numero, recherche: `${c.nom.replace(/[-\u2010\u2011]/g, ' ')} ${c.numero} ${SOCIETES}` })
    }
  }
  return out
}

// --alternatives : seulement les cartes alternatives, les plus recherchées en
// gradé :
//   - toutes les illustrations rares et spéciales (Écarlate et Violet,
//     Méga-Évolution), listées par TCGdex, même jamais consultées ici ;
//   - les alternatives V, VMAX, VSTAR et GX d'avant, que seul infosRarete
//     reconnaît (illustrateur, carte normale du set) : limitées aux cartes
//     déjà consultées, donc en cache.
const RARETES_ALTERNATIVES = ['Illustration spéciale rare', 'Illustration rare']
const RARETES_A_VERIFIER = new Set(['Ultra Rare', 'Magnifique rare', 'Holo Rare V', 'Holo Rare VMAX', 'Holo Rare VSTAR'])
const tcgdex = (chemin) => fetch(`https://api.tcgdex.net/v2/fr/${chemin}`).then((r) => {
  if (!r.ok) throw new Error(`TCGdex ${r.status} ${chemin}`)
  return r.json()
})
const cible = (id, nom, numero) => ({ carte_id: id, nom, numero, recherche: `${nom.replace(/[-\u2010\u2011]/g, ' ')} ${numero} ${SOCIETES}` })
async function alternatives() {
  const out = [], vues = new Set()
  const totaux = new Map((await tcgdex('sets')).map((s) => [s.id, s.cardCount?.official]))
  for (const rarete of RARETES_ALTERNATIVES) {
    for (const c of await tcgdex(`cards?rarity=eq:${encodeURIComponent(rarete)}`)) {
      const total = totaux.get(c.id.slice(0, c.id.lastIndexOf('-')))
      const numero = total && /^\d+$/.test(c.localId) ? `${c.localId}/${total}` : c.localId
      out.push(cible(c.id, c.name, numero))
      vues.add(c.id)
    }
  }
  // Bloc Méga-Évolution : aussi ses cartes les plus chères qui ne sont pas des
  // alternatives (Méga Hyper Rare, Hyper rare, Ultra Rare), voir lot-du-jour.mjs.
  for (const rarete of ['Méga Hyper Rare', 'Hyper rare', 'Ultra Rare']) {
    for (const c of await tcgdex(`cards?rarity=eq:${encodeURIComponent(rarete)}`)) {
      if (!/^me\d+(\.\d+)?-/.test(c.id) || vues.has(c.id)) continue
      const total = totaux.get(c.id.slice(0, c.id.lastIndexOf('-')))
      if (!total || !/^\d+$/.test(c.localId)) continue
      out.push(cible(c.id, c.name, `${c.localId}/${total}`))
      vues.add(c.id)
    }
  }
  // Alternatives des autres raretés (Épée et Bouclier, Soleil et Lune…) : toutes
  // les cartes TCGdex de ces raretés au nom en V, VMAX, VSTAR, GX, EX, ex,
  // puis infosRarete décide (illustrateur, carte normale du set).
  const candidates = []
  for (const r of RARETES_A_VERIFIER) {
    for (const c of await tcgdex(`cards?rarity=eq:${encodeURIComponent(r)}`)) {
      if (!vues.has(c.id) && /(?:^|[\s-])(V|VMAX|VSTAR|V-ASTRO|GX|EX|ex)$/.test(c.name)) { candidates.push(c.id); vues.add(c.id) }
    }
  }
  let i = 0
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < candidates.length) {
      const id = candidates[i++]
      try {
        if ((await infosRarete(id)).alternative !== true) continue
        const c = await prixCarte(id)
        if (c?.numero) out.push(cible(id, c.nom, c.numero))
      } catch {}
    }
  }))
  return out
}

const liste = await cibles()
if (args.includes('--cibles')) {
  console.log(JSON.stringify(liste))
  await pool.end()
  process.exit(0)
}

const fichier = args.find((a) => !a.startsWith('--'))
if (!fichier) { console.error('Usage : relever-gradees.mjs --cibles | <fichier> [--ecrire]'); process.exit(1) }
const brutes = JSON.parse(fs.readFileSync(path.resolve(ici, fichier), 'utf8'))
const cle = (v) => `${v.titre}|${Number(v.prix)}|${v.date}`

let ajoutees = 0, notes = 0
for (const c of liste) {
  const lues = brutes.filter((v) => v.recherche === c.recherche)
  // Ventes rangées par note, d'après le titre.
  const parNote = new Map()
  for (const b of lues) {
    const v = { titre: String(b.titre || '').slice(0, 200), prix: lirePrixEuro(b.prix), date: b.date ? String(b.date).slice(0, 40) : null }
    const g = ebay.gradationDuTitre(v.titre)
    if (!v.prix || !g || !venteRetenue(v, c.numero, g)) continue
    parNote.set(g, [...(parNote.get(g) || []), v])
  }
  const resume = []
  for (const [g, ventes] of parNote) {
    const { rows: anciens } = await pool.query(
      `SELECT ventes, created_at FROM ebay_releve WHERE carte_id = $1 AND gradation = $2 ORDER BY created_at DESC, id DESC`, [c.carte_id, g])
    const deja = new Set(anciens.flatMap((r) => (r.ventes || []).map(cle)))
    const nouvelles = ventes.filter((v) => !deja.has(cle(v)))
    const d = ebay.dernieresVentes([{ ventes: nouvelles, created_at: new Date() }, ...anciens])
    resume.push(`${g} ${d ? d.mediane.toFixed(0) + ' €' : '?'} (${ventes.length})`)
    notes++
    if (!nouvelles.length) continue
    ajoutees += nouvelles.length
    if (!ecrire) continue
    const { prix, retenus } = ebay.medianeRobuste(nouvelles.map((v) => v.prix))
    await pool.query(
      `INSERT INTO ebay_releve (carte_id, user_id, mediane, nb, min, max, ecartees, ventes, gradation)
       VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8)`,
      [c.carte_id, prix.toFixed(2), retenus.length, retenus[0], retenus.at(-1), nouvelles.length - retenus.length, JSON.stringify(nouvelles), g])
  }
  if (lues.length) console.log(`${c.nom} ${c.numero} : ${lues.length} ventes lues${resume.length ? ' → ' + resume.sort().join(', ') : ', aucune note exploitable'}`)
}

// Cotes des exemplaires gradés recalculées tout de suite, sans attendre la visite du membre.
if (ecrire) {
  const { rows: users } = await pool.query(
    `SELECT DISTINCT user_id FROM item WHERE type = 'carte' AND etat LIKE 'Gradée%' AND quantite > 0`)
  for (const u of users) await syncCotesCollection(u.user_id, { force: true }).catch((err) => console.error('[gradées] sync', err.message))
}
console.log(`${liste.length} cartes suivies, ${notes} notes avec des ventes, ${ajoutees} nouvelles ventes${ecrire ? ' enregistrées' : ' (essai : --ecrire pour enregistrer)'}.`)
await pool.end()
