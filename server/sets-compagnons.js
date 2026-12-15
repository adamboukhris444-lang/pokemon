// Sets compagnons : sous-sets fusionnés avec leur set principal (Coffre
// Étincelant, Galerie de Dresseurs, Collection Classique…). Une carte d'un
// sous-set s'affiche dans la page de son set principal.
export const COMPANION_SETS = {
  '30th':     '30th-c',     // 30e Anniversaire + Collection Classique (30 réimpressions historiques)
  'sm115':    'sma',        // Destinées Occultes + Coffre Étincelant (Shiny Vault)
  'swsh4.5':  'swsh4.5sv',  // Destinées Radieuses + Coffre Étincelant
  'cel25':    'cel25cc',    // Célébrations + Collection Classique (25 cartes supplémentaires)
  'swsh9':    'swsh9tg',    // Stars Étincelantes + Galerie de Dresseurs (30 cartes TG01-TG30)
  'swsh10':   'swsh10tg',   // Astres Radieux + Galerie de Dresseurs
  'swsh11':   'swsh11tg',   // Origine Perdue + Galerie de Dresseurs
  'swsh12':   'swsh12tg',   // Tempête Argentée + Galerie de Dresseurs
  'swsh12.5': 'swsh12.5gg', // Zénith Suprême + Galerie Galaroise (70 cartes GG01-GG70)
}

// Set principal d'un sous-set (« 30th-c » → « 30th »), ou le set lui-même.
const PARENTS = Object.fromEntries(Object.entries(COMPANION_SETS).map(([p, c]) => [c, p]))
export const setPrincipal = (setId) => PARENTS[setId] || setId

// Set TCGdex d'une carte : « 30th-c-029 » → « 30th-c ».
export const setDeCarte = (carteId) => String(carteId).slice(0, String(carteId).lastIndexOf('-'))
