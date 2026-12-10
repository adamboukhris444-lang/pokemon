import 'dotenv/config'
import { pool } from './db.js'

const BASE = 'https://api.tcgdex.net/v2/fr'

// Le Demi-Display (boîte de 18 boosters, moitié d'un Display de 36) : toutes
// les extensions principales de Soleil et Lune à Méga-Évolution, les mêmes
// que les Displays (pas de sets spéciaux « .5 », sortis sans display).
// Fiches FR trouvées le 08/11/2026 (Hikaru, Snooop, Cards Hunter, Pokelite,
// Pokesumo, cartes-pokemon.com, Pokezenith, Chocobonplan…) pour SL7 à SL12,
// EB1, EB2, EB4, EB7 à EB9, EB11, EB12, EV4 à EV10 et ME01 à ME06 ; aucune
// fiche FR trouvée pour SL1 à SL6, EB3, EB5, EB6, EB10, EV1 à EV3 (ajoutées à
// la demande, elles gardent le logo de l'extension faute de photo).
const DEMI_DISPLAY_SETS = [
  // Soleil et Lune
  'sm1', 'sm2', 'sm3', 'sm4', 'sm5', 'sm6', 'sm7', 'sm8', 'sm9', 'sm10', 'sm11', 'sm12',
  // Épée et Bouclier
  'swsh1', 'swsh2', 'swsh3', 'swsh4', 'swsh5', 'swsh6', 'swsh7', 'swsh8', 'swsh9', 'swsh10', 'swsh11', 'swsh12',
  // Écarlate et Violet
  'sv01', 'sv02', 'sv03', 'sv04', 'sv05', 'sv06', 'sv07', 'sv08', 'sv09', 'sv10',
  // Méga-Évolution
  'me01', 'me02', 'me03', 'me04', 'me05', 'me06',
]

async function fetchSetDetail(id) {
  try {
    const r = await fetch(`${BASE}/sets/${id}`)
    if (!r.ok) return null
    return r.json()
  } catch { return null }
}

async function main() {
  console.log('Récupération des détails des sets Demi-Display...')
  const details = {}
  for (const id of DEMI_DISPLAY_SETS) {
    details[id] = await fetchSetDetail(id)
    process.stdout.write(`\r${Object.keys(details).length}/${DEMI_DISPLAY_SETS.length}`)
  }
  console.log('')

  const { rowCount } = await pool.query(`DELETE FROM referentiel WHERE categorie = 'Demi-Display'`)
  console.log(`${rowCount} anciennes entrées supprimées`)

  let cnt = 0, skipped = 0
  for (const id of DEMI_DISPLAY_SETS) {
    const d = details[id]
    if (!d) { skipped++; continue }
    const year = d.releaseDate ? parseInt(d.releaseDate.split('-')[0]) : null
    // Logo de l'extension, comme les Displays (pas de photo de boîte connue).
    const logoUrl = d.logo ? `${d.logo}.png` : null
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Demi-Display', 'tcgdex-seed', 'tcgdex.dev', $2, $3, $4, $5)
       ON CONFLICT (nom) DO UPDATE SET annee = $2, date_sortie = $3, image_url = $4, tcg_set_id = $5, origine = 'tcgdex.dev'`,
      [`Demi-Display — ${d.name}`, year, d.releaseDate || null, logoUrl, id]
    )
    cnt++
  }

  console.log(`\nInsérés — Demi-Display : ${cnt} | ignorés : ${skipped}`)
  const check = await pool.query(
    `SELECT nom, annee FROM referentiel WHERE categorie = 'Demi-Display' ORDER BY date_sortie`
  )
  console.log('\nBilan :')
  check.rows.forEach((r) => console.log(`  ${r.nom} (${r.annee})`))

  await pool.end()
  console.log('Terminé !')
}

main().catch((err) => { console.error(err); process.exit(1) })
