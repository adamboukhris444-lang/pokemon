import { pool } from './db.js'

export class StockInsuffisant extends Error {}

// Rejoue les opérations d'un item dans l'ordre chronologique pour établir son
// stock, le coût moyen pondéré du stock restant, et le gain encaissé.
//
// Un simple agrégat ne conviendrait pas : une vente doit être comparée au coût
// moyen tel qu'il était à sa date, pas au coût moyen final. Une vente ne
// modifie donc pas le coût moyen, elle ne fait que réduire le stock.
//
// Partagé entre le serveur et la migration, qui doit recalculer les items après
// avoir créé leurs opérations de reprise.
export async function recomputeItem(itemId, db = pool) {
  const { rows } = await db.query(
    `SELECT sens, quantite, prix_unitaire FROM transaction
     WHERE item_id = $1 ORDER BY date_operation ASC, id ASC`,
    [itemId]
  )

  let stock = 0, coutTotal = 0, realise = 0
  for (const t of rows) {
    const q = Number(t.quantite)
    const pu = Number(t.prix_unitaire)
    if (t.sens === 'vente') {
      if (q > stock) throw new StockInsuffisant()
      const unitaire = stock > 0 ? coutTotal / stock : 0
      realise += q * (pu - unitaire)
      coutTotal -= q * unitaire
      stock -= q
    } else {
      stock += q
      coutTotal += q * pu
    }
  }

  const { rows: maj } = await db.query(
    `UPDATE item SET quantite = $2, prix_achat = $3, plus_value_realisee = $4
     WHERE id = $1 RETURNING *`,
    [itemId, stock, stock > 0 ? coutTotal / stock : 0, realise]
  )
  return maj[0] || null
}
