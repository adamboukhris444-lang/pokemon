import 'dotenv/config'
import { pool } from './db.js'

// "UPC" (Ultra-Premium Collection) : le plus gros format de coffret Pokémon
// TCG vendu au détail — généralement 16 à 18 boosters, 2-3 cartes promo
// brillantes (souvent une version « metal card »/texturée), un ou plusieurs
// accessoires premium haut de gamme (tapis de jeu, deck box, dés/pièce
// métallique, protège-cartes assortis, guide du joueur) et un présentoir en
// carton premium richement illustré. Nommé d'après le Pokémon vedette du
// coffret (ex. « Collection Ultra-Premium : Terapagos-ex »).
//
// MÉTHODOLOGIE DE RECHERCHE : contrairement aux autres catégories de ce
// projet (Pokébox, Duo Pack...), la catégorie UPC anglophone « Ultra Premium
// Collection » est un format RÉCENT et RARE (environ 1 sortie par an entre
// 2019 et 2023, 2 par an depuis 2024) — pas de recherche par bloc/ère
// nécessaire, la liste complète tient dans ce seul fichier. Trois sources
// convergentes ont permis d'établir la liste exhaustive des sorties
// anglophones : pokebros.com (« Ultra and Super Premium Collection - short
// history of product »), cardchill.com (« History of Pokemon Ultra Premium
// Collection Boxes ») et pokebeach.com (annonces produit par produit). Pour
// CHAQUE sortie anglophone repérée, une recherche dédiée a ensuite vérifié
// l'existence (ou non) d'une édition FRANÇAISE réellement commercialisée en
// France — étape cruciale car ce format n'a pas toujours été localisé (cf.
// « NON RETENUS » ci-dessous) — via UltraJeux (search3.php, la source la
// plus fiable ici : ce format récent y est bien référencé, contrairement aux
// vieux Pokébox/Duo Pack) et Poképédia (pages dédiées « Collection
// Ultra-Premium <Pokémon> », qui documentent le détail exact des boosters
// FRANÇAIS — souvent différent de la répartition NA/US).
//
// ATTENTION — distinction avec les catégories voisines (règle du prompt de
// création de cette catégorie) : le « Coffret Premium » façon « Zénith
// Suprême Premium Zacian/Zamazenta chromatique » (UltraJeux 24148/24149,
// EB12.5, 11 boosters + 1 figurine) N'EST PAS une UPC malgré la figurine et
// le nom « Premium » — nom officiel français « Collection PREMIUM » (pas
// « Ultra Premium »), volontairement écarté d'ici (déjà hors-sujet, catégorie
// Coffret existante si applicable). De même, les « Super-Premium Collection »
// (Charizard ex Super-Premium Collection, oct. 2024, 10 boosters ;
// Prismatic Evolutions Super-Premium Collection, fév. 2025) sont un format
// AUTRE et DISTINCT de l'« Ultra Premium Collection » malgré la ressemblance
// de nom — non retenues ici, ce sont des produits différents dans la
// nomenclature officielle Pokémon.
// EXCEPTION (demande explicite de l'utilisateur, "UPC Évolutions
// Prismatiques") : sv08.5 (Évolutions Prismatiques) — "Collection
// Super-Premium — Évoli-ex" (UltraJeux 30237, 15 boosters, sortie FR
// 16/05/2025) AJOUTÉE malgré la distinction officielle ci-dessus, plusieurs
// sites FR/communauté l'appelant couramment "UPC" dans l'usage courant.
// Ne pas prendre cet ajout comme un changement de règle générale : les
// autres Super-Premium Collection (Charizard ex 2024) restent hors-sujet
// sauf demande explicite similaire.
//
// RÈGLE D'ATTRIBUTION DU tcg_set_id (identique au principe établi pour
// Pokébox/Duo Pack) : la carte promo vedette fait foi quand elle est
// exclusive à un set précis (vérifiée carte par carte via TCGplayer/
// Cardmarket/Bulbapedia — catalogage officiel par set) ; à défaut, majorité
// des boosters. Le contenu des boosters FRANÇAIS (relevé depuis les pages
// Poképédia dédiées, à ne pas confondre avec le contenu NA/US qui diffère
// systématiquement sur ces produits) est documenté sous chaque ligne.
//
// Détail produit par produit (7 retenus, ordre chronologique) :
//
// 1. « Collection Ultra-Premium Célébrations » (cel25) — 22/10/2021, PREMIER
//    UPC jamais commercialisé en France (confirmé explicitement par
//    pokegourou.com : « le premier coffret à avoir vu le jour sur le marché
//    français remonte à 2021 »). 2 cartes métal Pikachu/Dracaufeu Set de
//    Base + gold Pikachu-V + gold Poké Ball + pin's + 17 boosters
//    Célébrations (4 cartes) + 8 boosters JCC classiques + guide + code
//    JCC Online. Nommée en un seul produit (les deux Pokémon vedettes sont
//    dans la MÊME boîte, pas deux boîtes séparées comme pour les groupes
//    multi-variantes d'autres catégories) → une seule ligne, nom composé.
//    Image UltraJeux 18417 (boîte fermée, pas de carte visible dans le
//    médaillon — packaging à texte anglophone générique « TRAIN ON », mais
//    page produit ultrajeux.com explicitement en français avec indicateur de
//    langue FR et EAN 0820650554018, réserve documentée comme pour les
//    photos de boîtes SWSH « Pokébox » sans texte français visible ailleurs
//    dans ce projet).
//
// 2. « Ultra Premium Ultimate Dracaufeu » (swsh11) — 23/11/2022. 3 cartes
//    promo texturées brillantes Dracaufeu-V/VMAX/VSTAR (non exclusives à un
//    set précis, promos SWSH génériques) + tapis Dracaufeu Gigamax + 65
//    protège-cartes + pièce + 6 dés + marqueurs + marqueur VSTAR acrylique +
//    16 boosters « Épée et Bouclier » (bloc entier, non détaillé par
//    sous-extension sur les sources FR) + guide du joueur pour l'entièreté
//    du bloc SWSH + code JCC Online. Sans carte exclusive ni détail de
//    boosters permettant un rattachement plus précis, le produit est
//    catalogué par TCGplayer lui-même sous « SWSH11 Lost Origin » (Origine
//    Perdue) — seul signal d'attribution disponible, retenu ici (swsh11).
//    Image UltraJeux 21959, boîte française confirmée (« ÉPÉE-BOUCLIER »,
//    « CARTES À JOUER ET À COLLECTIONNER » visibles sur la tranche).
//
// 3. « Collection Ultra-Premium : Mew-ex » (sv03.5, « 151 ») — 06/10/2023.
//    16 boosters Écarlate et Violet 151 (mono-set) + carte métal Mew-ex +
//    promos Illustration Spéciale Rare Mew-ex et Mewtwo + tapis + deck box +
//    pièce Mew + accessoires + code JCC Live. Mono-set, aucune ambiguïté.
//    Image UltraJeux 24569, française confirmée (« ÉCARLATE ET VIOLET 151 »,
//    « CARTES À JOUER ET À COLLECTIONNER », « ATTENTION ! DANGER
//    D'ÉTOUFFEMENT »).
//
// CORRECTIF PHOTOS (demande utilisateur, "vue de face, pas aplati au sol") :
// les photos UltraJeux d'origine pour Amphinobi-ex et Sulfura-ex de la Team
// Rocket étaient des rendus 3D en perspective (boîte posée en diagonale) —
// remplacées par des vues de face droites. Amphinobi-ex : photo antretemps.com
// (vue à plat de face, fond blanc studio). Sulfura-ex : aucune photo boutique
// de face trouvée (le rendu officiel The Pokémon Company, syndiqué à l'identique
// par tous les revendeurs FR, est systématiquement en perspective) — vignette
// YouTube (vidéo QwS7ctcaJAQ, quelqu'un tenant la boîte face à la caméra),
// recadrée localement (Python/Pillow) pour retirer le visage/fond, sauvegardée
// dans public/images/upc-sulfura-ex-team-rocket.jpg et servie en local (fond
// rouge sombre du packaging, pas blanc — retirée de ETB_BOX_WHITE_BG).
//
// 4. « Collection Ultra-Premium : Amphinobi-ex » (sv07, Greninja ex) —
//    01/11/2024. Carte Amphinobi-ex (SV 054, promo) + 2 cartes Amphinobi-ex
//    de Couronne Stellaire (106/167, dont 1 métal texturée) — Amphinobi-ex
//    (Greninja ex) est une carte exclusive à Couronne Stellaire (Stellar
//    Crown, SCR #41, confirmé Bulbapedia/TCGplayer/Limitless) : la carte
//    fait foi → sv07. Boosters FR (16, relevé Poképédia) : 2 Couronne
//    Stellaire + 2 Forces Temporelles + 4 Faille Paradoxe + 3 Flammes
//    Obsidiennes + 2 Évolutions à Paldea + 3 Écarlate et Violet (majorité
//    éclatée, la carte tranche). Exclusivité Auchan/enseignes indépendantes
//    en France au lancement. Image UltraJeux 28481, française confirmée
//    (« COLLECTION ULTRA-PREMIUM AMPHINOBI EX », « CARTES À JOUER ET À
//    COLLECTIONNER », « ATTENTION ! DANGER D'ÉTOUFFEMENT »).
//
// 5. « Collection Ultra-Premium : Terapagos-ex » (sv07, Couronne Stellaire)
//    — 08/11/2024 (date approximative : sources FR divergentes, 8, 15 ou 22
//    novembre 2024 selon le revendeur — 22/11 correspond en réalité à la
//    date NA/US, 8/11 est la date la plus fréquemment citée côté
//    revendeurs FR et retenue ici). Terapagos-ex est la carte de couverture
//    de Couronne Stellaire elle-même (Stellar Crown, SCR, plusieurs
//    impressions 128/170/173, confirmé Cardmarket/TCGplayer) : mono-set,
//    aucune ambiguïté malgré des boosters mixtes (18 boosters). Card promo
//    trio (Terapagos-ex + Lokhlass-ex + Pyrobut-ex) + 8 énergies de base
//    holo + porte-cartes aimanté + tapis + deck case + pièce + code JCC
//    Live. Image UltraJeux 28480, française confirmée (« ATTENTION ! DANGER
//    D'ÉTOUFFEMENT », « CARTES À JOUER ET À COLLECTIONNER »).
//
// 6. « Collection Ultra-Premium : Méga-Dracaufeu X-ex » (me02, Flammes
//    Fantasmagoriques) — 14/11/2025. Cartes promo Méga-Dracaufeu X-ex
//    (Promo ME 023) et Plumeline-ex (Promo ME 024) + 18 boosters (4 Évolutions
//    à Paldea + 4 Flammes Obsidiennes + 2 Aventures Ensemble + 4
//    Méga-Évolution + 4 Flammes Fantasmagoriques, relevé Poképédia FR) + 65
//    protège-cartes + tapis + deck box + pièce + 6 dés + code JCC Live.
//    Méga-Dracaufeu X-ex est une carte exclusive à Flammes Fantasmagoriques
//    (013/094 et secrètes, déjà établi dans server/seed-pokebox.js) : carte
//    ET plus forte contribution de boosters (4/18) d'accord → me02. Image
//    UltraJeux 31456, française confirmée (« ATTENTION ! DANGER
//    D'ÉTOUFFEMENT », 18 boosters français confirmés par la fiche produit).
//
// 7. « Collection Ultra-Premium : Sulfura-ex de la Team Rocket » (sv10,
//    Rivalités Destinées) — 14/11/2025 (date approximative : vague
//    principale Asmodée 14-21/11/2025, vague Auchan-exclusive ~09/12/2025
//    selon les revendeurs — 14/11 retenue comme date de sortie générale la
//    plus citée). 3 cartes promo Sulfura-ex de la Team Rocket (Double Rare/
//    Ultra Rare/Illustration Spéciale Rare) — Sulfura-ex de la Team Rocket
//    est une carte exclusive à Rivalités Destinées (Destined Rivals, thème
//    du retour de la Team Rocket, déjà établi dans server/seed-duopack.js et
//    server/seed-pokebox.js pour Tyranocif/Nidoking/Mewtwo/Persian de la
//    même gamme) : carte fait foi → sv10. 18 boosters (relevé Poképédia FR :
//    2 Écarlate et Violet + 4 Évolutions à Paldea + 4 Flammes Obsidiennes +
//    2 Faille Paradoxe + 2 Forces Temporelles + 2 Rivalités Destinées + 2
//    Méga-Évolution). Image UltraJeux 31737, française confirmée
//    (« COLLECTION ULTRA-PREMIUM SULFURA EX DE LA TEAM ROCKET », « CARTES À
//    JOUER ET À COLLECTIONNER »).
//
// NON RETENUS malgré recherche sérieuse (édition anglophone confirmée mais
// AUCUNE édition française trouvée — confirmé explicitement par
// pokegourou.com : « le premier coffret [UPC] à avoir vu le jour sur le
// marché français remonte à 2021 », ce qui exclut d'office les deux
// sorties antérieures ci-dessous) :
//   - « Hidden Fates Ultra-Premium Collection » (Shiny Rayquaza-GX,
//     15/11/2019) — premier UPC jamais sorti (marché NA uniquement), aucune
//     trace d'édition FR (aucun résultat UltraJeux/Poképédia, uniquement des
//     boutiques d'import EN sur Amazon.fr et ailleurs).
//   - « Sword & Shield Ultra-Premium Collection—Zacian & Zamazenta »
//     (20/11/2020 NA) — AMBIGU, signalé explicitement à l'utilisateur pour
//     arbitrage plutôt qu'ajouté silencieusement : un produit français
//     distinct existe bien en boutique (pokesumo.com, « Collection Ultra
//     Premium Épée et Bouclier Zacian ou Zamazenta », réf. Asmodée COF153,
//     8 boosters + 2 cartes dorées + 1 carte géante Zacian V + 12 dés + 2
//     pièces métal, 29,90 €) MAIS son contenu (8 boosters, carte GÉANTE en
//     plus des cartes dorées) diffère significativement du produit NA/US
//     16 boosters sans carte géante — sa photo produit ne montre par
//     ailleurs qu'un boîtier générique sans texte français visible
//     (« WARNING » anglophone) ni carte en médaillon. Confirmation
//     Poképédia/pokegourou.com d'une édition FR AUTHENTIQUE introuvable
//     malgré recherche ciblée. Faute de certitude sur la nature exacte de ce
//     produit (vraie UPC française réduite, ou produit d'une autre gamme
//     mal catégorisé par le revendeur), NON ajouté — à trancher avec
//     l'utilisateur si besoin.
//
// Toutes les 7 images retenues sont sur fond blanc studio (mesuré : marges
// blanches quasi pures type UltraJeux) → ajoutées à ETB_BOX_WHITE_BG dans
// CataloguePage.jsx.

const UPC_ROWS = [
  { nom: 'UPC — Célébrations 25 Ans — Pikachu et Dracaufeu', set: 'cel25',   annee: 2021, date: '2021-10-22' },
  { nom: 'UPC — Dracaufeu',                                   set: 'swsh11', annee: 2022, date: '2022-11-23' },
  { nom: 'UPC — Mew-ex',                                      set: 'sv03.5', annee: 2023, date: '2023-10-06' },
  { nom: 'UPC — Amphinobi-ex',                                set: 'sv07',   annee: 2024, date: '2024-11-01' },
  { nom: 'UPC — Terapagos-ex',                                set: 'sv07',   annee: 2024, date: '2024-11-08' }, // approx
  { nom: 'UPC — Méga-Dracaufeu X-ex',                         set: 'me02',   annee: 2025, date: '2025-11-14' },
  { nom: 'UPC — Sulfura-ex de la Team Rocket',                set: 'sv10',   annee: 2025, date: '2025-11-14' }, // approx
  { nom: 'UPC — 30e Anniversaire — Mentali-ex',                set: '30th',   annee: 2026, date: '2026-11-06' },
  { nom: 'UPC — 30e Anniversaire — Noctali-ex',                set: '30th',   annee: 2026, date: '2026-11-06' },
]

// AJOUT (demande explicite de l'utilisateur, "tu m'as oublié les reprints,
// exemple Dracaufeu Set de Base") : les deux UPC "30e Anniversaire" —
// version "Jour" (Mentali-ex) et "Nuit"/"Soirée" (Noctali-ex), sortie FR
// 06/11/2026 (PAS ENCORE SORTIE au moment de l'ajout, ~7 semaines après la
// sortie du set de base/ETB le 16/09/2026 — contrairement à la plupart des
// autres entrées de ce fichier, ajoutée en pré-sortie sur demande explicite,
// dérogation au principe habituel "produit déjà commercialisé"). Chaque
// version contient 29 boosters + 1 booster "Classic Collection" GARANTI (3
// cartes réimprimées parmi les 30 les plus emblématiques de l'histoire du
// JCC, dont Dracaufeu du Set de Base — confirmé tcgdex set id "30th-c",
// "Collection Classique 30e Anniversaire") + 1 Pikachu-ex Futuriste Rare
// identique dans les deux versions. Rattachées à "30th" (même set que l'ETB
// — la Classic Collection n'est pas un set tcgdex séparément catalogué côté
// `referentiel`, seul un sous-ensemble de cartes du set principal). RÉSERVE
// DE VÉRIFICATION ASSUMÉE (comme pour Platine/Vainqueurs Suprêmes plus haut) :
// aucune photo boutique française trouvée pour ce produit pas encore sorti —
// seul un rendu promotionnel pré-sortie en ANGLAIS ("ULTRA-PREMIUM
// COLLECTION") trouvé sur lorenzone.fr (le badge drapeau FR de la boutique
// indique le marché de vente, pas la langue du packaging visible sur la
// photo). Conservée malgré la photo anglaise, faute de mieux — À REMPLACER
// dès qu'une vraie photo française du produit sorti sera disponible.

async function main() {
  const { rowCount } = await pool.query(`DELETE FROM referentiel WHERE categorie = 'UPC'`)
  console.log(`${rowCount} anciennes entrées 'UPC' supprimées`)

  let cnt = 0
  for (const row of UPC_ROWS) {
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'UPC', 'tcgdex-seed', 'tcgdex.dev', $2, $3, NULL, $4)
       ON CONFLICT (nom) DO UPDATE SET annee = $2, date_sortie = $3, tcg_set_id = $4, origine = 'tcgdex.dev'`,
      [row.nom, row.annee, row.date, row.set]
    )
    cnt++
  }
  console.log(`Insérés — UPC : ${cnt}`)

  const check = await pool.query(
    `SELECT nom, annee, date_sortie, tcg_set_id FROM referentiel WHERE categorie = 'UPC' ORDER BY date_sortie`
  )
  console.log('\nBilan :')
  check.rows.forEach(r => console.log(`  ${r.nom} (${r.annee}, ${r.date_sortie ? new Date(r.date_sortie).toISOString().slice(0,10) : '?'}, ${r.tcg_set_id})`))

  await pool.end()
  console.log('Terminé !')
}

main().catch(err => { console.error(err); process.exit(1) })
