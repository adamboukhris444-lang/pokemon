// Réimpressions : les cartes portent le numéro de la carte d'origine (Lugia
// 029/30 de la Collection Classique 30ᵉ Anniversaire est imprimée « 149/147 »,
// comme en 2002). Sert au relevé des ventes eBay (rattachement par ce numéro)
// et aux pages des cartes (c'est ce numéro que les collectionneurs cherchent).
export const REIMPRESSIONS = {
  '30th-c': {
    // Le titre d'une vente doit citer la réimpression, sinon c'est la carte d'époque.
    marque: /30\s*(?:e|è|ème|eme|ᵉ)?\s*anniv|30\s*ans|30\s*th|\b30C\b|collection\s+classique|classic\s+collection|reprint|r[ée]impression/i,
    numeros: {
      '001': '4/102', '002': '5/109', '003': '11/113', '004': '11/101', '005': '18/132', '006': '19/109',
      '007': '25/111', '008': '33/181', '009': '41/122', '010': '43/146', '011': '47/127', '012': '50/185',
      '013': '57/111', '014': '58/102', '015': '69/132', '016': '85/124', '017': '89/149', '018': '94/102',
      '019': '99/102', '020': '100/102', '021': '101/101', '022': '106/106', '023': '106/160', '024': '106/105',
      '025': '108/115', '026': '114/264', '027': '123/172', '028': '138/202', '029': '149/147', '030': '203/193',
    },
  },
}

// Numéro imprimé d'une carte réimprimée (« 30th-c-029 » → « 149/147 »), ou null.
export function numeroImprime(carteId) {
  const i = String(carteId).lastIndexOf('-')
  return REIMPRESSIONS[String(carteId).slice(0, i)]?.numeros[String(carteId).slice(i + 1)] || null
}
