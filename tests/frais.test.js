// Calculs des lots (server/frais.js) : réductions, port unique, répartition par article.
// Lancer : npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detailLot, detailPrix, reductionPour, reductionsValides, COMMISSION, livraison } from '../server/frais.js'

const somme = (l) => Math.round(l.reduce((s, x) => s + x, 0) * 100) / 100

test('reductionsValides : garde les paliers 2, 3 et 5, ignore les zéros', () => {
  assert.deepEqual(reductionsValides({ 2: 5, 3: 10, 5: 0 }), { reductions: { 2: 5, 3: 10 } })
  assert.deepEqual(reductionsValides({ 2: '7' }), { reductions: { 2: 7 } })
  assert.deepEqual(reductionsValides({}), { reductions: null })
  assert.deepEqual(reductionsValides(null), { reductions: null })
})

test('reductionsValides : refuse moins de 0 % et plus de 50 %', () => {
  assert.ok(reductionsValides({ 2: 51 }).erreur)
  assert.ok(reductionsValides({ 3: -1 }).erreur)
  assert.ok(reductionsValides({ 5: 'abc' }).erreur)
})

test('reductionPour : le palier atteint le plus généreux', () => {
  const r = { 2: 5, 3: 10, 5: 15 }
  assert.equal(reductionPour(r, 1), 0)
  assert.equal(reductionPour(r, 2), 5)
  assert.equal(reductionPour(r, 4), 10)
  assert.equal(reductionPour(r, 12), 15)
  assert.equal(reductionPour(null, 5), 0)
  // Clés en texte, comme elles reviennent de la base (jsonb).
  assert.equal(reductionPour({ '2': 8 }, 3), 8)
})

test('detailLot : réduction, un seul port et protection calculée sur le lot', () => {
  const d = detailLot([10, 25.5, 4.99], 'colissimo', 10)
  assert.equal(d.sous_total, 40.49)
  assert.equal(d.articles, 36.44)                     // 9 + 22.95 + 4.49
  assert.equal(d.reduction, 4.05)
  assert.equal(d.livraison, livraison('colissimo').prix) // compté une seule fois
  assert.equal(d.commission, Math.round((COMMISSION.fixe + 36.44 * COMMISSION.taux) * 100) / 100)
  assert.equal(d.total, Math.round((d.articles + d.livraison + d.commission) * 100) / 100)
})

test('detailLot : la somme des parts retombe exactement sur le total du lot', () => {
  for (const [prix, mode, pct] of [
    [[10, 25.5, 4.99], 'colissimo', 10],
    [[0.5, 0.5, 0.5], 'lettre_suivie', 0],
    [[99.99, 1.01], 'point_relais', 50],
    [[3.33, 3.33, 3.33, 3.33, 3.33, 3.33, 3.33], 'colissimo', 15],
    [[271.56, 15.87], 'main_propre', 5],
  ]) {
    const d = detailLot(prix, mode, pct)
    assert.equal(somme(d.parts.map((p) => p.total)), d.total, `total ${prix}`)
    assert.equal(somme(d.parts.map((p) => p.port)), d.livraison, `port ${prix}`)
    assert.equal(somme(d.parts.map((p) => p.commission)), d.commission, `commission ${prix}`)
    assert.equal(somme(d.parts.map((p) => p.prix)), d.articles, `articles ${prix}`)
    for (const p of d.parts) assert.ok(p.prix > 0 && p.port >= 0 && p.commission >= 0)
  }
})

test('detailLot : un lot coûte moins cher que les mêmes articles achetés un par un', () => {
  const prix = [15.87, 50.21, 31.73]
  const seuls = somme(prix.map((p) => detailPrix(p, 'colissimo').total))
  assert.ok(detailLot(prix, 'colissimo', 0).total < seuls, 'un seul port et une seule part fixe de protection')
})

test('detailLot : mode de livraison inconnu ou lot vide', () => {
  assert.equal(detailLot([10, 20], 'pigeon_voyageur'), null)
  assert.equal(detailLot([], 'colissimo'), null)
})
