import 'dotenv/config'
import { pool } from './db.js'

const BASE = 'https://api.tcgdex.net/v2/fr'

// Le Booster Bundle (lot de 6 boosters) n'existe comme SKU officiel distinct
// que depuis Écarlate et Violet — 151 (sept. 2023) côté sets spéciaux, et
// Forces Temporelles (mars 2024) côté sets classiques ; aucun set Épée et
// Bouclier ni les tout premiers sets Écarlate et Violet (sv01-sv04) n'en ont
// eu en France. Vérifié un par un contre plusieurs revendeurs FR (UltraJeux,
// BlazingTail, Hikaru, PokeZenith, MonPokeStore) — liste figée, pas de
// détection automatique possible (le produit n'est pas systématique). Le
// catalogue ne garde ensuite que les sets où une vraie photo de caisse
// "Display de 10 Bundles" a été trouvée (cf. BUNDLE_BOX_MAP côté frontend) —
// me02.5 (Héros Transcendants, Méga-Évolution) confirme que ce SKU continue
// d'exister hors de la série Écarlate et Violet.
//
// Le catalogue ne présente que les bundles des extensions spéciales (« .5 ») :
// les extensions classiques (Forces Temporelles, Rivalités Destinées…) ont
// leur Display et leur Demi-Display, leurs bundles sont retirés à la demande.
// Exception ajoutée à la demande : le 30e Anniversaire (set spécial « 30th »).
const BUNDLE_SETS = [
  'sv03.5', 'sv04.5', 'sv06.5', 'sv08.5', 'sv10.5b', 'sv10.5w',
  'me02.5', '30th',
]

// Nom affiché quand celui de TCGdex diffère de l'usage du catalogue
// (« 30ᵉ Anniversaire » chez TCGdex, « 30e Anniversaire » pour l'ETB et les UPC).
const NOMS = { '30th': '30e Anniversaire' }

// Extensions sans caisse de 10 bundles au catalogue (retirée à la demande,
// 16/11/2026) : seul le bundle à l'unité est créé.
const SANS_DISPLAY_BUNDLE = new Set(['30th'])

async function fetchSetDetail(id) {
  try {
    const r = await fetch(`${BASE}/sets/${id}`)
    if (!r.ok) return null
    return r.json()
  } catch { return null }
}

async function main() {
  console.log('Récupération des détails des sets Bundle...')
  const details = {}
  for (const id of BUNDLE_SETS) {
    details[id] = await fetchSetDetail(id)
    process.stdout.write(`\r${Object.keys(details).length}/${BUNDLE_SETS.length}`)
  }
  console.log('')

  // Ne rien effacer si TCGdex n'a pas répondu : le catalogue resterait vide.
  if (BUNDLE_SETS.every((id) => !details[id])) throw new Error('TCGdex ne répond pas, catalogue inchangé.')

  // Deux produits par extension : le bundle seul (6 boosters) et la caisse de
  // 10 bundles (« Display Bundle »), chacun avec son prix et sa ligne en collection.
  const { rowCount } = await pool.query(`DELETE FROM referentiel WHERE categorie IN ('Bundle', 'Display Bundle')`)
  console.log(`${rowCount} anciennes entrées supprimées`)

  let cnt = 0, skipped = 0
  for (const id of BUNDLE_SETS) {
    const d = details[id]
    if (!d) { skipped++; continue }
    const year = d.releaseDate ? parseInt(d.releaseDate.split('-')[0]) : null
    const dateSortie = d.releaseDate || null
    for (const categorie of SANS_DISPLAY_BUNDLE.has(id) ? ['Bundle'] : ['Bundle', 'Display Bundle']) {
      await pool.query(
        `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
         VALUES ($1, $5, 'tcgdex-seed', 'tcgdex.dev', $2, $3, NULL, $4)
         ON CONFLICT (nom) DO UPDATE SET categorie = $5, annee = $2, date_sortie = $3, tcg_set_id = $4, origine = 'tcgdex.dev'`,
        [`${categorie} — ${NOMS[id] || d.name}`, year, dateSortie, id, categorie]
      )
      cnt++
    }
  }

  console.log(`\nInsérés — Bundle : ${cnt} | ignorés : ${skipped}`)

  const check = await pool.query(
    `SELECT nom, annee, date_sortie FROM referentiel WHERE categorie IN ('Bundle', 'Display Bundle') ORDER BY date_sortie, nom`
  )
  console.log('\nBilan :')
  check.rows.forEach(r => console.log(`  ${r.nom} (${r.annee}, ${r.date_sortie})`))

  await pool.end()
  console.log('Terminé !')
}

main().catch(err => { console.error(err); process.exit(1) })
