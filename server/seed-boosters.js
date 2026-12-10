import 'dotenv/config'
import { pool } from './db.js'

// Catégorie « Booster » du catalogue : un booster à l'unité par extension
// (demande utilisateur, 27/11/2026). Les extensions viennent des produits déjà
// au référentiel (Display d'abord, sinon ETB, Bundle, Tripack, Coffret…) :
// ainsi 151, Évolutions Prismatiques ou Célébrations, vendues sans display,
// ont aussi leur booster. Prix : boosters de l'extension sur le guide
// Cardmarket (voir REGLES.Booster dans cardmarket-guide.js). Relancer ce
// script après avoir ajouté une extension.

const EXTRAS = [
  { nom: 'Booster — Double Danger', tcg_set_id: 'dc1', source: 'manuel', origine: 'manuel', annee: 2015, date_sortie: '2015-03-25' },
]

const ORDRE = ['Display', 'ETB', 'Demi-Display', 'Bundle', 'Display Bundle', 'Tripack', 'Kit AP', 'Coffret', 'Mini Tin', 'Duo Pack', 'Pokébox', 'UPC']

async function main() {
  const { rows } = await pool.query(
    `SELECT nom, categorie, source, origine, annee, date_sortie, tcg_set_id FROM referentiel
     WHERE tcg_set_id IS NOT NULL AND categorie = ANY($1)`, [ORDRE])
  // Une seule fiche par extension : le produit de la catégorie la mieux placée.
  const parSet = new Map()
  for (const r of rows) {
    const rang = ORDRE.indexOf(r.categorie)
    const actuel = parSet.get(r.tcg_set_id)
    if (!actuel || rang < actuel.rang) parSet.set(r.tcg_set_id, { ...r, rang })
  }
  // Extensions sans aucun autre produit au référentiel, vendues en boosters :
  // Double Danger (mars 2015, bloc XY).
  for (const e of EXTRAS) if (!parSet.has(e.tcg_set_id)) parSet.set(e.tcg_set_id, e)
  let cnt = 0
  for (const r of parSet.values()) {
    // « Coffret — 151 — Variante » → « Booster — 151 ».
    const extension = r.nom.split(' — ')[1]
    if (!extension) continue
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Booster', $2, $3, $4, $5, NULL, $6)
       ON CONFLICT (nom) DO UPDATE SET categorie = 'Booster', annee = $4, date_sortie = $5, tcg_set_id = $6`,
      [`Booster — ${extension}`, r.source, r.origine, r.annee, r.date_sortie, r.tcg_set_id])
    cnt++
  }
  console.log(`Boosters créés ou mis à jour : ${cnt}`)
  await pool.end()
}

main().catch((err) => { console.error(err); process.exit(1) })
