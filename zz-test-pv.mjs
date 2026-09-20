// Vérification de bout en bout : ventes, coût moyen pondéré, plus-value.
import 'dotenv/config'
const { pool } = await import('./server/db.js')
const API = 'http://localhost:3001'
const EMAILS = ['zz-pv-a@example.invalid', 'zz-pv-b@example.invalid']
let pass = 0, fail = 0
const ok = (l, c, d = '') => c ? (pass++, console.log(`  OK    ${l}`)) : (fail++, console.log(`  ECHEC ${l} ${d}`))

async function api(p, { method = 'GET', token, body } = {}) {
  const r = await fetch(API + p, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: r.status, data: await r.json().catch(() => ({})) }
}
async function user(e) {
  await pool.query('DELETE FROM user_account WHERE email = $1', [e])
  return (await api('/api/auth/register', { method: 'POST', body: { email: e, password: 'motdepasse123' } })).data.token
}
const tx = (id, token, body) => api(`/api/items/${id}/transactions`, { method: 'POST', token, body })

try {
  const A = await user(EMAILS[0]), B = await user(EMAILS[1])

  console.log('\n1. Etat des donnees reelles apres migration')
  const reels = await pool.query("SELECT COUNT(*) n FROM transaction WHERE sens='achat'")
  ok('16 achats herites', Number(reels.rows[0].n) >= 16, `-> ${reels.rows[0].n}`)

  console.log('\n2. Cas de reference : 1x45 puis 2x60, puis vente 1x90')
  // L item est cree sans achat, puis les operations sont datees explicitement :
  // POST /api/items daterait son achat d aujourd hui, donc APRES les suivantes.
  const it = (await api('/api/items', { method: 'POST', token: A,
    body: { nom: 'PV test', prix_achat: 45, quantite: 1, type: 'scelle' } })).data
  await pool.query('DELETE FROM transaction WHERE item_id = $1', [it.id])
  await tx(it.id, A, { sens: 'achat', quantite: 1, prix_unitaire: 45, date_operation: '2026-01-12' })
  await tx(it.id, A, { sens: 'achat', quantite: 2, prix_unitaire: 60, date_operation: '2026-04-03' })
  const v = await tx(it.id, A, { sens: 'vente', quantite: 1, prix_unitaire: 90, date_operation: '2026-06-10' })
  ok('stock = 2', Number(v.data.item.quantite) === 2, `-> ${v.data.item.quantite}`)
  ok('cout moyen inchange a 55 EUR', Number(v.data.item.prix_achat) === 55, `-> ${v.data.item.prix_achat}`)
  ok('plus-value realisee = +35 EUR', Number(v.data.item.plus_value_realisee) === 35, `-> ${v.data.item.plus_value_realisee}`)

  console.log('\n3. Vente a perte')
  const p = await tx(it.id, A, { sens: 'vente', quantite: 1, prix_unitaire: 40, date_operation: '2026-06-20' })
  ok('realise cumule = +20 EUR (35 - 15)', Number(p.data.item.plus_value_realisee) === 20, `-> ${p.data.item.plus_value_realisee}`)
  ok('stock = 1', Number(p.data.item.quantite) === 1)

  console.log('\n4. Survente refusee et sans trace')
  const avant = (await pool.query('SELECT COUNT(*) n FROM transaction WHERE item_id=$1', [it.id])).rows[0].n
  const sur = await tx(it.id, A, { sens: 'vente', quantite: 5, prix_unitaire: 10 })
  ok('rejet 400', sur.status === 400, `recu ${sur.status}`)
  const apres = (await pool.query('SELECT COUNT(*) n FROM transaction WHERE item_id=$1', [it.id])).rows[0].n
  ok('rollback : aucune ligne creee', avant === apres, `${avant} -> ${apres}`)

  console.log('\n5. Vente antidatee avant tout achat')
  const anti = await tx(it.id, A, { sens: 'vente', quantite: 1, prix_unitaire: 50, date_operation: '2020-01-01' })
  ok('rejet 400', anti.status === 400, `recu ${anti.status}`)
  const etat = (await pool.query('SELECT quantite, plus_value_realisee FROM item WHERE id=$1', [it.id])).rows[0]
  ok('etat inchange', Number(etat.quantite) === 1 && Number(etat.plus_value_realisee) === 20)

  console.log('\n6. Stock epuise : quitte la collection, reste en plus-value')
  await tx(it.id, A, { sens: 'vente', quantite: 1, prix_unitaire: 70, date_operation: '2026-07-01' })
  const coll = await api('/api/items', { token: A })
  ok('absent de la collection', !coll.data.some(x => x.id === it.id))
  const pv = await api('/api/plus-value', { token: A })
  const ligne = pv.data.find(x => x.id === it.id)
  ok('present dans plus-value', !!ligne)
  ok('realise = +35 EUR (20 + 15)', Number(ligne.plus_value_realisee) === 35, `-> ${ligne?.plus_value_realisee}`)
  ok('stock a 0', Number(ligne.quantite) === 0)

  console.log('\n7. Propriete')
  ok('GET transactions -> 404', (await api(`/api/items/${it.id}/transactions`, { token: B })).status === 404)
  ok('POST vente -> 404', (await tx(it.id, B, { sens: 'vente', quantite: 1, prix_unitaire: 1 })).status === 404)
  const pvB = await api('/api/plus-value', { token: B })
  ok('B ne voit pas l item de A', !pvB.data.some(x => x.id === it.id))

  console.log('\n8. Coherence globale (rejeu chronologique)')
  const items = await pool.query('SELECT id, quantite, prix_achat, plus_value_realisee FROM item WHERE nom IS NOT NULL')
  let mauvais = 0
  for (const i of items.rows) {
    const ops = (await pool.query('SELECT sens, quantite, prix_unitaire FROM transaction WHERE item_id=$1 ORDER BY date_operation, id', [i.id])).rows
    let s = 0, c = 0, r = 0
    for (const o of ops) {
      const q = Number(o.quantite), pu = Number(o.prix_unitaire)
      if (o.sens === 'vente') { const u = s > 0 ? c / s : 0; r += q * (pu - u); c -= q * u; s -= q }
      else { s += q; c += q * pu }
    }
    const moy = s > 0 ? c / s : 0
    if (Number(i.quantite) !== s || Math.abs(Number(i.prix_achat) - moy) > 0.01 || Math.abs(Number(i.plus_value_realisee) - r) > 0.01) mauvais++
  }
  ok(`${items.rows.length} items coherents avec leur journal`, mauvais === 0, `-> ${mauvais} divergent(s)`)
} catch (e) {
  fail++; console.error('\nERREUR :', e.message)
} finally {
  await pool.query('DELETE FROM user_account WHERE email = ANY($1)', [EMAILS])
  await pool.end()
  console.log(`\n===== ${pass} reussite(s), ${fail} echec(s) =====`)
  process.exit(fail ? 1 : 0)
}
