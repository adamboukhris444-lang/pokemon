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
