import 'dotenv/config'
import { pool } from './db.js'

// La catégorie « Mini Tin » du catalogue est la boîte scellée de 10 mini tins
// (« Display de mini tins »). Comme pour les bundles (Bundle seul / Display de
// bundle), chaque extension reçoit aussi sa « Mini Tin seule » : une mini tin
// à l'unité, avec son propre prix (médiane des mini tins de l'extension sur
// Cardmarket) et sa propre ligne en collection (demande utilisateur, 22/11/2026).
// Les fiches sont recopiées de celles des displays de mini tins : relancer ce
// script après en avoir ajouté.

async function main() {
  const { rows } = await pool.query(
    `SELECT nom, source, origine, annee, date_sortie, tcg_set_id FROM referentiel WHERE categorie = 'Mini Tin' ORDER BY date_sortie, nom`)
  if (!rows.length) throw new Error('Aucune Mini Tin au référentiel : rien à créer.')

  let cnt = 0
  for (const r of rows) {
    const nom = r.nom.replace(/^Mini Tin — /, 'Mini Tin seule — ')
    if (nom === r.nom) continue
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Mini Tin seule', $2, $3, $4, $5, NULL, $6)
       ON CONFLICT (nom) DO UPDATE SET categorie = 'Mini Tin seule', annee = $4, date_sortie = $5, tcg_set_id = $6`,
      [nom, r.source, r.origine, r.annee, r.date_sortie, r.tcg_set_id])
    cnt++
  }
  console.log(`Mini Tins seules créées ou mises à jour : ${cnt}`)
  await pool.end()
}

main().catch((err) => { console.error(err); process.exit(1) })
