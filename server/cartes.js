// Cote du marché d'une carte : prix Cardmarket et TCGplayer fournis par TCGdex,
// liens de recherche Cardmarket / eBay, et cours issu de notre propre Bourse.
//
// TCGdex agrège quotidiennement le guide des prix Cardmarket (moyennes 1, 7 et
// 30 jours, tendance, plus bas). Le « prix actuel » retenu est la moyenne 7 j :
// la moyenne 1 j repose souvent sur une ou deux ventes, la 30 j réagit trop
// tard. La variation la compare à la moyenne 30 j.
import { Router } from 'express'
import { pool } from './db.js'
import { produitKey, LANGUE_COTEE } from './marketplace.js'
import * as ebay from './sources/ebay.js'
import { coteDesOffres, prixParEtat } from './sources/cardmarket.js'
import { corrigerVersion, ensureVersionsTables, lienPageCardmarket, cheminConstruit } from './cardmarket-versions.js'
import { authMiddleware } from './auth.js'

export const cartesRouter = Router()

const TTL = 6 * 60 * 60 * 1000
const cache = new Map()

export async function ensureCartesTables() {
  await ensureVersionsTables()
  await pool.query(`
    -- Relevés des ventes conclues eBay, envoyés par le bouton depuis la page eBay
    -- du membre (le serveur ne peut pas la lire : connexion requise et requêtes
    -- automatiques bloquées). Chaque relevé garde les ventes retenues.
    CREATE TABLE IF NOT EXISTS ebay_releve (
      id          serial PRIMARY KEY,
      carte_id    varchar(60) NOT NULL,
      user_id     integer REFERENCES user_account(id) ON DELETE SET NULL,
      mediane     numeric(10,2) NOT NULL,
      nb          integer NOT NULL,
      min         numeric(10,2),
      max         numeric(10,2),
      ecartees    integer NOT NULL DEFAULT 0,
      ventes      jsonb NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS ebay_releve_carte_idx ON ebay_releve(carte_id, created_at DESC);
    -- Version gradée relevée (« PSA 10 ») ; NULL pour la carte brute. Les cotes
    -- brute et gradées ne se mélangent jamais.
    ALTER TABLE ebay_releve ADD COLUMN IF NOT EXISTS gradation varchar(30);
    -- Relevés Cardmarket des offres en français (?language=2), envoyés par le
    -- bouton depuis la page produit du membre : Cardmarket bloque les requêtes
    -- automatiques du serveur.
    CREATE TABLE IF NOT EXISTS cardmarket_releve (
      id          serial PRIMARY KEY,
      carte_id    varchar(60) NOT NULL,
      user_id     integer REFERENCES user_account(id) ON DELETE SET NULL,
      prix        numeric(10,2) NOT NULL,
      nb          integer NOT NULL,
      min         numeric(10,2),
      max         numeric(10,2),
      offres      jsonb NOT NULL,
      url         text,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS cardmarket_releve_carte_idx ON cardmarket_releve(carte_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS carte_prix (
      id         varchar(60) PRIMARY KEY,
      data       jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`)
}

const num = (v) => (typeof v === 'number' && v > 0 ? v : null)

function normaliserCardmarket(cm) {
  if (!cm) return null
  const actuel = num(cm.avg7) ?? num(cm.avg1) ?? num(cm.trend) ?? num(cm.avg)
  if (!actuel) return null
  const ref = num(cm.avg30)
  return {
    actuel,
    variation: ref ? (actuel - ref) / ref : null,
    plusBas: num(cm.low),
    tendance: num(cm.trend),
    moyenne1: num(cm.avg1),
    moyenne7: num(cm.avg7),
    moyenne30: ref,
    // Ordre chronologique pour la mini-courbe : il y a 30 j, 7 j, hier.
    historique: [ref, num(cm.avg7), num(cm.avg1)].filter(Boolean),
    idProduct: cm.idProduct || null,
    chemin: cm.chemin || null,
    majLe: cm.updated || null,
  }
}

function normaliserTcgplayer(tp) {
  if (!tp) return null
  const variante = Object.entries(tp).find(([k, v]) => k !== 'unit' && k !== 'updated' && v && typeof v === 'object' && (v.marketPrice || v.midPrice))
  if (!variante) return null
  const [nom, v] = variante
  return { variante: nom, prix: v.marketPrice || v.midPrice, plusBas: v.lowPrice || null, productId: v.productId || null, majLe: tp.updated || null }
}

// Recherche eBay restreinte aux cartes à l'unité françaises non gradées. Les
// valeurs d'aspect sont encodées deux fois : c'est le format qu'emploie eBay
// dans ses propres liens de filtres (vérifié sur ebay.fr).
function lienEbay(q, { gradee = false } = {}) {
  const aspect = (v) => encodeURIComponent(encodeURIComponent(v))
  return `https://www.ebay.fr/sch/${ebay.CATEGORIE_CARTES}/i.html?_nkw=${encodeURIComponent(q)}`
    // Gradée : pas de filtre « Gradée : Oui », que beaucoup de vendeurs ne
    // renseignent pas ; la société et la note sont dans la recherche.
    + `&${aspect('Langue')}=${aspect('Français')}${gradee ? '' : `&${aspect('Gradée')}=${aspect('Non')}`}`
}
const PARAMS_VENDUS = '&LH_Sold=1&LH_Complete=1&LH_PrefLoc=1'

// Page produit Cardmarket, offres en français uniquement (language=2 : c'est
// le code de Cardmarket, « FR » n'est pas reconnu). L'identifiant produit vient
// de TCGdex ; sans lui, recherche par nom anglais.
function lienCardmarketFr(c) {
  // Page publique de la carte quand on la connaît, sinon recherche Cardmarket
  // par nom. Jamais le lien par idProduct : sans être connecté à Cardmarket,
  // il répond « Please login and retry. ».
  // La recherche Cardmarket demande une connexion ; la page produit s'ouvre
  // sans compte, filtrée sur les offres en français (language=2).
  const page = lienPageCardmarket(c.cardmarket?.chemin)
  if (page) return `${page}?language=2`
  const base = c.liens?.cardmarket || ''
  return base || null
}

async function fetchJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'PokeStars/1.0' } })
  if (!r.ok) throw new Error(`TCGdex ${r.status}`)
  return r.json()
}

// Infos d'une extension (code officiel imprimé : « BKT », « MEW »…), une
// requête TCGdex par extension pour toute la session.
const setsInfos = new Map()
function infosSet(setId) {
  if (!setsInfos.has(setId)) {
    setsInfos.set(setId, fetchJson(`https://api.tcgdex.net/v2/fr/sets/${encodeURIComponent(setId)}`)
      .then((s) => ({ codeOfficiel: s.abbreviation?.official || s.tcgOnline || null }))
      .catch(() => { setsInfos.delete(setId); return {} }))
  }
  return setsInfos.get(setId)
}
const NOMS_VARIANTES = { normal: 'Normale', reverse: 'Reverse', holo: 'Holo', firstEdition: 'Édition 1', wPromo: 'Promo W' }

async function construire(id) {
  const [fr, en] = await Promise.all([
    fetchJson(`https://api.tcgdex.net/v2/fr/cards/${encodeURIComponent(id)}`),
    fetchJson(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(id)}`).catch(() => null),
  ])
  const total = fr.set?.cardCount?.official
  const numero = total && /^\d+$/.test(fr.localId) ? `${fr.localId}/${total}` : fr.localId
  const qEbay = `${fr.name} ${numero}`
  const nomEn = en?.name || fr.name
  const tcgplayer = normaliserTcgplayer(fr.pricing?.tcgplayer)
  // Prix français : seulement si les clés eBay sont configurées (sinon null).
  let ebayFr = null
  if (ebay.isConfigured()) {
    try { ebayFr = await ebay.getPrice(qEbay, { carte: true }) } catch (err) { console.warn('[cartes] eBay :', err.message) }
  }
  const codeOfficiel = (await infosSet(fr.set?.id || id.slice(0, id.lastIndexOf('-')))).codeOfficiel || null
  let cm = await corrigerVersion(fr, en, fr.pricing?.cardmarket, {
    cartesDuSet, carteEn: (id) => fetchJson(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(id)}`),
  })
  // Page publique inconnue de pokemontcg.io (extensions récentes) : construite.
  if (cm?.idProduct && !cm.chemin) {
    const chemin = await cheminConstruit({ idProduct: cm.idProduct, numero: fr.localId, nomExtension: en?.set?.name, code: codeOfficiel }).catch(() => null)
    if (chemin) cm = { ...cm, chemin }
  }
  return {
    id: fr.id,
    nom: fr.name,
    numero,
    rarete: fr.rarity || null,
    illustrateur: fr.illustrator || null,
    // Identification officielle (imprimée sur la carte) : code d'extension,
    // lettre de régulation et variantes existantes.
    codeOfficiel,
    regulation: fr.regulationMark || null,
    variantes: Object.entries(fr.variants || {}).filter(([, v]) => v === true).map(([k]) => NOMS_VARIANTES[k] || k),
    extension: fr.set?.name || null,
    logoExtension: fr.set?.logo ? `${fr.set.logo}.png` : null,
    // Identifiant Cardmarket ramené à la bonne version de la carte (TCGdex
    // donne parfois celui d'une autre version : voir cardmarket-versions.js).
    cardmarket: normaliserCardmarket(cm),
    tcgplayer,
    ebayFr,
    liens: {
      cardmarket: `https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=${encodeURIComponent(nomEn)}`,
      ebay: lienEbay(qEbay),
      ebayVendus: `${lienEbay(qEbay)}&LH_Sold=1&LH_Complete=1&LH_PrefLoc=1`,
      tcgplayer: tcgplayer?.productId ? `https://www.tcgplayer.com/product/${tcgplayer.productId}` : null,
    },
  }
}

// Cache mémoire, puis base (survit aux redémarrages), puis TCGdex.
async function prixCarte(id) {
  const hit = cache.get(id)
  if (hit && Date.now() - hit.at < TTL) return hit.data
  try {
    const { rows } = await pool.query(
      `SELECT data, updated_at FROM carte_prix WHERE id = $1 AND updated_at > now() - interval '6 hours'
         AND data ? 'ebayFr'`, [id]
    )
    if (rows[0]) {
      cache.set(id, { at: new Date(rows[0].updated_at).getTime(), data: rows[0].data })
      return rows[0].data
    }
  } catch {}
  const data = await construire(id)
  cache.set(id, { at: Date.now(), data })
  pool.query(
    `INSERT INTO carte_prix (id, data, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (id) DO UPDATE SET data = $2, updated_at = now()`, [id, data]
  ).catch(() => {})
  return data
}

// Cours de la carte sur notre propre marketplace, s'il existe.
async function bourseInterne(c) {
  const key = produitKey({ nom: c.nom, categorie: 'Carte', set_extension: c.extension, numero_carte: c.numero.split('/')[0] })
  const keyComplet = produitKey({ nom: c.nom, categorie: 'Carte', set_extension: c.extension, numero_carte: c.numero })
  const { rows: [r] } = await pool.query(`
    SELECT (array_agg(prix ORDER BY conclue_at DESC))[1] AS dernier, count(*)::int AS nb_ventes,
           (SELECT min(prix) FROM annonce WHERE produit_key = ANY($1) AND statut = 'active' AND langue = $2) AS meilleure_offre,
           (SELECT count(*)::int FROM annonce WHERE produit_key = ANY($1) AND statut = 'active' AND langue = $2) AS nb_offres
    FROM vente WHERE produit_key = ANY($1) AND statut = 'conclue' AND langue = $2`, [[key, keyComplet], LANGUE_COTEE])
  return { produit_key: key, ...r }
}

// Prix eBay d'une carte : médiane de ses 3 ventes les plus récentes, tous
// relevés confondus (voir dernieresVentes).
// gradation : null pour la carte brute, « PSA 10 » pour cette version gradée.
async function releves(ids, gradation = null) {
  const { rows } = await pool.query(
    `SELECT carte_id, ventes, created_at FROM ebay_releve WHERE carte_id = ANY($1) AND gradation IS NOT DISTINCT FROM $2
     ORDER BY created_at DESC, id DESC`, [ids, gradation])
  const parCarte = {}
  for (const r of rows) (parCarte[r.carte_id] ||= []).push(r)
  const out = {}
  for (const [id, rel] of Object.entries(parCarte)) {
    const d = ebay.dernieresVentes(rel)
    if (d) out[id] = { ...d, le: rel[0].created_at }
  }
  return out
}

// ── Prix retenu d'une carte ──────────────────────────────────────────────────
// Trois sources, dans l'ordre :
//   1. Cardmarket FR : l'offre Near Mint en français la moins chère (relevé par
//      favori ou API), choisie en premier à la demande de l'utilisateur ;
//   2. eBay FR, ventes conclues : la médiane des 3 dernières ventes ;
//   3. Cardmarket, guide des prix (toutes langues, via TCGdex) : sert de garde-fou.
// Avec 1 à 3 ventes eBay seulement, une vente isolée peut gonfler le prix (une
// carte à 1 € vendue une fois 10 €). Si la médiane dépasse nettement la
// référence Cardmarket, elle est écartée (plus du double) ou ramenée vers la
// référence (pondération selon le nombre de ventes).
export const VENTES_FIABLES = ebay.DERNIERES_VENTES
// Extensions dont le prix d'une carte suit d'abord ses ventes eBay (voir prixCartes).
// Tout le bloc Méga-Évolution (me01 à me06, dont Héros Transcendants me02.5),
// 30ᵉ Anniversaire (30th) et sa Collection Classique (30th-c), demande de
// l'utilisateur. Les promos (mep) et énergies (mee) restent sur Cardmarket.
const SETS_COTES_SUR_VENTES = /^(me\d+(\.\d+)?|30th)-/

// Prix des offres Première édition et Édition 2 d'un relevé, quand il a des
// offres Première édition ; null sinon.
function prixParEdition(offres) {
  const ed1 = offres.filter((o) => o.ed1), ed2 = offres.filter((o) => !o.ed1)
  if (!ed1.length) return null
  const cote = (l) => (l.length ? coteDesOffres(l.map((o) => ({ prix: Number(o.prix), etat: o.etat, foil: false })))?.prix ?? null : null)
  return { ed1: cote(ed1), ed2: cote(ed2) }
}

async function relevesCardmarket(ids) {
  const { rows } = await pool.query(`
    SELECT carte_id, prix, nb, min, max, created_at, url, rang, CASE WHEN rang = 1 THEN offres END AS offres FROM (
      SELECT *, row_number() OVER (PARTITION BY carte_id ORDER BY created_at DESC, id DESC) AS rang
      FROM cardmarket_releve WHERE carte_id = ANY($1)
    ) r WHERE rang <= 2`, [ids])
  const out = {}
  for (const r of rows) (out[r.carte_id] ||= [])[r.rang - 1] = r
  return Object.fromEntries(Object.entries(out).map(([id, [d, prec]]) => [id, {
    prix: Number(d.prix), nb: d.nb, min: Number(d.min), max: Number(d.max), le: d.created_at, url: d.url,
    variation: prec ? (d.prix - prec.prix) / prec.prix : null,
    // Prix de chaque état (Near Mint, Excellent, Bon état…), tirés des offres
    // relevées ; vide pour les anciens relevés qui ne gardaient pas les offres.
    // État : sur les offres Édition 2 quand il y en a (l'Édition 1 a son propre prix).
    parEtat: Array.isArray(d.offres) ? prixParEtat(d.offres.some((o) => !o.ed1) ? d.offres.filter((o) => !o.ed1) : d.offres) : {},
    parEdition: Array.isArray(d.offres) ? prixParEdition(d.offres) : null,
  }]))
}

// Guide des prix Cardmarket lu dans le cache TCGdex (quel que soit son âge :
// c'est une référence, pas un prix affiché tel quel). Les cartes absentes du
// cache sont lues sur TCGdex, 10 à la fois.
async function guidesCardmarket(ids, { completer = true } = {}) {
  const { rows } = await pool.query(`SELECT id, data->'cardmarket' AS cm FROM carte_prix WHERE id = ANY($1)`, [ids])
  const out = Object.fromEntries(rows.filter((r) => r.cm).map((r) => [r.id, r.cm]))
  if (completer) {
    const manquants = ids.filter((id) => !rows.some((r) => r.id === id))
    let i = 0
    await Promise.all(Array.from({ length: 10 }, async () => {
      while (i < manquants.length) {
        const id = manquants[i++]
        try { const c = await prixCarte(id); if (c.cardmarket) out[id] = c.cardmarket } catch {}
      }
    }))
  }
  return out
}
const refGuide = (cm) => (cm ? Number(cm.moyenne30 || cm.actuel || cm.tendance) || null : null)

// Rareté d'une carte telle que TCGdex la donne en français (« Commune »,
// « Double rare », « Illustration spéciale rare »…), via le même cache.
export async function rareteCarte(id) {
  const c = await prixCarte(id)
  return c?.rarete || null
}

// ── Cartes alternatives ──────────────────────────────────────────────────────
// TCGdex ne distingue explicitement que les alternatives Écarlate et Violet
// (« Illustration spéciale rare »). Avant, une V full art et une V alternative
// sont toutes deux « Ultra Rare », une VMAX alternative et une VMAX arc-en-ciel
// toutes deux « Magnifique rare ». Ce qui les sépare (vérifié sur Évolution
// Céleste, Tempête Argentée, Éclipse Cosmique, Duo de Choc…) :
//   - full art : illustrateur « 5ban Graphics » ;
//   - arc-en-ciel / gold : même dessin, donc même illustrateur que la carte
//     normale du Pokémon dans l'extension ;
//   - alternative : un artiste nommé, différent de celui de la carte normale.
// Limité aux Pokémon V, VMAX, VSTAR, GX (dont les Escouades) et EX : les
// dresseurs full art sont aussi des « Ultra Rare » d'artistes nommés.
// Séries antérieures à Soleil et Lune (identifiants TCGdex de leurs extensions).
const ERES_SANS_ALTERNATIVE = /^(base|gym|neo|lc|ecard|ex|pop|dp|pl|hgss|col|bw|xy|g1|dc1)\d*/
const RARETES_ALT_POSSIBLES = new Set(['Ultra Rare', 'Magnifique rare', 'Holo Rare V', 'Holo Rare VMAX', 'Holo Rare VSTAR'])
const SUFFIXE_ALT = /(?:^|[\s-])(V|VMAX|VSTAR|V-ASTRO|GX|EX)$/
const setsCartes = new Map()
async function cartesDuSet(setId) {
  if (!setsCartes.has(setId)) {
    setsCartes.set(setId, fetchJson(`https://api.tcgdex.net/v2/fr/sets/${encodeURIComponent(setId)}`)
      .then((s) => s.cards || []).catch(() => { setsCartes.delete(setId); return [] }))
  }
  return setsCartes.get(setId)
}
const numeroDe = (localId) => Number(String(localId).replace(/\D/g, '')) || Infinity

// ── Full art ─────────────────────────────────────────────────────────────────
// Pokémon EX / ex / GX / V… : dans une extension, la carte normale porte le
// plus petit numéro ; ses autres versions, hors alternative et hors gold
// (Hyper rare, arc-en-ciel…), sont les full art. Vérifié sur Explorateurs
// Obscurs (Entei-EX 13 → 103), XY (Florizarre EX 1 → 141), 151 (Dracaufeu-ex
// 6 → 183). Les EX de Noir et Blanc normales sont « Rare » chez TCGdex, les
// EX de XY toutes « Ultra Rare » : seule la position dans le set les distingue.
const SUFFIXE_FA = /(?:^|[\s-])(V|VMAX|VSTAR|V-ASTRO|GX|EX|ex)$/
const RARETES_NORMALES = new Set(['Commune', 'Peu Commune', 'Rare', 'Holo Rare', 'Rare Holo', 'Double rare', 'Holo Rare V', 'Holo Rare VMAX', 'Holo Rare VSTAR'])
const RARETES_GOLD = new Set(['Hyper rare', 'Méga Hyper Rare', 'Magnifique rare', 'Chromatique ultra rare', 'Shiny rare V', 'Shiny rare VMAX'])

export async function infosRarete(id) {
  const r = await alternativeDe(id)
  if (!r.rarete || r.alternative || RARETES_GOLD.has(r.rarete)) return { ...r, fullArt: false }
  const c = await prixCarte(id)
  if (!SUFFIXE_FA.test(c?.nom || '')) return { ...r, fullArt: false }
  // Une rareté de carte normale n'est jamais une full art, même en double
  // exemplaire dans le set (Pikachu-ex n° 053 et 054 du 30e Anniversaire).
  if (RARETES_NORMALES.has(r.rarete)) return { ...r, fullArt: false }
  const normale = await carteNormale(id, c.nom)
  return { ...r, fullArt: !!normale && normale.id !== id }
}

// Carte normale d'un Pokémon dans une extension : la plus petite par numéro.
async function carteNormale(id, nom) {
  const setId = id.slice(0, id.lastIndexOf('-'))
  return (await cartesDuSet(setId))
    .filter((x) => x.name === nom)
    .sort((a, b) => numeroDe(a.localId) - numeroDe(b.localId))[0] || null
}

async function alternativeDe(id) {
  const c = await prixCarte(id)
  const rarete = c?.rarete || null
  if (!rarete) return { rarete: null, alternative: false }
  if (rarete === 'Illustration spéciale rare') return { rarete, alternative: true }
  if (!RARETES_ALT_POSSIBLES.has(rarete) || !SUFFIXE_ALT.test(c.nom || '')) return { rarete, alternative: false }
  if (!c.illustrateur || /5ban/i.test(c.illustrateur)) return { rarete, alternative: false }
  // Pas d'alternatives avant Soleil et Lune : en XY, les full art sont aussi
  // signées par des artistes nommés (Florizarre EX n° 141, Ryo Ueda).
  if (ERES_SANS_ALTERNATIVE.test(id)) return { rarete, alternative: false }
  // Carte normale du même Pokémon : le plus petit numéro du set. Si c'est
  // celle-ci, ce n'est pas une alternative.
  const normale = await carteNormale(id, c.nom)
  if (!normale || normale.id === id) return { rarete, alternative: false }
  // « Ultra Rare » hors carte normale et hors 5ban : alternative (les full art
  // sont toutes 5ban ; TCGdex donne parfois à l'alternative le même illustrateur
  // que la carte normale, comme Reshiram et Zekrom GX n° 222).
  if (rarete === 'Ultra Rare') return { rarete, alternative: true }
  // « Magnifique rare » : l'arc-en-ciel reprend le dessin de la carte normale.
  const n = await prixCarte(normale.id).catch(() => null)
  return { rarete, alternative: !!n?.illustrateur && n.illustrateur !== c.illustrateur }
}

export async function prixCartes(ids, options) {
  const [eb, cmFr, guides] = await Promise.all([releves(ids), relevesCardmarket(ids), guidesCardmarket(ids, options)])
  const out = {}
  for (const id of ids) {
    const e = eb[id], f = cmFr[id], g = guides[id], ref = refGuide(g)
    const base = { ebay: e ? { prix: e.mediane, nb: e.nb } : null, cardmarketFr: f ? { prix: f.prix, nb: f.nb } : null, parEdition: f?.parEdition || null, guide: ref,
      tendance: Number(g?.tendance) || null,
      parEtat: f?.parEtat || {} }
    // Cardmarket d'abord (demande utilisateur) : offres françaises (Near Mint
    // la moins chère), puis guide des prix Cardmarket ; les ventes eBay
    // françaises seulement pour une carte que Cardmarket ne cote pas.
    // Exception, comme pour les produits scellés (guideFiable) : le guide mêle
    // toutes les langues. Si au moins 3 ventes eBay françaises sont plus de 2
    // fois au-dessus (version française bien plus chère : Serpente-Eau ex
    // 205/162 à 40 € au guide, 110 € vendue en français), elles l'emportent.
    // Avec au moins 10 € d'écart : une carte à quelques euros se vend sur eBay
    // à un prix plancher (3,90 € contre 0,78 € chez Cardmarket).
    const guideTrompeur = ref && e && e.nb >= VENTES_FIABLES && e.mediane > ref * 2 && e.mediane - ref > 10
    // Extensions cotées sur les ventes (demande utilisateur, Règne Delta) : la
    // médiane des 3 dernières ventes eBay françaises passe avant Cardmarket.
    // Avec moins de 3 ventes, seulement si elle reste dans un facteur 2 du
    // guide Cardmarket (une vente isolée peut être un lot ou une erreur).
    const parVentes = e && SETS_COTES_SUR_VENTES.test(id)
      && (e.nb >= VENTES_FIABLES || !ref || (e.mediane <= ref * 2 && e.mediane >= ref / 2))
    if (parVentes) { out[id] = { ...base, prix: e.mediane, variation: e.variation, source: 'ebay' }; continue }
    if (f) out[id] ={ ...base, prix: f.prix, variation: f.variation, source: 'cardmarket_fr' }
    else if (guideTrompeur) out[id] = { ...base, prix: e.mediane, variation: e.variation, source: 'ebay' }
    else if (ref) out[id] = { ...base, prix: ref, variation: g.variation ?? null, source: 'cardmarket' }
    else if (e) out[id] = { ...base, prix: e.mediane, variation: e.variation, source: 'ebay' }
    else out[id] = null
    // Prix affiché au catalogue : comme sur le site en ligne (moyenne 30 jours),
    // sauf offre Near Mint française réellement relevée. La cote d'un exemplaire
    // de la collection, elle, suit son état (prixPourEtat).
    const nmReel = out[id]?.parEtat?.['Near Mint']?.prix
    if (nmReel > 0) out[id] = { ...out[id], prix: nmReel, source: 'cardmarket_fr_etat' }
  }
  return out
}

// Prix d'une carte selon l'état de l'exemplaire, Near Mint par défaut.
//   1. Offres Cardmarket en français de cet état, si elles ont été relevées :
//      l'offre la moins chère de cet état (prix réel).
//   2. Sinon, estimation à partir du prix Near Mint : décote habituelle sur
//      Cardmarket pour cet état (ECARTS_ETAT). Le prix Near Mint est l'offre NM
//      relevée, ou à défaut la tendance Cardmarket (ventes récentes, surtout
//      Near Mint), ou à défaut le prix général de la carte.
// Une carte gradée garde le prix général.
export const ECARTS_ETAT = { 'Near Mint': 1, Excellent: 0.75, 'Bon état': 0.6, Joué: 0.45, Abîmé: 0.3 }
const arrondi = (n) => Math.round(n * 100) / 100
// Sans offre Near Mint relevée : tendance Cardmarket (ventes récentes, surtout
// Near Mint ; la moyenne 30 jours mêle tous les états et correspond plutôt à un
// Excellent), sinon prix général de la carte.
function prixNearMint(p, { tendance = p?.tendance, general = p?.prix } = {}) {
  const nm = p?.parEtat?.['Near Mint']
  if (nm?.prix > 0) return { prix: nm.prix, reel: true }
  // La tendance Cardmarket est tirée vers le bas par les exemplaires abîmés ou
  // étrangers bradés (Tyranocif EX n° 91 d'Origines Antiques : tendance 58 €,
  // moyenne 30 jours 137 €, Near Mint à 125 €) : un Near Mint ne vaut jamais
  // moins que la moyenne 30 jours.
  if (tendance > 0 && (p?.source === 'cardmarket' || p?.source === undefined)) {
    return general > tendance ? { prix: general } : { prix: tendance, tendance: true }
  }
  return general > 0 ? { prix: general } : null
}
export function prixPourEtat(p, etat) {
  const etatEx = etat || 'Near Mint'
  const e = p?.parEtat?.[etatEx]
  if (e?.prix > 0) return { prix: e.prix, source: 'cardmarket_fr_etat' }
  const ecart = ECARTS_ETAT[etatEx]
  const nm = ecart ? prixNearMint(p) : null
  if (!nm) return p
  if (etatEx === 'Near Mint') return nm.reel ? { prix: nm.prix, source: 'cardmarket_fr_etat' }
    : nm.tendance ? { ...p, prix: nm.prix, source: 'cardmarket_tendance' } : p
  return { prix: arrondi(nm.prix * ecart), source: 'estimation_etat' }
}

// Prix d'une carte pour la langue de l'exemplaire. Une carte française (ou
// langue non précisée) garde le prix français (Cardmarket FR, eBay FR), selon
// son état. Une carte dans une autre langue part de la cote Cardmarket toutes
// langues (guide des prix, tiré surtout par les cartes anglaises : tendance
// pour le Near Mint), avec la même décote selon l'état.
export const estFrancaise = (langue) => !langue || langue === 'Français'
export function prixPourExemplaire(p, { etat, langue, variante } = {}) {
  // Carte Première édition : prix des offres françaises Première édition, avec
  // la décote de l'état (relevé Cardmarket fait avec le favori).
  if (variante === 'Édition 1' && estFrancaise(langue) && p?.parEdition?.ed1 > 0) {
    const ecart = ECARTS_ETAT[etat || 'Near Mint'] ?? 1
    return { prix: arrondi(p.parEdition.ed1 * ecart), source: 'cardmarket_fr_ed1' }
  }
  if (estFrancaise(langue)) return prixPourEtat(p, etat)
  if (!(p?.guide > 0)) return null
  const nm = p.tendance > 0 ? p.tendance : p.guide
  const ecart = ECARTS_ETAT[etat || 'Near Mint']
  return { prix: ecart ? arrondi(nm * ecart) : p.guide, source: 'cardmarket_langue' }
}

// « 1 234,56 EUR », « 29,48 € », « EUR 12,00 ». Une fourchette (« 10 à 20 EUR »)
// ou une autre devise ne donne pas de prix exploitable.
export function lirePrixEuro(texte) {
  const t = String(texte || '').replace(/[  ]/g, ' ')
  if (!/EUR|€/.test(t) || /\sà\s|\d\s*-\s*\d/.test(t)) return null
  const m = t.match(/(\d{1,3}(?:[ .]\d{3})+|\d+)(?:,(\d{1,2}))?/)
  if (!m) return null
  const n = Number(m[1].replace(/[ .]/g, '') + '.' + (m[2] || '0'))
  return n > 0 ? n : null
}

// Une vente n'est retenue que si son titre mentionne le numéro de la carte :
// la recherche eBay ramène parfois des cartes voisines.
export function venteRetenue(v, numero, gradation = null) {
  const n = String(numero || '').split('/')[0].replace(/^0+/, '')
  if (gradation ? !ebay.titreGradeAccepte(v.titre, gradation) : !titreOk(v.titre)) return false
  // Titre gradé : la note (« PSA 10 ») ne doit pas passer pour le numéro n° 10.
  const titre = gradation ? ebay.sansNoteGradee(v.titre) : v.titre
  if (n && !new RegExp(String.raw`(?<!\d)0*${n}(?!\d)`).test(titre)) return false
  return true
}
const titreOk = (t) => ebay.titreAccepte(String(t || ''))

// Prix de plusieurs cartes d'un coup, pour la grille : uniquement la médiane
// des ventes eBay françaises relevées. Les prix Cardmarket (toutes langues
// mélangées) ne sont jamais affichés.
cartesRouter.post('/api/cartes/prix', async (req, res) => {
  const ids = [...new Set((req.body?.ids || []).map(String))].slice(0, 400)
  let out = Object.fromEntries(ids.map((id) => [id, null]))
  try { out = { ...out, ...(await prixCartes(ids)) } } catch (err) { console.warn('[cartes/prix]', err.message) }
  res.json(out)
})

cartesRouter.get('/api/cartes/:id', async (req, res) => {
  try {
    const c = await prixCarte(req.params.id)
    const releve = (await releves([c.id]).catch(() => ({})))[c.id] || null
    const cardmarketFr = (await relevesCardmarket([c.id]).catch(() => ({})))[c.id] || null
    const prix = (await prixCartes([c.id], { completer: false }).catch(() => ({})))[c.id] || null
    const { cardmarket, tcgplayer, ...infos } = c
    res.json({
      ...infos, prix, releve, cardmarketFr,
      guideCardmarket: cardmarket ? { prix: refGuide(cardmarket), plusBas: cardmarket.plusBas, tendance: cardmarket.tendance } : null,
      liens: {
        ...c.liens, tcgplayer: null, cardmarketFr: lienCardmarketFr(c),
        // Les liens en cache datent d'avant le filtre « objets situés en France ».
        ebayVendus: c.liens?.ebayVendus && !/LH_PrefLoc=/.test(c.liens.ebayVendus) ? `${c.liens.ebayVendus}&LH_PrefLoc=1` : c.liens?.ebayVendus,
      },
      bourse: await bourseInterne(c).catch(() => null),
    })
  } catch (err) {
    console.error('[cartes]', err.message)
    res.status(502).json({ error: 'TCGdex ne répond pas : les prix de cette carte sont indisponibles pour le moment.' })
  }
})

// Cote d'une version gradée (?societe=PSA&note=10) : médiane de ses 3 dernières
// ventes eBay françaises relevées, et le lien eBay pour en relever d'autres.
// Les versions déjà relevées pour cette carte sont listées pour les proposer.
cartesRouter.get('/api/cartes/:id/gradee', async (req, res) => {
  const gradation = ebay.gradationValide(String(req.query.societe || ''), String(req.query.note || ''))
  if (!gradation) return res.status(400).json({ error: 'Choisis une société et une note de gradation.' })
  try {
    const c = await prixCarte(req.params.id)
    const [releve, { rows }] = await Promise.all([
      releves([c.id], gradation).then((r) => r[c.id] || null),
      pool.query(`SELECT gradation, count(*)::int AS releves FROM ebay_releve WHERE carte_id = $1 AND gradation IS NOT NULL GROUP BY 1 ORDER BY 1`, [c.id]),
    ])
    const q = `${c.nom} ${c.numero} ${gradation.replace(',', '.')}`
    // Cote de chaque note relevée pour cette carte, pour le tableau de la fiche.
    const toutes = []
    for (const r of rows) {
      const x = (await releves([c.id], r.gradation).catch(() => ({})))[c.id]
      if (x) toutes.push({ gradation: r.gradation, mediane: x.mediane, nb: x.nb, derniere: x.derniere || x.le || null })
    }
    res.json({
      gradation, releve, toutes,
      dejaRelevees: rows.map((r) => r.gradation),
      liens: { ebayVendus: `${lienEbay(q, { gradee: true })}${PARAMS_VENDUS}`, ebay: lienEbay(q, { gradee: true }) },
    })
  } catch (err) {
    console.error('[cartes/gradee]', err.message)
    res.status(502).json({ error: 'Cote gradée indisponible pour le moment.' })
  }
})

// « Gradée — PSA 10 » (état d'un exemplaire de la collection) → « PSA 10 » ; null sinon.
export function gradationDeEtat(etat) {
  const m = String(etat || '').match(/^Gradée\s*[—–-]\s*(.+?)\s+(\d+(?:[.,]\d)?)$/)
  return m ? ebay.gradationValide(m[1], m[2]) : null
}
// Cote gradée de plusieurs cartes pour une même note : { id: { mediane, nb, … } }.
export const cotesGradees = (ids, gradation) => releves(ids, gradation)

export const SOCIETES_NOTES_GRADEES = { societes: Object.keys(ebay.SOCIETES_GRADEES), notes: ebay.NOTES_GRADEES }
cartesRouter.get('/api/gradations', (req, res) => res.json(SOCIETES_NOTES_GRADEES))

// Fiche d'une carte pour les pages lues par Google (seo.js) : infos TCGdex,
// prix retenu et ses dernières ventes eBay. Lève une erreur si la carte n'existe pas.
export async function ficheCarte(id) {
  const c = await prixCarte(id)
  const [prix, releve] = await Promise.all([
    prixCartes([c.id], { completer: false }).then((p) => p[c.id] || null).catch(() => null),
    releves([c.id]).then((r) => r[c.id] || null).catch(() => null),
  ])
  return { ...c, prix, ventes: releve?.ventes || [] }
}
export { prixCarte }

// Reçoit les ventes lues sur la page eBay par le bouton de relevé, ne garde que
// les cartes françaises brutes de ce numéro, et enregistre leur médiane.
cartesRouter.post('/api/cartes/:id/releve-ebay', authMiddleware, async (req, res) => {
  const brutes = Array.isArray(req.body?.ventes) ? req.body.ventes.slice(0, 300) : []
  if (!brutes.length) return res.status(400).json({ error: 'Aucune vente reçue : lance le bouton depuis la page eBay des ventes conclues.' })
  // Relevé d'une version gradée (« PSA 10 ») : seules ses ventes comptent.
  const gradation = req.body?.gradation ? ebay.gradationValide(...String(req.body.gradation).split(/ (?=[\d,.]+$)/)) : null
  if (req.body?.gradation && !gradation) return res.status(400).json({ error: 'Gradation inconnue.' })
  try {
    const carte = await prixCarte(req.params.id)
    const lues = brutes.map((v) => ({ titre: String(v.titre || '').slice(0, 200), prix: lirePrixEuro(v.prix), date: v.date ? String(v.date).slice(0, 40) : null }))
    const enEuros = lues.filter((v) => v.prix)
    const retenues = enEuros.filter((v) => venteRetenue(v, carte.numero, gradation))
    // Une seule vente suffit : les petites cartes se vendent rarement.
    if (!retenues.length) {
      return res.status(422).json({
        error: gradation
          ? `Aucune vente exploitable sur ${brutes.length} : il faut des cartes françaises en ${gradation} exactement, au bon numéro.`
          : `Aucune vente exploitable sur ${brutes.length} : il faut des cartes françaises non gradées, au bon numéro.`,
        lues: brutes.length, retenues: retenues.length,
      })
    }
    const { prix, retenus } = ebay.medianeRobuste(retenues.map((v) => v.prix))
    // Toutes les ventes valides sont gardées : le prix affiché (médiane des 3
    // dernières) résiste déjà à une vente isolée, et jeter les « aberrantes » ici
    // les perdait pour toujours (ex. 2 vraies ventes noyées parmi des accessoires).
    const gardees = retenues
    const { rows: [r] } = await pool.query(
      `INSERT INTO ebay_releve (carte_id, user_id, mediane, nb, min, max, ecartees, ventes, gradation)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [carte.id, req.user.id, prix.toFixed(2), retenus.length, retenus[0], retenus.at(-1), brutes.length - retenus.length, JSON.stringify(gardees), gradation]
    )
    const releve = (await releves([carte.id], gradation))[carte.id]
    res.status(201).json({ id: r.id, carte: { id: carte.id, nom: carte.nom, numero: carte.numero, extension: carte.extension }, gradation, releve, lues: brutes.length })
  } catch (err) {
    console.error('[releve-ebay]', err.message)
    res.status(500).json({ error: 'Le relevé n\'a pas pu être enregistré.' })
  }
})

// Reçoit les offres lues sur la page produit Cardmarket (offres en français,
// ?language=2). Prix retenu : celui de coteDesOffres (Near Mint d'abord) ; les
// offres sont gardées avec leur état pour le prix de chaque état.
cartesRouter.post('/api/cartes/:id/releve-cardmarket', authMiddleware, async (req, res) => {
  const brutes = Array.isArray(req.body?.offres) ? req.body.offres.slice(0, 300) : []
  const url = String(req.body?.url || '').slice(0, 500)
  try {
    if (!/^https:\/\/www\.cardmarket\.com\//.test(url)) return res.status(400).json({ error: 'Relevé à faire depuis une page produit Cardmarket.' })
    if (!/[?&]language=2(&|$)/.test(url)) return res.status(400).json({ error: 'La page Cardmarket doit filtrer les offres en français (language=2).' })
    const lues = brutes.map((o) => ({ prix: lirePrixEuro(o.prix), etat: String(o.etat || '').trim().slice(0, 4), langue: String(o.langue || '').slice(0, 40), ed1: o.ed1 === true }))
      .filter((o) => o.prix && (!o.langue || /fran|french/i.test(o.langue)))
    if (!lues.length) return res.status(422).json({ error: 'Aucune offre en français lisible sur cette page Cardmarket.' })
    // Même calcul que l'API (sources/cardmarket.js) : Near Mint d'abord. Prix
    // principal : l'Édition 2 (sans symbole) quand la page a aussi des offres
    // Première édition, bien plus chères (voir prixParEdition).
    const ed2 = lues.filter((o) => !o.ed1)
    const cote = coteDesOffres((ed2.length ? ed2 : lues).map((o) => ({ prix: o.prix, etat: o.etat, foil: false })))
    const carte = await prixCarte(req.params.id)
    const idPage = (url.match(/[?&]idProduct=(\d+)/) || [])[1]
    const cheminPage = (url.match(/\/Singles\/([^/?#]+\/[^/?#]+)/) || [])[1]
    const autrePage = (idPage && carte.cardmarket?.idProduct && Number(idPage) !== Number(carte.cardmarket.idProduct))
      || (cheminPage && carte.cardmarket?.chemin && decodeURIComponent(cheminPage).toLowerCase() !== carte.cardmarket.chemin.toLowerCase())
    if (autrePage) {
      return res.status(409).json({ error: `Cette page Cardmarket est celle d'une autre carte que ${carte.nom} ${carte.numero}. Ouvre le lien Cardmarket depuis la fiche de la carte.` })
    }
    await pool.query(
      `INSERT INTO cardmarket_releve (carte_id, user_id, prix, nb, min, max, offres, url) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [carte.id, req.user.id, cote.prix.toFixed(2), cote.nb, cote.min, cote.max, JSON.stringify(lues.slice(0, 300)), url])
    const prix = (await prixCartes([carte.id], { completer: false }))[carte.id]
    res.status(201).json({ carte: { id: carte.id, nom: carte.nom, numero: carte.numero, extension: carte.extension }, releve: { prix: cote.prix, nb: cote.nb, lues: lues.length, parEtat: prixParEtat(ed2.length ? ed2 : lues), parEdition: prixParEdition(lues) }, prix })
  } catch (err) {
    console.error('[releve-cardmarket]', err.message)
    res.status(500).json({ error: 'Le relevé Cardmarket n\'a pas pu être enregistré.' })
  }
})

// ── Relevé Cardmarket par liste : la liste des cartes d'une extension, filtrée
// en français Near Mint (?language=2&minCondition=2), donne le prix « à partir
// de » de chaque carte. Le favori l'envoie ; chaque ligne est reliée à sa carte
// par la fin de son adresse, code imprimé de l'extension et numéro
// (« Mega-Rayquaza-ex-V2-DLR138 » → Règne Delta n° 138).
let codesExtensions = null
async function lireCodesExtensions() {
  if (codesExtensions && Date.now() - codesExtensions.le < 6 * 3600 * 1000) return codesExtensions.map
  const map = new Map()
  const { rows } = await pool.query(`SELECT code, code_officiel FROM extension WHERE code IS NOT NULL AND code_officiel IS NOT NULL`).catch(() => ({ rows: [] }))
  for (const r of rows) map.set(String(r.code_officiel).toUpperCase(), r.code)
  // Extensions récentes absentes de la table : lues sur TCGdex.
  const connus = new Set(rows.map((r) => r.code))
  const sets = await fetchJson('https://api.tcgdex.net/v2/fr/sets').catch(() => [])
  for (const s of sets.filter((x) => !connus.has(x.id)).slice(-40)) {
    const info = await infosSet(s.id)
    if (info.codeOfficiel && !map.has(String(info.codeOfficiel).toUpperCase())) map.set(String(info.codeOfficiel).toUpperCase(), s.id)
  }
  codesExtensions = { map, le: Date.now() }
  return map
}
async function carteDuChemin(chemin, codes) {
  const { rows: [v] } = await pool.query(`SELECT carte_id FROM cm_version_carte WHERE lower(slug) = lower($1) LIMIT 1`, [chemin]).catch(() => ({ rows: [] }))
  if (v) return v.carte_id
  const fin = chemin.split('/').pop()
  const m = fin.match(/-([A-Za-z0-9]{2,6}?)(\d{1,3})$/)
  if (!m) return null
  // Code le plus long qui convient (« SV2a » avant « SV »).
  const queue = fin.slice(fin.lastIndexOf('-') + 1).toUpperCase()
  let setId = null
  for (let n = Math.min(queue.length - 1, 6); n >= 2 && !setId; n--) {
    const code = queue.slice(0, n)
    if (/^\d+$/.test(queue.slice(n)) && codes.has(code)) setId = codes.get(code)
  }
  if (!setId) return null
  const num = Number(queue.replace(/^\D+/, '').replace(/^.*?(\d+)$/, '$1'))
  const carte = (await cartesDuSet(setId)).find((c) => numeroDe(c.localId) === num)
  return carte?.id || null
}
cartesRouter.post('/api/cartes/releve-cardmarket-liste', authMiddleware, async (req, res) => {
  const url = String(req.body?.url || '').slice(0, 500)
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 200) : []
  const apercu = req.body?.apercu === true
  try {
    if (!/^https:\/\/www\.cardmarket\.com\//.test(url)) return res.status(400).json({ error: 'Relevé à faire depuis une liste de cartes Cardmarket.' })
    if (!/[?&]language=2(&|$)/.test(url)) return res.status(400).json({ error: 'La liste Cardmarket doit être filtrée en français (language=2).' })
    const nm = /[?&]minCondition=2(&|$)/.test(url)
    const codes = await lireCodesExtensions()
    const lignes = []
    const vus = new Set()
    for (const it of items) {
      const chemin = decodeURIComponent(String(it.chemin || '')).slice(0, 200)
      const prix = lirePrixEuro(String(it.prix || ''))
      const carteId = chemin ? await carteDuChemin(chemin, codes) : null
      if (carteId && vus.has(carteId)) continue
      if (carteId) vus.add(carteId)
      lignes.push({ chemin, nom: String(it.nom || '').slice(0, 80), prix, carteId })
    }
    const ids = lignes.filter((l) => l.carteId && l.prix).map((l) => l.carteId)
    const actuels = ids.length ? await prixCartes(ids, { completer: false }) : {}
    // Nom et image tirés de la liste des cartes de l'extension (déjà en cache).
    const cartes = {}
    for (const id of ids) {
      const c = (await cartesDuSet(id.slice(0, id.lastIndexOf('-')))).find((x) => x.id === id)
      if (c) cartes[id] = { nom: c.name, numero: c.localId, image: c.image ? `${c.image}/low.webp` : null }
    }
    const sortie = lignes.map((l) => ({ ...l, carte: l.carteId ? cartes[l.carteId] || null : null, actuel: l.carteId ? actuels[l.carteId]?.prix ?? null : null }))
    if (apercu) return res.json({ lignes: sortie, nm })
    let enregistres = 0
    for (const l of sortie) {
      if (!l.carteId || !l.prix) continue
      const etat = nm ? 'NM' : ''
      await pool.query(
        `INSERT INTO cardmarket_releve (carte_id, user_id, prix, nb, min, max, offres, url) VALUES ($1,$2,$3,1,$3,$3,$4,$5)`,
        [l.carteId, req.user.id, l.prix.toFixed(2), JSON.stringify([{ prix: l.prix, etat, langue: 'Français', liste: true }]), url])
      await pool.query(`DELETE FROM carte_prix WHERE id = $1`, [l.carteId]).catch(() => {})
      enregistres++
    }
    res.status(201).json({ enregistres, lignes: sortie.length })
  } catch (err) {
    console.error('[releve-cardmarket-liste]', err.message)
    res.status(500).json({ error: "Le relevé de la liste Cardmarket n'a pas pu être enregistré." })
  }
})

// ── Relevé groupé : une page eBay de ventes conclues pour toutes les cartes
// d'un Pokémon ou d'une extension. Chaque vente va à la carte dont le titre
// porte le numéro complet (« 006/165 ») : un numéro seul (« 6 ») est trop
// ambigu entre extensions. Les promos sans total (« SWSH050 ») sont reconnues
// à leur code. Une vente qui désigne plusieurs cartes à la fois est écartée.
const numeroDans = (numero) => {
  const [n, total] = String(numero || '').split('/')
  if (!n) return null
  if (total) return new RegExp(String.raw`(?<!\d)0*${n.replace(/^0+/, '') || '0'}\s*/\s*0*${total.replace(/^0+/, '')}(?!\d)`)
  if (/[a-z]/i.test(n)) return new RegExp(String.raw`(?<![\p{L}\d])${n}(?!\d)`, 'iu')
  return null
}

export function attribuerVentesCartes(ventes, cartes) {
  const motifs = cartes.map((c) => ({ c, re: numeroDans(c.numero) })).filter((m) => m.re)
  const parCarte = new Map()
  for (const v of ventes) {
    if (!titreOk(v.titre)) continue
    const qui = motifs.filter((m) => m.re.test(v.titre))
    if (qui.length !== 1) continue
    const id = qui[0].c.id
    if (!parCarte.has(id)) parCarte.set(id, [])
    parCarte.get(id).push(v)
  }
  return parCarte
}

cartesRouter.post('/api/cartes/releve-ebay-lot', authMiddleware, async (req, res) => {
  const ids = [...new Set((req.body?.ids || []).map(String))].slice(0, 400)
  const brutes = Array.isArray(req.body?.ventes) ? req.body.ventes.slice(0, 300) : []
  if (!ids.length || !brutes.length) return res.status(400).json({ error: 'Aucune vente reçue : lance le bouton depuis la page eBay des ventes conclues.' })
  try {
    // Numéros complets des cartes (cache 6 h, puis TCGdex), 8 à la fois.
    const cartes = []
    let i = 0
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (i < ids.length) {
        const id = ids[i++]
        try { const c = await prixCarte(id); cartes.push({ id, nom: c.nom, numero: c.numero, extension: c.extension }) } catch {}
      }
    }))
    const lues = brutes.map((v) => ({ titre: String(v.titre || '').slice(0, 200), prix: lirePrixEuro(v.prix), date: v.date ? String(v.date).slice(0, 40) : null }))
      .filter((v) => v.prix)
    const parCarte = attribuerVentesCartes(lues, cartes)
    const produits = []
    let attribuees = 0
    for (const [id, ventes] of parCarte) {
      const c = cartes.find((x) => x.id === id)
      const nom = `${c.nom}, ${c.extension ? `${c.extension} ` : ''}${c.numero}`
      attribuees += ventes.length
      const { prix, retenus } = ebay.medianeRobuste(ventes.map((v) => v.prix))
      await pool.query(
        `INSERT INTO ebay_releve (carte_id, user_id, mediane, nb, min, max, ecartees, ventes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, req.user.id, prix.toFixed(2), retenus.length, retenus[0], retenus.at(-1), ventes.length - retenus.length,
          JSON.stringify(ventes)])
      produits.push({ id, nom, mediane: Number(prix.toFixed(2)), nb: retenus.length })
    }
    // Prix affiché : celui retenu pour la carte (ses 3 dernières ventes, tous relevés confondus).
    const retenus = await releves(produits.map((p) => p.id))
    for (const p of produits) if (retenus[p.id]) { p.mediane = retenus[p.id].mediane; p.nb = retenus[p.id].nb }
    produits.sort((a, b) => (b.nb || 0) - (a.nb || 0))
    res.status(201).json({ lot: true, produits, lues: brutes.length, attribuees })
  } catch (err) {
    console.error('[releve-cartes-lot]', err.message)
    res.status(500).json({ error: 'Le relevé groupé n\'a pas pu être enregistré.' })
  }
})

// Ventes conclues eBay des cartes françaises non gradées d'un Pokémon ou d'une extension, 240 par page.
cartesRouter.get('/api/releve-cartes/lien', (req, res) => {
  const q = String(req.query.q || '').slice(0, 80).trim()
  if (!q) return res.status(400).json({ error: 'Recherche manquante.' })
  res.json({ url: `${lienEbay(q)}&LH_Sold=1&LH_Complete=1&LH_PrefLoc=1&_ipg=240` })
})

// Cartes dont un prix eBay français a été relevé, pour les rangées de l'accueil :
// les plus chères d'abord, avec leur variation depuis le relevé précédent.
cartesRouter.get('/api/tendances/cartes', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.name, c.image, c.set_name, c.number FROM carte c
       WHERE c.id IN (SELECT DISTINCT carte_id FROM ebay_releve WHERE gradation IS NULL)`)
    const parId = await prixCartes(rows.map((r) => r.id), { completer: false })
    const cartes = rows
      .filter((r) => parId[r.id]?.prix)
      .map((r) => ({
        id: r.id, nom: r.name, extension: r.set_name, numero: r.number,
        image: String(r.image || '').replace('%2Flow.png', '%2Fhigh.png').replace('/low.png', '/high.png'),
        prix: parId[r.id].prix, variation: parId[r.id].variation, nb: parId[r.id].ebay?.nb ?? null, source: parId[r.id].source,
      }))
      .sort((a, b) => b.prix - a.prix)
      .slice(0, 24)
    res.json(cartes)
  } catch (err) {
    console.error('[tendances]', err.message)
    res.status(500).json({ error: 'Les tendances sont indisponibles pour le moment.' })
  }
})
