// Source de prix eBay via la Browse API officielle.
//
// Auth : OAuth2 "client credentials" (App token), gratuit.
//   1. Créez une app sur https://developer.ebay.com (production keyset)
//   2. Récupérez App ID (Client ID) + Cert ID (Client Secret)
//   3. Renseignez EBAY_CLIENT_ID / EBAY_CLIENT_SECRET dans .env
//
// La Browse API renvoie des ANNONCES ACTIVES (pas les ventes conclues).
// On calcule la médiane des prix pour limiter l'effet des annonces extrêmes.

const TOKEN_URL = 'https://api.ebay.com/identity/v1/oauth2/token'
const SEARCH_URL = 'https://api.ebay.com/buy/browse/v1/item_summary/search'
const MARKETPLACE = process.env.EBAY_MARKETPLACE || 'EBAY_FR'

let cachedToken = null
let tokenExpiry = 0

async function getAppToken() {
  const id = process.env.EBAY_CLIENT_ID
  const secret = process.env.EBAY_CLIENT_SECRET
  if (!id || !secret) throw new Error('EBAY_CLIENT_ID / EBAY_CLIENT_SECRET manquants')

  if (cachedToken && Date.now() < tokenExpiry - 60_000) return cachedToken

  const basic = Buffer.from(`${id}:${secret}`).toString('base64')
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope',
  })
  if (!res.ok) throw new Error(`eBay token HTTP ${res.status}: ${await res.text()}`)

  const data = await res.json()
  cachedToken = data.access_token
  tokenExpiry = Date.now() + data.expires_in * 1000
  return cachedToken
}

function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export const id = 'ebay'

export function isConfigured() {
  return Boolean(process.env.EBAY_CLIENT_ID && process.env.EBAY_CLIENT_SECRET)
}

// Catégorie eBay « JCC : cartes à l'unité » (Pokémon et autres jeux de cartes).
export const CATEGORIE_CARTES = '183454'

// Une cote française ne doit refléter que des exemplaires français, bruts et
// vendus à l'unité. Les filtres eBay (langue, gradée) reposent sur ce que le
// vendeur a renseigné : le titre sert de second filet.
// Mot entier, accents compris : \b ne connaît que l'ASCII et raterait « Gradé ».
const mots = (motif) => new RegExp(String.raw`(?<![\p{L}\d])(?:${motif})(?![\p{L}\d])`, 'iu')
const TITRE_ETRANGER = mots('japan(?:ese)?|japonaise?|jap|jpn?|english|anglaise?|eng|korean|coréen(?:ne)?|coreen(?:ne)?|chinese|chinoise?|deutsch|allemande?|italien(?:ne)?|italian|espagnole?|tha[iï]|thaïlandaise?|thailandaise?|indon[ée]sien(?:ne)?|indonesian')
const TITRE_GRADEE = mots('psa|pca|cgc|cgg|bgs|beckett|collect ?aura|sfg|gradée?s?|gradee?s?|graded|note \d+')
const TITRE_HORS_SUJET = mots('lot|proxy|custom|fake|repro|fan ?art|orica')

export function titreAccepte(titre) {
  return !TITRE_ETRANGER.test(titre) && !TITRE_GRADEE.test(titre) && !TITRE_HORS_SUJET.test(titre)
}

// ── Cartes gradées ───────────────────────────────────────────────────────────
// Une cote « PSA 10 » ne retient que les ventes françaises dont le titre cite
// cette société suivie de cette note exacte : ni une autre note (PSA 9), ni une
// autre société, ni une version brute.
export const SOCIETES_GRADEES = {
  PSA: 'psa',
  CGC: 'cgc',
  BGS: 'bgs|beckett',
  PCA: 'pca',
  'Collect Aura': 'collect ?aura',
  SGC: 'sgc',
  Ace: 'ace(?: grading)?',
}
export const NOTES_GRADEES = ['10', '9,5', '9', '8,5', '8', '7', '6', '5', '4', '3', '2', '1']

// « PSA » + « 10 » → « PSA 10 » ; null si la société ou la note n'existe pas.
export function gradationValide(societe, note) {
  const n = String(note ?? '').trim().replace('.', ',')
  if (!SOCIETES_GRADEES[societe] || !NOTES_GRADEES.includes(n)) return null
  return `${societe} ${n}`
}

export function titreGradeAccepte(titre, gradation) {
  const m = String(gradation || '').match(/^(.+) (\d+(?:,\d)?)$/)
  if (!m || !SOCIETES_GRADEES[m[1]]) return false
  const t = String(titre || '')
  if (TITRE_ETRANGER.test(t) || TITRE_HORS_SUJET.test(t)) return false
  // Une autre société dans le titre : comparaison impossible.
  for (const [nom, motif] of Object.entries(SOCIETES_GRADEES)) {
    if (nom !== m[1] && mots(motif).test(t)) return false
  }
  // Société, puis la note (quelques mots possibles : « PSA Gem Mint 10 ») ;
  // 9,5 s'écrit aussi 9.5 ; 10 ne doit pas être le début de 10,5 ni 9 de 9,5.
  const note = m[2].replace(',', '[.,]')
  const re = new RegExp(String.raw`(?<![\p{L}\d])(?:${SOCIETES_GRADEES[m[1]]})(?!\p{L})[^\d]{0,20}(?<![\d.,])${note}(?![\d]|[.,]\d)`, 'iu')
  return re.test(t)
}

// Gradation annoncée par un titre (« … PCA 9.5 » → « PCA 9,5 ») ; null si le
// titre n'en porte pas, en porte plusieurs, ou n'est pas accepté (autre
// langue, lot…). Sert au relevé de toutes les notes d'une carte en une recherche.
export function gradationDuTitre(titre) {
  const t = String(titre || '')
  const trouvees = new Set()
  for (const [nom, motif] of Object.entries(SOCIETES_GRADEES)) {
    const re = new RegExp(String.raw`(?<![\p{L}\d])(?:${motif})(?!\p{L})[^\d]{0,20}(?<![\d.,])(\d+(?:[.,]\d)?)(?![\d]|[.,]\d)`, 'giu')
    for (const m of t.matchAll(re)) {
      const g = gradationValide(nom, m[1])
      if (g) trouvees.add(g)
    }
  }
  if (trouvees.size !== 1) return null
  const g = [...trouvees][0]
  return titreGradeAccepte(t, g) ? g : null
}

// Le titre sans ses mentions « société + note », pour y chercher le numéro de la carte.
const NOTE_GRADEE = new RegExp(String.raw`(?<![\p{L}\d])(?:${Object.values(SOCIETES_GRADEES).join('|')})(?!\p{L})[^\d]{0,20}\d+(?:[.,]\d)?`, 'giu')
export function sansNoteGradee(titre) {
  return String(titre || '').replace(NOTE_GRADEE, ' ')
}

// Écarte les prix aberrants (écart interquartile) avant la médiane : un
// vendeur à 999 € ou une annonce à 1 € ne doivent pas déplacer la cote.
// ── Les 3 dernières ventes ───────────────────────────────────────────────────
// Le prix d'un article est la médiane de ses 3 ventes eBay les plus récentes,
// tous relevés confondus : une vente ancienne ou isolée ne pèse plus. Les dates
// viennent du texte eBay (« Vendu le 7 nov. 2026 »).
export const DERNIERES_VENTES = 3
const MOIS = { janv: 0, fevr: 1, mars: 2, avr: 3, mai: 4, juin: 5, juil: 6, aout: 7, sept: 8, oct: 9, nov: 10, dec: 11 }
export function dateVente(texte) {
  const m = String(texte || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})/)
  if (!m) return null
  const mois = MOIS[m[2].slice(0, 4)] ?? MOIS[m[2].slice(0, 3)] ?? MOIS[m[2]]
  return mois === undefined ? null : new Date(Number(m[3]), mois, Number(m[1])).getTime()
}
const mediane3 = (prix) => {
  const t = [...prix].sort((a, b) => a - b)
  return t.length % 2 ? t[(t.length - 1) / 2] : (t[t.length / 2 - 1] + t[t.length / 2]) / 2
}
// releves : [{ ventes: [{ prix, date, titre }], created_at }], du plus récent au plus ancien.
export function dernieresVentes(releves) {
  const vues = new Set(), toutes = []
  releves.forEach((r, ir) => (r.ventes || []).forEach((v, iv) => {
    const prix = Number(v.prix)
    if (!(prix > 0)) return
    const cle = `${v.titre}|${prix}|${v.date}`
    if (vues.has(cle)) return
    vues.add(cle)
    // Sans date lisible : la date du relevé, et l'ordre de la page eBay.
    toutes.push({ prix, quand: dateVente(v.date) ?? new Date(r.created_at).getTime(), ordre: ir * 1000 + iv })
  }))
  if (!toutes.length) return null
  // Prix aberrants écartés quand l'historique suffit (5 ventes ou plus) : une
  // enchère partie à 1 € (port facturé à part) ou un lot mal titré ne doivent
  // pas faire partie des 3 dernières ventes.
  // Seuil bas tiré du 3e quartile : un vendeur qui enchaîne les enchères à 1 €
  // peut tirer la médiane elle-même vers le bas.
  if (toutes.length >= 5) {
    const tries = toutes.map((v) => v.prix).sort((a, b) => a - b)
    const m = mediane3(tries), q3 = tries[Math.floor((tries.length - 1) * 0.75)]
    const gardees = toutes.filter((v) => v.prix >= q3 * 0.4 && v.prix <= m * 2.5)
    // Historique trop dispersé pour trancher : on garde tout plutôt que rien.
    if (gardees.length >= DERNIERES_VENTES) {
      toutes.length = 0
      toutes.push(...gardees)
    }
  }
  toutes.sort((a, b) => b.quand - a.quand || a.ordre - b.ordre)
  const dernieres = toutes.slice(0, DERNIERES_VENTES).map((v) => v.prix)
  const avant = toutes.slice(DERNIERES_VENTES, DERNIERES_VENTES * 2).map((v) => v.prix)
  const mediane = Math.round(mediane3(dernieres) * 100) / 100
  const precedente = avant.length ? mediane3(avant) : null
  return {
    mediane, nb: dernieres.length, total: toutes.length,
    min: Math.min(...dernieres), max: Math.max(...dernieres),
    derniere: new Date(toutes[0].quand).toISOString(),
    variation: precedente ? (mediane - precedente) / precedente : null,
    // Les ventes retenues, de la plus récente à la plus ancienne (pages des cartes).
    ventes: toutes.slice(0, DERNIERES_VENTES).map((v) => ({ prix: v.prix, date: new Date(v.quand).toISOString() })),
  }
}

export function medianeRobuste(prix) {
  const tries = [...prix].sort((a, b) => a - b)
  if (tries.length < 5) return { prix: median(tries), retenus: tries }
  const q = (p) => tries[Math.floor((tries.length - 1) * p)]
  const [q1, q3] = [q(0.25), q(0.75)]
  const marge = (q3 - q1) * 1.5
  const retenus = tries.filter((n) => n >= q1 - marge && n <= q3 + marge)
  return { prix: median(retenus), retenus }
}

export function urlRecherche(query, { carte = false } = {}) {
  const params = new URLSearchParams({ q: query, limit: '100', filter: 'buyingOptions:{FIXED_PRICE},priceCurrency:EUR' })
  if (carte) {
    // Noms d'aspects localisés : ce sont ceux de la place de marché EBAY_FR.
    params.set('category_ids', CATEGORIE_CARTES)
    params.set('aspect_filter', `categoryId:${CATEGORIE_CARTES},Langue:{Français},Gradée:{Non}`)
  }
  return `${SEARCH_URL}?${params}`
}

// Médiane des annonces à prix fixe en cours, exemplaires français non gradés.
// La Browse API ne donne pas les ventes conclues (réservées à l'API Marketplace
// Insights, sur agrément d'eBay) : c'est un prix demandé, pas un prix payé.
// `carte` : active les filtres de catégorie, langue et gradation.
// Renvoie { price, samples, min, max } ou null sous 3 annonces exploitables.
export async function getPrice(query, { carte = false } = {}) {
  const token = await getAppToken()
  const res = await fetch(urlRecherche(query, { carte }), {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-EBAY-C-MARKETPLACE-ID': MARKETPLACE,
    },
  })
  if (!res.ok) throw new Error(`eBay search HTTP ${res.status}: ${await res.text()}`)

  const data = await res.json()
  const prices = (data.itemSummaries || [])
    .filter((it) => titreAccepte(it.title || ''))
    .map((it) => Number(it.price?.value))
    .filter((n) => Number.isFinite(n) && n > 0)

  if (prices.length < 3) return null
  const { prix, retenus } = medianeRobuste(prices)
  return { price: Number(prix.toFixed(2)), samples: retenus.length, min: retenus[0], max: retenus.at(-1) }
}
