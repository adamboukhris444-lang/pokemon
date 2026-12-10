// Scans français des cartes promo sans image chez TCGdex (Promos SM, MEP,
// HGSS, DP, Nintendo, Wizards, quelques SVP/SWSH/XY) : relevés sur Poképédia,
// dont les fichiers suivent le numéro de la carte (« Carte_Promo_SM_SM248.png »).
// Écrit server/data/scans-promos.json (identifiant TCGdex → adresse du scan).
//   node server/dev/scans-promos.mjs
import fs from 'fs'

const UA = { 'User-Agent': 'PokeStars-dev/1.0' }
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

const fichiers = new Map()
let suite = null
do {
  const u = new URL('https://www.pokepedia.fr/api.php')
  for (const [k, v] of Object.entries({ action: 'query', list: 'allimages', aiprefix: 'Carte_Promo_', ailimit: '500', aiprop: 'url', format: 'json' })) u.searchParams.set(k, v)
  if (suite) u.searchParams.set('aicontinue', suite)
  const j = await fetch(u, { headers: UA }).then((r) => r.json())
  for (const i of j.query.allimages) fichiers.set(i.name, i.url)
  suite = j.continue?.aicontinue
  await pause(1000)
} while (suite)

// Nom du fichier Poképédia d'une carte, selon sa série de promos.
const NOMS = {
  mep: (n) => [`Carte_Promo_ME_${n}.png`],
  svp: (n) => [`Carte_Promo_SV_${n}.png`],
  swshp: (n) => [`Carte_Promo_SWSH_${n}.png`],
  smp: (n) => [`Carte_Promo_SM_${n}.png`],
  xyp: (n) => [`Carte_Promo_XY_${n}.png`],
  bwp: (n) => [`Carte_Promo_BW_${n}.png`],
  hgssp: (n) => [`Carte_Promo_HGSS_${n}.png`],
  dpp: (n) => [`Carte_Promo_DP_${n}.png`],
  np: (n) => [`Carte_Promo_Nintendo_${String(n).padStart(3, '0')}.png`, `Carte_Promo_Nintendo_${n}.png`],
  basep: (n) => [`Carte_Promo_Wizards_${n}.png`],
}

const scans = {}
const manquants = []
for (const [set, noms] of Object.entries(NOMS)) {
  const s = await fetch(`https://api.tcgdex.net/v2/fr/sets/${set}`).then((r) => r.json())
  for (const c of s.cards || []) {
    if (c.image) continue
    const url = noms(c.localId).map((n) => fichiers.get(n)).find(Boolean)
    if (url) scans[c.id] = url
    else manquants.push(c.id)
  }
  await pause(300)
}
fs.writeFileSync(new URL('../data/scans-promos.json', import.meta.url), JSON.stringify(scans, null, 0))
console.log(`${Object.keys(scans).length} scans trouvés, ${manquants.length} sans scan : ${manquants.join(', ')}`)
