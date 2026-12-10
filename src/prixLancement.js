// Prix officiels de lancement en France (prix de vente conseillé en magasin à
// la sortie), par époque et par type de produit.
//
// Seules les valeurs vérifiées sont remplies : un produit dont le prix n'est pas
// connu n'affiche pas de prix de lancement, plutôt qu'un prix faux. Pour en
// ajouter, compléter PRIX_LANCEMENT (par type) ou PRIX_PRODUIT (un produit précis).

// Époque d'un produit, d'après l'extension TCGdex (tcg_set_id).
const EPOQUES = [
  ['me', /^(me|30th)/],   // Méga-Évolution (2025 →)
  ['ev', /^sv/],          // Écarlate et Violet
  ['eb', /^swsh/],        // Épée et Bouclier
  ['sl', /^sm/],          // Soleil et Lune
]
export function epoque(tcgSetId) {
  const id = String(tcgSetId || '').toLowerCase()
  return (EPOQUES.find(([, re]) => re.test(id)) || [null])[0]
}

// Prix boutique d'une catégorie, quelle que soit l'époque (demande utilisateur :
// une ETB a toujours coûté 60 € en magasin).
export const PRIX_BOUTIQUE = { ETB: 60 }

// Prix par époque et par catégorie du catalogue (ETB, Bundle, Display…).
export const PRIX_LANCEMENT = {
  me: { ETB: 60 },
  ev: {},
  eb: {},
  sl: {},
}

// Produits dont le prix diffère de celui de leur catégorie (nom exact du catalogue).
export const PRIX_PRODUIT = {}

// Prix de lancement d'un produit du catalogue, ou null s'il n'est pas connu.
// Une édition spéciale (« ETB — Méga-Évolution — Méga-Lucario », version Pokémon
// Center, Costco…) ne prend pas le prix de sa catégorie : il faut l'indiquer
// dans PRIX_PRODUIT.
export function prixLancement(item) {
  if (!item) return null
  if (PRIX_PRODUIT[item.nom] != null) return PRIX_PRODUIT[item.nom]
  // Les ETB ajoutées par le site (ETB_AJOUTS) n'ont pas toujours de catégorie :
  // elle se lit alors au début du nom (« ETB — Règne Delta »).
  const categorie = item.categorie || String(item.nom || '').split(' — ')[0]
  // Une ETB à deux versions (« ETB — Épée et Bouclier — Zacian ») est vendue au
  // même prix en magasin ; seules les éditions spéciales en sont exclues.
  const variante = String(item.nom || '').split(' — ').length > 2
  if (variante && (categorie !== 'ETB' || /pok[ée]mon center|costco|sp[ée]ciale/i.test(item.nom))) return null
  return PRIX_LANCEMENT[epoque(item.tcg_set_id)]?.[categorie] ?? PRIX_BOUTIQUE[categorie] ?? null
}

// Produit de l'époque en cours : encore vendu en boutique, son prix de lancement
// peut servir de prix tant qu'aucune vente n'est relevée.
export const estRecent = (item) => epoque(item?.tcg_set_id) === 'me'
