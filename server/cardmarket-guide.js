// Prix des produits scellés d'après le guide des prix officiel de Cardmarket,
// comme pour les cartes.
//
// Cardmarket publie chaque jour, en accès libre (sans clé d'API) :
//   - la liste de ses produits scellés (products_nonsingles_6.json) ;
//   - la liste des cartes (products_singles_6.json), qui donne l'extension de
//     chaque carte ;
//   - le guide des prix de tous ses produits (price_guide_6.json).
//
// Chaque produit du catalogue est relié à son produit Cardmarket :
//   1. l'extension Cardmarket vient d'une carte française de la même extension
//      (TCGdex donne l'identifiant Cardmarket de la carte, la liste des cartes
//      donne son extension) : on tombe ainsi sur l'extension internationale,
//      jamais sur l'édition japonaise ou chinoise ;
//   2. dans cette extension, le produit est choisi selon la catégorie du
//      catalogue (ETB, display, bundle…). Les versions Pokémon Center, les
//      caisses et les éditions étrangères ne sont jamais retenues. Si le nom du
//      catalogue précise une variante (« ETB — Méga-Évolution — Méga-Lucario »),
//      elle doit se retrouver dans le nom Cardmarket, sinon le produit reste
//      sans prix plutôt qu'avec un faux.
//
// Le prix retenu suit le même ordre que pour les cartes : moyenne des 7 derniers
// jours, du dernier jour, tendance, puis moyenne. C'est un prix toutes langues
// confondues, comme pour les cartes.
import { Router } from 'express'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { requireAdmin } from './marketplace.js'

const BASE = 'https://downloads.s3.cardmarket.com/productCatalog/'
const TCGDEX = 'https://api.tcgdex.net/v2/fr'
const TCGDEX_EN = 'https://api.tcgdex.net/v2/en'
export const cardmarketGuideRouter = Router()

export async function ensureGuideTables() {
  await pool.query(`
    -- Extension Cardmarket de chaque extension TCGdex du catalogue.
    CREATE TABLE IF NOT EXISTS cm_guide_extension (
      set_id        varchar(40) PRIMARY KEY,
      id_expansion  integer,
      updated_at    timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE cm_guide_extension ADD COLUMN IF NOT EXISTS nom_en varchar(120);
    -- Produit Cardmarket et prix du guide de chaque produit scellé du catalogue.
    CREATE TABLE IF NOT EXISTS cm_guide_produit (
      nom         varchar(255) PRIMARY KEY,
      set_id      varchar(40),
      id_product  integer,
      nom_cm      varchar(500),
      nb          integer,
      prix        numeric(10,2),
      tendance    numeric(10,2),
      moyenne     numeric(10,2),
      plus_bas    numeric(10,2),
      origine     varchar(12) NOT NULL DEFAULT 'auto',
      prix_le     timestamptz,
      updated_at  timestamptz NOT NULL DEFAULT now()
    )`)
}

// Lien affiché vers un produit scellé : recherche Cardmarket sur son nom anglais
// (« Ascended Heroes Elite Trainer Box »), offres en français. Le lien par
// idProduct répond « Please login and retry. » sans être connecté à
// Cardmarket : il ne sert qu'en dernier recours (nom Cardmarket inconnu).
// Page produit publique (s'ouvre sans compte, contrairement à la recherche) :
// « Products/Elite-Trainer-Boxes/Chaos-Rising-Elite-Trainer-Box?language=2 ».
const CATEGORIES_CM = {
  'Pokémon Booster': 'Boosters', 'Pokémon Display': 'Booster-Boxes', 'Pokémon Theme Decks': 'Theme-Decks',
  'Pokémon Trainer Kits': 'Trainer-Kits', 'Pokémon Tins': 'Tins', 'Pokémon Elite Trainer Boxes': 'Elite-Trainer-Boxes',
  'Pokémon Box Set': 'Box-Sets', 'Pokémon Coins': 'Coins', 'Pokémon Lot': 'Lots', 'Pokémon Blisters': 'Blisters',
}
const slugCm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/['’.]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
export const lienRechercheCardmarket = (nomCm, idProduct) => {
  const p = idProduct && donnees?.parId?.get(Number(idProduct))
  const cat = p && CATEGORIES_CM[p.categoryName]
  if (cat) return `https://www.cardmarket.com/fr/Pokemon/Products/${cat}/${slugCm(p.name)}?language=2`
  const nomProduit = String(nomCm || '').split(' ; ')[0].trim()
  if (nomProduit) return `https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=${encodeURIComponent(nomProduit)}`
  return idProduct ? `https://www.cardmarket.com/fr/Pokemon/Products?idProduct=${idProduct}&language=2` : null
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const num = (v) => (v === null || v === undefined || v === '' || !(Number(v) > 0) ? null : Number(v))
const arrondi = (v) => (v == null ? null : Math.round(v * 100) / 100)

// ── Fichiers Cardmarket ──────────────────────────────────────────────────────
let donnees = null
async function telecharger(chemin) {
  const r = await fetch(BASE + chemin, { signal: AbortSignal.timeout(180000) })
  if (!r.ok) throw new Error(`Cardmarket ${r.status} sur ${chemin}`)
  return r.json()
}
async function charger() {
  const [scelles, guide, cartes] = await Promise.all([
    telecharger('productList/products_nonsingles_6.json'),
    telecharger('priceGuide/price_guide_6.json'),
    telecharger('productList/products_singles_6.json'),
  ])
  const ids = new Set(scelles.products.map((p) => p.idProduct))
  donnees = {
    produits: scelles.products.map((p) => ({ ...p, n: norm(p.name) })),
    parId: new Map(scelles.products.map((p) => [p.idProduct, p])),
    guide: new Map(guide.priceGuides.filter((g) => ids.has(g.idProduct)).map((g) => [g.idProduct, g])),
    cartes: new Map(cartes.products.map((p) => [p.idProduct, p.idExpansion])),
    le: guide.createdAt,
  }
  return donnees
}

// ── Extension Cardmarket d'une extension TCGdex ──────────────────────────────
async function idExpansion(setId) {
  if (!setId) return null
  const { rows: [r] } = await pool.query('SELECT id_expansion, updated_at FROM cm_guide_extension WHERE set_id = $1', [setId])
  // Une extension non trouvée est retentée au bout d'une semaine (cartes ajoutées entre-temps).
  if (r && (r.id_expansion != null || Date.now() - new Date(r.updated_at) < 7 * 864e5)) return r.id_expansion
  let exp = null, nomEn = null
  try {
    const set = await (await fetch(`${TCGDEX}/sets/${encodeURIComponent(setId)}`, { signal: AbortSignal.timeout(20000) })).json()
    for (const c of (set.cards || []).slice(0, 8)) {
      const carte = await (await fetch(`${TCGDEX}/cards/${encodeURIComponent(c.id)}`, { signal: AbortSignal.timeout(20000) })).json()
      const id = Number(carte.pricing?.cardmarket?.idProduct)
      exp = id ? donnees.cartes.get(id) ?? null : null
      if (exp) break
    }
    const en = await fetch(`${TCGDEX_EN}/sets/${encodeURIComponent(setId)}`, { signal: AbortSignal.timeout(20000) })
    nomEn = en.ok ? (await en.json()).name || null : null
  } catch { return null } // TCGdex injoignable : rien n'est mémorisé, on réessaiera.
  // Vérification : le nom anglais de l'extension doit se retrouver dans les
  // produits Cardmarket de l'extension trouvée (une carte mal référencée sur
  // TCGdex ne doit pas relier « Team Magma vs Team Aqua » à « Sandstorm »).
  if (exp != null && !expansionConfirmee(exp, nomEn)) exp = null
  await pool.query(`INSERT INTO cm_guide_extension (set_id, id_expansion, nom_en) VALUES ($1, $2, $3)
    ON CONFLICT (set_id) DO UPDATE SET id_expansion = $2, nom_en = $3, updated_at = now()`, [setId, exp, nomEn])
  return exp
}

// ── Choix du produit Cardmarket ──────────────────────────────────────────────
// Versions à ne jamais retenir pour un produit standard du catalogue.
const SPECIAL = /pokemon center|\bcase\b|\b10 elite|\b6 booster|\b24 sleeved|enhanced|sleeved|costco|sam s club|japanese|\bjp\b|chinese|korean|thai|indonesian/
// Pour chaque catégorie du catalogue : catégorie et nom Cardmarket attendus.
//   plusieurs : plusieurs modèles d'un même produit (mini tins, tripacks…) →
//               médiane de leurs prix ;
//   variante  : catégorie trop vague sans précision (« Coffret — 151 ») → il faut
//               une variante dans le nom du catalogue.
const REGLES = {
  // Booster à l'unité (« Delta Reign Booster ») : médiane des modèles, sans
  // les jumbo ni les versions indonésiennes / thaïes (« ID/TH Booster »).
  Booster: { cat: /Booster$/, nom: /booster$/, exclu: /jumbo|\bid th\b|journey|hope|surprises|gathering/, plusieurs: true },
  ETB: { cat: /Elite Trainer Boxes/, nom: /elite trainer box$/, plusieurs: true },
  Display: { cat: /Display/, nom: /booster box$/ },
  'Demi-Display': { cat: /Display/, nom: /booster box 18 boosters$/ },
  Bundle: { cat: /Display/, nom: /booster bundle$/ },
  'Display Bundle': { cat: /Display/, nom: /booster bundle display$/ },
  // Le catalogue vend la boîte scellée de mini tins (« 151: Mini Tin Display »,
  // 10 mini tins), pas une mini tin seule (demande utilisateur).
  'Mini Tin': { cat: /Tins/, nom: /mini tins? display( box)?$/ },
  // Mini tin à l'unité (« 151: Arcanine Mini Tin ») : médiane des modèles.
  'Mini Tin seule': { cat: /Tins/, nom: /mini tin$/, plusieurs: true },
  Tripack: { cat: /Blisters/, nom: /3 pack blister$/, plusieurs: true },
  'Duo Pack': { cat: /Blisters/, nom: /2 pack blister$/, plusieurs: true, variante: true },
  'Kit AP': { cat: /Box Set/, nom: /build battle box$/ },
  UPC: { cat: /Box Set/, nom: /ultra premium collection/ },
  'Pokébox': { cat: /Tins/, nom: /\btin$/, exclu: /mini/, plusieurs: true, variante: true },
  Coffret: { cat: /Box Set/, nom: /(collection|box)$/, exclu: /build battle|ultra premium|binder|poster|booster|surprise|accessory|figure/, variante: true },
}
const VIDES = new Set(['et', 'de', 'du', 'la', 'le', 'les', 'des', 'and', 'the', 'pokemon'])

// L'extension est confirmée si au moins 60 % des mots de son nom anglais se
// retrouvent dans le nom d'un de ses produits Cardmarket.
function expansionConfirmee(exp, nomEn) {
  const mots = norm(nomEn).split(' ').filter((m) => m && !VIDES.has(m))
  if (!mots.length) return false
  return donnees.produits.some((p) => p.idExpansion === exp
    && mots.filter((m) => (' ' + p.n).includes(' ' + m)).length / mots.length >= 0.6)
}

// Prix du guide, seulement s'il est fiable. Les produits très peu échangés
// (vieux displays…) ont des chiffres incohérents (moyenne 69,95 € et tendance
// 0,02 €, ou offre la moins chère à 49 999 € pour un prix de 99,99 €) : ils
// restent sans prix plutôt qu'avec un faux.
//   1. moyenne des 7 derniers jours ou du dernier jour, comme pour les cartes ;
//   2. sinon la tendance, si elle concorde avec la moyenne (écart ≤ 1,5×) ;
//   3. sinon la moyenne, si l'offre la moins chère la confirme.
// Il faut aussi des offres en vente à un prix cohérent avec le prix retenu.
function prixGuide(g) {
  if (!g) return null
  const t = num(g.trend), a = num(g.avg), bas = num(g.low), recent = num(g.avg7) ?? num(g.avg1)
  let p = null
  if (recent) p = recent
  else if (t && a && Math.max(t, a) / Math.min(t, a) <= 1.5) p = t
  else if (a && bas && bas / a >= 0.5 && bas / a <= 2) p = a
  if (!p || !bas || bas < p / 3.5 || bas > p * 2) return null
  return p
}
const mediane = (l) => { const t = [...l].sort((a, b) => a - b); const m = t.length >> 1; return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2 }

function resultat(produits) {
  const avecPrix = produits.map((p) => ({ p, g: donnees.guide.get(p.idProduct) })).filter((x) => prixGuide(x.g))
  if (!avecPrix.length) return null
  const moy = (f) => arrondi(mediane(avecPrix.map((x) => num(x.g[f])).filter(Boolean)) || null)
  return {
    idProduct: avecPrix[0].p.idProduct,
    nomCm: avecPrix.map((x) => x.p.name).join(' ; ').slice(0, 500),
    nb: avecPrix.length,
    prix: arrondi(mediane(avecPrix.map((x) => prixGuide(x.g)))),
    tendance: moy('trend'), moyenne: moy('avg'), plusBas: moy('low'),
  }
}

export function choisirProduit(nom, categorie, exp) {
  const regle = REGLES[categorie]
  if (!regle || exp == null || !donnees) return null
  const variante = nom.split(' — ').slice(2).join(' ')
  let cands = donnees.produits.filter((p) => p.idExpansion === exp && regle.cat.test(p.categoryName)
    && regle.nom.test(p.n) && !SPECIAL.test(p.n) && !(regle.exclu && regle.exclu.test(p.n)))
  if (variante) {
    const mots = norm(variante).split(' ').filter((m) => m && !VIDES.has(m))
    cands = cands.filter((p) => mots.every((m) => (' ' + p.n).includes(' ' + m)))
  } else if (regle.variante) return null
  if (!cands.length || (cands.length > 1 && !regle.plusieurs)) return null
  return resultat(cands)
}

// Produits Cardmarket imposés quand ils sont rangés dans une autre extension :
// les 8 mini tins Unova (Foudre Noire et Flamme Blanche partagent la même
// série de mini tins, rangée par Cardmarket hors de leurs extensions).
const MINI_TINS_UNOVA = [824098, 824099, 824100, 824101, 824102, 824103, 824104, 824105]
const PRODUITS_IMPOSES = {
  'Mini Tin seule — Foudre Noire': MINI_TINS_UNOVA,
  'Mini Tin seule — Flamme Blanche': MINI_TINS_UNOVA,
  // Coffrets : le nom du catalogue ne dit pas lequel (« Coffret — Méga-Évolution »
  // est le coffret Méga-Kangourex-ex, voir les commentaires de COFFRET_BOX_MAP
  // dans src/CataloguePage.jsx) ; produit Cardmarket choisi un par un le
  // 22/11/2026. Sans correspondance sûre (pas de prix plutôt qu'un faux) :
  // Destinées de Paldea, Mimiqui-GX, Offensive Vapeur, Ombres
  // Ardentes, Tonnerre Perdu, Méga-Ectoplasma-EX Chromatique, Drattak-V.
  'Coffret — 151': [719700],
  'Coffret — Alliance Infaillible — Reshiram et Dracaufeu-GX': [574304],
  'Coffret — Alliance Infaillible — Tortank-GX': [373176],
  'Coffret — Astres Radieux': [669626],
  'Coffret — Aventures Ensemble': [806218],
  'Coffret — Clash des Rebelles': [453388],
  'Coffret — Couronne Stellaire': [779167],
  'Coffret — Célébrations — Dracaufeu-V': [570893],
  'Coffret — Célébrations — Nymphali Obscur-V': [570892],
  'Coffret — Destinées Occultes': [399599],
  'Coffret — Destinées Radieuses': [526080],
  'Coffret — Duo de Choc': [368289],
  'Coffret — Faille Paradoxe': [749087],
  'Coffret — Flamme Blanche': [824106],
  'Coffret — Forces Temporelles': [752019],
  'Coffret — Foudre Noire': [824106],
  'Coffret — Gardiens Ascendants': [296839],
  'Coffret — Harmonie des Esprits — Méga-Ténéfix et Tyranocif-GX': [738984],
  'Coffret — Héros Transcendants': [864107],
  'Coffret — Héros Transcendants — Méga-Lucario-ex': [860576],
  'Coffret — Héros Transcendants — Méga-Gardevoir-ex': [860577],
  'Coffret — Évolutions à Paldea — Coffre Aventure à Paldea': [749098],
  'Coffret — Zénith Suprême — Pikachu-V et Pikachu-VMAX': [683018],
  'Coffret — Stars Étincelantes — Fulgudog-V': [608111], // Boltund V Box
  'Coffret — 151 — Eaux Florissantes': [807118], // 151: Blooming Waters Premium Collection
  // Double Danger : seul le tripack Team Magma est vendu à l'unité sur Cardmarket
  // (le Team Aqua n'y existe qu'en 4-pack américain, autre produit).
  'Tripack — Double Danger — Team Magma': [650957], // Double Crisis: Team Magma 3-Pack Blister
  'Duo Pack — Tempête Argentée et Évolution Céleste — Artikodin, Électhor et Sulfura': [747245], // Articuno, Zapdos & Moltres 2-Pack Blister
  'Coffret — Impact des Destins': [289036],
  'Coffret — Invasion Carmin': [314375],
  'Coffret — La Voie du Maître': [488254],
  'Coffret — Légendes Brillantes': [315686],
  'Coffret — Majesté Des Dragons': [362921],
  'Coffret — Mascarade Crépusculaire': [764569],
  'Coffret — Méga-Évolution': [848361],
  'Coffret — Origine Perdue': [665995],
  'Coffret — Origines Antiques — Groudon': [286991],
  'Coffret — Origines Antiques — Kyogre': [286993],
  'Coffret — Origines Antiques — Méga-Tyranocif-EX': [677504],
  'Coffret — Poing de Fusion': [574438],
  'Coffret — Poings Furieux': [294704],
  'Coffret — Pokémon GO': [653708],
  'Coffret — Primo-Choc': [286969],
  'Coffret — Rivalités Destinées': [819414],
  'Coffret — Rupture Turbo': [288909],
  'Coffret — Règne de Glace': [565743],
  'Coffret — Soleil et Lune': [295134],
  'Coffret — Stars Étincelantes': [606658],
  'Coffret — Styles de combat': [546826],
  'Coffret — Tempête Céleste': [316118],
  'Coffret — Ultra-Prisme': [315111],
  'Coffret — Vigueur Spectrale — Ectoplasma-EX': [294705],
  'Coffret — XY': [287014],
  'Coffret — Zénith Suprême — Zacian-V Chromatique': [683026],
  'Coffret — Zénith Suprême — Zamazenta-V Chromatique': [683027],
  'Coffret — Éclipse Cosmique': [399604],
  'Coffret — Épée et Bouclier — Miaouss-VMAX': [427116],
  'Coffret — Épée et Bouclier — Salarsen-V': [433989],
  'Coffret — Épée et Bouclier — Zacian-V': [412299],
  'Coffret — Épée et Bouclier — Zamazenta-V': [412314],
  'Coffret — Étincelles': [294703],
  'Coffret — Étincelles Déferlantes': [786052],
  'Coffret — Évolution Céleste — Dracolosse-V': [571387],
  'Coffret — Évolutions': [294707],
  // Générations (2016) : les « Red & Blue Collections » de Cardmarket.
  'Coffret — Générations — Dracaufeu-EX': [288958],
  'Coffret — Générations — Tortank-EX': [289037],
  'Coffret — Générations — Florizarre-EX': [289038],
  // UPC : l'« Ultra-Premium Collection » Cardmarket de chacune (23/11/2026).
  'UPC — 30e Anniversaire — Mentali-ex': [895577],
  'UPC — 30e Anniversaire — Noctali-ex': [895578],
  'UPC — Méga-Dracaufeu X-ex': [846718],
  'UPC — Sulfura-ex de la Team Rocket': [844440],
  'UPC — Terapagos-ex': [782517],
  'UPC — Amphinobi-ex': [784540],
  'UPC — Dracaufeu': [670732],
  'UPC — Célébrations 25 Ans — Pikachu et Dracaufeu': [570907],
  // Pokébox : la tin Cardmarket du Pokémon du nom (traduit en anglais), de la
  // bonne époque et hors « US Version » ; choisies le 23/11/2026. Sans tin sûre :
  // Primo-Choc, Impact des Destins et les Pokébox sans Pokémon dans le nom.
  'Pokébox — Chaos Ascendant — Méga-Ectoplasma-ex': [878504],
  'Pokébox — Chaos Ascendant — Méga-Mélodelfe-ex': [878505],
  'Pokébox — Héros Transcendants — Méga-Dracolosse EX': [894473],
  'Pokébox — Héros Transcendants — Méga-Zeraora EX': [894475],
  'Pokébox — Héros Transcendants — Méga-Darkrai EX': [894474],
  'Pokébox — Flammes Fantasmagoriques — Méga-Dracaufeu Y-ex': [862174],
  'Pokébox — Flammes Fantasmagoriques — Méga-Dracaufeu X-ex': [862173],
  'Pokébox — Rivalités Destinées — Mewtwo-ex': [832232],
  'Pokébox — Rivalités Destinées — Nidoking-ex': [832234],
  'Pokébox — Rivalités Destinées — Persian-ex': [832236],
  'Pokébox — Aventures Ensemble — Koraidon-ex': [813960],
  'Pokébox — Aventures Ensemble — Zacian-ex': [813962],
  'Pokébox — Étincelles Déferlantes — Xerneas-ex': [810408],
  'Pokébox — Étincelles Déferlantes — Dialga-ex': [810410],
  'Pokébox — Étincelles Déferlantes — Kyogre-ex': [810406],
  'Pokébox — Forces Temporelles — Roc-de-Fer-ex': [775989],
  'Pokébox — Forces Temporelles — Serpente-Eau-ex': [761003],
  'Pokébox — Forces Temporelles — Ire-Foudre-ex': [775974],
  'Pokébox — Forces Temporelles — Feu-Perçant-ex': [775967],
  'Pokébox — Forces Temporelles — Chef-de-Fer-ex': [775979],
  'Pokébox — Forces Temporelles — Vert-de-Fer-ex': [761005],
  'Pokébox — Destinées de Paldea — Dracaufeu-ex': [745555],
  'Pokébox — Destinées de Paldea — Fort-Ivoire-ex': [750587],
  'Pokébox — Destinées de Paldea — Roue-de-Fer-ex': [750590],
  'Pokébox — Évolutions à Paldea — Miascarade-ex': [720137],
  'Pokébox — Évolutions à Paldea — Palmaval-ex': [720140],
  'Pokébox — Évolutions à Paldea — Flâmigator-ex': [720138],
  'Pokébox — Écarlate et Violet — Miraidon-ex': [703203],
  'Pokébox — Écarlate et Violet — Koraidon-ex': [703205],
  'Pokébox — Zénith Suprême — Électhor de Galar': [683020],
  'Pokébox — Zénith Suprême — Sulfura de Galar': [683021],
  'Pokébox — Zénith Suprême — Artikodin de Galar': [683019],
  'Pokébox — Pokémon GO — Ronflex': [653711],
  'Pokébox — Pokémon GO — Leuphorie': [653710],
  'Pokébox — Pokémon GO — Pikachu': [653742],
  'Pokébox — Stars Étincelantes — Noctali-V': [606788],
  'Pokébox — Stars Étincelantes — Mentali-V': [606786],
  'Pokébox — Évolution Céleste — Aquali-V': [569720],
  'Pokébox — Évolution Céleste — Pyroli-V': [569722],
  'Pokébox — Évolution Céleste — Voltali-V': [569721],
  'Pokébox — Destinées Radieuses — Nigosier-V': [526095],
  'Pokébox — Destinées Radieuses — Blancoton-V': [526085],
  'Pokébox — Destinées Radieuses — Fulgudog-V': [526090],
  'Pokébox — Épée et Bouclier — Gorythmic-V': [433954],
  'Pokébox — Épée et Bouclier — Zacian-V': [465959],
  'Pokébox — Épée et Bouclier — Zamazenta-V': [465964],
  'Pokébox — Épée et Bouclier — Lézargus-V': [433964],
  'Pokébox — Épée et Bouclier — Pyrobut-V': [433959],
  'Pokébox — Destinées Occultes — Léviator-GX': [381210],
  'Pokébox — Destinées Occultes — Raichu-GX': [381216],
  'Pokébox — Destinées Occultes — Dracaufeu-GX': [381213],
  'Pokébox — Alliance Infaillible — Mewtwo et Mew-GX': [393972],
  'Pokébox — Alliance Infaillible — Lucario et Melmetal-GX': [393977],
  'Pokébox — Duo de Choc — Celebi et Florizarre-GX': [369470],
  'Pokébox — Duo de Choc — Aquali-GX': [370310],
  'Pokébox — Duo de Choc — Pyroli-GX': [370308],
  'Pokébox — Duo de Choc — Voltali-GX': [370309],
  'Pokébox — Duo de Choc — Pikachu et Zekrom-GX': [369471],
  'Pokébox — Ultra-Prisme — Necrozma Crinière du Couchant-GX': [316115],
  "Pokébox — Ultra-Prisme — Necrozma Ailes de l'Aurore-GX": [316116],
  'Pokébox — Ultra-Prisme — Phyllali-GX': [361817],
  'Pokébox — Ultra-Prisme — Givrali-GX': [361818],
  'Pokébox — Ombres Ardentes — Ho-Oh-GX': [301242],
  'Pokébox — Ombres Ardentes — Marshadow-GX': [301243],
  'Pokébox — Ombres Ardentes — Necrozma-GX': [301244],
  'Pokébox — Gardiens Ascendants — Tokorico-GX': [296840],
  'Pokébox — Gardiens Ascendants — Tokotoro-GX': [296841],
  'Pokébox — Gardiens Ascendants — Nymphali-GX': [361819],
  'Pokébox — Soleil et Lune — Solgaleo-GX': [295542],
  'Pokébox — Soleil et Lune — Lunala-GX': [295543],
  'Pokébox — Rupture Turbo — Mackogneur-EX': [288910],
  'Pokébox — Rupture Turbo — Léviator-EX': [288911],
  'Pokébox — Rupture Turbo — Mewtwo-EX': [288912],
  'Pokébox — Poings Furieux — Tortank-EX': [286838],
  'Pokébox — Poings Furieux — Florizarre-EX': [286836],
  'Pokébox — Poings Furieux — Dracaufeu-EX': [286837],
  'Pokébox — XY — Xerneas EX': [286831],
  'Pokébox — XY — Yveltal EX': [286832],
  'Pokébox — Platine — Dialga NIV.X': [286906],
  'Pokébox — Platine — Shaymin NIV.X': [286908],
  'Pokébox — EX Émeraude — Rayquaza-EX': [286877],
}

// ── Mise à jour ──────────────────────────────────────────────────────────────
async function coter({ nom, categorie, set_id }) {
  const { rows: [ex] } = await pool.query('SELECT id_product, origine FROM cm_guide_produit WHERE nom = $1', [nom])
  const manuel = ex?.origine === 'admin' && ex.id_product
  const choix = manuel
    ? resultat(donnees.produits.filter((p) => p.idProduct === ex.id_product))
    : PRODUITS_IMPOSES[nom] ? resultat(donnees.produits.filter((p) => PRODUITS_IMPOSES[nom].includes(p.idProduct)))
    : choisirProduit(nom, categorie, await idExpansion(set_id))
  await pool.query(`
    INSERT INTO cm_guide_produit (nom, set_id, id_product, nom_cm, nb, prix, tendance, moyenne, plus_bas, origine, prix_le, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now(), now())
    ON CONFLICT (nom) DO UPDATE SET set_id = COALESCE(EXCLUDED.set_id, cm_guide_produit.set_id),
      id_product = CASE WHEN cm_guide_produit.origine = 'admin' THEN cm_guide_produit.id_product ELSE EXCLUDED.id_product END,
      nom_cm = EXCLUDED.nom_cm, nb = EXCLUDED.nb, prix = EXCLUDED.prix, tendance = EXCLUDED.tendance,
      moyenne = EXCLUDED.moyenne, plus_bas = EXCLUDED.plus_bas,
      origine = CASE WHEN cm_guide_produit.origine = 'admin' THEN 'admin' ELSE EXCLUDED.origine END,
      prix_le = now(), updated_at = now()`,
    [nom, set_id, choix?.idProduct ?? null, choix?.nomCm ?? null, choix?.nb ?? 0, choix?.prix ?? null,
      choix?.tendance ?? null, choix?.moyenne ?? null, choix?.plusBas ?? null, manuel ? 'admin' : choix ? 'auto' : 'introuvable'])
  return Boolean(choix?.prix)
}

let enCours = null
export function lancerGuide() {
  if (enCours) return enCours
  enCours = (async () => {
    const bilan = { produits: 0, cotes: 0, erreur: null }
    try {
      await charger()
      // Le référentiel, plus les produits ajoutés par le catalogue (ETB spéciaux…).
      const { rows } = await pool.query(`
        SELECT nom, categorie, tcg_set_id AS set_id FROM referentiel WHERE tcg_set_id IS NOT NULL
        UNION
        SELECT nom, split_part(nom, ' — ', 1), set_id FROM cm_guide_produit
        WHERE set_id IS NOT NULL AND nom NOT IN (SELECT nom FROM referentiel)`)
      for (const r of rows) {
        bilan.produits++
        try { if (await coter(r)) bilan.cotes++ } catch (e) { console.warn('[cardmarket-guide]', r.nom, e.message) }
      }
    } catch (e) {
      bilan.erreur = e.message
      console.error('[cardmarket-guide]', e.message)
    } finally {
      enCours = null
    }
    console.log(`[cardmarket-guide] ${bilan.cotes}/${bilan.produits} produits scellés cotés.`)
    return bilan
  })()
  return enCours
}

// Un passage quelques instants après le démarrage, puis chaque jour.
export function planifierGuide() {
  setTimeout(() => lancerGuide().catch(() => {}), 60 * 1000)
  setInterval(() => lancerGuide().catch(() => {}), 24 * 60 * 60 * 1000)
}

// Produits vus par le catalogue mais absents du référentiel (ETB ajoutés côté
// site) : mémorisés avec leur extension, puis cotés tout de suite si possible.
export async function noterProduits(sets) {
  const paires = Object.entries(sets || {}).filter(([nom, s]) => nom.includes(' — ') && s).slice(0, 60)
  for (const [nom, setId] of paires) {
    await pool.query(
      `INSERT INTO cm_guide_produit (nom, set_id) VALUES ($1, $2) ON CONFLICT (nom) DO NOTHING`, [String(nom).slice(0, 255), String(setId).slice(0, 40)])
  }
  // Ceux qui n'ont encore jamais été cotés le sont tout de suite (si les
  // fichiers Cardmarket sont chargés et qu'aucun passage n'est en cours).
  if (!donnees || enCours || !paires.length) return
  const { rows } = await pool.query(
    `SELECT nom, set_id FROM cm_guide_produit WHERE nom = ANY($1) AND prix_le IS NULL`, [paires.map(([n]) => n)])
  for (const r of rows) await coter({ nom: r.nom, categorie: r.nom.split(' — ')[0], set_id: r.set_id }).catch(() => {})
}

// Cote du guide pour des produits du catalogue.
export async function coteGuideProduits(noms) {
  if (!noms.length) return {}
  const { rows } = await pool.query(
    `SELECT nom, id_product, nom_cm, nb, prix, tendance, moyenne, plus_bas, prix_le FROM cm_guide_produit WHERE nom = ANY($1) AND prix IS NOT NULL`, [noms])
  return Object.fromEntries(rows.map((r) => [r.nom, {
    prix: Number(r.prix), produit: r.nom_cm, nb: r.nb, tendance: num(r.tendance), moyenne: num(r.moyenne),
    plusBas: num(r.plus_bas), le: r.prix_le, lien: lienRechercheCardmarket(r.nom_cm, r.id_product),
  }]))
}

// ── Administration ───────────────────────────────────────────────────────────
cardmarketGuideRouter.get('/api/admin/cardmarket-guide', authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { rows: [n] } = await pool.query(`SELECT count(*) FILTER (WHERE prix IS NOT NULL)::int AS cotes, count(*)::int AS total, max(prix_le) AS le FROM cm_guide_produit`)
    const { rows: introuvables } = await pool.query(`SELECT nom FROM cm_guide_produit WHERE prix IS NULL ORDER BY nom LIMIT 400`)
    res.json({ enCours: Boolean(enCours), ...n, introuvables: introuvables.map((r) => r.nom) })
  } catch (err) { console.error(err); res.status(500).json({ error: 'État du guide Cardmarket indisponible.' }) }
})
cardmarketGuideRouter.post('/api/admin/cardmarket-guide/lancer', authMiddleware, requireAdmin, (req, res) => {
  lancerGuide().catch(() => {})
  res.status(202).json({ ok: true })
})
// Association manuelle : lien de la page produit Cardmarket (…?idProduct=123).
cardmarketGuideRouter.post('/api/admin/cardmarket-guide/produit', authMiddleware, requireAdmin, async (req, res) => {
  const nom = String(req.body?.nom || '').trim()
  const idProduct = Number((String(req.body?.lien || '').match(/idProduct=(\d+)/) || [])[1] || req.body?.idProduct)
  if (!nom || !(idProduct > 0)) return res.status(400).json({ error: 'Colle le lien Cardmarket du produit (avec ?idProduct=…).' })
  await pool.query(`INSERT INTO cm_guide_produit (nom, id_product, origine) VALUES ($1, $2, 'admin')
    ON CONFLICT (nom) DO UPDATE SET id_product = $2, origine = 'admin', updated_at = now()`, [nom, idProduct])
  if (donnees) await coter({ nom, categorie: nom.split(' — ')[0], set_id: null }).catch(() => {})
  res.json((await coteGuideProduits([nom]))[nom] || { nom, idProduct })
})
