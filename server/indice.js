// PokéIndex et variations par période, calculés à partir des ventes conclues.
//
// L'indice est chaîné, comme un indice boursier : il part de 1000 au premier
// jour de vente, puis chaque jour il évolue de la variation moyenne des
// produits échangés ce jour-là par rapport à leur vente précédente. Un produit
// ne pèse donc pas selon son prix (une Display à 250 € n'écrase pas une carte à
// 20 €), et un produit vendu pour la première fois n'y entre qu'à sa deuxième
// vente. Chaque variation est plafonnée pour qu'une vente aberrante ne fasse
// pas bondir l'indice.

const JOUR = 86400000
const PLAFOND = 0.5
const BASE = 1000

const jourDe = (d) => new Date(d).toISOString().slice(0, 10)

// `ventes` : [{ produit_key, prix, conclue_at }] triées par date croissante.
export function calculerIndice(ventes, aujourdhui = new Date()) {
  const fin = jourDe(aujourdhui)
  if (!ventes.length) return { serie: [], valeur: BASE }

  const parJour = new Map()
  for (const v of ventes) {
    const j = jourDe(v.conclue_at)
    if (!parJour.has(j)) parJour.set(j, [])
    parJour.get(j).push(v)
  }

  const dernierPrix = new Map()
  const serie = []
  let valeur = BASE
  for (let t = Date.parse(jourDe(ventes[0].conclue_at)); t <= Date.parse(fin); t += JOUR) {
    const j = jourDe(t)
    const dujour = parJour.get(j) || []
    // Dernier prix du jour pour chaque produit, comparé à son prix d'avant.
    const finDeJour = new Map()
    for (const v of dujour) finDeJour.set(v.produit_key, Number(v.prix))
    const variations = []
    for (const [key, prix] of finDeJour) {
      const avant = dernierPrix.get(key)
      if (avant) variations.push(Math.max(-PLAFOND, Math.min(PLAFOND, prix / avant - 1)))
      dernierPrix.set(key, prix)
    }
    if (variations.length) valeur *= 1 + variations.reduce((a, b) => a + b, 0) / variations.length
    serie.push({
      jour: j,
      valeur: Math.round(valeur * 100) / 100,
      volume: Math.round(dujour.reduce((s, v) => s + Number(v.prix), 0) * 100) / 100,
      nb: dujour.length,
    })
  }
  const il_y_a = (n) => serie[Math.max(0, serie.length - 1 - n)]?.valeur
  const variation = (n) => (serie.length > 1 ? valeur / il_y_a(n) - 1 : null)
  return {
    serie,
    valeur: Math.round(valeur * 100) / 100,
    variation_1j: variation(1),
    variation_7j: variation(7),
    variation_30j: variation(30),
  }
}

// Variation d'un produit sur une période : dernier prix comparé au dernier
// prix connu avant le début de la période. `null` sans vente antérieure.
export function variationsProduit(ventesProduit, aujourdhui = new Date()) {
  const fin = ventesProduit.at(-1)
  const sur = (jours) => {
    const debut = aujourdhui.getTime() - jours * JOUR
    const avant = [...ventesProduit].reverse().find((v) => new Date(v.conclue_at).getTime() <= debut)
    return avant ? Number(fin.prix) / Number(avant.prix) - 1 : null
  }
  const debut30 = aujourdhui.getTime() - 30 * JOUR
  const recentes = ventesProduit.filter((v) => new Date(v.conclue_at).getTime() >= debut30)
  return {
    variation_7j: sur(7),
    variation_30j: sur(30),
    volume_30j: recentes.reduce((s, v) => s + Number(v.prix), 0),
    nb_ventes_30j: recentes.length,
  }
}
