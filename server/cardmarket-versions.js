// Bonne version Cardmarket d'une carte.
//
// TCGdex donne parfois à toutes les versions d'une même carte l'identifiant
// Cardmarket de la première : dans Impulsion Turbo, les Mewtwo EX n° 61, 62,
// 157, 158, 163 et 164 pointent tous vers la n° 61 (lien et prix faux pour les
// full art), comme Florizarre EX n° 1 et 141 dans XY.
//
// Le catalogue officiel de Cardmarket (fichiers publics du jour) nomme chaque
// carte avec ses attaques et talents : « Mewtwo EX [Photon Wave | Psyburn] ».
//   1. Dans l'extension du produit donné par TCGdex, on retient les produits du
//      même Pokémon dont les attaques entre crochets sont celles de la carte
//      (version anglaise TCGdex) : ce sont les versions de cette carte, rangées
//      par identifiant (V1, V2…).
//   2. Les cartes du set qui ont ce même nom et ces mêmes attaques, rangées par
//      numéro, leur correspondent une à une (n° 1 → V1, n° 141 → V2).
//   3. Si leur nombre diffère (versions spéciales chez Cardmarket), le numéro
//      de version donné par pokemontcg.io (page « Mewtwo-EX-V2-BKT157 ») tranche.
// En cas de doute, l'identifiant de TCGdex est gardé. Le résultat est mémorisé
// en base : la version d'une carte ne change pas.
import { pool } from './db.js'

const CM = 'https://downloads.s3.cardmarket.com/productCatalog/'
const JOUR = 24 * 60 * 60 * 1000
const compact = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')

export async function ensureVersionsTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cm_version_carte (
      carte_id    varchar(60) PRIMARY KEY,
      version     integer,
      id_product  integer,
      slug        varchar(300),
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE cm_version_carte ADD COLUMN IF NOT EXISTS methode varchar(20)`)
}

// ── Catalogue Cardmarket (cartes et guide des prix), rechargé chaque jour ────
let catalogue = null
let chargement = null
async function lireCatalogue() {
  if (catalogue && Date.now() - catalogue.at < JOUR) return catalogue
  if (chargement) return chargement
  chargement = (async () => {
    const lire = async (chemin) => {
      const r = await fetch(CM + chemin, { signal: AbortSignal.timeout(180000) })
      if (!r.ok) throw new Error(`Cardmarket ${r.status} sur ${chemin}`)
      return r.json()
    }
    const [cartes, guide] = await Promise.all([lire('productList/products_singles_6.json'), lire('priceGuide/price_guide_6.json')])
    const produits = new Map()
    const parExtension = new Map()
    for (const p of cartes.products) {
      // Énergies : Cardmarket écrit le type en symbole (« Bubbly [W] Energy »),
      // TCGdex en toutes lettres (« Bubbly Water Energy »).
      const nomProduit = String(p.name).replace(/\[([WGRLPFDMYCN])\] Energy/g, (_, t) => `${TYPES_ENERGIE[t]} Energy`)
      const [base, crochets] = nomProduit.split(' [')
      const fiche = { id: p.idProduct, exp: p.idExpansion, meta: p.idMetacard, ajout: p.dateAdded, nom: compact(base), brut: String(p.name).replace(/ \[[^\]]*\]$/, '').trim(),
        capacites: crochets ? crochets.replace(/\]$/, '').split(' | ').map(compact).filter(Boolean) : [] }
      produits.set(p.idProduct, fiche)
      if (!parExtension.has(p.idExpansion)) parExtension.set(p.idExpansion, [])
      parExtension.get(p.idExpansion).push(fiche)
    }
    catalogue = { at: Date.now(), le: guide.createdAt, produits, parExtension, guide: new Map(guide.priceGuides.map((g) => [g.idProduct, g])) }
    return catalogue
  })().finally(() => { chargement = null })
  return chargement
}

const TYPES_ENERGIE = { W: 'Water', G: 'Grass', R: 'Fire', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy', C: 'Colorless', N: 'Dragon' }

// Distance d'édition entre deux noms compactés (« adventurelantern » et
// « adventuringlantern » : 3).
function distance(a, b) {
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cour = [i]
    for (let j = 1; j <= b.length; j++) cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prec = cour
  }
  return prec[b.length]
}

const capacitesDe = (en) => new Set([...(en?.attacks || []), ...(en?.abilities || [])].map((a) => compact(a.name)).filter(Boolean))
// Le produit Cardmarket est-il cette carte (même Pokémon, mêmes attaques) ?
const meme = (p, nomEn, capacites) => p.nom === compact(nomEn) && p.capacites.length > 0 && p.capacites.every((c) => capacites.has(c))

// Page publique Cardmarket de la carte selon pokemontcg.io, sous la forme
// « BREAKthrough/Mewtwo-EX-V2-BKT157 » (extension/carte), ou null. La page doit
// porter le numéro de la carte, sinon elle désigne une autre carte.
async function cheminPokemontcg(carteId, numero, essais = 3) {
  // Le service répond parfois en erreur : plusieurs essais.
  let lien = ''
  for (let i = 0; i < essais && !lien; i++) {
    try {
      const r = await fetch(`https://prices.pokemontcg.io/cardmarket/${encodeURIComponent(carteId)}`, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
      lien = r.headers.get('location') || ''
      if (!lien && r.status === 404) break
    } catch {}
    if (!lien && i < essais - 1) await new Promise((ok) => setTimeout(ok, 800))
  }
  const chemin = (lien.match(/\/Singles\/([^/?#]+\/[^/?#]+)/) || [])[1]
  const n = String(numero || '').replace(/^0+/, '')
  if (!chemin || (n && !new RegExp(`[A-Za-z]0*${n}$`).test(chemin))) return null
  return chemin
}

// Numéro de version selon pokemontcg.io (page « …-V2-BKT157 »), ou null.
async function versionPokemontcg(carteId, numero) {
  const chemin = await cheminPokemontcg(carteId, numero)
  const v = (String(chemin || '').match(/-V(\d+)-/) || [])[1]
  return v ? { version: Number(v), slug: chemin } : null
}

// Identifiant pokemontcg.io d'une carte TCGdex : « sv03.5-199 » → « sv3pt5-199 ».
const versPokemontcg = (id) => {
  const i = id.lastIndexOf('-')
  const set = id.slice(0, i).replace(/^([a-z]+)0*(\d+)\.5$/i, '$1$2pt5').replace(/^([a-z]+)0*(\d+)$/i, '$1$2')
  return `${set}-${id.slice(i + 1).replace(/^0+(?=\d)/, '')}`
}

// Page publique Cardmarket de la carte, pour le lien seulement (pas pour le
// prix) : « 151/Charizard-ex-V3-MEW199 », ou null. Les pages des anciennes
// extensions ne portent pas toujours le numéro (« Leafeon-VMAX-V3 ») : elles
// sont acceptées, mais pas une page qui porte un autre numéro.
async function cheminLien(fr) {
  const n = String(fr.localId || '').replace(/^0+/, '')
  for (const id of [...new Set([fr.id, versPokemontcg(fr.id)])]) {
    let lien = ''
    try {
      const r = await fetch(`https://prices.pokemontcg.io/cardmarket/${encodeURIComponent(id)}`, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
      lien = r.headers.get('location') || ''
    } catch {}
    const chemin = (lien.match(/\/Singles\/([^/?#]+\/[^/?#]+)/) || [])[1]
    if (!chemin) continue
    const fin = (chemin.match(/-[A-Za-z]{2,}0*(\d+)$/) || [])[1]
    if (!fin || fin === n) return chemin
  }
  return null
}

// Page publique Cardmarket construite à partir du catalogue, quand
// pokemontcg.io ne la connaît pas (extensions récentes) :
// « Delta-Reign/Mega-Rayquaza-ex-V2-DLR138 ». Extension et code repris d'une
// autre carte de la même extension déjà connue, sinon nom anglais de
// l'extension et code officiel imprimé. « -Vn » seulement quand la carte a
// plusieurs versions dans l'extension (rang par identifiant Cardmarket).
const enSlug = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/['’.]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
export async function cheminConstruit({ idProduct, numero, nomExtension, code }) {
  const n = String(numero || '').trim()
  if (!idProduct || !/^\d+$/.test(n)) return null
  const cat = await lireCatalogue()
  const p = cat.produits.get(Number(idProduct))
  if (!p?.brut) return null
  const freres = (cat.parExtension.get(p.exp) || []).filter((x) => x.brut === p.brut).sort((x, y) => x.id - y.id)
  let ext = enSlug(nomExtension), cd = code
  const { rows: [connu] } = await pool.query(
    `SELECT slug FROM cm_version_carte WHERE id_product = ANY($1) AND slug LIKE '%/%' LIMIT 1`,
    [(cat.parExtension.get(p.exp) || []).map((x) => x.id)]).catch(() => ({ rows: [] }))
  const m = String(connu?.slug || '').match(/^([^/]+)\/.*-([A-Za-z]+[A-Za-z0-9]*?[A-Za-z])0*\d+$/)
  if (m) { ext = m[1]; cd = m[2] }
  if (!ext || !cd) return null
  const v = freres.length > 1 ? `-V${freres.findIndex((x) => x.id === p.id) + 1}` : ''
  return `${ext}/${enSlug(p.brut)}${v}-${cd}${n}`
}

// Lien public vers la page de la carte : le lien « Products?idProduct=… » de
// Cardmarket répond parfois « Please login and retry. » sans connexion.
export const lienPageCardmarket = (chemin) => (chemin && chemin.includes('/')
  ? `https://www.cardmarket.com/fr/Pokemon/Products/Singles/${chemin}` : null)

// Identifiant Cardmarket de la bonne version : { id, methode } ou null (doute).
async function resoudre(fr, en, cm, { cartesDuSet, carteEn }) {
  const cat = await lireCatalogue()
  const p = cat.produits.get(Number(cm.idProduct))
  if (!p || !en) return null
  const capacites = capacitesDe(en)
  // Versions de la carte : les produits de l'extension qui partagent la
  // « metacard » Cardmarket du produit de TCGdex (même carte, autre version).
  // Plus sûr que les attaques, que TCGdex et Cardmarket ne traduisent pas
  // toujours pareil (Raikou-ex de Règne Delta : « Thunder-Clad » chez TCGdex,
  // « Lightning Cloak » chez Cardmarket).
  // Le produit de TCGdex doit au moins porter le nom de la carte (sinon c'est
  // une autre carte : on garde TCGdex, en doute).
  if (p.nom !== compact(en.name)) return null
  // Produit de TCGdex aux attaques d'une autre carte du même nom (Dracaufeu EX
  // n° 12 d'Étincelles relié au n° 11 « Stoke ») : le bon produit est cherché
  // dans le catalogue, par nom et attaques.
  // Seulement si une autre carte de ce nom dans l'extension a bien ces
  // attaques : sinon, ce sont les noms d'attaques qui sont traduits autrement
  // (Raikou-ex et Méga-Rayquaza-ex de Règne Delta, reliés à tort à leur
  // version ordinaire faute de ce contrôle : 0,48 € au lieu de ~80 €).
  if (capacites.size && p.capacites.length && !meme(p, en.name, capacites)
    && (cat.parExtension.get(p.exp) || []).some((x) => x.meta !== p.meta && meme(x, en.name, capacites))) {
    return retrouverProduit(fr, en, { cartesDuSet, carteEn })
  }
  const toutes = (cat.parExtension.get(p.exp) || []).filter((x) => x.meta === p.meta)
  if (!toutes.length) return null
  let versions = toutes
  let ids = versions.map((x) => x.id).sort((a, b) => a - b)
  if (ids.length === 1) return { id: ids[0], methode: 'unique' }
  // Cartes du set de même nom et mêmes attaques, rangées par numéro.
  const setId = fr.set?.id || fr.id.slice(0, fr.id.lastIndexOf('-'))
  // Noms comparés compactés : TCGdex écrit selon les cartes « Raikou-ex » ou
  // « Raikou‑ex » (trait d'union insécable U+2011) dans le même set.
  const homonymes = (await cartesDuSet(setId)).filter((c) => compact(c.name) === compact(fr.name)).slice(0, 12)
  const soeurs = []
  const idTcgdex = new Map()
  for (const c of homonymes) {
    const e = c.id === fr.id ? en : await carteEn(c.id).catch(() => null)
    if (e && compact(e.name) === compact(en.name) && [...capacitesDe(e)].sort().join() === [...capacites].sort().join()) {
      soeurs.push(c)
      idTcgdex.set(c.id, Number(c.id === fr.id ? cm.idProduct : e.pricing?.cardmarket?.idProduct) || null)
    }
  }
  // TCGdex donne à chaque version un identifiant distinct, tous connus de
  // Cardmarket pour cette carte : il n'a rien confondu, on le garde. L'ordre
  // des identifiants Cardmarket ne suit pas toujours celui des numéros (dans
  // l'extension 30th, la Mew ex n° 152 a été ajoutée après la n° 158).
  const parTcgdex = [...idTcgdex.values()]
  if (soeurs.length === ids.length && parTcgdex.every((id) => id && ids.includes(id)) && new Set(parTcgdex).size === parTcgdex.length) {
    return { id: Number(cm.idProduct), methode: 'tcgdex' }
  }
  const num = (c) => Number(String(c.localId).replace(/\D/g, '')) || Infinity
  soeurs.sort((a, b) => num(a) - num(b))
  versions = sansReimpressions(toutes, soeurs.length)
  ids = versions.map((x) => x.id).sort((a, b) => a - b)
  const rang = soeurs.findIndex((c) => c.id === fr.id)
  if (rang >= 0 && soeurs.length === ids.length) return { id: ids[rang], methode: 'rang' }
  const v = await versionPokemontcg(fr.id, fr.localId)
  if (v && v.version <= ids.length) return { id: ids[v.version - 1], methode: 'pokemontcg', slug: v.slug }
  // Carte seule connue (liste du set incomplète, nom écrit autrement) : sa
  // « première version » peut être la carte ordinaire (Raikou-ex n° 136 de
  // Règne Delta relié au n° 33 : 0,48 € au lieu de ~80 €). TCGdex se trompe en
  // donnant à toutes les versions la première, jamais une autre : s'il désigne
  // une autre version de la carte, il a raison.
  const t = Number(cm.idProduct)
  if (rang === 0 && t !== ids[0] && ids.includes(t)) return { id: t, methode: 'tcgdex' }
  if (rang === 0) return { id: ids[0], methode: 'premiere' }
  return null
}

// Identifiants Cardmarket dont le Pokémon a plusieurs produits dans la même
// extension (versions, ou cartes de même nom) : les cartes qui les portent
// peuvent avoir hérité de la mauvaise version (script de remise à plat).
export async function produitsAmbigus() {
  const cat = await lireCatalogue()
  const out = new Set()
  for (const liste of cat.parExtension.values()) {
    const parNom = new Map()
    for (const p of liste) parNom.set(p.nom, [...(parNom.get(p.nom) || []), p.id])
    for (const ids of parNom.values()) if (ids.length > 1) ids.forEach((id) => out.add(id))
  }
  return out
}

// Carte que TCGdex ne relie à aucun produit Cardmarket (M-Latios EX n° 102
// de Ciel Rugissant…) : on la cherche dans le catalogue Cardmarket.
//   1. L'extension Cardmarket est celle des autres cartes du set que TCGdex
//      relie, elles, à un produit.
//   2. On y retient les produits du même Pokémon aux mêmes attaques ; s'il y en
//      a plusieurs (versions), le numéro de version de pokemontcg.io tranche
//      (page « MLatios-EX-V2-ROS102 »).
// { id, methode, slug } ou null (doute : pas de prix plutôt qu'un faux prix).
// Versions d'une carte sans les réimpressions ajoutées bien plus tard dans la
// même extension (Méga-Dracaufeu EX d'Étincelles : une 3ᵉ version ajoutée en
// 2018, bien moins chère, décalait le rang des cartes 107 et 108). Seulement
// quand il y a plus de versions que de cartes ; sinon, liste inchangée.
function sansReimpressions(versions, n) {
  if (versions.length <= n) return versions
  const date = (v) => (/^\d{4}-\d\d-\d\d/.test(v.ajout || '') && !String(v.ajout).startsWith('0000') ? Date.parse(v.ajout) : 0)
  const premiere = Math.min(...versions.map(date))
  const garde = versions.filter((v) => date(v) - premiere < 400 * 24 * 3600 * 1000)
  return garde.length === n ? garde : versions
}

async function retrouverProduit(fr, en, { cartesDuSet, carteEn }) {
  if (!en) return null
  const cat = await lireCatalogue()
  const setId = fr.set?.id || fr.id.slice(0, fr.id.lastIndexOf('-'))
  let exp = null
  const autres = (await cartesDuSet(setId)).filter((c) => c.id !== fr.id)
  for (const c of autres.slice(0, 8)) {
    const e = await carteEn(c.id).catch(() => null)
    const p = cat.produits.get(Number(e?.pricing?.cardmarket?.idProduct))
    if (p) { exp = p.exp; break }
  }
  if (exp == null) return null
  // Une autre version de la carte (même nom dans le set) reliée par TCGdex
  // donne la « metacard » Cardmarket : ses produits sont les versions de la
  // carte, rangées par identifiant comme les cartes par numéro (Énergie Water
  // Pétillante n° 132 de Règne Delta, sa version normale étant reliée).
  const numero = (c) => Number(String(c.localId).replace(/\D/g, '')) || Infinity
  const homonymes = (await cartesDuSet(setId)).filter((c) => compact(c.name) === compact(fr.name)).sort((a, b) => numero(a) - numero(b))
  // Seules comptent les cartes aux mêmes attaques : Dracaufeu EX n° 11 (Stoke)
  // et n° 12 (Wing Attack) d'Étincelles sont deux cartes Cardmarket distinctes.
  const capEn = capacitesDe(en)
  const memeCarte = (e) => !capEn.size || (e && [...capacitesDe(e)].sort().join() === [...capEn].sort().join())
  const jumelles = []
  for (const c of homonymes.slice(0, 12)) {
    const e = c.id === fr.id ? en : await carteEn(c.id).catch(() => null)
    if (memeCarte(e)) jumelles.push({ c, e })
  }
  for (const { c, e } of jumelles.filter((x) => x.c.id !== fr.id).slice(0, 6)) {
    const ref = cat.produits.get(Number(e?.pricing?.cardmarket?.idProduct))
    if (!ref || ref.exp !== exp) continue
    if (capEn.size && !meme(ref, en.name, capEn)) continue
    const ids = (cat.parExtension.get(exp) || []).filter((x) => x.meta === ref.meta).map((x) => x.id).sort((a, b) => a - b)
    const rang = jumelles.findIndex((x) => x.c.id === fr.id)
    if (ids.length === jumelles.length && rang >= 0) return { id: ids[rang], methode: 'catalogue' }
    break
  }
  // Sinon : produits du même nom aux mêmes attaques (dresseur ou énergie,
  // sans attaque : même nom seulement). Un dresseur peut être nommé un peu
  // autrement des deux côtés (« Adventure Lantern » / « Adventuring Lantern ») :
  // à défaut de nom identique, un nom à 3 lettres près, s'il est le seul.
  const capacites = capacitesDe(en)
  const produitsExp = cat.parExtension.get(exp) || []
  let versions = produitsExp.filter((x) => (capacites.size ? meme(x, en.name, capacites) : x.nom === compact(en.name)))
  if (!versions.length && !capacites.size && compact(en.name).length >= 8) {
    versions = produitsExp.filter((x) => !x.capacites.length && distance(x.nom, compact(en.name)) <= 3)
  }
  if (new Set(versions.map((x) => x.meta)).size !== 1) return null
  if (versions.length === 1) return { id: versions[0].id, methode: 'catalogue' }
  // Cartes du set de même nom ET mêmes attaques (Méga-Dracaufeu EX X et Y ont le
  // même nom), rangées par numéro, face aux versions Cardmarket hors réimpressions.
  let soeurs = homonymes
  if (capacites.size) {
    soeurs = []
    for (const c of homonymes.slice(0, 12)) {
      const e = c.id === fr.id ? en : await carteEn(c.id).catch(() => null)
      if (e && compact(e.name) === compact(en.name) && [...capacitesDe(e)].sort().join() === [...capacites].sort().join()) soeurs.push(c)
    }
  }
  const ids = sansReimpressions(versions, soeurs.length).map((x) => x.id).sort((a, b) => a - b)
  const rang = soeurs.findIndex((x) => x.id === fr.id)
  if (ids.length === soeurs.length && rang >= 0) return { id: ids[rang], methode: 'catalogue' }
  // La page pokemontcg.io doit finir par le code imprimé de l'extension et le
  // numéro de la carte (« …-ROS102 ») : ses données sont parfois fausses
  // (« MLatios-EX-V2-OS59 » pour la n° 59, qui n'est pas la V2).
  const set = await fetch(`https://api.tcgdex.net/v2/en/sets/${encodeURIComponent(setId)}`, { signal: AbortSignal.timeout(20000) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null)
  const code = set?.abbreviation?.official || set?.tcgOnline
  const v = code ? await versionPokemontcg(fr.id, fr.localId) : null
  const n = String(fr.localId || '').replace(/^0+/, '')
  if (v && v.version <= ids.length && new RegExp(`-${code}0*${n}$`, 'i').test(v.slug)) {
    return { id: ids[v.version - 1], methode: 'catalogue', slug: v.slug }
  }
  return null
}

// Données Cardmarket de TCGdex (idProduct, avg, low, trend, avg1, avg7, avg30)
// ramenées à la bonne version de la carte ; inchangées en cas de doute.
// Extensions de cartes promo (« svp », « mep », « swshp »…).
const PROMO = /^(svp|mep|swshp|smp|xyp|bwp|hgssp|dpp|np|basep|wp)-/i

// Promos dont TCGdex donne le mauvais produit Cardmarket. Tortank-EX XY122 :
// la version pleine illustration (Collection Rouge & Bleu, 2016) est le 2e
// produit « Blastoise EX [Rapid Spin | Splash Bomb] » des promos XY ; TCGdex
// donne le 1er, la promo ordinaire de 2014 (~10 € au lieu de ~140 €).
const PROMOS_CORRIGES = { 'xyp-XY122': 290099 }

export async function corrigerVersion(fr, en, cm, aides) {
  if (!fr?.id) return cm
  if (PROMOS_CORRIGES[fr.id]) {
    try {
      const id = PROMOS_CORRIGES[fr.id]
      const cat = await lireCatalogue()
      const g = cat.guide.get(id) || {}
      return { idProduct: id, avg: g.avg, low: g.low, trend: g.trend, avg1: g.avg1, avg7: g.avg7, avg30: g.avg30, updated: cat.le, corrige: true }
    } catch (err) {
      console.warn('[cardmarket-versions]', fr.id, err.message)
      return cm
    }
  }
  // Cartes promo (« svp-173 ») : chez Cardmarket, les « versions » d'un même
  // promo sont ses variantes tamponnées (Pokémon Center, avant-première…),
  // bien plus chères. Le produit donné par TCGdex est le bon : son prix est
  // gardé, seule la page publique est cherchée pour le lien (demande
  // utilisateur : Évoli promo de l'ETB Évolutions Prismatiques à 131 € au lieu de 16 €).
  // Lien : l'extension et le code de la page pokemontcg.io (« SV-Black-Star-Promos »,
  // « SVP »), mais la version (« -V2- ») du produit donné par TCGdex : la page de
  // pokemontcg.io peut être celle d'une autre variante. Mémorisé une fois.
  if (PROMO.test(fr.id) && cm?.idProduct) {
    const { rows: [deja] } = await pool.query('SELECT slug FROM cm_version_carte WHERE carte_id = $1', [fr.id]).catch(() => ({ rows: [] }))
    if (deja) return deja.slug?.includes('/') ? { ...cm, chemin: deja.slug } : cm
    const pt = await cheminLien(fr).catch(() => null)
    const ext = pt?.split('/')[0]
    const code = (String(pt || '').match(/-([A-Za-z]+[A-Za-z0-9]*?[A-Za-z])0*\d+$/) || [])[1]
    const chemin = ext && code
      ? await cheminConstruit({ idProduct: cm.idProduct, numero: fr.localId, nomExtension: ext.replace(/-/g, ' '), code }).catch(() => null)
      : null
    await pool.query(`INSERT INTO cm_version_carte (carte_id, id_product, methode, slug) VALUES ($1, $2, 'tcgdex-promo', $3)
      ON CONFLICT (carte_id) DO NOTHING`, [fr.id, Number(cm.idProduct), chemin || 'aucun']).catch(() => {})
    return chemin ? { ...cm, chemin } : cm
  }
  if (!cm?.idProduct) {
    // Aucun produit chez TCGdex : recherche dans le catalogue Cardmarket.
    try {
      const { rows: [deja] } = await pool.query('SELECT id_product, slug FROM cm_version_carte WHERE carte_id = $1', [fr.id])
      let id = deja?.id_product ?? null
      let chemin = deja?.slug?.includes('/') ? deja.slug : null
      if (!deja) {
        const r = await retrouverProduit(fr, en, aides)
        if (!r) return cm
        id = r.id
        chemin = r.slug || null
        await pool.query(`INSERT INTO cm_version_carte (carte_id, id_product, methode, slug) VALUES ($1, $2, $3, $4)
          ON CONFLICT (carte_id) DO UPDATE SET id_product = $2, methode = $3, slug = $4, updated_at = now()`, [fr.id, r.id, r.methode, chemin])
      }
      if (!id) return cm
      const cat = await lireCatalogue()
      const g = cat.guide.get(id) || {}
      return { idProduct: id, chemin, avg: g.avg, low: g.low, trend: g.trend, avg1: g.avg1, avg7: g.avg7, avg30: g.avg30, updated: cat.le, corrige: true }
    } catch (err) {
      console.warn('[cardmarket-versions]', fr.id, err.message)
      return cm
    }
  }
  try {
    // Un choix « premiere » est fait par défaut (cartes du set alors mal
    // connues) : réexaminé une fois par jour, la bonne version pouvant
    // maintenant se déduire.
    let { rows: [deja] } = await pool.query(
      `SELECT id_product, slug, (methode = 'premiere' AND updated_at < now() - interval '1 day') AS a_revoir
       FROM cm_version_carte WHERE carte_id = $1`, [fr.id])
    const ancien = deja?.a_revoir ? deja : null
    if (ancien) deja = null
    let id = deja?.id_product ?? null
    // « slug » garde la page publique de la carte (extension/carte) ; les
    // anciennes lignes n'ont que la carte, sans extension, et sont ignorées.
    let chemin = deja?.slug?.includes('/') ? deja.slug : null
    // Version déjà connue mais page publique jamais cherchée : on la cherche
    // une fois (« aucun » : pas de page trouvée, inutile de recommencer).
    if (deja && !chemin && deja.slug !== 'aucun') {
      chemin = await cheminLien(fr)
      await pool.query('UPDATE cm_version_carte SET slug = $2 WHERE carte_id = $1', [fr.id, chemin || 'aucun'])
    }
    if (!deja) {
      // Réexamen d'un choix « premiere » sans réponse : l'ancien choix reste.
      const r = await resoudre(fr, en, cm, aides) || (ancien && { id: ancien.id_product, methode: 'premiere', slug: ancien.slug?.includes('/') ? ancien.slug : null })
      id = r?.id ?? null
      chemin = r?.slug || await cheminLien(fr)
      // Doute : rien n'est mémorisé, la carte sera réexaminée à son prochain chargement.
      if (r) await pool.query(`INSERT INTO cm_version_carte (carte_id, id_product, methode, slug) VALUES ($1, $2, $3, $4)
        ON CONFLICT (carte_id) DO UPDATE SET id_product = $2, methode = $3, slug = $4, updated_at = now()`, [fr.id, r.id, r.methode, chemin || 'aucun'])
    }
    if (!id || id === Number(cm.idProduct)) return chemin ? { ...cm, chemin } : cm
    const cat = await lireCatalogue()
    const g = cat.guide.get(id) || {}
    return { idProduct: id, chemin, avg: g.avg, low: g.low, trend: g.trend, avg1: g.avg1, avg7: g.avg7, avg30: g.avg30, updated: cat.le, corrige: true }
  } catch (err) {
    console.warn('[cardmarket-versions]', fr.id, err.message)
    return cm
  }
}
