// Client de l'API officielle Cardmarket (v2.0, OAuth 1.0a).
//
// Le site public de Cardmarket bloque les requêtes automatiques (protection
// anti-robot) : l'API est la seule voie autorisée pour lire les prix
// automatiquement. Elle donne les offres d'un produit filtrées par langue
// (idLanguage=2 : français), ce qui sert de cote française.
//
// Accès : sur cardmarket.com, Mon compte > Paramètres > API (application de
// type « Dedicated App » liée au compte). Les 4 clés vont dans .env :
//   CM_APP_TOKEN, CM_APP_SECRET, CM_ACCESS_TOKEN, CM_ACCESS_SECRET
// Tant qu'elles manquent, isConfigured() renvoie false et rien n'est appelé.
import { createHmac, randomBytes } from 'node:crypto'

export const id = 'cardmarket'
const BASE = 'https://api.cardmarket.com/ws/v2.0/output.json'
export const LANGUE_FR = 2

export function isConfigured() {
  return Boolean(process.env.CM_APP_TOKEN && process.env.CM_APP_SECRET && process.env.CM_ACCESS_TOKEN && process.env.CM_ACCESS_SECRET)
}

// Encodage RFC 3986, exigé par OAuth 1.0a.
const enc = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())

// Signature HMAC-SHA1 : méthode, URL sans paramètres, puis tous les paramètres
// (OAuth et ceux de l'adresse) triés et encodés. Exportée pour les tests.
export function signer(methode, urlBase, parametres, secretApp, secretAcces) {
  const paires = Object.entries(parametres).map(([k, v]) => [enc(k), enc(v)])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)))
  const base = `${methode.toUpperCase()}&${enc(urlBase)}&${enc(paires.map(([k, v]) => `${k}=${v}`).join('&'))}`
  return createHmac('sha1', `${enc(secretApp)}&${enc(secretAcces || '')}`).update(base).digest('base64')
}

function entete(methode, url) {
  const u = new URL(url)
  const base = u.origin + u.pathname
  const oauth = {
    oauth_consumer_key: process.env.CM_APP_TOKEN,
    oauth_token: process.env.CM_ACCESS_TOKEN,
    oauth_nonce: randomBytes(16).toString('hex'),
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_version: '1.0',
  }
  const tous = { ...oauth, ...Object.fromEntries(u.searchParams) }
  const signature = signer(methode, base, tous, process.env.CM_APP_SECRET, process.env.CM_ACCESS_SECRET)
  // Cardmarket exige le « realm » : l'adresse appelée, sans ses paramètres.
  return 'OAuth ' + [['realm', base], ...Object.entries(oauth), ['oauth_signature', signature]]
    .map(([k, v]) => `${k}="${k === 'realm' ? v : enc(v)}"`).join(', ')
}

export class ErreurCardmarket extends Error {
  constructor(statut, message) { super(message); this.statut = statut }
}

// Compteur de requêtes du jour : l'API limite le nombre d'appels quotidiens.
const compteur = { jour: null, n: 0 }
export const requetesDuJour = () => (compteur.jour === new Date().toDateString() ? compteur.n : 0)

async function appel(chemin, params = {}) {
  if (!isConfigured()) throw new ErreurCardmarket(0, 'Clés Cardmarket absentes (CM_* dans .env).')
  const url = new URL(BASE + chemin)
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v))
  const jour = new Date().toDateString()
  if (compteur.jour !== jour) { compteur.jour = jour; compteur.n = 0 }
  compteur.n++
  const res = await fetch(url, { headers: { Authorization: entete('GET', url.toString()), Accept: 'application/json' } })
  if (res.status === 204) return null                    // aucun résultat
  if (!res.ok && res.status !== 206) {                   // 206 : résultats partiels, normal
    const texte = await res.text().catch(() => '')
    throw new ErreurCardmarket(res.status, `Cardmarket ${res.status} ${texte.slice(0, 160)}`)
  }
  return res.json()
}

// Identifiant du jeu Pokémon, lu une fois sur l'API.
let idPokemon = null
export async function idJeuPokemon() {
  if (idPokemon) return idPokemon
  const d = await appel('/games')
  const jeu = (d?.game || []).find((g) => /pok/i.test(g.name))
  if (!jeu) throw new ErreurCardmarket(0, 'Jeu Pokémon introuvable sur Cardmarket.')
  idPokemon = jeu.idGame
  return idPokemon
}

// Offres d'un produit en français, du moins cher au plus cher. Jusqu'à 300 :
// les moins chères sont souvent en mauvais état, il en faut assez pour avoir
// aussi des Near Mint (prix par état).
export async function offresFrancaises(idProduct, max = 300) {
  const d = await appel(`/articles/${encodeURIComponent(idProduct)}`, { start: 0, maxResults: max, idLanguage: LANGUE_FR })
  return (d?.article || [])
    .filter((a) => (a.language?.idLanguage ?? LANGUE_FR) === LANGUE_FR && !a.isSigned && !a.isAltered && Number(a.price) > 0)
    .map((a) => ({ prix: Number(a.price), etat: a.condition || '', foil: !!a.isFoil, quantite: a.count || 1 }))
    .sort((x, y) => x.prix - y.prix)
}

// Recherche d'un produit par nom (pour les produits scellés, qui n'ont pas
// d'identifiant Cardmarket connu à l'avance).
export async function chercherProduits(texte, idLanguage = LANGUE_FR) {
  const d = await appel('/products/find', { search: texte, exact: false, idGame: await idJeuPokemon(), idLanguage, start: 0, maxResults: 20 })
  return (d?.product || []).map((p) => ({
    idProduct: p.idProduct, nom: p.locName || p.enName, nomEn: p.enName, categorie: p.categoryName || '', extension: p.expansionName || '',
  }))
}

// États du site (fiche d'un exemplaire en collection) et états Cardmarket
// correspondants. « Gradée » n'a pas d'équivalent : Cardmarket ne cote pas par note.
export const ETATS_CARTE = [
  ['Near Mint', /^(MT|NM)$/i],
  ['Excellent', /^EX$/i],
  ['Bon état', /^GD$/i],
  ['Joué', /^(LP|PL)$/i],
  ['Abîmé', /^PO$/i],
]

// Prix d'un état : l'offre la moins chère (demande utilisateur : « le prix
// minimum en Near Mint » sur Cardmarket), hors « foil » (reverse) s'il existe
// des offres normales. nb = nombre d'offres dans cet état, min/max leur écart.
function offreMinimum(base) {
  const normales = base.filter((o) => !o.foil)
  if (normales.length) base = normales
  const prix = base.map((o) => Number(o.prix)).filter((p) => p > 0).sort((a, b) => a - b)
  if (!prix.length) return null
  return { prix: Math.round(prix[0] * 100) / 100, nb: prix.length, min: prix[0], max: prix.at(-1) }
}

// Prix de chaque état du site à partir des offres françaises :
// { 'Near Mint': { prix, nb, min, max }, 'Bon état': {…}, … } ; un état sans
// offre est absent (aucun prix inventé).
export function prixParEtat(offres) {
  const out = {}
  for (const [etat, motif] of ETATS_CARTE) {
    const r = offreMinimum((offres || []).filter((o) => motif.test(String(o.etat || '').trim())))
    if (r) out[etat] = r
  }
  return out
}

// Cote française principale à partir des offres : l'offre Near Mint (Mint ou
// Near Mint) la moins chère ; sans offre Near Mint, la médiane des 5 offres les
// moins chères en bon état (EX), ou de toutes s'il y en a moins de 3.
export function coteDesOffres(offres) {
  if (!offres.length) return null
  const nm = offreMinimum(offres.filter((o) => /^(MT|NM)$/i.test(o.etat)))
  if (nm) return { ...nm, offres: offres.length }
  const bonnes = offres.filter((o) => /^(MT|NM|EX)$/i.test(o.etat))
  let base = bonnes.length >= 3 ? bonnes : offres
  const normales = base.filter((o) => !o.foil)
  if (normales.length >= 3) base = normales
  const prix = base.map((o) => o.prix).sort((a, b) => a - b).slice(0, 5)
  const m = prix.length % 2 ? prix[(prix.length - 1) / 2] : (prix[prix.length / 2 - 1] + prix[prix.length / 2]) / 2
  return { prix: Math.round(m * 100) / 100, nb: prix.length, min: prix[0], max: prix.at(-1), offres: offres.length }
}

// Compatibilité avec update-prices.js (cote d'un item par son nom).
export async function getPrice(query) {
  const [p] = await chercherProduits(query)
  if (!p) return null
  const c = coteDesOffres(await offresFrancaises(p.idProduct))
  return c ? { price: c.prix, samples: c.nb, min: c.min, max: c.max } : null
}
