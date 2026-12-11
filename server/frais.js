// Frais d'une vente sur la marketplace : livraison choisie par l'acheteur parmi
// celles que le vendeur accepte, et commission du site.
//
// La commission suit le modèle de Vinted : des frais de « protection acheteur »
// ajoutés au prix et payés par l'acheteur. Le vendeur reçoit donc exactement le
// prix qu'il a affiché, et c'est ce prix seul qui fait le cours à la Bourse.
// Les montants se règlent ici (ou par variables d'environnement).

export const LIVRAISONS = [
  { id: 'lettre_suivie', label: 'Lettre suivie', detail: 'Pour une ou quelques cartes, en toploader', prix: 2.99, delai: '2 à 4 jours' },
  { id: 'point_relais', label: 'Point relais', detail: 'Mondial Relay ou Relais Colis', prix: 3.99, delai: '3 à 5 jours' },
  { id: 'colissimo', label: 'Colissimo suivi', detail: 'Pour les produits scellés et les lots', prix: 7.49, delai: '2 à 3 jours' },
  { id: 'main_propre', label: 'Remise en main propre', detail: 'Lieu et heure à convenir avec le vendeur', prix: 0, delai: null },
]
export const LIVRAISONS_PAR_DEFAUT = ['lettre_suivie', 'point_relais', 'colissimo']

export const COMMISSION = {
  fixe: Number(process.env.COMMISSION_FIXE ?? 0.70),
  taux: Number(process.env.COMMISSION_TAUX ?? 0.05),
}

const arrondi = (n) => Math.round(n * 100) / 100

export function commissionDe(prix) {
  return arrondi(COMMISSION.fixe + Number(prix) * COMMISSION.taux)
}

export function livraison(id) {
  return LIVRAISONS.find((l) => l.id === id) || null
}

// Décomposition du prix payé par l'acheteur. `null` si le mode est inconnu.
export function detailPrix(prix, modeId) {
  const l = livraison(modeId)
  if (!l) return null
  const article = arrondi(Number(prix))
  const commission = commissionDe(article)
  return { article, livraison: l.prix, commission, total: arrondi(article + l.prix + commission), mode: l.id }
}

// ─── Lots ────────────────────────────────────────────────────────────────────
// Comme sur Vinted : l'acheteur réunit plusieurs articles d'un même vendeur, paie
// une seule fois et un seul port. Le vendeur peut accorder une réduction selon
// le nombre d'articles (paliers fixes, de 0 à 50 %).
export const PALIERS_LOT = [2, 3, 5]
export const MAX_ARTICLES_LOT = 20

// { "2": 5, "3": 10, "5": 15 } nettoyé ; null si aucune réduction.
export function reductionsValides(brut) {
  const out = {}
  for (const n of PALIERS_LOT) {
    const pct = Math.round(Number(brut?.[n] ?? brut?.[String(n)] ?? 0))
    if (!Number.isFinite(pct) || pct < 0 || pct > 50) return { erreur: 'Une réduction va de 0 à 50 %.' }
    if (pct > 0) out[n] = pct
  }
  return { reductions: Object.keys(out).length ? out : null }
}

// Réduction accordée pour `nb` articles : le palier atteint le plus généreux.
export function reductionPour(reductions, nb) {
  let pct = 0
  for (const n of PALIERS_LOT) if (nb >= n) pct = Math.max(pct, Number(reductions?.[n] ?? reductions?.[String(n)] ?? 0))
  return pct
}

// Décomposition d'un lot. Port et protection acheteur sont comptés une fois pour
// le lot, puis répartis entre les articles au prorata de leur prix : chaque
// commande garde son propre total, ce qui permet de rembourser un article seul.
export function detailLot(prixArticles, modeId, pct = 0) {
  const l = livraison(modeId)
  if (!l || !prixArticles.length) return null
  const prix = prixArticles.map((p) => Math.max(0.01, arrondi(Number(p) * (1 - pct / 100))))
  const sousTotal = arrondi(prixArticles.reduce((s, p) => s + Number(p), 0))
  const articles = arrondi(prix.reduce((s, p) => s + p, 0))
  const commission = arrondi(COMMISSION.fixe + articles * COMMISSION.taux)
  const repartir = (montant) => {
    const parts = prix.map((p) => arrondi(montant * p / articles))
    parts[0] = arrondi(parts[0] + montant - parts.reduce((s, x) => s + x, 0))
    return parts
  }
  const ports = repartir(l.prix)
  const commissions = repartir(commission)
  return {
    mode: l.id,
    pct,
    sous_total: sousTotal,
    reduction: arrondi(sousTotal - articles),
    articles,
    livraison: l.prix,
    commission,
    total: arrondi(articles + l.prix + commission),
    parts: prix.map((p, i) => ({ prix: p, port: ports[i], commission: commissions[i], total: arrondi(p + ports[i] + commissions[i]) })),
  }
}
