// Remise à plat des versions Cardmarket des cartes (à lancer une fois après la
// mise en place de server/cardmarket-versions.js) :
//
//   node --env-file=.env server/dev/versions-cardmarket.mjs
//
// Vide le cache (carte_prix) des seules cartes dont l'identifiant Cardmarket
// est ambigu (Pokémon à plusieurs versions dans son extension) : elles sont
// recalculées, avec la bonne version, à leur prochain affichage ou à la
// prochaine mise à jour des collections. Les autres cartes ne sont pas touchées.
import { pool } from '../db.js'
import { ensureVersionsTables, produitsAmbigus } from '../cardmarket-versions.js'

await ensureVersionsTables()
const ambigus = await produitsAmbigus()
const { rows } = await pool.query(`SELECT id, (data->'cardmarket'->>'idProduct')::int AS id_product FROM carte_prix WHERE data->'cardmarket'->>'idProduct' IS NOT NULL`)
const aRevoir = rows.filter((r) => ambigus.has(r.id_product)).map((r) => r.id)
console.log(`${rows.length} cartes en cache avec un identifiant Cardmarket, ${aRevoir.length} à recalculer.`)
if (aRevoir.length) {
  const { rowCount } = await pool.query('DELETE FROM carte_prix WHERE id = ANY($1)', [aRevoir])
  console.log(`${rowCount} entrées de cache supprimées : ces cartes seront recalculées à leur prochain affichage.`)
}
await pool.end()
