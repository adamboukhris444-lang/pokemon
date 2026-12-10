import 'dotenv/config'
import { pool } from './db.js'

const BASE = 'https://api.tcgdex.net/v2/fr'

// "Kit AP" : boîte individuelle "Bundle de 6 Boosters" (à l'unité, pas la
// caisse grossiste de 10 — cf. catégorie 'Bundle' pour celle-ci). Nom choisi
// explicitement par l'utilisateur. Même liste de sets que server/seed-bundles.js
// (le SKU existe sous forme individuelle même là où aucune caisse de 10 n'a
// été trouvée), plus me03 (Équilibre Parfait) qui a un Bundle à l'unité mais
// pas de caisse.
// Épée et Bouclier (EB01 à EB12) : le vrai Kit d'Avant-Première (« Build &
// Battle Box » chez Cardmarket), ajouté à la demande (23/11/2026).
const KITAP_SETS = [
  'swsh1', 'swsh2', 'swsh3', 'swsh4', 'swsh5', 'swsh6', 'swsh7', 'swsh8', 'swsh9', 'swsh10', 'swsh11', 'swsh12',
  'sv03.5', 'sv04.5', 'sv05', 'sv06', 'sv06.5', 'sv07',
  'sv08', 'sv08.5', 'sv09', 'sv10', 'sv10.5b', 'sv10.5w',
  'me02.5', 'me03', 'me04', 'me06',
]

async function fetchSetDetail(id) {
  try {
    const r = await fetch(`${BASE}/sets/${id}`)
    if (!r.ok) return null
    return r.json()
  } catch { return null }
}

async function main() {
  console.log('Récupération des détails des sets Kit AP...')
  const details = {}
  for (const id of KITAP_SETS) {
    details[id] = await fetchSetDetail(id)
    process.stdout.write(`\r${Object.keys(details).length}/${KITAP_SETS.length}`)
  }
  console.log('')

  const { rowCount } = await pool.query(`DELETE FROM referentiel WHERE categorie = 'Kit AP'`)
  console.log(`${rowCount} anciennes entrées supprimées`)

  let cnt = 0, skipped = 0
  for (const id of KITAP_SETS) {
    const d = details[id]
    if (!d) { skipped++; continue }
    const year = d.releaseDate ? parseInt(d.releaseDate.split('-')[0]) : null
    const dateSortie = d.releaseDate || null
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Kit AP', 'tcgdex-seed', 'tcgdex.dev', $2, $3, NULL, $4)
       ON CONFLICT (nom) DO UPDATE SET annee = $2, date_sortie = $3, tcg_set_id = $4, origine = 'tcgdex.dev'`,
      [`Kit AP — ${d.name}`, year, dateSortie, id]
    )
    cnt++
  }

  console.log(`\nInsérés — Kit AP : ${cnt} | ignorés : ${skipped}`)
  await pool.end()
  console.log('Terminé !')
}

main().catch(err => { console.error(err); process.exit(1) })
