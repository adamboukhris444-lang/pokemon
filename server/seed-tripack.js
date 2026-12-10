import 'dotenv/config'
import { pool } from './db.js'

const BASE = 'https://api.tcgdex.net/v2/fr'

// "Tripack 3 Boosters" : boîte (blister ou coffret rigide selon l'ère) contenant
// 3 boosters d'un set précis + 1 carte promo exclusive + 1 code Pokémon TCG
// Live (ou 1 jeton avant l'ère des codes, ères Platine/HGSS/Noir et Blanc),
// généralement centrée sur l'illustration d'un Pokémon précis. Il existe
// souvent PLUSIEURS variants (Pokémon vedette différent) pour un même set — un
// seul retenu par set ici, celui dont la photo a été vérifiée (curl 200 +
// lecture visuelle) et qui est de bonne qualité. Couvre les ères Platine,
// HeartGold SoulSilver, Noir et Blanc, XY, Soleil et Lune, Épée et Bouclier et
// Écarlate et Violet / Méga-Évolution — recherché un par un contre UltraJeux
// (source principale, catégorie "Tripack 3 Boosters", ou "Pack 3 Boosters"
// pour les ères Platine/HGSS, Noir et Blanc et XY où c'est le nom d'origine
// utilisé par le site) et complété par DestockTCG/BlazingTail/Hikaru/
// MonPokeStore.
//
// Écartés faute de vrai Tripack trouvé malgré recherche sérieuse :
// - hgss2 (Déchaînement) : aucun "Pack 3 Boosters" dédié trouvé pour ce set
//   (recherché sur UltraJeux par mot-clé/EAN, DestockTCG, pokemoncarte.com,
//   BlazingTail — BlazingTail ne référence même plus la catégorie pour cette
//   ère) — il n'apparaît que comme booster bonus dans le Pack 3 Boosters
//   HS-Indomptable (hgss3) suivant, photo produit UltraJeux 6119 vérifiée.
// - sv03.5 (151) : seuls un Bundle de 6 Boosters, un Coffret 4 Boosters et des
//   boosters à l'unité existent pour ce set — aucun Tripack 3 Boosters n'a
//   jamais été commercialisé (confirmé UltraJeux/DestockTCG/BlazingTail).
// - sm3 (Ombres Ardentes), sm7 (Tempête Céleste), sm11 (Harmonie des Esprits) :
//   uniquement boosters à l'unité / Duopack 2 Boosters / decks préconstruits
//   trouvés pour ces trois sets, jamais de Tripack 3 Boosters dédié.
// - xy0 (Bienvenue à Kalos) : set commercialisé uniquement sous forme de 3
//   decks 60 cartes (Chespin/Fennekin/Froakie) — aucun booster n'a jamais été
//   vendu séparément pour ce set, donc aucun Tripack possible (confirmé
//   Poképédia/Bulbapedia/Pokemon.com).
// - xy11 (Offensive Vapeur) : seuls un Pack 2 Boosters, une Promotion 4
//   Boosters et des boosters à l'unité trouvés pour ce set — aucun Pack/
//   Tripack 3 Boosters dédié (recherché sur UltraJeux, pokemoncarte.com,
//   DestockTCG, PokeZenith, Hikaru Distribution).
// - bw2 (Pouvoirs Émergents), bw3 (Nobles Victoires), bw5 (Explorateurs
//   Obscurs) : aucun "Pack 3 Boosters" dédié à ces sets trouvé (recherche
//   UltraJeux par ID produit, par slug et par mot-clé, DestockTCG,
//   BlazingTail, pokemoncarte.com, PokeZenith, lepion.com) — ces trois sets
//   n'apparaissent que comme booster bonus dans le Pack 3 Boosters du set
//   suivant (ex. Nobles Victoires figure dans le Pack 3 Boosters Destinées
//   Futures ; Explorateurs Obscurs dans celui de Dragons Éxaltés).
// - bw9 (Glaciation Plasma) : seul un Pack 2 Boosters existe pour ce set
//   (confirmé UltraJeux) — il apparaît uniquement comme booster bonus dans le
//   Pack 3 Boosters Explosion Plasma, jamais de Pack/Tripack 3 Boosters
//   dédié.
//
// Extension à l'ère 2006-2008 (fin de la série EX + Diamant & Perle),
// recherchée un par un contre UltraJeux (source principale pour cette
// période, catalogue "Pack 3 Boosters", et son archive complète sur
// web.archive.org — CDX de tout le domaine ultrajeux.com interrogée pour
// couvrir aussi les fiches produit retirées des pages de catégorie actuelles)
// puis complétée par DestockTCG/pokemoncarte.com/BlazingTail et Poképédia.
// Écartés faute de vrai Pack 3 Boosters trouvé malgré recherche sérieuse :
// - ex12 (Créateurs de Légendes), ex13 (Fantômes Holon), ex14 (Gardiens de
//   Cristal), ex15 (Île des Dragons), ex16 (Gardiens du Pouvoir) : aucun
//   produit "Pack 3 Boosters"/Tripack/blister 3-boosters trouvé pour ces
//   cinq sets — seuls boosters à l'unité et decks préconstruits identifiés
//   (confirmé UltraJeux — CDX complet du domaine, aucune fiche produit
//   jamais indexée pour ces sets sous ce format — DestockTCG, pokemoncarte.
//   com, BlazingTail, et la page Poképédia d'EX Fantômes Holon qui ne liste
//   que boosters et decks thème comme formats de vente).
// - dp1 (Diamant & Perle), dp2 (Trésors Mystérieux), dp3 (Merveilles
//   Secrètes), dp4 (Duels au Sommet), dp5 (Aube Majestueuse) : même constat,
//   aucun Pack 3 Boosters dédié trouvé sur UltraJeux (CDX complet du domaine)
//   ni sur DestockTCG/pokemoncarte.com/BlazingTail, ni mentionné sur la page
//   Poképédia Diamant & Perle (JCC) — alors que le marché US avait bien des
//   "Three Pack Blisters" équivalents pour ces cinq sets (cf. Bulbapedia,
//   Diamond & Pearl TCG Series merchandise), rien d'équivalent identifié
//   côté marché français.
// Retenus (contenu mixte — 2 boosters du set + 1 booster du set précédent +
// 1 carte promo + 1 pièce collector — même schéma que l'ère Platine/HGSS/BW
// qui suit chronologiquement) :
// - dp6 (Éveil des Légendes) : 2 boosters Éveil des Légendes + 1 booster
//   Aube Majestueuse (dp5) + promo Latias + 1 pièce collector (UltraJeux
//   produit 1460, GTIN 3558380003304, description produit vérifiée). Aucune
//   photo fiable trouvée : l'image actuellement servie par UltraJeux pour ce
//   produit (images/produits/maxi/1460.jpg) est en réalité la même que celle
//   du produit 1544 (Pack 3 Boosters Tempête, digest identique confirmé via
//   CDX) — elle montre 2 boosters Tempête + 1 booster Éveil des Légendes +
//   promo Magnezone, donc *pas* ce produit. Faute d'image vérifiée montrant
//   le bon contenu, l'entrée n'a PAS de photo dans TRIPACK_BOX_MAP (retombe
//   sur le logo du set via le mécanisme de fallback existant) plutôt que
//   d'afficher une photo incorrecte.
// - dp7 (Tempête) : 2 boosters Tempête + 1 booster Éveil des Légendes (dp6)
//   + promo Magnezone + 1 pièce collector (UltraJeux produit 1544, photo
//   vérifiée curl 200 + lecture visuelle, correspond exactement à la
//   description).
//
// Extension au bloc EX 2003-2005 (ex1-ex6, ex8-ex11 ; pas de ex7 dans TCGdex,
// exu écarté car collection spéciale hors sets principaux). AUCUN de ces dix
// sets n'a de Pack 3 Boosters / Tripack trouvé — recherche menée contre :
// - UltraJeux : recherche par nom FR sur chaque set (WebSearch site:ultrajeux.
//   com) — seuls des boosters à l'unité, des decks préconstruits et des
//   cartes à l'unité trouvés pour les dix sets (ex. produit-125 pour Rubis &
//   Saphir, produit-194 pour Dragon, produit-176 pour Team Magma vs Team
//   Aqua, produit-415 pour Légendes Oubliées, produit-282 pour Rouge Feu/Vert
//   Feuille, produit-254 deck pour Deoxys, produit-328 pour Émeraude,
//   produit-483 pour Forces Cachées, produit-6xx cartes à l'unité pour
//   Espèces Delta) — aucune fiche "Pack 3 Boosters" trouvée pour aucun. Le
//   seul résultat "Pack 3 Boosters"/"Team Magma"+"Team Aqua" trouvé (produit
//   9997/9998, "Double Danger") est un produit MODERNE sans rapport (cartes
//   Groudon-EX / Kyogre-EX d'une gamme récente, vérifié par lecture de la
//   fiche produit), pas le set ex4 de 2004. Confirmé aussi par l'historique
//   Wayback Machine du domaine ultrajeux.com (CDX complet des URLs
//   *pack-3-boosters*/*tripack-3-boosters*, cf. requêtes CDX ci-dessous) : le
//   tout premier produit Pokémon "Pack 3 Boosters" jamais indexé sur le site
//   est le produit 1460 (dp6, Éveil des Légendes, 2009) — rien d'antérieur,
//   ce qui est cohérent avec l'absence déjà constatée pour ex12-ex16 et
//   dp1-dp5 (2006-2008, cf. ci-dessus) : le format n'existait tout simplement
//   pas encore chez UltraJeux à l'époque du bloc EX.
// - Blazing Tail (catégorie "Tripack Pokémon") et DestockTCG (catégorie
//   booster/tripack Pokémon) : les deux catalogues remontent au plus loin
//   jusqu'à l'ère Méga-Évolution / Épée et Bouclier — aucun produit lié au
//   bloc EX.
// - PokeZenith : mêmes résultats (uniquement des tripacks d'ères récentes
//   dans les résultats de recherche).
// - Poképédia (page EX Espèces Delta consultée en détail) : ne mentionne que
//   boosters et decks préconstruits comme formats de vente, pas de pack
//   3-boosters.
// Conclusion : ce format de produit n'a jamais existé pour le bloc EX en
// France — les dix sets restent absents du catalogue Tripack.
//
// Cas particuliers (contenu identique — 3 boosters + 1 promo + 1 code — mais
// packaging "Collection avec Pin's" ou "Collection Autocollant Réajustable"
// plutôt que le blister classique "Tripack") : sm3.5, sm7.5, sm115 (ère
// Soleil et Lune), swsh3.5, swsh4.5, swsh10.5, swsh12.5 (ère Épée et
// Bouclier), sv04.5, sv08.5, sv10.5b, sv10.5w, me02.5 (ère Écarlate et
// Violet / Méga-Évolution). Retenus car UltraJeux les classe dans la même
// famille de produit et le contenu vérifié correspond exactement à la
// définition du Tripack. Idem pour xy3 (Poings Furieux) : seul produit
// équivalent trouvé est le "Pack Nemelios", un coffret rigide contenant 3
// boosters XY Poings Furieux + 1 booster JCC bonus + 1 carte promo brillante
// Némélios (pas de 3-boosters au format blister classique pour ce set). Idem
// pour bw1, bw4, bw6, bw7, bw8, bw10 (ère Noir et Blanc) : le "Pack 3
// Boosters" officiel de ces sets est un blister MIXTE — 2 boosters du set
// nommé + 1 booster du set précédent (ou, pour bw1, 2 boosters Noir & Blanc +
// 1 booster de la série HGSS précédente "L'Appel des Légendes") + 1 carte
// promo + 1 jeton — c'est le seul format "3 boosters" jamais commercialisé
// pour ces sets (confirmé UltraJeux, photos vérifiées visuellement). Même
// constat pour toute l'ère Platine/HeartGold SoulSilver (pl1, pl2, pl3,
// hgss1, hgss3, hgss4) : "Pack 3 Boosters" (nom d'origine UltraJeux, pas
// encore "Tripack" à cette époque) mixte à 2 boosters du set nommé + 1
// booster d'un set antérieur + 1 carte promo + 1 jeton — jamais de format
// 100% mono-set trouvé pour ces sets. Détail par set (photo produit
// UltraJeux vérifiée curl 200 + lecture visuelle pour chacun) :
// - pl1 (Platine) : 2 boosters Platine + 1 booster Diamant & Perle Tempête
//   (dernier set du bloc précédent) + promo Tortank + jeton (produit 2379).
// - pl2 (Rivaux Émergeants) : 2 boosters Platine Rivaux Émergeants + 1
//   booster Platine (pl1) + promo Vortente + jeton (produit 7921).
// - pl3 (Vainqueurs Suprêmes) : 2 boosters Vainqueurs Suprêmes + 1 booster
//   Rivaux Émergeants (pl2) + promo dresseur "Porte de départ" + jeton
//   (produit 7918).
// - hgss1 (HeartGold SoulSilver) : 2 boosters HeartGold SoulSilver + 1
//   booster Diamant & Perle Tempête (comme pl1, réutilisation du même stock
//   de boosters du bloc précédent) + promo Pikachu + jeton (produit 5507).
// - hgss3 (Indomptable) : 2 boosters HS-Indomptable + 1 booster
//   HS-Déchaînement (hgss2) + promo Lokhlass + jeton (produit 6119).
// - hgss4 (Triomphant) : 2 boosters HS-Triomphe + 1 booster HS-Indomptable
//   (hgss3) + promo Mackogneur + jeton (produit 6282). Nommé "HS-Triomphe"
//   par UltraJeux (traduction maison plus ancienne) — même set que
//   "Triomphant", nom officiel TCGdex de hgss4, confirmé par la description
//   produit (retour des Pokémon LÉGENDE de Sinnoh, Pokémon Prime, Zone
//   Perdue introduite dans Platine).
const TRIPACK_SETS = [
  // Diamant & Perle — Pack 3 Boosters mixte (2 boosters du set + 1 booster
  // du set précédent). ex12-ex16 et dp1-dp5 écartés, cf. ci-dessus.
  'dp6', 'dp7',
  // Noir et Blanc — Pack 3 Boosters mixte (2 boosters du set + 1 booster du
  // set précédent). bw2, bw3, bw5, bw9 écartés, cf. ci-dessus.
  'bw1', 'bw4', 'bw6', 'bw7', 'bw8', 'bw10',
  // Platine / HeartGold SoulSilver — Pack 3 Boosters mixte, cf. ci-dessus.
  // hgss2 (Déchaînement) écarté, cf. ci-dessus.
  'pl1', 'pl2', 'pl3', 'hgss1', 'hgss3', 'hgss4',
  // XY
  'xy1', 'xy2', 'xy3', 'xy4', 'xy5', 'xy6', 'xy7', 'xy8', 'xy9', 'xy10',
  'xy12',
  // Soleil et Lune
  'sm1', 'sm2', 'sm3.5', 'sm4', 'sm5', 'sm6', 'sm7.5', 'sm8', 'sm9', 'sm10',
  'sm115', 'sm12',
  // Épée et Bouclier
  'swsh1', 'swsh2', 'swsh3', 'swsh3.5', 'swsh4', 'swsh4.5', 'swsh5', 'swsh6',
  'swsh7', 'swsh8', 'swsh9', 'swsh10', 'swsh10.5', 'swsh11', 'swsh12',
  'swsh12.5',
  // Écarlate et Violet / Méga-Évolution
  'sv01', 'sv02', 'sv03', 'sv04', 'sv04.5', 'sv05', 'sv06', 'sv06.5', 'sv07',
  'sv08', 'sv08.5', 'sv09', 'sv10', 'sv10.5b', 'sv10.5w',
  'me01', 'me02', 'me02.5', 'me03', 'me04', 'me05', 'me06',
]

async function fetchSetDetail(id) {
  try {
    const r = await fetch(`${BASE}/sets/${id}`)
    if (!r.ok) return null
    return r.json()
  } catch { return null }
}

async function main() {
  console.log('Récupération des détails des sets Tripack...')
  const details = {}
  for (const id of TRIPACK_SETS) {
    details[id] = await fetchSetDetail(id)
    process.stdout.write(`\r${Object.keys(details).length}/${TRIPACK_SETS.length}`)
  }
  console.log('')

  const { rowCount } = await pool.query(`DELETE FROM referentiel WHERE categorie = 'Tripack'`)
  console.log(`${rowCount} anciennes entrées supprimées`)

  let cnt = 0, skipped = 0
  for (const id of TRIPACK_SETS) {
    const d = details[id]
    if (!d) { skipped++; continue }
    const year = d.releaseDate ? parseInt(d.releaseDate.split('-')[0]) : null
    const dateSortie = d.releaseDate || null
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Tripack', 'tcgdex-seed', 'tcgdex.dev', $2, $3, NULL, $4)
       ON CONFLICT (nom) DO UPDATE SET annee = $2, date_sortie = $3, tcg_set_id = $4, origine = 'tcgdex.dev'`,
      [`Tripack — ${d.name}`, year, dateSortie, id]
    )
    cnt++
  }

  // Double Danger (dc1, mars 2015) : vendu en France uniquement en deux tripacks,
  // Team Aqua (Kyogre) et Team Magma (Groudon), jamais en display ni booster
  // seul (Poképédia, page « Double Danger »).
  for (const variante of ['Team Aqua', 'Team Magma']) {
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Tripack', 'manuel', 'pokepedia.fr', 2015, '2015-03-25', NULL, 'dc1')
       ON CONFLICT (nom) DO UPDATE SET annee = 2015, date_sortie = '2015-03-25', tcg_set_id = 'dc1'`,
      [`Tripack — Double Danger — ${variante}`])
    cnt++
  }

  console.log(`\nInsérés — Tripack : ${cnt} | ignorés : ${skipped}`)

  const check = await pool.query(
    `SELECT nom, annee, date_sortie FROM referentiel WHERE categorie = 'Tripack' ORDER BY date_sortie`
  )
  console.log('\nBilan :')
  check.rows.forEach(r => console.log(`  ${r.nom} (${r.annee}, ${r.date_sortie})`))

  await pool.end()
  console.log('Terminé !')
}

main().catch(err => { console.error(err); process.exit(1) })
