import fs from 'fs'

// Scans français des cartes promo que TCGdex n'illustre pas (Promos SM, MEP,
// HGSS, DP, Nintendo, Wizards…), relevés sur Poképédia par
// server/dev/scans-promos.mjs. Sans eux, le site affichait le scan anglais.
let scans = {}
try { scans = JSON.parse(fs.readFileSync(new URL('./data/scans-promos.json', import.meta.url), 'utf8')) } catch {}

const vignette = (url) => {
  const m = url.match(/^(https:\/\/www\.pokepedia\.fr\/images)\/(\w\/\w\w)\/(.+)$/)
  return { low: m ? `${m[1]}/thumb/${m[2]}/${m[3]}/300px-${m[3]}` : url, high: url }
}

// { low, high } : vignette de 300 px et scan entier, ou null.
export function scanPromoFr(id) {
  const url = scans[id]
  return url ? vignette(url) : null
}

// Cartes dont TCGdex montre le scan d'une autre version : Générations 28 et
// 73 ont l'illustration pleine image de 28a et 73a (Voltali-EX, Sbire de la
// Team Flare). Scans français de Poképédia, prioritaires sur TCGdex.
const SCANS_CORRIGES = {
  'g1-28': 'https://www.pokepedia.fr/images/a/a0/Carte_G%C3%A9n%C3%A9rations_28.png',
  'g1-73': 'https://www.pokepedia.fr/images/2/26/Carte_G%C3%A9n%C3%A9rations_73.png',
}
export function scanCorrige(id) {
  const url = SCANS_CORRIGES[id]
  return url ? vignette(url) : null
}
