// Prix des produits scellés du catalogue (ETB, displays, coffrets…).
//
//   - eBay : médiane des 3 dernières ventes conclues relevées, et liens de
//     recherche (neuf, et ventes conclues) ;
//   - Cours PokeStars : dernière vente conclue entre membres du même produit ;
//   - Prix officiel de lancement : affiché par le site, voir src/prixLancement.js.
// Résultats gardés 12 h en base.
import { Router } from 'express'
import { pool } from './db.js'
import { produitKey, LANGUE_COTEE, requireAdmin } from './marketplace.js'
import * as ebay from './sources/ebay.js'
import { authMiddleware } from './auth.js'
import { lirePrixEuro } from './cartes.js'
import { coteCardmarketProduits } from './cardmarket-prix.js'
import { coteDesOffres } from './sources/cardmarket.js'
import { coteGuideProduits, noterProduits } from './cardmarket-guide.js'

export const cataloguePrixRouter = Router()

export async function ensureCataloguePrixTables() {
  await pool.query(`
    -- Relevés des ventes conclues eBay d'un produit scellé (bouton « Relever sur PokeStars »).
    CREATE TABLE IF NOT EXISTS produit_releve (
      id         serial PRIMARY KEY,
      nom        varchar(255) NOT NULL,
      user_id    integer REFERENCES user_account(id) ON DELETE SET NULL,
      mediane    numeric(10,2) NOT NULL,
      nb         integer NOT NULL,
      min        numeric(10,2),
      max        numeric(10,2),
      ventes     jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS produit_releve_nom_idx ON produit_releve(nom, created_at DESC);
    CREATE TABLE IF NOT EXISTS produit_prix (
      nom        varchar(255) PRIMARY KEY,
      data       jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    -- Prix français saisi à la main par un admin (offres françaises Cardmarket),
    -- prioritaire sur tous les autres : sans clés de l'API Cardmarket, aucune
    -- source automatique ne donne le prix français des ETB anciennes.
    CREATE TABLE IF NOT EXISTS produit_prix_fr (
      nom        varchar(255) PRIMARY KEY,
      prix       numeric(10,2) NOT NULL CHECK (prix > 0),
      lien       varchar(500),
      user_id    integer REFERENCES user_account(id) ON DELETE SET NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`)
}

// Prix français manuels de plusieurs produits : { nom: { prix, lien, le } }.
export async function prixFrManuels(noms) {
  if (!noms.length) return {}
  const { rows } = await pool.query('SELECT nom, prix, lien, updated_at FROM produit_prix_fr WHERE nom = ANY($1)', [noms])
  return Object.fromEntries(rows.map((r) => [r.nom, { prix: Number(r.prix), lien: r.lien, le: r.updated_at }]))
}

// Le guide Cardmarket est un prix toutes langues confondues (surtout les boîtes
// anglaises) : écarté s'il est plus de 2 fois sous les ventes eBay françaises,
// comme sur le catalogue (src/CataloguePage.jsx, guideFiable).
const guideFiable = (guide, releve) =>
  guide?.prix > 0 && !(releve?.mediane > 0 && releve.mediane / guide.prix > 2) ? guide.prix : null

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
// « ex » (UPC Mew-ex, Terapagos-ex…) : souvent omis par les vendeurs.
const VIDES = new Set(['de', 'a', 'la', 'le', 'et', 'des', 'du', 'en', 'pokemon', 'ex'])
const REQUETE = {
  ETB: 'coffret dresseur elite', Booster: 'booster', Display: 'display', 'Demi-Display': 'demi display', Bundle: 'bundle', 'Display Bundle': 'display bundle', 'Mini Tin': 'display mini tin', 'Mini Tin seule': 'mini tin', 'Kit AP': 'kit avant premiere',
  Tripack: 'tripack', Coffret: 'coffret', 'Pokébox': 'pokebox', 'Duo Pack': 'duopack', UPC: 'ultra premium collection',
}
const MINI_TINS_DISPLAY = /mini ?tins?.*\bdisplay\b|\bdisplay\b.*mini ?tins?|\b(8|10|dix|huit) (x )?mini ?tins?|mini ?tins? x ?(8|10)\b/
const CATEGORIE_TITRE = {
  ETB: /coffret dresseur|etb|elite trainer/, Booster: /booster/, Display: /display|boite de 36|36 boosters/, 'Demi-Display': /demie? ?display|18 boosters/, Bundle: /bundle/, 'Display Bundle': /bundle/,
  // Display de mini tins : « display », ou « 8/10 mini tins » accolés (le « 8 »
  // de « EV8.5 » ou le « 10 » de « EV10.5 » ne comptent pas).
  'Mini Tin': MINI_TINS_DISPLAY, 'Mini Tin seule': /mini ?tins?/,
  // Kit d'avant-première : pas les « Kit Collection … » (coffrets) ni les « kits » de tripack.
  'Kit AP': /avant premiere|kit ap|\bap\b|pre ?release/,
  // « Coffre Aventure à Paldea » ; les coffrets 4 boosters sont souvent vendus « Collection … ».
  Tripack: /tri ?pack/, Coffret: /coffret|coffre\b|collection/, 'Pokébox': /pokebox|poke box/, 'Duo Pack': /duo ?pack/, UPC: /ultra premium|upc/,
}
// Titres qui ne désignent pas le produit lui-même : lots (« 2 Tripack »,
// « lots de 2 », « deux bundles »), version étrangère (« VO », boosters
// thaïlandais), produit ouvert.
const EXCLUS = /\b(lots?|lotde|case|x ?\d+|[2-9] ?x|duo etb|[2-9] etb|[2-9] coffrets|[2-9] (tripacks?|displays?|bundles?|pokebox)|[2-7] mini ?tins?|deux (bundles?|tripacks?|displays?)|set complet|japonais|japanese|anglais|english|vo|thai\w*|carte promo seule|sleeves?|protege|non scellee?)\b/
// Accessoires vendus « autour » d'un produit (pochettes de l'ETB vendues seules,
// vitrines acryliques, boîtes vides…) : leur titre contient le nom du produit
// mais ce n'est pas le produit. Testé sur le titre normalisé (sans accents).
// Toujours un accessoire, quel que soit le reste du titre.
const ACCESSOIRE = /\b(vitrines?|acryli\w*|plexi\w*|etuis?|magnetique|imprimee? en 3d|3d|vides?|empty|sans (cartes?|boosters?)|boite seule|box only|intercalaires?|dividers?|playmat|tapis|deck ?box|classeur|portfolio|des de jeu|set de des|dice|marqueurs?|livrets?|guide du joueur|player ?s guide)\b/
// Accessoire seulement si le titre ne parle d'aucun booster : une vraie annonce
// d'ETB peut écrire « 9 boosters + 65 pochettes ».
const CONTENU_SEUL = /\b(pochettes?|sleeves?|protections?|proteges?|\d+ ?ct)\b/
// Seul l'objet principal compte : ce qui suit « + », « avec », « with » ou une
// parenthèse est un bonus (« ETB … + protection acrylique » est bien un ETB).
const objetPrincipal = (titre) => norm(String(titre || '').split(/\s\+|\+\s|\bavec\b|\bwith\b|\(/i)[0])
const estAccessoire = (titre) => {
  const t = objetPrincipal(titre)
  return ACCESSOIRE.test(t) || (CONTENU_SEUL.test(t) && !/\bboosters?\b/.test(t))
}
// Annonce en anglais : vocabulaire ou noms d'extension anglais, sans aucun mot
// français. Un même nom (« 151 », « Pokémon GO », « Méga-Évolution ») s'écrit
// pareil dans les deux langues : sans ce filtre, un ETB anglais compterait pour
// le prix de l'ETB français.
const TITRE_ANGLAIS = /\b(elite trainer box|trainer box|booster box|booster display box|sealed|factory|brand new|scarlet|sword|shield|sun moon|sun and moon|anniversary|phantasmal|ascended heroes|perfect order|chaos rising|destined rivals|journey together|prismatic|surging sparks|stellar crown|twilight masquerade|shrouded fable|paldean fates|paldea evolved|paradox rift|temporal forces|obsidian flames|black bolt|white flare|crown zenith|brilliant stars|lost origin|silver tempest|astral radiance|fusion strike|evolving skies|chilling reign|battle styles|vivid voltage|darkness ablaze|rebel clash|hidden fates|cosmic eclipse|unified minds|unbroken bonds|team up|lost thunder|celestial storm|forbidden light|ultra prism|crimson invasion|burning shadows|guardians rising)\b/
const TITRE_FRANCAIS = /\b(fr|francais|francaise|french|vf|jcc|coffret|dresseur|scelle|scellee|neuf|neuve|ecarlate|epee|bouclier|soleil|lune|boite|boosters? fr)\b/
// Annonce étrangère traduite automatiquement par eBay : le nom anglais de
// l'extension y est traduit mot à mot (« Darkness Ablaze » → « Ténèbres
// Incendiées » au lieu de « Ténèbres Embrasées »). C'est un produit anglais,
// même si le titre est en français. ETB Plus : produit anglais uniquement.
const TRADUCTION_AUTO = /\b(tenebres incendiees|obscurite (embrasee|ardente)|styles? de bataille|cie(l|ux) en evolution|regne (glacial|refroidissant|froid)|frappe de fusion|etoiles brillantes|rayonnement astral|tempete d argent|tension vive|voltage vif|choc (des )?rebelles?|destins brillants|chemin du champion|zenith de la couronne|flammes d obsidienne|faille du paradoxe|mascarade du crepuscule|fable voilee|destins de paldea|etincelles montantes|rivaux destines|voyage ensemble|elite trainer box plus|etb plus|bouclier plus|bouclier base|set de base|ensemble de base|elite de base|scellee? en usine)\b/
// « 25th Anniversary » : l'UPC Célébrations français s'écrit « 25 ans ». Un titre
// qui finit par « EN » ou « EN (1) » signale la langue de la boîte.
const MARQUE_ANGLAIS = /\b25th\b|\ben( \d+)?$/
const estAnglais = (t) => TRADUCTION_AUTO.test(t) || MARQUE_ANGLAIS.test(t) || (TITRE_ANGLAIS.test(t) && !TITRE_FRANCAIS.test(t))
// Un mot du nom doit être le début d'un mot du titre (« flamme » vaut pour
// « flammes »), pas un simple morceau : « go » ne doit pas trouver « fantasmagoriques ».
const contientMot = (t, mot) => (' ' + t).includes(' ' + mot)
// Un demi-display (18 boosters) contient « display » : il ne doit pas compter pour le Display complet.
const DEMI = /demie? ?display|18 boosters/
// De même, une caisse de 10 bundles contient « display » et « bundle » : chaque
// vente ne compte que pour son propre format (Display, Bundle, Display Bundle).
// « Bundle … sortie de display » est un bundle seul.
const CAISSE_BUNDLES = /display|10 bundles|x ?10\b|carton/
const caisseBundles = (t) => CAISSE_BUNDLES.test(t.replace(/sortie de display/g, ''))
// Foudre Noire et Flamme Blanche (EV10.5) : seuls le coffret Victini et les mini
// tins Unys sont communs aux deux. Ailleurs, un titre qui cite les deux vend
// les deux produits (« Duo Bundle », tripacks des deux sets).
const JUMEAUX_PARTAGES = new Set(['Coffret', 'Mini Tin', 'Mini Tin seule'])
const ANNIVERSAIRE_30 = /\b30 ?(ans|e|eme|em|th)\b|\b30e? anniversaire|trentieme/
const lesDeuxJumeaux =(t) => /foudre noire?/.test(t) && /flammes? (blanches?|flanche)/.test(t)
const autreFormat = (categorie, t) =>
  (categorie === 'Display' && (DEMI.test(t) || /bundle/.test(t)))
  || (categorie === 'Bundle' && (caisseBundles(t) || /\b(duo|deux)\b/.test(t)))
  || (categorie === 'Display Bundle' && !caisseBundles(t))
  || (!JUMEAUX_PARTAGES.has(categorie) && lesDeuxJumeaux(t))
  // Une mini tin seule : pas une boîte de 8 ou 10 ni un lot ; un display de
  // mini tins n'est pas « modèle aléatoire » ou « au choix ».
  || (categorie === 'Mini Tin seule' && (MINI_TINS_DISPLAY.test(t) || /lot|carton/.test(t)))
  || (categorie === 'Mini Tin' && /aleatoire|au choix/.test(t))
  // Tripack : un « artset » réunit les tripacks de toutes les illustrations.
  || (categorie === 'Tripack' && /artset|arset|display|case/.test(t))
  || (categorie === 'Kit AP' && /display|bundle|etb|dresseur|elite|ultra premium|upc|collection|poster|tripack|stade/.test(t))
  // Coffret 4 boosters : ni ETB (« Coffret Dresseur d'Élite »), ni UPC, ni Pokébox,
  // tripack, display… vendus « coffret » ; ni booster « issu de coffret ».
  || (categorie === 'Coffret' && /upc|ultra premium|dresseur|elite|etb|pokebox|poke box|tripack|demi|display|bundle|mini ?tin|duo ?pack|issu|poster|kit ap|avant premiere|figurine|deck/.test(t))
  // UPC : les cartes promo du coffret vendues seules ne sont pas le coffret ;
  // une annonce qui cite deux UPC (Noctali et Mentali, Mentali + coffret
  // Mewtwo) les vend ensemble ; « 10 boosters … UPC » : le contenu vendu à part
  // (un UPC en contient 16 ou 18).
  || (categorie === 'UPC' && (/\b(cartes?|promos?|mewtwo|([1-9]|1[0-5]) boosters?)\b/.test(t) || (/noctali/.test(t) && /mentali/.test(t))))
  // Un booster seul : pas une boîte (« boîte de boosters », « booster box »), un
  // lot, un kit, un artset ni un produit qui en contient plusieurs ; pas un
  // « booster loisir » / « échantillon » (sachet de 3 cartes) ni un booster
  // « issu de coffret ».
  || (categorie === 'Booster' && /display|bundle|coffret|etb|tripack|blister|lot|demi|\d+ boosters|x ?\d+\b|[2-9] ?booster|boite|box|kit|collection|art ?set|arset|mini ?tin|duo ?pack|poster|surprise|loisir|echantillon|issu/.test(t))

// Façons courantes d'écrire un même mot du nom dans les titres eBay.
const EQUIVALENTS = {
  '30e': ['30'], anniversaire: ['anniversaire', '30 ans', '30ans'],
  // Noms des variantes d'ETB tels que les écrivent les vendeurs français.
  rugissement: ['rugissement', 'rugit'], phyllali: ['phyllali', 'vert de fer'],
  // Styles de combat — Frappe Unique : l'ETB rouge (Shifours Poing Final).
  frappe: ['frappe', 'rouge', 'poing final'], unique: ['unique', 'rouge', 'poing final'],
  // UPC Mew-ex : la Collection Ultra-Premium Pokémon 151.
  mew: ['mew', '151'],
  electhor: ['electhor', 'elector'],
  // Collection Paldea (Destinées de Paldea) : trois variantes au même prix.
  chochodile: ['chochodile', 'poussacha', 'coiffeton', 'koraidon', 'miraidon'],
}

// Produits dont le nom du catalogue contient des mots que les vendeurs n'écrivent
// jamais : on cherche leurs ventes sous le nom courant. Il n'existe qu'un ETB
// Destinées Radieuses en français, vendu « ETB Destinées Radieuses ».
const NOM_EN_VENTE = {
  'ETB — Destinées Radieuses Coffre Étincelant': 'Destinées Radieuses',
  // L'UPC Dracaufeu d'Épée et Bouclier (2022) : sans « Épée/Bouclier » dans le
  // titre, c'est presque toujours l'UPC Méga-Dracaufeu X-ex (ME02).
  'UPC — Dracaufeu': 'Dracaufeu Épée Bouclier',
  // Le « X » est rarement écrit ; c'est le seul UPC Méga-Dracaufeu français.
  'UPC — Méga-Dracaufeu X-ex': 'Méga Dracaufeu',
  // Les vendeurs écrivent « Célébrations 25 ans » sans Pikachu ni Dracaufeu.
  'UPC — Célébrations 25 Ans — Pikachu et Dracaufeu': 'Célébrations 25',
  // Coffrets 4 boosters (seed-coffret.js) : vendus sous le nom de leur Pokémon.
  'Coffret — 151': 'Électhor 151',
  'Coffret — 151 — Eaux Florissantes': 'Eaux Florissantes',
  'Coffret — Évolutions à Paldea — Coffre Aventure à Paldea': 'Coffre Aventure Paldea',
  'Coffret — Destinées de Paldea': 'Destinées de Paldea Chochodile',
  'Coffret — Faille Paradoxe': 'Dogrino',
  'Coffret — Forces Temporelles': 'Tag-Tag',
  'Coffret — Mascarade Crépusculaire': 'Superdofin',
  'Coffret — Couronne Stellaire': 'Tomberro',
  'Coffret — Étincelles Déferlantes': 'Ursaking',
  // « Coffret Zacian » seul : le coffret Célébrations 25 ans ; « Coffret Mewtwo » : la figurine 30 ans.
  'Coffret — Aventures Ensemble': 'Zacian Nabil',
  'Coffret — Rivalités Destinées': 'Mewtwo Team Rocket',
  'Pokébox — Rivalités Destinées — Mewtwo-ex': 'Mewtwo Team Rocket',
  // Le duo pack Ectoplasma 2026 (Mimiqui, Marshadow) n'est pas celui de la rentrée 2024.
  'Duo Pack — Rentrée 2024 — Ectoplasma': 'Ectoplasma 2024',
  // Coffrets V / ex vendus sous le nom de leur Pokémon, sans l'extension
  // (« Coffret Dracolosse V », « Coffret Nymphali Obscur-V 25 ans »).
  'Coffret — Évolution Céleste — Dracolosse-V': 'Dracolosse V',
  'Coffret — Évolution Céleste — Drattak-V': 'Drattak V',
  'Coffret — Célébrations — Nymphali Obscur-V': 'Nymphali Obscur',
  'Coffret — Stars Étincelantes — Fulgudog-V': 'Fulgudog',
  'Coffret — Zénith Suprême — Regidrago-V': 'Regidrago',
  'Coffret — Zénith Suprême — Regieleki-V': 'Regieleki',
  'Coffret — Épée et Bouclier — Salarsen-V': 'Salarsen',
  'Coffret — Héros Transcendants — Méga-Gardevoir-ex': 'Méga Gardevoir',
  'Coffret — Héros Transcendants — Méga-Lucario-ex': 'Méga Lucario',
  // Un seul coffret Victini pour les deux sets jumeaux.
  'Coffret — Foudre Noire': 'Victini',
  'Coffret — Flamme Blanche': 'Victini',
}

// Pokébox et Duo Pack : vendus sous le nom du Pokémon (« Pokébox Serpente-Eau
// ex »), rarement avec l'extension. Sauf les Pokémon qui ont plusieurs Pokébox
// au catalogue (Dracaufeu-ex, -EX, -GX ; Koraidon-ex en EV1 et EV9…) : là,
// l'extension les départage. « ex » étant ignoré, Dracaufeu-ex et Dracaufeu-EX
// se confondraient sans elle.
const POKEMON_PARTAGES = /koraidon|dracaufeu|mewtwo|ectoplasma/i
function decouper(nom) {
  const [categorie, ...reste] = nom.split(' — ')
  const dernier = reste.at(-1)
  const parPokemon = (categorie === 'Pokébox' || categorie === 'Duo Pack') && reste.length > 1 && !POKEMON_PARTAGES.test(dernier)
  return { categorie: REQUETE[categorie] ? categorie : null, reste: NOM_EN_VENTE[nom] || (parPokemon ? dernier : reste.join(' ')) || nom }
}

// Le prix boutique n'est plus lu chez les revendeurs (Hikaru revend les anciens
// produits au prix de collection) : le site affiche le prix officiel de
// lancement, tenu dans src/prixLancement.js.

// Une vente eBay n'est retenue que si elle désigne bien ce produit : catégorie
// et tous les mots du nom dans le titre, pas d'autre langue, pas de lot.
export function venteProduitRetenue(titre, nom) {
  const { categorie, reste } = decouper(nom)
  const t = norm(titre)
  if (EXCLUS.test(t) || estAccessoire(titre) || estAnglais(t) || !ebay.titreAccepte(titre)) return false
  if (categorie && (!CATEGORIE_TITRE[categorie].test(t) || autreFormat(categorie, t))) return false
  // Célébrations (25 ans, 2021) : l'ETB « 30th Celebration » (2026) est un
  // autre produit, qui cite aussi « Celebration ».
  if (/celebration/.test(norm(reste)) && !/\b30/.test(norm(reste)) && ANNIVERSAIRE_30.test(t)) return false
  // Singulier accepté pour un mot au pluriel : « Rivalité Destinées » est bien
  // une vente de Rivalités Destinées.
  const present = (e) => contientMot(t, e) || (e.length > 4 && e.endsWith('s') && contientMot(t, e.slice(0, -1)))
  return norm(reste).split(' ').filter((m) => m && !VIDES.has(m)).every((m) => (EQUIVALENTS[m] || [m]).some(present))
}

// Prix eBay d'un produit : médiane de ses 3 ventes les plus récentes, tous
// relevés confondus (voir dernieresVentes).
// Plancher par catégorie : un booster « vendu » 1 ou 2 € est une enchère dont
// le vendeur se rattrape sur le port, pas le prix du booster. Un vendeur qui en
// enchaîne des dizaines échappe au filtre statistique de dernieresVentes.
const PRIX_PLANCHER = { Booster: 3 }
export function prixPlausible(nom, prix) {
  const plancher = PRIX_PLANCHER[nom.split(" — ")[0]]
  return !plancher || Number(String(prix).replace(",", ".")) >= plancher
}

async function relevesProduits(noms) {
  const { rows } = await pool.query(
    `SELECT nom, ventes, created_at FROM produit_releve WHERE nom = ANY($1) ORDER BY created_at DESC, id DESC`, [noms])
  const parNom = {}
  // Les ventes déjà enregistrées repassent par le filtre actuel : un relevé
  // ancien qui contenait des accessoires (pochettes, vitrines…) est corrigé.
  for (const r of rows) (parNom[r.nom] ||= []).push({ ...r, ventes: (r.ventes || []).filter((v) => venteProduitRetenue(v.titre, r.nom) && prixPlausible(r.nom, v.prix)) })
  // Produit générique (« ETB — Épée et Bouclier ») : un ancien relevé fait sur
  // sa page peut contenir les autres ETB de la série, qui citent aussi son nom.
  for (const [nom, rel] of Object.entries(parNom)) {
    if (!generique(nom)) continue
    const garder = await filtreGenerique(nom)
    for (const r of rel) r.ventes = r.ventes.filter(garder)
  }
  const out = {}
  for (const [nom, rel] of Object.entries(parNom)) {
    const d = ebay.dernieresVentes(rel)
    if (d) out[nom] = { ...d, le: rel[0].created_at }
  }
  return out
}

function liensEbay(nom) {
  const q = `${nom.replace(/ — /g, ' ')} pokemon`
  const base = `https://www.ebay.fr/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_ItemCondition=1000`
  // LH_PrefLoc=1 : seulement les objets situés en France (pas de vendeurs
  // étrangers ni de titres traduits automatiquement par eBay).
  return { ebay: `${base}&LH_PrefLoc=1`, ebayVendus: `${base}&LH_Sold=1&LH_Complete=1&LH_PrefLoc=1` }
}

async function construire(nom) {
  const ebayFr = ebay.isConfigured() ? await ebay.getPrice(nom.replace(/ — /g, ' ')).catch(() => null) : null
  return { ebay: ebayFr, liens: liensEbay(nom) }
}

async function prixProduit(nom) {
  const { rows: [c] } = await pool.query(
    `SELECT data FROM produit_prix WHERE nom = $1 AND updated_at > now() - interval '12 hours'`, [nom])
  if (c) return c.data
  const data = await construire(nom)
  await pool.query(
    `INSERT INTO produit_prix (nom, data, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (nom) DO UPDATE SET data = $2, updated_at = now()`, [nom, data]).catch(() => {})
  return data
}

// Prix unitaire d'un produit scellé au moment où il entre dans une collection,
// dans l'ordre d'affichage du catalogue. null si rien n'est connu.
// Ordre (Cardmarket d'abord, demande utilisateur) : prix français saisi,
// cote Cardmarket FR (API), guide des prix Cardmarket, ventes eBay conclues,
// Bourse PokeStars, annonces eBay.
// Coffrets : la médiane des 3 dernières ventes eBay passe avant toute autre
// source, prix saisi et Cardmarket compris (demande utilisateur). Il faut au
// moins 3 ventes : une vente isolée peut être un lot ou une erreur de titre.
export const ebayDabord = (nom) => String(nom || '').split(' — ')[0] === 'Coffret'

export async function prixActuelProduit(nom) {
  const releve = (await relevesProduits([nom]).catch(() => ({})))[nom]
  if (ebayDabord(nom) && releve?.nb >= 3 && releve.mediane > 0) return releve.mediane
  const manuel = (await prixFrManuels([nom]).catch(() => ({})))[nom]
  if (manuel?.prix > 0) return manuel.prix
  // Comme sur le site en ligne : au moins 3 ventes eBay françaises relevées
  // l'emportent (prix réellement payé pour la version française).
  if (releve?.nb >= 3 && releve.mediane > 0) return releve.mediane
  const cmFr = (await coteCardmarketProduits([nom]).catch(() => ({})))[nom]
  if (cmFr?.prix > 0) return cmFr.prix
  const guide = guideFiable((await coteGuideProduits([nom]).catch(() => ({})))[nom], releve)
  if (guide) return guide
  if (releve?.mediane > 0) return releve.mediane
  const cle = produitKey({ nom, categorie: decouper(nom).categorie, set_extension: null, numero_carte: null })
  const { rows: [b] } = await pool.query(
    `SELECT prix FROM vente WHERE statut = 'conclue' AND langue = $2 AND produit_key = $1
     ORDER BY conclue_at DESC LIMIT 1`, [cle, LANGUE_COTEE]).catch(() => ({ rows: [] }))
  if (Number(b?.prix) > 0) return Number(b.prix)
  const data = await prixProduit(nom).catch(() => null)
  const p = Number(data?.ebay?.price)
  return p > 0 ? p : null
}

// Même prix que prixActuelProduit, pour plusieurs produits d'un coup (synchro de
// la collection) : relevés, Cardmarket FR et Bourse lus en trois requêtes ; seuls
// les produits sans aucun de ces prix passent par eBay / la boutique (cache 12 h).
// Renvoie { nom: { prix, source } } ; un produit sans prix connu est absent.
export async function prixActuelsProduits(noms) {
  noms = [...new Set(noms)]
  if (!noms.length) return {}
  const cles = new Map(noms.map((n) => [produitKey({ nom: n, categorie: decouper(n).categorie, set_extension: null, numero_carte: null }), n]))
  const [manuels, releves, cotesCm, guides, { rows }] = await Promise.all([
    prixFrManuels(noms).catch(() => ({})),
    relevesProduits(noms).catch(() => ({})),
    coteCardmarketProduits(noms).catch(() => ({})),
    coteGuideProduits(noms).catch(() => ({})),
    pool.query(
      `SELECT produit_key, (array_agg(prix ORDER BY conclue_at DESC))[1] AS dernier
       FROM vente WHERE statut = 'conclue' AND langue = $2 AND produit_key = ANY($1) GROUP BY produit_key`,
      [[...cles.keys()], LANGUE_COTEE]).catch(() => ({ rows: [] })),
  ])
  const bourse = new Map(rows.map((r) => [cles.get(r.produit_key), Number(r.dernier)]))

  const out = {}
  const restants = []
  for (const nom of noms) {
    const r = releves[nom], cm = cotesCm[nom], b = bourse.get(nom), g = guideFiable(guides[nom], r)
    if (ebayDabord(nom) && r?.nb >= 3 && r.mediane > 0) out[nom] = { prix: Number(r.mediane), source: 'ebay' }
    else if (manuels[nom]?.prix > 0) out[nom] = { prix: manuels[nom].prix, source: 'cardmarket_fr' }
    else if (r?.nb >= 3 && r.mediane > 0) out[nom] = { prix: Number(r.mediane), source: 'ebay' }
    else if (cm?.prix > 0) out[nom] = { prix: cm.prix, source: 'cardmarket_fr' }
    else if (g) out[nom] = { prix: g, source: 'cardmarket' }
    else if (r?.mediane > 0) out[nom] = { prix: Number(r.mediane), source: 'ebay' }
    else if (b > 0) out[nom] = { prix: b, source: 'bourse' }
    else restants.push(nom)
  }
  let i = 0
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < restants.length) {
      const nom = restants[i++]
      const data = await prixProduit(nom).catch(() => null)
      if (Number(data?.ebay?.price) > 0) out[nom] = { prix: Number(data.ebay.price), source: 'ebay_annonces' }
    }
  }))
  return out
}

// Relevé Cardmarket d'un produit scellé (favori « Relever sur PokeStars » sur la
// page produit, offres en français ?language=2) : médiane des 5 offres les
// moins chères, enregistrée comme prix français du produit (comme une saisie
// admin, avec le lien de la page). Le guide Cardmarket mêle toutes les langues.
cataloguePrixRouter.post('/api/catalogue/releve-cardmarket', authMiddleware, requireAdmin, async (req, res) => {
  const nom = String(req.body?.nom || '').trim().slice(0, 255)
  const url = String(req.body?.url || '').slice(0, 500)
  const brutes = Array.isArray(req.body?.offres) ? req.body.offres.slice(0, 300) : []
  try {
    if (!nom) return res.status(400).json({ error: 'Produit manquant.' })
    if (!/^https:\/\/www\.cardmarket\.com\//.test(url)) return res.status(400).json({ error: 'Relevé à faire depuis une page produit Cardmarket.' })
    if (!/[?&]language=2(&|$)/.test(url)) return res.status(400).json({ error: 'La page Cardmarket doit filtrer les offres en français (language=2).' })
    const lues = brutes.map((o) => ({ prix: lirePrixEuro(o.prix), etat: '', langue: String(o.langue || '').slice(0, 40), foil: false }))
      .filter((o) => o.prix && (!o.langue || /fran|french/i.test(o.langue)))
    if (!lues.length) return res.status(422).json({ error: 'Aucune offre en français lisible sur cette page Cardmarket.' })
    const cote = coteDesOffres(lues)
    await pool.query(`INSERT INTO produit_prix_fr (nom, prix, lien, user_id) VALUES ($1, $2, $3, $4)
      ON CONFLICT (nom) DO UPDATE SET prix = $2, lien = $3, user_id = $4, updated_at = now()`,
      [nom, cote.prix, url, req.user.id])
    res.status(201).json({ nom, releve: { prix: cote.prix, nb: cote.nb, lues: lues.length, min: cote.min, max: cote.max }, manuelFr: (await prixFrManuels([nom]))[nom] })
  } catch (err) {
    console.error('[releve-cardmarket produit]', err.message)
    res.status(500).json({ error: "Le relevé Cardmarket n'a pas pu être enregistré." })
  }
})

// Admin : saisir ou effacer (prix vide) le prix français d'un produit.
cataloguePrixRouter.post('/api/admin/prix-fr', authMiddleware, requireAdmin, async (req, res) => {
  const nom = String(req.body?.nom || '').trim().slice(0, 255)
  const brut = String(req.body?.prix ?? '').replace(/\s/g, '').replace(',', '.')
  const lien = String(req.body?.lien || '').trim().slice(0, 500) || null
  if (!nom) return res.status(400).json({ error: 'Produit manquant.' })
  try {
    if (brut === '') {
      await pool.query('DELETE FROM produit_prix_fr WHERE nom = $1', [nom])
      return res.json({ nom, manuelFr: null })
    }
    const prix = Number(brut)
    if (!(prix > 0 && prix < 1e7)) return res.status(400).json({ error: 'Prix invalide.' })
    if (lien && !/^https:\/\/(www\.)?cardmarket\.com\//.test(lien)) return res.status(400).json({ error: 'Le lien doit être une page cardmarket.com.' })
    await pool.query(`INSERT INTO produit_prix_fr (nom, prix, lien, user_id) VALUES ($1, $2, $3, $4)
      ON CONFLICT (nom) DO UPDATE SET prix = $2, lien = COALESCE($3, produit_prix_fr.lien), user_id = $4, updated_at = now()`,
      [nom, Math.round(prix * 100) / 100, lien, req.user.id])
    res.json({ nom, manuelFr: (await prixFrManuels([nom]))[nom] })
  } catch (err) {
    console.error('[prix-fr]', err.message)
    res.status(500).json({ error: "Le prix n'a pas pu être enregistré." })
  }
})

cataloguePrixRouter.post('/api/catalogue/prix', async (req, res) => {
  const noms = [...new Set((req.body?.noms || []).map(String))].slice(0, 60)
  const out = {}
  try {
    // Produits affichés hors référentiel (ETB ajoutés par le site) : mémorisés
    // avec leur extension pour recevoir aussi une cote Cardmarket.
    if (req.body?.sets && typeof req.body.sets === 'object') noterProduits(req.body.sets).catch(() => {})
    // Cours PokeStars des produits demandés, en une requête.
    const cles = new Map(noms.map((n) => [produitKey({ nom: n, categorie: decouper(n).categorie, set_extension: null, numero_carte: null }), n]))
    const { rows } = await pool.query(
      `SELECT produit_key, (array_agg(prix ORDER BY conclue_at DESC))[1] AS dernier, count(*)::int AS nb
       FROM vente WHERE statut = 'conclue' AND langue = $2 AND produit_key = ANY($1) GROUP BY produit_key`,
      [[...cles.keys()], LANGUE_COTEE])
    const bourse = new Map(rows.map((r) => [cles.get(r.produit_key), { dernier: Number(r.dernier), nb: r.nb }]))
    const releves = await relevesProduits(noms).catch(() => ({}))
    const cotesCm = await coteCardmarketProduits(noms).catch(() => ({}))
    const guides = await coteGuideProduits(noms).catch(() => ({}))
    const manuels = await prixFrManuels(noms).catch(() => ({}))

    let i = 0
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (i < noms.length) {
        const nom = noms[i++]
        try { out[nom] = { ...(await prixProduit(nom)), bourse: bourse.get(nom) || null, releve: releves[nom] || null, cardmarketFr: cotesCm[nom] || null, guide: guides[nom] || null, manuelFr: manuels[nom] || null } } catch { out[nom] = null }
      }
    }))
    res.json(out)
  } catch (err) {
    console.error('[catalogue-prix]', err.message)
    res.status(500).json({ error: 'Les prix du catalogue sont indisponibles pour le moment.' })
  }
})

// Reçoit les ventes conclues lues sur eBay par le bouton de relevé, pour un produit scellé.
cataloguePrixRouter.post('/api/catalogue/releve-ebay', authMiddleware, async (req, res) => {
  const nom = String(req.body?.nom || '').slice(0, 255)
  const brutes = Array.isArray(req.body?.ventes) ? req.body.ventes.slice(0, 300) : []
  if (!nom || !brutes.length) return res.status(400).json({ error: 'Aucune vente reçue : lance le bouton depuis la page eBay des ventes conclues.' })
  try {
    const retenues = brutes
      .map((v) => ({ titre: String(v.titre || '').slice(0, 200), prix: lirePrixEuro(v.prix), date: v.date ? String(v.date).slice(0, 40) : null }))
      .filter((v) => v.prix && venteProduitRetenue(v.titre, nom))
    if (!retenues.length) {
      return res.status(422).json({ error: `Aucune vente ne correspond à ce produit sur ${brutes.length} (version française, produit seul, bon nom).` })
    }
    const { prix, retenus } = ebay.medianeRobuste(retenues.map((v) => v.prix))
    await pool.query(
      `INSERT INTO produit_releve (nom, user_id, mediane, nb, min, max, ventes) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [nom, req.user.id, prix.toFixed(2), retenus.length, retenus[0], retenus.at(-1), JSON.stringify(retenues)])
    const releve = (await relevesProduits([nom]))[nom]
    res.status(201).json({ produit: { nom }, releve, lues: brutes.length })
  } catch (err) {
    console.error('[releve-produit]', err.message)
    res.status(500).json({ error: 'Le relevé n\'a pas pu être enregistré.' })
  }
})

// ── Relevé groupé : une page eBay de ventes conclues pour toute une catégorie ──
// Chaque vente est attribuée au produit qu'elle désigne. Quand plusieurs
// produits correspondent (« ETB Écarlate et Violet 151 » vaut pour l'ETB 151
// comme pour l'ETB Écarlate et Violet), on retient celui dont les mots sont les
// plus distinctifs parmi les titres relevés : « 151 » l'emporte sur « écarlate ».
const motsDe = (nom) => norm(decouper(nom).reste).split(' ').filter((m) => m && !VIDES.has(m))

// Produits qui ne portent que le nom d'une série : ils ne gagnent une vente que
// si aucun produit plus précis ne correspond (« ETB Écarlate et Violet 151 »
// est un ETB 151, pas l'ETB de base Écarlate et Violet).
const SERIES = new Set(['ecarlate violet', 'epee bouclier', 'soleil lune', 'xy', 'mega evolution', 'noir blanc'])
const generique = (nom) => SERIES.has(motsDe(nom).join(' '))

// Le titre nomme-t-il un autre produit précis de la même catégorie ? « ETB
// Voltage Éclatant FR épée et bouclier » ou « ETB Évolution Céleste … Epée
// Bouclier » ne sont pas l'ETB de base Épée et Bouclier : un seul mot propre à
// un autre produit (« voltage », « celeste », « 151 »…) suffit à l'écarter.
// Seuls comptent les mots que le produit générique n'a pas lui-même : « Écarlate
// et Violet 151 » ne doit pas exclure une vente de l'ETB Écarlate et Violet.
const distinctif = (m) => /^\d+$/.test(m) || m.length >= 4
const nommeUnAutre = (titre, noms, propres) => {
  const t = new Set(norm(titre).split(' '))
  return noms.some((nom) => !generique(nom)
    && motsDe(nom).some((x) => !propres.has(x) && distinctif(x) && t.has(x)))
}

// Ventes d'un produit générique : celles qui nomment un autre produit de sa
// catégorie sont écartées (voir nommeUnAutre). Les extensions connues par les
// autres produits du catalogue comptent aussi : « ETB … Écarlate & Violet Fable
// Nébuleuse » n'est pas l'ETB Écarlate et Violet, même sans ETB Fable Nébuleuse
// au catalogue. Seules les catégories nommées d'après une extension servent
// (pas les Pokébox, coffrets ou duo packs, nommés d'après un Pokémon).
const CATEGORIES_EXTENSION = ['Booster', 'Bundle', 'Display', 'Demi-Display', 'Display Bundle', 'ETB', 'Kit AP', 'Mini Tin', 'Mini Tin seule']
async function filtreGenerique(nom) {
  const categorie = nom.split(' — ')[0]
  const { rows } = await pool.query(
    `SELECT nom FROM referentiel WHERE nom LIKE $1 OR categorie = ANY($2)
     UNION SELECT DISTINCT nom FROM produit_releve WHERE nom LIKE $1`,
    [`${categorie} — %`, CATEGORIES_EXTENSION]).catch(() => ({ rows: [] }))
  const memeCategorie = (n) => n.startsWith(`${categorie} — `)
  const autres = rows.map((r) => r.nom).filter((n) => n !== nom && memeCategorie(n))
  const propres = new Set(motsDe(nom))
  // Extensions vues dans les autres catégories : tous leurs mots distinctifs
  // doivent figurer dans le titre (« fable » et « nébuleuse »), pour ne pas
  // écarter une ETB « Rouge Koraidon » à cause d'« EX Rouge Feu & Vert Feuille ».
  const extensions = [...new Set(rows.map((r) => r.nom).filter((n) => !memeCategorie(n))
    .map((n) => `${categorie} — ${n.split(' — ').slice(1).join(' — ')}`))]
    .filter((n) => !generique(n))
    .map((n) => motsDe(n).filter((x) => !propres.has(x) && distinctif(x)))
    .filter((mots) => mots.length)
  const citeUneExtension = (titre) => {
    const t = new Set(norm(titre).split(' '))
    return extensions.some((mots) => mots.every((x) => t.has(x)))
  }
  return (v) => !nommeUnAutre(v.titre, autres, propres) && !citeUneExtension(v.titre)
}

export function attribuerVentes(ventes, noms) {
  const df = new Map()
  for (const v of ventes) for (const m of new Set(norm(v.titre).split(' '))) df.set(m, (df.get(m) || 0) + 1)
  const parNom = new Map()
  for (const v of ventes) {
    let meilleur = null, score = 0
    const tous = noms.filter((nom) => venteProduitRetenue(v.titre, nom))
    // Le plus précis l'emporte : « Pokébox Zacian V » est la Pokébox Zacian-V,
    // pas celle dont le nom en vente n'est que « Zacian ».
    const candidats = tous.filter((a) => {
      const ma = motsDe(a)
      return !tous.some((b) => { const mb = motsDe(b); return mb.length > ma.length && ma.every((m) => mb.includes(m)) })
    })
    const precis = candidats.filter((nom) => !generique(nom))
    // Un produit générique ne prend pas une vente qui nomme un autre produit.
    if (!precis.length && nommeUnAutre(v.titre, noms, new Set(candidats.flatMap(motsDe)))) continue
    for (const nom of precis.length ? precis : candidats) {
      // Le mot le plus distinctif départage ; la somme ne sert qu'en cas d'égalité.
      const rarete = motsDe(nom).map((m) => 1 / (df.get(m) || 1))
      const sc = Math.max(0, ...rarete) + rarete.reduce((a, b) => a + b, 0) / 1000
      if (sc > score) { score = sc; meilleur = nom }
    }
    if (meilleur) {
      if (!parNom.has(meilleur)) parNom.set(meilleur, [])
      parNom.get(meilleur).push(v)
    }
  }
  return parNom
}

cataloguePrixRouter.post('/api/catalogue/releve-ebay-lot', authMiddleware, async (req, res) => {
  const noms = [...new Set((req.body?.noms || []).map((n) => String(n).slice(0, 255)))].slice(0, 300)
  const brutes = Array.isArray(req.body?.ventes) ? req.body.ventes.slice(0, 300) : []
  if (!noms.length || !brutes.length) return res.status(400).json({ error: 'Aucune vente reçue : lance le bouton depuis la page eBay des ventes conclues.' })
  try {
    const lues = brutes.map((v) => ({ titre: String(v.titre || '').slice(0, 200), prix: lirePrixEuro(v.prix), date: v.date ? String(v.date).slice(0, 40) : null }))
      .filter((v) => v.prix)
    const parNom = attribuerVentes(lues, noms)
    const produits = []
    let attribuees = 0
    for (const [nom, ventes] of parNom) {
      attribuees += ventes.length
      const { prix, retenus } = ebay.medianeRobuste(ventes.map((v) => v.prix))
      await pool.query(
        `INSERT INTO produit_releve (nom, user_id, mediane, nb, min, max, ventes) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [nom, req.user.id, prix.toFixed(2), retenus.length, retenus[0], retenus.at(-1), JSON.stringify(ventes)])
      produits.push({ nom, mediane: Number(prix.toFixed(2)), nb: retenus.length })
    }
    // Prix affiché : celui retenu pour le produit (ses 3 dernières ventes, tous relevés confondus).
    const retenus = await relevesProduits(produits.map((p) => p.nom))
    for (const p of produits) if (retenus[p.nom]) { p.mediane = retenus[p.nom].mediane; p.nb = retenus[p.nom].nb }
    produits.sort((a, b) => (b.nb || 0) - (a.nb || 0))
    res.status(201).json({ lot: true, produits, lues: brutes.length, attribuees })
  } catch (err) {
    console.error('[releve-lot]', err.message)
    res.status(500).json({ error: 'Le relevé groupé n\'a pas pu être enregistré.' })
  }
})

// Recherche eBay des ventes conclues (neuf) de toute une catégorie, 240 par page.
const REQUETE_LOT = {
  ETB: 'pokemon (etb,"coffret dresseur","elite trainer")', Booster: 'pokemon booster -display -lot', Display: 'pokemon display (booster,boosters)', 'Demi-Display': 'pokemon "demi display"', Bundle: 'pokemon bundle', 'Display Bundle': 'pokemon display bundle',
  'Mini Tin': 'pokemon "mini tin" display', 'Mini Tin seule': 'pokemon "mini tin"', 'Kit AP': 'pokemon "kit avant premiere"', Tripack: 'pokemon tripack', Coffret: 'pokemon coffret',
  'Pokébox': 'pokemon pokebox', 'Duo Pack': 'pokemon "duo pack"', UPC: 'pokemon "ultra premium"',
}
export function lienLot(categorie) {
  const q = REQUETE_LOT[categorie] || `pokemon ${categorie}`
  return `https://www.ebay.fr/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_ItemCondition=1000&LH_Sold=1&LH_Complete=1&LH_PrefLoc=1&_ipg=240`
}
cataloguePrixRouter.get('/api/catalogue/lien-releve', (req, res) => res.json({ url: lienLot(String(req.query.categorie || '')) }))

// Produits scellés dont un prix eBay a été relevé, pour les rangées de l'accueil.
cataloguePrixRouter.get('/api/tendances/produits', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT DISTINCT nom FROM produit_releve`)
    // Prix affiché : le même que dans le catalogue, Cardmarket d'abord.
    const noms = rows.map((r) => r.nom)
    const [parNom, actuels] = await Promise.all([relevesProduits(noms), prixActuelsProduits(noms)])
    const produits = Object.entries(parNom)
      .map(([nom, r]) => ({ nom, prix: Number(actuels[nom]?.prix) || Number(r.mediane), source: actuels[nom]?.source || 'ebay', variation: r.variation, nb: r.nb }))
      .filter((p) => p.prix > 0)
      .sort((a, b) => b.prix - a.prix)
      .slice(0, 24)
    res.json(produits)
  } catch (err) {
    console.error('[tendances]', err.message)
    res.status(500).json({ error: 'Les tendances sont indisponibles pour le moment.' })
  }
})
