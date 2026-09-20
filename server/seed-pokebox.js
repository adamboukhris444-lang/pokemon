import 'dotenv/config'
import { pool } from './db.js'

const BASE = 'https://api.tcgdex.net/v2/fr'

// "Pokébox" : boîte métallique premium contenant 1 carte promo exclusive
// brillante (V/VMAX/VSTAR/ex/GX selon l'ère) + environ 4 boosters (parfois 3
// ou 5) + 1 carte à code — SANS carte grand format/jumbo. C'est cette
// absence de carte grand format qui distingue le Pokébox du Coffret (cf.
// server/seed-coffret.js) : plusieurs produits repérés pendant la
// construction de Coffret ("Zamazenta V - Pokebox", "Pokébox 4 Boosters",
// "Méga Clair de Lune - Méga-Ectoplasma EX - Pokebox"...) avaient été écartés
// de Coffret précisément pour cette raison — ils sont ici.
//
// Première passe : Écarlate et Violet (sv01-sv10.5) + Méga-Évolution
// (me01-me05) uniquement, sur demande explicite de l'utilisateur. D'autres
// blocs (Épée et Bouclier, Soleil et Lune, XY...) seront traités dans une
// prochaine tâche.
//
// Méthodologie de recherche : UltraJeux (recherche interne search3.php +
// page catégorie type-81-4-pokebox.html, qui ne liste que le stock actuel —
// insuffisant seul pour les produits plus anciens), complétée par Poképédia
// (catégorie "Pokébox", qui documente le contenu exact des boosters et le
// numéro de carte promo pour chaque boîte — précieux ici car beaucoup de ces
// Pokébox ont un contenu de boosters MIXTE, comme les Coffret de la même
// ère) et masterset.store (catalogue "Pokébox & Tin" quasi complet, utile
// pour repérer les gammes existantes et leurs variantes). Photo vérifiée
// systématiquement curl 200 + lecture visuelle (carte visible en français
// dans le médaillon de la boîte, packaging "Pokémon Trading Card Game" —
// ce texte anglophone générique est celui de TOUTES les boîtes métalliques
// de cette ère récente, y compris les vraies boîtes françaises vendues par
// UltraJeux ; le français est confirmé par le texte de la carte visible
// dans le médaillon, pas par le texte du boîtier) + absence de carte grand
// format confirmée visuellement pour chacune.
//
// ATTENTION — groupes multi-variantes (plusieurs lignes pour un même
// tcg_set_id, nom compound '<Set> — <Pokémon>') : la boucle générique
// ci-dessous (un seul id → une seule ligne) COLLAPSE ces groupes en une
// ligne générique à chaque ré-exécution de ce script. Après tout `node
// server/seed-pokebox.js`, vérifier et au besoin restaurer manuellement (même
// procédure UPDATE/INSERT que lors de leur création) :
//   - sv01 (Écarlate et Violet) : Miraidon-ex / Koraidon-ex
//   - sv02 (Évolutions à Paldea) : Miascarade-ex / Flâmigator-ex / Palmaval-ex
//   - sv04.5 (Destinées de Paldea) : Dracaufeu-ex / Fort-Ivoire-ex / Roue-de-Fer-ex
//   - sv05 (Forces Temporelles) : Serpente-Eau-ex / Vert-de-Fer-ex / Roc-de-Fer-ex / Chef-de-Fer-ex / Feu-Perçant-ex / Ire-Foudre-ex
//   - me02 (Flammes Fantasmagoriques) : Méga-Dracaufeu X-ex / Méga-Dracaufeu Y-ex
//   - me04 (Chaos Ascendant) : Méga-Ectoplasma-ex / Méga-Mélodelfe-ex (cf. correctif me02→me04 plus bas)
//   - sv08 (Étincelles Déferlantes) : Dialga-ex / Kyogre-ex / Xerneas-ex
//   - swsh12.5 (Zénith Suprême) : Électhor de Galar / Artikodin de Galar / Sulfura de Galar
//   - sv09 (Aventures Ensemble) : Zacian-ex / Koraidon-ex
//   - sv10 (Rivalités Destinées) : Nidoking-ex / Mewtwo-ex / Persian-ex (Team Rocket)
//   - me02.5 (Héros Transcendants) : Méga-Dracolosse EX / Méga-Darkrai EX / Méga-Zeraora EX
//   - xy1 (XY) : Xerneas EX / Yveltal EX
//   - xy3 (Poings Furieux) : Dracaufeu-EX / Tortank-EX / Florizarre-EX
//   - xy5 (Primo-Choc) : Groudon EX / Kyogre EX
//   - xy9 (Rupture Turbo) : Léviator-EX / Mewtwo-EX / Mackogneur-EX
//   - xy10 (Impact des Destins) : Zygarde EX / Xerneas EX Shiny / Yveltal EX Shiny
//   - sm1 (Soleil et Lune) : Solgaleo-GX / Lunala-GX (cinquième passe)
//   - sm2 (Gardiens Ascendants) : Tokorico-GX / Tokotoro-GX / Nymphali-GX
//     (cinquième passe)
//   - sm3 (Ombres Ardentes) : Ho-Oh-GX / Marshadow-GX / Necrozma-GX
//     (cinquième passe)
//   - sm5 (Ultra-Prisme) : Necrozma Ailes de l'Aurore-GX / Necrozma
//     Crinière du Couchant-GX / Phyllali-GX / Givrali-GX (cinquième passe)
//   - sm9 (Duo de Choc) : Pikachu et Zekrom-GX / Pyroli-GX / Voltali-GX /
//     Aquali-GX (cinquième passe)
//   - swsh9 (Stars Étincelantes) : Noctali-V / Mentali-V
//   - swsh10.5 (Pokémon GO) : Pikachu / Ronflex / Leuphorie
//   - swsh4.5 (Destinées Radieuses) : Fulgudog-V / Blancoton-V / Nigosier-V
//   - pl1 (Platine) : Dialga NIV.X / Shaymin NIV.X (photo anglaise, cf. deuxième passe)
//   - sm10 (Alliance Infaillible) : Lucario et Melmetal-GX / Mewtwo et Mew-GX
//   - sm115 (Destinées Occultes) : Léviator-GX / Dracaufeu-GX / Raichu-GX
//   - swsh1 (Épée et Bouclier)   : Zacian-V / Zamazenta-V (gamme "Légendes de
//     Galar") + Gorythmic-V / Lézargus-V / Pyrobut-V (gamme distincte
//     "Partenaires de Galar", starters évolués, EB01 février 2020,
//     UltraJeux 14799/14798/14800 — swsh1 compte donc 5 lignes au total)
//   - swsh7 (Évolution Céleste)  : Aquali-V / Voltali-V / Pyroli-V
//   - xy9 (Rupture Turbo)        : Léviator-EX / Mewtwo-EX
//
// Règle d'attribution (identique au principe déjà établi pour Coffret) :
// quand les boosters sont mixtes (plusieurs sets), c'est la carte promo qui
// fait foi si elle est exclusive à un set précis (imprimée dans ce set,
// vérifié Poképédia carte-par-carte) ; à défaut, le set dont proviennent 2
// des 4 boosters (majorité) fait foi. Pour "Choc Paradoxe" et "Destinée
// Paradoxe" ci-dessous, la majorité des boosters est Mascarade Crépusculaire
// (sv06, 2/4) mais TOUTES les cartes promo de ces deux gammes (Serpente-Eau,
// Vert-de-Fer, Roc-de-Fer, Chef-de-Fer, Feu-Perçant, Ire-Foudre — tous des
// Pokémon Paradoxe introduits par Forces Temporelles) sont exclusivement
// imprimées dans Forces Temporelles (sv05, vérifié Poképédia/pokemon.com
// carte par carte) : rattachées à sv05, pas sv06, malgré la majorité de
// boosters. Sans carte exclusive trouvée nulle part pour Mascarade
// Crépusculaire (sv06) elle-même malgré recherche sérieuse, ce set reste
// sans Pokébox dans cette passe (cf. sets écartés ci-dessous).
//
// Détail par set retenu :
// - sv01 (Écarlate et Violet) : "Pokébox Légendes de Paldea — Miraidon-ex"
//   (produit UltraJeux 23802, variante Koraidon-ex [23803] reprise en ligne
//   distincte). Boosters mixtes (2 Évolutions à Paldea sv02 +
//   1 Écarlate et Violet + 1 Tempête Argentée swsh12) mais Miraidon-ex est
//   bien une carte imprimée dans Écarlate et Violet (081/198 et secrètes,
//   confirmé pokemon.com/pokepedia), et Miraidon/Koraidon sont les légendes
//   de couverture incontestées de ce set — carte + identité du set font foi
//   malgré la majorité de boosters côté sv02. Sortie FR 24/06/2023.
// - sv02 (Évolutions à Paldea) : "Pokébox Partenaires de Paldea —
//   Miascarade-ex" (produit UltraJeux 24295, variantes Flâmigator-ex
//   [24294] et Palmaval-ex [24296] reprises en lignes distinctes).
//   100% dédié à ce set (les 3 Pokémon vedettes de l'évolution finale des
//   starters Paldea).
// - sv04.5 (Destinées de Paldea) : "Pokébox EV4.5 — Dracaufeu-ex chromatique
//   Téracristal" (produit UltraJeux 25899, variantes Fort-Ivoire-ex
//   [25897] et Roue-de-Fer-ex [25898] reprises en lignes distinctes).
//   4 boosters 100% Destinées de Paldea (mono-set).
// - sv05 (Forces Temporelles) : "Pokébox Choc Paradoxe — Serpente-Eau-ex"
//   (produit UltraJeux 27179, variante Vert-de-Fer-ex [27181] reprise en
//   ligne distincte). Boosters mixtes (1 Faille Paradoxe sv04 +
//   1 Forces Temporelles + 2 Mascarade Crépusculaire sv06) mais
//   Serpente-Eau-ex (Walking Wake) est une Double Rare exclusive à Forces
//   Temporelles (50/162, confirmé pokemon.com). Sortie FR 24/05/2024.
//   La gamme "Pokébox Destinée Paradoxe" (Roc-de-Fer-ex [27964]/
//   Chef-de-Fer-ex [27965]/Feu-Perçant-ex [27962]/Ire-Foudre-ex [27963],
//   sortie FR 06/09/2024) est le même cas de figure — cartes des 4 nouveaux
//   Pokémon Paradoxe de Forces Temporelles (Iron Crown/Iron Boulder/Gouging
//   Fire/Raging Bolt, confirmés exclusifs à sv05 via Bulbapedia/Serebii),
//   boosters mixtes à majorité Mascarade Crépusculaire (2/4) — également
//   reprise en 4 lignes distinctes (rattachement par la carte, comme
//   Serpente-Eau-ex/Vert-de-Fer-ex ci-dessus) : sv05 compte donc 6 lignes
//   Pokébox au total.
// - sv08 (Étincelles Déferlantes) : "Pokébox Légendes Azur — Dialga-ex"
//   (produit UltraJeux 29498, variantes Kyogre-ex [29496] / Xerneas-ex
//   [29497] reprises en lignes distinctes, contenu identique). Boosters
//   mixtes (1 Faille Paradoxe sv04 + 1 Mascarade
//   Crépusculaire sv06 + 2 Étincelles Déferlantes sv08) ET Dialga est un
//   Pokémon d'Étincelles Déferlantes (confirmé Poképédia, carte 135) : carte
//   ET majorité de boosters pointent toutes les deux vers sv08. Sortie FR
//   21/02/2025.
// - sv09 (Aventures Ensemble) : "Pokébox Légendes Tranchantes — Zacian-ex"
//   (produit UltraJeux 30239, variante Koraidon-ex en 30240 reprise en ligne
//   distincte). Carte promo générique (SVP 198, non
//   exclusive à un set précis) mais boosters à majorité Aventures Ensemble
//   (2 EV09 + 1 Faille Paradoxe sv04 + 1 Mascarade Crépusculaire sv06,
//   confirmé — même principe de majorité que pour Coffret) : rattaché à
//   sv09 sur cette base, faute de carte exclusive trouvée pour ce set
//   malgré recherche. Sortie été 2025.
// - sv10 (Rivalités Destinées) : "Pokébox Team Rocket — Nidoking-ex de la
//   Team Rocket" (produit UltraJeux 30916 — statut épuisé au moment de la
//   recherche mais photo produit toujours accessible ; variante Mewtwo-ex de
//   la Team Rocket [UltraJeux 30917] reprise en ligne distincte, PV 280 ;
//   Persian-ex de la Team Rocket [UltraJeux 30915, PV 260] également
//   reprise en ligne distincte).
//   Nidoking-ex de la Team Rocket est une carte exclusive à Rivalités
//   Destinées (233/182, confirmé Poképédia/pokemon.com) — le retour de la
//   Team Rocket est le thème central de ce set (nom anglais "Destined
//   Rivals"). Sortie FR de cette gamme Pokébox 05/09/2025 (postérieure à la
//   sortie du set de base sv10, 30/05/2025).
// - me02 (Flammes Fantasmagoriques) : "Pokébox Méga-Dracaufeu — Méga-Dracaufeu
//   X-ex" (produit UltraJeux 32075, variante Méga-Dracaufeu Y-ex [32076]
//   reprise en ligne distincte). Boosters mixtes (1 Flammes
//   Obsidiennes sv03 + 1 Méga-Évolution me01 + 2 Flammes Fantasmagoriques
//   me02, confirmé Poképédia) mais Méga-Dracaufeu X-ex est une carte
//   exclusive à Flammes Fantasmagoriques (013/094 et secrètes, confirmé
//   Poképédia) : carte ET majorité de boosters pointent vers me02.
//   CORRECTIF (recherche fraîche) : la gamme "Pokébox Méga Clair de Lune"
//   (UltraJeux 32574/32585, Méga-Ectoplasma-ex/Méga-Mélodelfe-ex) avait été
//   provisoirement notée ici comme "également une carte de Flammes
//   Fantasmagoriques (056/097)" mais cette hypothèse s'est révélée fausse à
//   la vérification directe de la fiche produit UltraJeux 32574 (et de
//   sources croisées destocktcg.fr/hitndrop.com/blazingtail.fr) : cette
//   gamme est en réalité une sortie FR du 05/06/2026 (EAN 0196214139060)
//   dont la carte promo n'est PAS la carte de set 056/097 mais une promo
//   générique "MEP" (Méga-Évolution Promo, MEP072 Méga-Mélodelfe-ex /
//   MEP073 Méga-Ectoplasma-ex, non exclusive à un set précis) et dont les
//   boosters sont 2 Chaos Ascendant me04 + 1 Équilibre Parfait me03 + 1
//   Faille Paradoxe sv04 (confirmé par la fiche UltraJeux elle-même : "4
//   boosters ... dont Écarlate et Violet – Faille Paradoxe"). Carte non
//   exclusive → majorité de boosters fait foi → rattachée à me04, PAS me02
//   (cf. détail me04 ci-dessous). me02 compte donc 2 lignes Pokébox au
//   total (Méga-Dracaufeu X-ex/Y-ex).
// - me02.5 (Héros Transcendants) : "Pokébox Méga Puissances — Méga-Dracolosse
//   EX" (produit UltraJeux 32974), variantes Méga-Darkrai EX [32973] et
//   Méga-Zeraora EX [32972] reprises en lignes distinctes — les trois
//   modèles de la gamme. Méga-Dracolosse-ex est une carte exclusive à Héros
//   Transcendants (290/295, confirmé Poképédia). Sortie FR 28/08/2026 —
//   gamme la plus récente trouvée pour ce projet à ce jour.
//
// Deuxième passe (bloc Platine 2009 → Plasma 2013, sur demande explicite de
// l'utilisateur) : Platine, HeartGold SoulSilver et Noir & Blanc au sens
// large. Méthodologie : recherche UltraJeux (search3.php + WebSearch
// site:ultrajeux.com), croisée avec le fil Pokécardex « [Guide] Les
// TinBox/Pokébox Pokémon » (https://www.pokecardex.com/forums/viewtopic.php
// ?t=16587, recensement communautaire chronologique 2006-2015 donnant le
// contenu exact booster par booster de chaque Pokébox « saisonnière ») et
// Poképédia (pages individuelles « Boîte Collector Zénith … NIV.X », qui
// donnent le détail carte-par-carte). Règle d'attribution identique à la
// première passe (carte exclusive fait foi si trouvée ; à défaut, majorité
// des boosters). Sur cette ère, PLUSIEURS Pokébox proviennent de la MÊME
// gamme produit (mêmes boosters, seule la carte-vedette change selon le
// modèle acheté) : quand chaque modèle a une carte exclusive à un set
// différent, un modèle distinct est retenu par set cible (ex. « Pokébox
// Noël 2012 » existe en Mewtwo-EX/Darkrai-EX/Rayquaza-EX, chacun rattaché à
// un set différent ci-dessous).
//
// Limite de vérification assumée (Platine/Vainqueurs Suprêmes uniquement) :
// pour ces 2 Pokébox de 2009-2010, la SEULE photo produit trouvée (reprise
// à l'identique par UltraJeux et par tous les revendeurs croisés) est une
// photo de presse internationale montrant la carte anglaise dans le
// médaillon (« LEVEL-UP », « HP140 »...), alors que la règle habituelle de
// ce projet exige une carte visible en français. Aucune photo alternative
// prise sur un exemplaire français n'a pu être trouvée malgré recherche
// (pokecardex, Poképédia, investcollect.com, wayback machine sur les
// anciennes images pokecardex.com — toutes indisponibles ou 404/503). Le
// produit lui-même est confirmé français par 3 sources indépendantes :
// fil Pokécardex "De nouvelles Pokébox en France !" (nov. 2009, Asmodée,
// distributeur officiel FR de l'époque), investcollect.com (fiche "Pokebox
// - Pokemon - Shaymin Niv. X - Scellé - Français") et Poképédia (« Boîte
// Collector Zénith Dialga NIV.X », terminologie "Niveau X" et non "LV.X").
// Conservées malgré la photo anglaise, faute de mieux, avec cette réserve
// documentée.
//
// Détail par set retenu (deuxième passe) :
// - pl1 (Platine) et pl2 (Rivaux Émergeants) : même gamme produit "Boîte
//   Collector Zénith … NIV.X" / UltraJeux "Pokebox Platine" (3 modèles :
//   Dialga/Giratina/Shaymin NIV.X, produits UltraJeux 2377/2375/2376).
//   Contenu identique pour les 3 modèles (confirmé Poképédia carte par
//   carte) : carte promo Niv.X rééditée non-exclusive (Promo DP, cf.
//   "Boîte Dialga NIV.X" distincte de 2008 pour comparaison) + 2 boosters
//   Platine + 2 boosters Rivaux Émergeants — parité stricte 2/2 sans carte
//   pour départager. Modèle Dialga (2377) retenu pour pl1 (UltraJeux
//   catégorise les 3 modèles "Pokebox Platine"), modèle Giratina (2375)
//   retenu pour pl2 faute d'autre Pokébox trouvé à majorité Rivaux
//   Émergeants malgré recherche sérieuse (UltraJeux search3.php, Pokécardex,
//   Poképédia) — attribution la plus défendable trouvée, pas une majorité
//   propre.
//   AJOUT (demande utilisateur avec photo de son propre exemplaire pour
//   confirmation) : le 3e modèle de cette même gamme, Shaymin NIV.X (produit
//   UltraJeux 2376), rattaché à pl1 en ligne distincte plutôt qu'à un
//   nouveau set — même justification qu'utilisée pour Dialga (UltraJeux
//   catégorise les 3 modèles "Pokebox Platine"), aucun signal de départage
//   propre à Shaymin ne permettant de faire autrement (mêmes boosters 2/2,
//   même carte non-exclusive que les deux autres). Même réserve
//   "photo anglaise" que Dialga/Giratina ci-dessus.
// - pl3 (Vainqueurs Suprêmes) : "Pokébox Prime 2010 — Aligatueur Prime"
//   (Feraligatr Prime, produit UltraJeux 2865, variantes Méganium Prime/
//   Typhlosion Prime en 2863/2864). 4 boosters Vainqueurs Suprêmes à 100%
//   (confirmé Pokécardex). La carte Prime elle-même est exclusive à
//   HeartGold SoulSilver (hgss1, confirmé Bulbapedia + actualité Pokécardex
//   "Les Pokébox Coeur d'Or et Ame d'Argent" de déc. 2009 annonçant ces
//   Prime comme LA nouveauté du bloc HGSS) mais les boosters ne sont PAS
//   mixtes ici (100% un seul set, contrairement à la clause "boosters
//   mixtes" qui déclenche normalement le départage par la carte) : la
//   composition des boosters fait foi sans ambiguïté, rattachée à pl3.
//   HGSS1 reste donc SANS Pokébox propre dans cette passe (cf. écartés).
// - bw1 (Noir & Blanc) : "Pokébox Noir Et Blanc — Reshiram" (produit
//   UltraJeux 6668, variante Zekrom en 6669). 3 boosters Noir & Blanc + 1
//   booster Déchaînement (confirmé Pokécardex, nommée "Pokébox légendes
//   d'Unys" dans le guide). Reshiram est exclusif à Noir & Blanc (bw1,
//   carte 113/114, confirmé Bulbapedia) : carte ET majorité de boosters
//   d'accord. Carte visible en français confirmée (texte Pokédex "Taille"/
//   "Poids" dans le médaillon).
// - bw3 (Nobles Victoires) : "Pokébox Noir Et Blanc — Majaspic" (produit
//   UltraJeux 7096, variantes Roitiflam/Clamiral en 7097/7098). 2 boosters
//   Nobles Victoires + 1 Triomphe (hgss4) + 1 Indomptable (hgss3) (confirmé
//   Pokécardex, nommée "Pokébox Noël 2011" dans le guide). Majaspic est une
//   promo de bloc non-exclusive (BW20, confirmé), boosters mixtes : la
//   majorité (2/4, Nobles Victoires) fait foi. Majaspic est le nom
//   exclusivement français de Reuniclus : carte confirmée française par son
//   nom même.
// - bw4 (Destinées Futures) : "Pokébox Exclusive 2012 — Kyurem Ex" (produit
//   UltraJeux 7100, variantes Reshiram Ex/Zekrom Ex en 7101/7102). Boosters
//   mixtes à majorité Nobles Victoires (2/4, confirmé Pokécardex) mais
//   Kyurem-EX est exclusif à Destinées Futures (bw4, confirmé Bulbapedia/
//   pokemon.com bw4/96) : la carte fait foi malgré la majorité.
// - bw5 (Explorateurs Obscurs) et bw6 (Dragons Éxaltés) : même gamme produit
//   "Pokébox Noël 2012" (3 modèles : Mewtwo-EX/Darkrai-EX/Rayquaza-EX,
//   produits UltraJeux 7490/7489/7491). Boosters identiques pour les 3
//   modèles et parfaitement répartis 1/4 Explorateurs Obscurs + 1/4 Noir et
//   Blanc + 1/4 Nobles Victoires + 1/4 Pouvoirs Émergents (confirmé
//   Pokécardex) : AUCUNE majorité possible, la carte exclusive de chaque
//   modèle est donc le seul signal d'attribution. Darkrai-EX exclusif à
//   Explorateurs Obscurs (bw5, confirmé Bulbapedia) → modèle Darkrai
//   (7489) retenu pour bw5. Rayquaza-EX exclusif à Dragons Éxaltés (bw6,
//   confirmé Bulbapedia/pokemon.com bw6/123) → modèle Rayquaza (7491)
//   retenu pour bw6. (Le modèle Mewtwo-EX, dont la carte est également
//   exclusive à Destinées Futures/bw4, n'est pas retenu ici pour ne pas
//   dupliquer bw4 déjà couvert ci-dessus par la gamme "Exclusive 2012".)
// - bw7 (Frontières Franchies) : "Pokébox Exclusive 2013 — Kyurem Blanc Ex"
//   (produit UltraJeux 8109, variantes Kyurem Noir Ex/Keldeo Ex également
//   disponibles). Boosters mixtes à majorité Pouvoirs Émergents (2/4,
//   confirmé Pokécardex, nommée "Pokébox Printemps 2013" dans le guide)
//   mais White Kyurem-EX (Kyurem Blanc-EX) est exclusif à Frontières
//   Franchies (bw7, confirmé Bulbapedia) : la carte fait foi. Carte visible
//   en français confirmée ("Kyurem Blanc EX" — nom exclusivement français,
//   et "PV180" et non "HP180").
// - bw8 (Tempête Plasma) et bw9 (Glaciation Plasma) : même gamme produit
//   "Pokébox Noël 2013" en français (3 modèles : Lugia Ex/Deoxys Ex/
//   Fulguris Ex, produits UltraJeux 8399/8398/8400 — à ne pas confondre
//   avec la gamme jumelle "en anglais" 8477/8476/8475 du même nom, écartée).
//   Boosters mixtes et sans majorité claire (confirmé Pokécardex, mélange
//   Glaciation Plasma/Explorateurs Obscurs/Destinées Futures/Nobles
//   Victoires ou Dragons Éxaltés selon les stocks) : la carte exclusive de
//   chaque modèle fait foi. Lugia-EX exclusif à Tempête Plasma (bw8,
//   confirmé Bulbapedia) → modèle Lugia (8399) retenu pour bw8. Fulguris-EX
//   (Thundurus-EX) exclusif à Glaciation Plasma (bw9, confirmé Bulbapedia)
//   → modèle Fulguris (8400) retenu pour bw9 ; Fulguris est le nom
//   exclusivement français de Thundurus, carte confirmée française par son
//   nom même (Deoxys aurait été retenu sinon, mais son nom ne permettant
//   pas de confirmer la langue par lui-même, Fulguris est préféré).
//
// Sets recherchés mais ÉCARTÉS (deuxième passe) faute de Pokébox à majorité
// ou carte exclusive trouvé (recherche : UltraJeux search3.php pour chaque
// nom de set + variantes anglais/français, fil Pokécardex "[Guide] Les
// TinBox/Pokébox Pokémon" [recensement chronologique 2006-2015, aucune
// entrée à majorité ou carte exclusive pour ces sets sur toute la période],
// Poképédia catégorie Pokébox, pokemoncarte.com catégorie Pokébox
// [124 produits, aucune entrée légacy identifiée], recherche ciblée
// masterset.store et gradedcardcenter.com) :
// - hgss1 (HeartGold SoulSilver) : la carte Prime (Feraligatr/Méganium/
//   Typhlosion Prime), pourtant exclusive à hgss1, n'apparaît QUE dans
//   "Pokébox Prime 2010" dont les boosters sont 100% Vainqueurs Suprêmes
//   (rattaché à pl3 ci-dessus, cf. détail). Aucun Pokébox à boosters HGSS1
//   trouvé.
// - hgss2 (Déchaînement), hgss3 (Indomptable), hgss4 (Triomphant) :
//   apparaissent uniquement en booster minoritaire (1/4) dans plusieurs
//   Pokébox mixtes ("Pokébox Noel 2010", "Pokébox 2011 Avant-première",
//   "Pokébox Noël 2011", "Pokébox EX Printemps 2012"...) sans jamais
//   atteindre la majorité ni fournir la carte-vedette d'aucun modèle.
//   Écartés faute de signal d'attribution valable.
// - bw2 (Pouvoirs Émergents) : meilleure majorité trouvée est 2/4 dans
//   "Pokébox Exclusive 2013" (Keldeo/Kyurem Blanc/Kyurem Noir EX), mais la
//   carte y est exclusive à bw7 (Frontières Franchies, cf. détail ci-
//   dessus) qui l'emporte sur la majorité. Aucun autre Pokébox à majorité
//   ou carte bw2 trouvé.
// - bw10 (Explosion Plasma) : le recensement Pokécardex passe directement
//   de "Pokébox Noël 2013" (rattaché à bw8/bw9) à "Pokébox XY 2014"
//   (Xerneas-EX/Yveltal-EX, bloc XY suivant, hors périmètre) sans Pokébox
//   dédié entre les deux ; aucun Pokébox "Genesect-EX" (vedette de bw10)
//   trouvé malgré recherche ciblée UltraJeux/WebSearch. Sortie trop proche
//   de la transition XY (nov. 2013 → fév. 2014) pour avoir eu sa propre
//   gamme saisonnière.
//
// Troisième passe : bloc XY (2013-2016, xy0 à xy12 + g1 Générations), sur
// demande explicite de l'utilisateur. Différence essentielle avec le bloc
// Coffret XY (server/seed-coffret.js) : celui-ci exige une carte grand
// format/jumbo (absente du Pokébox par définition) — aucune image déjà
// utilisée côté Coffret n'est réemployée ici, ce sont systématiquement des
// tins DIFFÉRENTS.
//
// Méthodologie de recherche spécifique à cette passe : UltraJeux
// (search3.php, quasi infructueux sur ce bloc — ces produits sont trop
// anciens pour figurer dans le stock/catalogue actuel de search3.php, cf.
// limite déjà documentée dans le fichier ; contournée en cherchant les URLs
// produit directement via WebSearch "site:ultrajeux.com produit pokebox
// ..."), catégorie complète Poképédia "Pokébox" (121 pages listées, parcourue
// intégralement — bien plus riche que la recherche interne UltraJeux pour
// cette période, avec infobox structurée donnant systématiquement le contenu
// exact des boosters : nombre et extension d'origine) et fil Pokécardex
// "[Guide] Les TinBox/Pokébox Pokémon". Chaque photo retenue vérifiée curl
// 200 PUIS téléchargée et lue visuellement (mention "PV" et non "HP" dans le
// médaillon de la carte = confirmation française ; absence de carte grand
// format confirmée visuellement pour les 9).
//
// Sur ce bloc, PLUSIEURS gammes de Pokébox partagent une composition de
// boosters strictement identique entre leurs variantes (même principe déjà
// rencontré bloc Platine→Plasma pour pl1/pl2 et bw5/bw6/bw8/bw9) : quand
// aucune majorité de boosters ne permet de désigner un set précis, la carte
// vedette de chaque variante (thème du set qu'elle représente : Pokémon de
// couverture Méga-évolué, Pokémon nouvellement introduit par le set...) sert
// de signal de départage, un modèle différent étant retenu par set cible.
//
// Détail par set retenu (troisième passe) :
// - xy1 (XY) : "Pokébox Pâques 2014 — Xerneas EX" (produit UltraJeux 8841,
//   variante Yveltal EX [8842] reprise en ligne distincte). 4 boosters à
//   100% XY (confirmé Poképédia infobox : "4 boosters de l'extension XY"),
//   sortie FR 12/03/2014. Mono-set, aucune ambiguïté.
// - xy3 (Poings Furieux) : "Boîte Trio Puissance EX — Dracaufeu-EX" (gamme
//   également disponible en Florizarre-EX/Tortank-EX — les trois reprises en
//   lignes distinctes, contenu identique). Photos UltraJeux (produits
//   9347/9348/9349, retrouvés a posteriori via URL directe — absents de
//   search3.php mais bien indexés individuellement) plutôt que Poképédia :
//   les fichiers Poképédia pleine résolution ne chargent pas de façon
//   fiable chez l'utilisateur (repli sur le logo de série constaté en
//   pratique), cf. même problème et bascule UltraJeux pour xy4/xy6/xy7
//   ci-dessous et pour swsh1 (Zacian-V/Zamazenta-V) plus bas. 3
//   boosters Poings Furieux + 1 booster Étincelles (confirmé Poképédia
//   infobox), sortie FR octobre 2014 : majorité de boosters (3/4) fait foi.
// - xy4 (Vigueur Spectrale) : "Boîte Puissance d'un autre monde — Latios-EX"
//   (gamme également disponible en Rayquaza-EX/Hoopa-EX, contenu identique :
//   3 boosters Vigueur Spectrale + 1 booster Origines Antiques, confirmé
//   Poképédia infobox, sortie FR 11/11/2015). Photo UltraJeux (produit
//   10174, idem 10172/10173 pour xy6/xy7 — remplace l'image Poképédia
//   d'origine, qui ne chargeait pas de façon fiable chez l'utilisateur).
//   Majorité
//   de boosters (3/4) fait foi ; variante Latios-EX retenue ici car sa carte
//   ne pointe vers aucun autre set (contrairement à Rayquaza-EX/Hoopa-EX,
//   cf. xy6/xy7 ci-dessous) — évite ainsi de dupliquer une même carte-signal
//   sur deux fiches.
// - xy5 (Primo-Choc) : "Pokébox Pâques 2015 — Groudon EX" (produit UltraJeux
//   9614, variante Kyogre EX [9615] reprise en ligne distincte). Boosters non
//   figés selon Poképédia (infobox : "4 boosters en 1 ou 2 exemplaires des
//   extensions : XY ; XY Étincelles ; XY Poings Furieux ; XY Vigueur
//   Spectrale et/ou XY Primo-Choc" — composition variable selon les lots,
//   Primo-Choc n'étant pas garanti dans chaque boîte). Rattaché à xy5 malgré
//   cette incertitude assumée : sortie FR mars 2015 correspond exactement à
//   la fenêtre de sortie de Primo-Choc, et Groudon (mécanique Primo-
//   Résurgence) est le Pokémon de couverture incontesté de ce set — même
//   principe de rattachement thématique que pour "Collection Xerneas"/xy1
//   dans Coffret. Différent du "Coffret — Primo-Choc" (Collection Hoenn —
//   Primo-Groudon-EX, carte grand format, produit pokemoncarte.com) : ce
//   Pokébox est un produit distinct (Groudon-EX simple, pas la version
//   Primo-Résurgence), sans carte grand format.
// - xy6 (Ciel Rugissant) : "Boîte Puissance d'un autre monde — Rayquaza-EX"
//   (produit UltraJeux 10172 ; même gamme que xy4 ci-dessus, contenu boosters identique : 3 Vigueur
//   Spectrale + 1 Origines Antiques, aucune majorité pour Ciel Rugissant
//   lui-même). Rattaché ici par la carte : Méga-Rayquaza-EX est la légende
//   de couverture incontestée de Ciel Rugissant/Roaring Skies (confirmé
//   Bulbapedia) — même rattachement thématique déjà envisagé pour le
//   "Coffret Rayquaza" de Coffret (finalement retiré de ce fichier-là pour
//   une raison d'image, mais le principe reste valide et est appliqué ici
//   sur un produit différent, vérifié indépendamment).
// - xy7 (Origines Antiques) : "Boîte Puissance d'un autre monde — Hoopa-EX"
//   (produit UltraJeux 10173 ; même gamme, mêmes boosters : 3 Vigueur Spectrale + 1 Origines
//   Antiques). Rattaché ici par la carte : Hoopa est le Pokémon
//   nouvellement introduit par Origines Antiques/Ancient Origins (confirmé
//   Bulbapedia — mécanique Hoopa Ring), plus pertinent thématiquement que la
//   minorité de boosters (1/4) elle-même.
// - xy9 (Rupture Turbo) : "Pokébox Pâques 2016 — Léviator EX Shiny" (produit
//   UltraJeux 10570, variantes Mackogneur-EX [10569] et Mewtwo-EX [10571]
//   également 100% Rupture Turbo — les trois reprises en lignes distinctes).
//   4 boosters à 100% Rupture Turbo (confirmé Poképédia infobox), sortie FR 12/03/2016.
//   Mono-set, Méga-Léviator-EX Chromatique est par ailleurs le Pokémon-clé
//   de ce set (cf. déjà "Coffret — Rupture Turbo" dans Coffret, produit
//   différent avec carte grand format).
// - xy10 (Impact des Destins) : "Pokébox Noël 2016 — Zygarde EX" (produit
//   UltraJeux 11151, variantes Xerneas EX Shiny/Yveltal EX Shiny en
//   11149/11150, même gamme "Boîte Kalos chromatique" que Poképédia — les
//   trois reprises en lignes distinctes, contenu boosters identique pour les
//   3 : 2 Impact des Destins + 1
//   Rupture Turbo + 1 Vigueur Spectrale, confirmé Poképédia infobox), sortie
//   FR 12/06/2016. Majorité de boosters (2/4) ET thème (Zygarde = légende de
//   couverture d'Impact des Destins/Fates Collide) pointent tous les deux
//   vers xy10 : variante Zygarde-EX retenue pour cette double raison.
// - xy11 (Offensive Vapeur) : "Pokébox — Volcanion EX" (produit UltraJeux
//   11436, version française confirmée — distincte de la gamme "Pokébox
//   Battle Heart ... En Anglais" 11417-11419 explicitement écartée ici).
//   Boosters mixtes à majorité Offensive Vapeur (2 Offensive Vapeur + 1
//   Impact des Destins + 1 Ciel Rugissant, confirmé Poképédia infobox pour
//   la gamme "Cœur au Combat" correspondante), sortie FR 06/11/2016.
//   Volcanion-EX est par ailleurs le Pokémon de couverture incontesté
//   d'Offensive Vapeur/Steam Siege : carte ET majorité de boosters
//   d'accord.
//
// Quatrième passe : bloc Soleil et Lune (2017-2019, sm1 à sm115), sur
// demande explicite de l'utilisateur. Différence essentielle avec Coffret —
// server/seed-coffret.js couvre déjà sm1, sm2, sm3, sm3.5, sm4, sm5, sm7,
// sm7.5, sm8, sm9, sm10, sm11, sm12, sm115 avec des tins À CARTE GRAND
// FORMAT (sm6 restant introuvable même côté Coffret) : aucune de ces images
// n'est réutilisée ici, ce sont systématiquement des tins DIFFÉRENTS, sans
// carte grand format.
//
// Méthodologie de recherche : catégorie complète Poképédia "Pokébox" (121
// pages, parcourue intégralement — a révélé "Boîte Légendes d'Alola"
// [sm1], "Boîte Gardiens des Îles" [Tapu Koko/Tapu Bulu-GX, exclusifs à
// sm2 malgré le nom "Gardiens des Îles" évoquant sm2 alors que les
// boosters sont majoritairement sm3], "Boîte Pouvoirs Mystérieux"
// [Ho-Oh/Marshadow/Necrozma-GX, tous trois exclusifs à sm3, confirmé
// Bulbapedia carte par carte] et "Boîte Necrozma Prisme" [Necrozma Ailes de
// l'Aurore-GX/Crinière du Couchant-GX, exclusifs à sm5 malgré des boosters
// à majorité sm3, confirmé Bulbapedia]), UltraJeux (recherche des produits
// FR réels correspondant à ces gammes anglaises : "Pokébox de Pâques 2017"
// [sm1], "Pokébox de Noël 2017" [sm2/sm3], "Pokébox Pâques 2018" [sm5],
// "Pokébox Noël 2019 SL11.5" [sm115]), pokemoncarte.com (catégorie
// "Pokébox Pokémon" et catégories par set, qui documente les gammes
// "Pokébox Duo/Escouade" 2019 liées au mécanisme ESCOUADE/TAG TEAM introduit
// par sm9) et fil Pokécardex ("FR : Calendrier des sorties TCG Pokémon
// 2019", qui documente les Pokébox Escouade et leurs exclusivités
// retailer). Chaque photo retenue vérifiée curl 200 PUIS téléchargée et lue
// visuellement (mention "PV" et non "HP" dans le médaillon de la carte, et
// absence de carte grand format, confirmées visuellement pour les 8).
//
// Règle d'attribution : identique aux passes précédentes (carte exclusive
// fait foi si trouvée ; à défaut, majorité des boosters). Sur ce bloc, le
// mécanisme ESCOUADE/TAG TEAM (introduit par sm9 Duo de Choc) fournit des
// cartes à deux Pokémon strictement exclusives à un seul set chacune
// (confirmé Bulbapedia pour chacune), ce qui a permis de couvrir sm9, sm10
// et sm11 malgré des boosters mixtes.
//
// Détail par set retenu (quatrième passe) :
// - sm1 (Soleil et Lune) : "Pokébox de Pâques 2017 — Solgaleo-GX" (produit
//   UltraJeux 11703, variante Lunala-GX en 11705). 4
//   boosters 100% Soleil et Lune (confirmé Poképédia infobox "Boîte
//   Légendes d'Alola Solgaleo-GX" : "4 boosters de l'extension Soleil et
//   Lune"), sortie FR 18/03/2017. Mono-set, aucune ambiguïté.
//   CORRECTIF (cinquième passe) : la variante Lunala-GX (UltraJeux 11705),
//   jusqu'ici laissée de côté ("une seule retenue"), est en réalité une
//   ligne Pokébox distincte au même titre que les autres groupes
//   multi-variantes du fichier (ex. sm115 3 lignes, sm10 2 lignes) — même
//   set sm1, même règle d'attribution, ajoutée. sm1 compte donc 2 lignes.
// - sm2 (Gardiens Ascendants) : "Pokébox de Noël 2017 — Tokorico-GX"
//   (Tapu Koko-GX, produit UltraJeux 11949, variante Tokotoro-GX/Tapu
//   Bulu-GX en 11948, ajoutée en ligne distincte — cf. correctif sm1).
//   Boosters à majorité Ombres
//   Ardentes (3 sm3 + 1 XY, confirmé Poképédia infobox "Boîte Gardiens des
//   Îles Tokorico-GX") mais Tapu Koko-GX ET Tapu Bulu-GX sont tous deux
//   exclusifs à Guardians Rising/Gardiens Ascendants (sm2, confirmé
//   Bulbapedia — nom anglais du produit "Island Guardians Tin" correspond
//   d'ailleurs explicitement à ce set) : la carte fait foi malgré la
//   majorité de boosters pointant vers sm3, exactement comme pour sv01/xy6
//   dans les passes précédentes. Sortie FR 12/08/2017.
//   AJOUT (cinquième passe, recherche approfondie demandée par
//   l'utilisateur) : "Boîte Célébration d'Évolutions — Nymphali-GX"
//   (UltraJeux 12707, gamme Noël 2018 également disponible en Phyllali-GX/
//   Givrali-GX — cf. sm5 ci-dessous pour ces deux-là). La carte Nymphali-GX
//   de cette boîte porte le numéro 92a/145 (confirmé Poképédia, page
//   "Nymphali-GX (Soleil et Lune Gardiens Ascendants 92a)") : c'est une
//   variante alternative EXCLUSIVE au set Gardiens Ascendants lui-même
//   (numérotée dans la continuité de son propre set, pas un promo SM
//   générique comme Phyllali-GX/Givrali-GX de la même gamme) — rattachée à
//   sm2 sur cette base. Booster composition non documentée mais non
//   déterminante ici (carte exclusive fait foi).
// - sm3 (Ombres Ardentes) : "Pokébox Noël 2017 — Ho-Oh-GX" (produit
//   UltraJeux 11999, variantes Marshadow-GX/Necrozma-GX en 12000/12001,
//   également toutes deux exclusives à Ombres Ardentes — ajoutées en
//   lignes distinctes, cf. correctif sm1 ci-dessus ; sm3 compte donc 3
//   lignes). Ho-Oh-GX, Marshadow-GX ET Necrozma-GX (version de base, pas
//   Ailes de l'Aurore/Crinière du Couchant) sont tous trois exclusifs à
//   Burning Shadows/Ombres Ardentes (sm3, confirmé Bulbapedia carte par
//   carte ; TCGplayer catégorise d'ailleurs ce produit "SM - Burning
//   Shadows"), et les boosters en sont majoritaires (2 Ombres Ardentes + 1
//   Gardiens Ascendants + 1 autre, confirmé Poképédia infobox "Boîte
//   Pouvoirs Mystérieux Ho-Oh-GX") : carte ET majorité de boosters
//   d'accord. Sortie FR 20/10/2017.
// - sm5 (Ultra-Prisme) : "Pokébox Pâques 2018 — Necrozma Ailes de
//   l'Aurore-GX" (Dawn Wings Necrozma-GX, produit UltraJeux 12270, variante
//   Crinière du Couchant-GX/Dusk Mane en UltraJeux 12271 — CORRECTIF
//   cinquième passe : la note précédente indiquait par erreur le produit
//   12001 pour cette variante, mais 12001 est en réalité le produit
//   "Pokebox - Noël - Necrozma GX" [Necrozma-GX de base, sm3, cf.
//   ci-dessus] ; 12271 est le bon identifiant, vérifié directement via
//   UltraJeux — ajoutée en ligne distincte, cf. correctif sm1 ci-dessus).
//   Boosters à majorité Ombres Ardentes (1 Gardiens
//   Ascendants + 2 Ombres Ardentes + 1 Ultra-Prisme, confirmé Poképédia
//   infobox "Boîte Necrozma Prisme") mais Dawn Wings Necrozma-GX ET Dusk
//   Mane Necrozma-GX sont toutes deux exclusives à Ultra Prism/Ultra-Prisme
//   (sm5, confirmé Bulbapedia carte par carte) : la carte fait foi malgré
//   la majorité de boosters pointant vers sm3. Sortie FR 23/03/2018.
//   AJOUT (cinquième passe) : la même gamme "Boîte Célébration d'Évolutions"
//   Noël 2018 que Nymphali-GX ci-dessus (sm2) comprend également Phyllali-GX
//   (pokemoncarte.com 3232, SM146) et Givrali-GX (pokemoncarte.com 3231,
//   SM147). Contrairement à Nymphali-GX, ces deux cartes SONT des promos SM
//   génériques (numérotation Promo SM, pas un numéro dans la continuité d'un
//   set) — mais Poképédia précise explicitement pour chacune qu'il s'agit
//   d'une "réédition […] avec une illustration différente" : SM146 réédite
//   Phyllali-GX (Soleil et Lune Ultra-Prisme 13/156, confirmé Leafeon-GX
//   sm5) et SM147 réédite Givrali-GX (Soleil et Lune Ultra-Prisme, confirmé
//   Glaceon-GX sm5). Le Pokémon lui-même est donc exclusif à Ultra-Prisme
//   (sm5) dans les deux cas — carte fait foi, rattachées à sm5 comme
//   Necrozma Ailes de l'Aurore-GX. Avec le correctif Crinière du
//   Couchant-GX ci-dessus, sm5 compte donc 4 lignes Pokébox au
//   total. IMPORTANT : cette gamme "Célébration d'Évolutions" n'a donc
//   AUCUN lien avec sm8 (Tonnerre Perdu) malgré la coïncidence de date
//   (Noël 2018) qui avait motivé l'hypothèse initiale — sm8 reste sans
//   Pokébox trouvé (cf. écarté ci-dessous).
// - sm9 (Duo de Choc) : "Coffret/Pokébox Duo de Choc — Pikachu et Zekrom-GX
//   Escouade PV240" (pokemoncarte.com, produit 4448 — gamme également
//   disponible en Evoli et Ronflex-GX (exclusif King Jouet)/Célébi et
//   Florizarre-GX (exclusif Maxi Toys) selon Pokécardex). Célébi et
//   Florizarre-GX (PV270, sortie FR 05/04/2019) reprise en ligne distincte
//   (demande utilisateur avec photo pour confirmation) : produit boutique
//   introuvable (maxitoys.lu a fermé/fusionné avec King Jouet, plus aucune
//   photo en ligne même via Wayback Machine ; aucune fiche
//   UltraJeux/pokemoncarte.com pour ce modèle précis ; recherche élargie
//   eBay.fr/.de, Rakuten, Manor.ch, PokeSumo — tous soit bloqués au
//   scraping soit ne montrant que d'autres modèles de la même gamme
//   "Boîte Team Tag", en anglais). Image de repli : vignette YouTube
//   (vidéo BKbgr7VeSg0, "OUVERTURE POKEBOX ESCOUADE GX"), carte clairement
//   lisible en français (PV 270, "Pollen Dangereux", "Sempervirent GX"),
//   RECADRÉE localement (Python/Pillow) pour retirer l'emoji et le fond
//   encombré, fichier sauvegardé dans public/images/
//   pokebox-celebi-florizarre-gx.jpg et servi en local (pas d'URL externe
//   pour cette fiche, cas unique dans ce fichier). Evoli et Ronflex-GX
//   toujours introuvable en photo, non ajoutée.
//   Pikachu et
//   Zekrom-GX (Escouade) est une carte exclusive à
//   Team Up/Duo de Choc (sm9, confirmé Bulbapedia — ce set introduit le
//   mécanisme ESCOUADE/TAG TEAM), boosters à majorité Duo de Choc (2 sm9 +
//   1 Tempête Céleste sm7 + 1 XY Impulsion Turbo, confirmé description
//   produit) : carte ET majorité de boosters d'accord. Sortie FR
//   29/03/2019.
//   AJOUT (cinquième passe) : gamme distincte "Pokébox Duo de Choc — Pâques
//   2019" alias "Boîte Pouvoirs Élémentaires" (Pyroli-GX SM171/Voltali-GX
//   SM173/Aquali-GX SM172, catégorisés par pokemoncarte.com sous
//   "sl9-duo-choc" ; sortie FR 10/04/2019). Photos UltraJeux (produits
//   13379/13381/13380, bien meilleure qualité/résolution que les photos
//   pokemoncarte.com d'origine 3319/3317/3318, remplacées).
//   Contrairement à Phyllali/Givrali/Nymphali-GX ci-dessus (sm2/sm5),
//   AUCUNE réédition/origine antérieure trouvée pour ces trois cartes
//   malgré recherche (Poképédia ne mentionne aucune carte "réédition de…") —
//   probablement des illustrations inédites créées pour cette gamme promo,
//   donc pas de carte exclusive utilisable. Description produit
//   pokemoncarte.com : "4 boosters aléatoires dont Duo de Choc SL9" (pas de
//   détail précis par booster trouvé, contrairement à sm9/Pikachu et
//   Zekrom-GX ci-dessus) mais catégorisation produit ("sl9-duo-choc") et fil
//   Pokécardex "FR : SL9 Duo de Choc officialisé" confirment le rattachement
//   commercial de cette gamme à la sortie de Duo de Choc (sm9, sorti
//   FR 01/02/2019, soit ~2 mois avant cette gamme Pâques) : rattachées à
//   sm9 sur cette base (catégorisation officielle + fenêtre de sortie),
//   faute de carte exclusive. sm9 compte donc 4 lignes Pokébox au total.
//   NON AJOUTÉES malgré confirmation d'existence (cinquième passe) : les
//   deux autres exclusivités retailer de la gamme "Duo Escouade" citées plus
//   haut — "Pokébox Duo Escouade Evoli et Ronflex-GX" (exclusivité King
//   Jouet, sortie FR 25/05/2019) et "Pokébox Duo Escouade Célébi et
//   Florizarre-GX" (exclusivité Maxi Toys, sortie FR 29/03/2019) — toutes
//   deux confirmées existantes et françaises (Évoli et Ronflex-GX et Célébi
//   et Florizarre-GX sont chacune une carte Escouade exclusive à Duo de
//   Choc/sm9, confirmé Poképédia) mais AUCUNE photo produit trouvée malgré
//   recherche sérieuse (pokemoncarte.com, UltraJeux : aucune fiche pokébox
//   pour ces deux gammes bien que la carte à l'unité y soit répertoriée ;
//   maxitoys.lu bloque le scraping en 403 ; aucune autre boutique FR
//   trouvée). Non ajoutées faute d'image — à reprendre si une source fiable
//   est trouvée un jour.
// - sm10 (Alliance Infaillible) : "Boîte Alliance Puissante — Lucario et
//   Melmetal-GX" (Power Partnership Tin, exclusivité King Jouet en France
//   selon Pokécardex, sortie FR 06/09/2019) ; variante "Mewtwo et Mew-GX"
//   (produit tcgplayer 194735, même gamme Power Partnership Tin, HP 270)
//   également reprise en ligne distincte. Lucario et Melmetal-GX
//   (Escouade) est une carte exclusive à Unbroken Bonds/Alliance
//   Infaillible (sm10, confirmé Bulbapedia). Réserve de vérification
//   assumée : malgré un produit confirmé vendu en France (Pokécardex +
//   King Jouet, nom français "Boîte Alliance Puissante"), la SEULE photo
//   trouvée est la photo de presse américaine (carte "HP 260" et non "PV
//   260" dans le médaillon) — aucune photo alternative sur un exemplaire
//   français trouvée malgré recherche (pokemoncarte.com, UltraJeux, Voggt,
//   eBay.fr). Conservée malgré la photo anglaise, comme pl1/pl2/pl3 dans la
//   deuxième passe.
// - sm11 (Harmonie des Esprits) : "Pokébox GX Escouade — Carchacrok et
//   Giratina-GX Version Française" (pokemoncarte.com, produit 5028 — gamme
//   également disponible en Mewtwo et Mew-GX). Carchacrok et Giratina-GX
//   (Escouade) est une carte exclusive à Unified Minds/Harmonie des Esprits
//   (sm11, confirmé Bulbapedia), boosters à majorité Harmonie des Esprits
//   (2 sm11 + 1 Alliance Infaillible sm10 + 1 XY Offensive Vapeur, confirmé
//   fil Pokécardex "FR : Calendrier des sorties TCG Pokémon 2019") : carte
//   ET majorité de boosters d'accord. Même réserve de vérification que
//   sm10 : produit explicitement vendu "Version Française" par
//   pokemoncarte.com, mais SEULE la photo de presse américaine trouvée
//   (carte "HP 240" et non "PV 240" dans le médaillon) malgré recherche
//   (UltraJeux, Voggt, eBay.fr). Conservée malgré la photo anglaise.
// - sm115 (Destinées Occultes) : "Pokébox Noël 2019 — SL11.5 Destinées
//   Occultes — Léviator-GX" (produit UltraJeux 13872, variantes Dracaufeu-
//   GX/Raichu-GX en 13871/13870, également toutes deux 100% mono-set — une
//   seule retenue). 4 boosters 100% Destinées Occultes (confirmé
//   pokemon.com "Hidden Fates Tin [Gyarados-GX]" : gamme mono-set côté
//   international, cohérent avec le nom français "SL11.5" dans le titre du
//   produit), sortie FR décembre 2019. Mono-set, Léviator-GX (Gyarados-GX)
//   est par ailleurs la carte-vedette de la gamme "Shiny Vault" de ce set.
//
// Sets recherchés mais ÉCARTÉS (quatrième passe) faute de Pokébox à
// carte/majorité valable trouvé malgré recherche sérieuse (catégorie
// complète Poképédia "Pokébox" [121 pages — aucune entrée pour ces sets],
// UltraJeux search3.php + WebSearch site:ultrajeux.com, pokemoncarte.com
// [catégories par set], fil Pokécardex, masterset.store) :
// - sm3.5 (Légendes Brillantes) : seule la "Shining Legends Collector's
//   Chest Tin" (metal, mais 5 boosters + 3 promos [Pikachu/Latias/Latios]
//   + bloc-notes + crayons + pièce + album — format "coffret de luxe"
//   fondamentalement différent de la définition Pokébox retenue [1 promo +
//   ~4 boosters + carte à code]) trouvée. Écartée pour non-conformité de
//   format, pas pour absence de produit.
// - sm4 (Invasion Carmin) : les 4 Ultra-Chimères vedettes du set
//   (Ranssora/Guerllman/Marssouin/Cancrelove... noms anglais Buzzwole/
//   Kartana/Nihilego/Guzzlord-GX) n'apparaissent qu'en "Ultra Beasts GX
//   Premium Collection"/"GX Box", systématiquement pourvues d'une carte
//   grand format (confirmé pour Buzzwole-GX : oversized promo SM69) —
//   hors définition Pokébox. Aucun tin simple (sans carte grand format)
//   trouvé pour ce set.
// - sm6 (Lumière Interdite) : comme déjà noté côté Coffret, ce set reste
//   introuvable en tin quel que soit le format (avec ou sans carte grand
//   format) malgré recherche ciblée (Poképédia, UltraJeux, pokemoncarte.com
//   catégorie SL6).
// - sm7 (Tempête Céleste) et sm7.5 (Majesté des Dragons) : aucun tin
//   simple dédié trouvé ; seule une "Dragons Collector's Tin (Salamence)"
//   générique existe (1 promo Salamence non-GX + 3 boosters d'origine non
//   précisée) mais sans lien de marque confirmé avec Dragon Majesty/Majesté
//   des Dragons ni set d'origine des boosters vérifiable — écartée par
//   prudence.
// - sm8 (Tonnerre Perdu) : aucun Pokébox dédié trouvé (Zeraora-GX, vedette
//   du set, n'apparaît qu'en booster/promo simple, pas en tin). Hypothèse
//   testée en cinquième passe : la gamme "Boîte Célébration d'Évolutions"
//   (Phyllali/Givrali/Nymphali-GX, Noël 2018) coïncide temporellement avec
//   la sortie FR de sm8 (nov. 2018) mais s'est révélée sans lien — cf.
//   détail sm2/sm5 ci-dessus, les 3 cartes de cette gamme sont exclusives à
//   sm2 et sm5, aucune à sm8. Toujours sans Pokébox trouvé.
// - sm12 (Éclipse Cosmique) : le "Power Partnership Tin" (même gamme que
//   sm10/sm11 ci-dessus) inclut des boosters Éclipse Cosmique mais aucune
//   des 3 cartes Escouade de cette gamme (Mewtwo et Mew/Lucario et
//   Melmetal/Garchomp et Giratina-GX) n'est exclusive à ce set (toutes
//   sm10 ou sm11) et sa composition de boosters n'a pas de majorité stable
//   pour Éclipse Cosmique (Cosmic Eclipse + XY Evolutions + Tempête
//   Céleste + Tonnerre Perdu selon les lots). Aucun autre tin dédié trouvé
//   pour ce dernier set de bloc Soleil et Lune.
//
// Sets recherchés mais ÉCARTÉS (troisième passe) faute de Pokébox trouvé
// malgré recherche sérieuse (catégorie complète Poképédia "Pokébox" [121
// pages, parcourue intégralement], UltraJeux search3.php + WebSearch
// site:ultrajeux.com, fil Pokécardex TinBox/Pokébox, masterset.store) :
// - xy0 (Bienvenue à Kalos) : seule la "Kalos Starter Collection"
//   (decks de démarrage + boosters Noir & Blanc, décembre 2013) existe pour
//   cette période — aucun format Pokébox (boîte métallique + carte promo +
//   boosters) n'existait encore à cette date, le tout premier Pokébox XY
//   ("Légendes de Kalos") n'arrivant qu'avec la sortie de xy1 en mars 2014.
//   Même conclusion déjà posée pour ce set côté Coffret.
// - xy2 (Étincelles) : aucun Pokébox à majorité ou carte exclusive trouvé —
//   "Boîte Puissance de Kalos" (Amphinobi-EX/Blindépique-EX/Goupelin-EX,
//   sortie FR 03/09/2014) a une composition de boosters explicitement
//   variable selon Poképédia ("4 boosters parmi XY Poings Furieux/XY
//   Étincelles/XY/NB Explosion Plasma et/ou Glaciation Plasma", sans
//   garantie), et "Boîte Puissance de Hoenn" (Braségali-EX/Jungko-EX/
//   Laggron-EX) est majoritairement Poings Furieux (2/4, déjà rattaché à
//   xy3 ci-dessus). Aucune carte de ces gammes n'est exclusive à Étincelles
//   elle-même. Écarté faute de signal d'attribution valable.
// - xy8 (Impulsion Turbo) : aucun Pokébox français trouvé (seuls ETB/
//   boosters/cartes à l'unité identifiés sur UltraJeux/pokemoncarte.com) ;
//   les Méga-Mewtwo-EX X/Y de ce set n'apparaissent dans aucun Pokébox
//   répertorié par Poképédia. Même conclusion déjà posée côté Coffret.
// - xy12 (Évolutions) : aucun Pokébox dédié trouvé distinct de "Coffret —
//   Évolutions" (Mewtwo-EX Promo XY183, carte grand format, déjà dans
//   Coffret). Le "Pokébox Pâques 2016 — Mewtwo-EX" trouvé (même gamme que
//   xy9 ci-dessus, produit UltraJeux 10571) est en réalité 100% Rupture
//   Turbo (confirmé Poképédia infobox : promo Mewtwo-EX distincte, Promo
//   XY107, pas la version alternate-art XY183 utilisée par Coffret) —
//   rattaché à xy9, pas à xy12. Écarté faute d'autre Pokébox trouvé.
// - g1 (Générations) : comme déjà noté côté Coffret, ce mini-set spécial
//   "20 ans de Pokémon" n'a jamais été vendu en Pokébox (boîte métallique +
//   4 boosters + carte à code) — uniquement en coffrets à carte grand format
//   ("Collection Rouge & Bleu", déjà dans Coffret) ou en DuoPacks (2
//   boosters seulement, sans carte à code, format différent). Absent de la
//   catégorie Poképédia "Pokébox" (121 pages parcourues, aucune entrée
//   Générations/20 ans). Écarté.
//
// Passe complémentaire bloc XY (recherche approfondie sur demande explicite
// "il manque encore des Pokébox XY", sans set précisé) : re-vérification
// ciblée de g1, de la gamme xy4/xy6/xy7 et de xy2/xy8/xy12, PLUS relecture
// complète et systématique (cette fois via l'API MediaWiki brute
// action=query&list=categorymembers, pour éviter toute perte d'entrée par
// résumé automatique) des 121 pages de la catégorie Poképédia "Pokébox",
// croisées une à une avec les entrées déjà présentes dans POKEBOX_BOX_MAP.
// Aucune nouvelle entrée trouvée. Détail :
// - g1 (Générations) : re-confirmé aucun Pokébox (boîte métallique) —
//   Bulbapedia "Generations (TCG)" et recherche croisée ne listent que la
//   gamme "Red & Blue Collection"/"Collection Rouge & Bleu" (carte grand
//   format, déjà en Coffret) et les "Mythical Pokémon Collection"/
//   "Collection Pokémon Fabuleux" (boîte cartonnée, seulement 2 boosters +
//   1 pin, sans carte à code — ne correspond pas à la définition Pokébox
//   même en ignorant le critère métal). Absente des 121 pages catégorie
//   Poképédia "Pokébox" (aucune entrée "Générations"/"20 ans"/
//   "Anniversaire"). Confirmé également sur pokemoncarte.com (aucun produit
//   /pokebox-pokemon/ pour ce set, seulement Duopacks/Coffret/cartes à
//   l'unité).
// - xy4/xy6/xy7 (gamme "Puissance d'un autre monde") : la catégorie
//   Poképédia ne liste exactement que 3 pages pour cette gamme (Hoopa-EX,
//   Latios-EX, Rayquaza-EX) — aucun 4e modèle, aucune gamme parallèle.
//   Confirmé.
// - xy2 (Étincelles) : la piste "Pokébox Noël 2014" (UltraJeux 9211/9212/
//   9213, Blindépique-EX/Amphinobi-EX/Goupelin-EX) trouvée sous un nom
//   différent s'est révélée être EXACTEMENT le même produit que "Boîte
//   Puissance de Kalos" déjà écarté ci-dessus (même EAN 0820650207648,
//   mêmes cartes promo XY18/XY19/XY20, mêmes boosters à composition
//   variable) — pas une piste nouvelle. Toujours aucun signal d'attribution
//   valable pour xy2 lui-même.
// - xy8 (Impulsion Turbo) : toujours aucun Pokébox français trouvé sous
//   aucun angle (noms anglais "XY Breakthrough"/"BREAKthrough" combinés à
//   "tin", pokemoncarte.com, Pokécardex) — seule une "Mega Mewtwo
//   Collection" (boîte cartonnée + figurine, format différent) et des Elite
//   Trainer Box existent pour ce set. Toujours écarté.
// - xy12 (Évolutions) : toujours aucun Pokébox dédié trouvé sous le nom
//   anglais "XY Evolutions" + "tin" ; seuls starter decks/tripacks/boosters/
//   portfolio trouvés sur pokemoncarte.com. Toujours écarté.
// - Repasse xy1/xy3/xy5/xy9/xy10/xy11 : la catégorie Poképédia confirme
//   exactement les modèles déjà en base pour chacune de ces gammes, à une
//   exception near-miss près : la gamme "Boîte Cœur au Combat" (xy11) existe
//   en réalité en 3 modèles (Magearna-EX, Pikachu-EX, Volcanion-EX — tous
//   même EAN 0820650208782, mêmes boosters 2 Offensive Vapeur + 1 Impact des
//   Destins + 1 Ciel Rugissant), pas 1 seul comme précédemment documenté.
//   Magearna-EX et Pikachu-EX ne sont cependant PAS ajoutés en lignes
//   distinctes : Magearna est elle-même une carte d'Offensive Vapeur (075/114
//   et Full Art 110/114, confirmé Poképédia/UltraJeux) donc sa variante
//   pointerait aussi vers xy11 (déjà couvert par Volcanion-EX, carte de
//   couverture du set) ; Pikachu-EX est une carte non-exclusive sans signal
//   propre. Ajouter ces deux variantes dupliquerait xy11 sans couvrir de
//   nouveau set — même principe déjà appliqué pour ne pas dupliquer bw4 avec
//   le modèle Mewtwo-EX de "Pokébox Exclusive 2012" (cf. bw5/bw6 ci-dessus).
//   Non ajoutées.
//
// Sets recherchés mais ÉCARTÉS faute de vrai Pokébox trouvé (UltraJeux
// search3.php + page catégorie type-81-4-pokebox.html [21 produits, stock
// actuel uniquement] + catégorie Poképédia "Pokébox" [121 entrées, mais pas
// exhaustive sur 2025-2026] + catalogue masterset.store "Pokébox & Tin" [52
// produits, quasi complet toutes eras confondues]) :
// - sv03 (Flammes Obsidiennes) : seuls ETB/Tripack/Display/Kit d'Avant-
//   Première/boosters trouvés ; Dracaufeu-ex (vedette du set) n'apparaît que
//   comme booster minoritaire (1/4) dans le Pokébox Méga-Dracaufeu ci-dessus
//   (rattaché à me02, cf. détail). Aucun Pokébox dédié.
// - sv03.5 (151) : seule une gamme "Mini-boîte" existe (10 boîtes en métal
//   à 2 boosters chacune, sans carte à code, cartes de base réimprimées non
//   "brillante exclusive") — ne correspond pas à la définition Pokébox
//   retenue (± 4 boosters + carte à code), écartée. Coffret — 151 existe déjà
//   dans l'autre catégorie.
// - sv04 (Faille Paradoxe) : Iron Leaves/Walking Wake (vedettes du set)
//   n'apparaissent qu'en boosters minoritaires dans Choc Paradoxe/Destinée
//   Paradoxe/Légendes Azur/Légendes Tranchantes (tous rattachés ailleurs par
//   la carte ou la majorité). Aucun Pokébox dédié à sv04 lui-même trouvé.
// - sv06 (Mascarade Crépusculaire) : fournit la majorité des boosters (2/4)
//   de PLUSIEURS Pokébox (Choc Paradoxe, Destinée Paradoxe, Légendes Azur,
//   Légendes Tranchantes) sans qu'aucune de leurs cartes promo n'y soit
//   exclusive (toutes exclusives à sv05, sv08 ou génériques) — aucune carte
//   Pokémon de Mascarade Crépusculaire trouvée en vedette d'un Pokébox.
//   Écarté faute de signal d'attribution valable.
// - sv06.5 (Fable Nébuleuse) : "Collection Illustration — Scalpereur"
//   (produit UltraJeux 27740) et sa déclinaison Mini Tin existent mais sont
//   des boîtes CARTONNÉES (vérifié visuellement — packaging carton rigide
//   façon ETB, pas de boîte métallique), ne correspondent pas à la
//   définition Pokébox (boîte métallique exigée), écartées.
// - sv07 (Couronne Stellaire) : seule la gamme "Tin Cube" (boîte cubique
//   métallique empilable) touche ce set, mais sans carte promo exclusive
//   (contenu = boosters + pages de stickers uniquement, confirmé
//   description produit) — ne correspond pas à la définition Pokébox (carte
//   promo brillante exclusive exigée), écartée.
// - sv08.5 (Évolutions Prismatiques) : "Boîte Surprise" (produit UltraJeux
//   29911) existe mais est une boîte CARTONNÉE (vérifié visuellement),
//   écartée pour la même raison que sv06.5.
// - sv10.5b/sv10.5w (Foudre Noire/Flamme Blanche) : seule une gamme
//   "Mini-Tin" (8 illustrations, 2 boosters chacune, pas de carte à code)
//   trouvée — ne correspond pas à la définition Pokébox, écartée.
// - me01 (Méga-Évolution) : seule une gamme "Mini-Tin" (2 boosters, dont 1
//   Aventures Ensemble sv09) trouvée — ne correspond pas à la définition
//   Pokébox, écartée.
// - me03 (Équilibre Parfait) et me05 (Nuit Noire) : aucun Pokébox trouvé
//   (seuls ETB/Bundle/Display/boosters/Mini-Tin identifiés) — sets très
//   récents (2026), pas encore déclinés sous ce format au moment de la
//   recherche. (me04/Chaos Ascendant, initialement dans ce même cas, a
//   depuis été trouvé — cf. sixième passe ci-dessous.)
//
// Cinquième passe : bloc Épée et Bouclier (2019-2023, swsh1 à swsh12.5), sur
// demande explicite de l'utilisateur — dernier bloc chronologique manquant.
// Différence essentielle avec Coffret — server/seed-coffret.js couvre déjà
// swsh1 (x4 variantes), swsh2, swsh3.5, swsh4.5, swsh5, swsh6, swsh7 (x2),
// swsh8, swsh9, swsh10, swsh10.5, swsh11, swsh12.5 avec des tins À CARTE
// GRAND FORMAT : aucune de ces images n'est réutilisée ici, ce sont
// systématiquement des tins DIFFÉRENTS, sans carte grand format.
//
// Méthodologie de recherche : catégorie complète Poképédia "Pokébox" (121
// pages, parcourue intégralement — a révélé les gammes "Boîte Légendes de
// Galar" [swsh1], "Boîte Destinées Radieuses" [swsh4.5], "Boîte Évolutions
// d'Évoli" [swsh7] et "Boîte Pokémon GO" [swsh10.5]) et catalogue complet
// pokemoncarte.com catégorie "Pokébox" (124 produits, les 11 pages de
// pagination parcourues intégralement via leurs pages produit individuelles
// — bien plus riche que Poképédia sur ce bloc récent, a révélé les gammes
// "Forces-V" [swsh3/swsh3.5], "Attaquants-V" [swsh5], "Héros-V" [swsh9],
// "Pokébox 2-2022 Hisui" [swsh10] et "Pokébox Septembre 2022" [swsh11] ainsi
// que les Pokébox dédiés "Zénith Suprême" [swsh12.5]), complétée par
// WebSearch ciblé (noms anglais des sets + "tin"/"pokebox") pour combler les
// sets sans résultat dans ces deux catalogues. Chaque photo retenue vérifiée
// curl 200 PUIS téléchargée et lue visuellement (mention "PV" et non "HP"
// dans le médaillon de la carte, et absence de carte grand format,
// confirmées visuellement pour les 11).
//
// Règle d'attribution : identique aux passes précédentes (carte exclusive
// fait foi si trouvée ; à défaut, majorité des boosters). Point notable :
// la gamme "Forces-V" (3 modèles Mew-V/Lucario-V/Flagadoss de Galar-V,
// boosters identiques à majorité Voltage Éclatant swsh4, 2/4) a permis de
// couvrir swsh3 ET swsh3.5 malgré cette majorité commune, chaque carte étant
// exclusive à un set différent du sien (exactement le principe déjà
// rencontré bloc Platine→Plasma et bloc XY pour les gammes à variantes
// multiples) — mais n'a fourni aucune carte exclusive à swsh4 lui-même, qui
// reste sans Pokébox propre dans cette passe (cf. écartés).
//
// Détail par set retenu (cinquième passe) :
// - swsh1 (Épée et Bouclier) : "Boîte Légendes de Galar — Zacian-V" (Promo
//   SWSH018 ; variante Zamazenta-V [Promo SWSH019] également disponible, les
//   deux retenues ici en lignes distinctes — jamais indexées comme produit
//   par pokemoncarte.com/UltraJeux. Photos parkage.com (pas Poképédia, dont
//   les fichiers — même en miniature 500px — ne chargent pas de façon
//   fiable chez l'utilisateur, repli sur le logo de série constaté).
//   Boosters à majorité Clash des
//   Rebelles (2 swsh2 + 1 swsh1 + 1 Soleil et Lune, confirmé Poképédia
//   infobox) mais Zacian-V est le Pokémon de couverture incontesté de toute
//   la série Épée et Bouclier ET une carte du set de base swsh1 lui-même
//   (contrairement à sa consœur "Boîte Partenaires de Galar"
//   Ouistempo/Flambino/Larméléon, qui est le MÊME produit que "Coffret —
//   Épée et Bouclier — Zacian-V/Zamazenta-V" déjà utilisé côté Coffret — non
//   reprise ici). Sortie FR 22/05/2020. NB : TCGplayer catégorise ce produit
//   sous "SWSH02: Rebel Clash" (probablement par date de sortie), mais la
//   carte elle-même reste exclusive à swsh1 — même principe déjà admis pour
//   sv01/Miraidon-ex et sm2/Tapu Koko-GX dans les passes précédentes.
// - swsh3 (Ténèbres Embrasées) : "Pokébox Forces-V — Mew-V" (pokemoncarte.com,
//   produit 4955, sortie FR 19/02/2021). Mew-V est une carte exclusive à
//   Ténèbres Embrasées (069/189, confirmé Poképédia — numérotée explicitement
//   dans ce set), boosters à majorité Voltage Éclatant (2 swsh4 + 1 swsh1 +
//   1 Soleil et Lune) mais la carte exclusive fait foi. Variante "Flagadoss
//   de Galar-V" (produit 4956) également exclusive à Ténèbres Embrasées
//   (099/189) — non retenue pour ne pas dupliquer, utilisable en variante.
// - swsh3.5 (La Voie du Maître) : "Pokébox Forces-V — Lucario-V"
//   (pokemoncarte.com, produit 4954, même gamme que Mew-V ci-dessus, sortie
//   FR 19/02/2021). Lucario-V est une carte exclusive à La Voie du Maître
//   (027/073, confirmé Poképédia), malgré la même majorité de boosters
//   Voltage Éclatant que Mew-V — carte fait foi, modèle distinct retenu par
//   set cible (même principe que bw5/bw6/bw8/bw9 et xy4/xy6/xy7 dans les
//   passes précédentes).
// - swsh4.5 (Destinées Radieuses) : "Boîte Destinées Radieuses — Fulgudog-V"
//   (Promo SWSH085, variantes Blancoton-V [UltraJeux 17676] / Nigosier-V
//   [UltraJeux 17204] reprises en lignes distinctes). Photo snooop.gg pour
//   Fulgudog-V (remplace Poképédia, peu fiable — cf. swsh1 ci-dessus),
//   UltraJeux pour les deux autres. 5 boosters 100% Destinées Radieuses
//   (confirmé Poképédia infobox), sortie FR 19/02/2021. Mono-set, aucune
//   ambiguïté.
// - swsh5 (Styles de combat) : "Pokébox Mai 2021 — Tyranocif-V" (Promo
//   SWSH109, pokemoncarte.com, produit correspondant à la gamme "Attaquants-V"
//   de Poképédia, variante Pingoléon-V également disponible). Boosters à
//   majorité Styles de combat (2 swsh5 + 1 Ténèbres Embrasées + 1
//   Ultra-Prisme, confirmé Poképédia infobox), sortie FR 21/05/2021 : carte
//   générique mais majorité fait foi.
// - swsh7 (Évolution Céleste) : "Boîte Évolutions d'Évoli — Aquali-V" (Promo
//   SWSH150, variantes Voltali-V/Pyroli-V également disponibles). Photo
//   pokemoncarte.com (remplace Poképédia, peu fiable — cf. swsh1 ci-dessus).
//   Boosters à majorité Évolution Céleste (2 swsh7 + 1 Règne de Glace + 1
//   Soleil et Lune, confirmé Poképédia infobox), sortie FR 03/09/2021 :
//   carte générique mais majorité ET thème Évoli (mascotte de ce set,
//   Evolving Skies) d'accord. Différent des "Coffret — Évolution Céleste —
//   Dracolosse-V/Drattak-V" déjà dans Coffret (cartes grand format).
// - swsh9 (Stars Étincelantes) : "Pokébox 2022 — Noctali-V" (Promo
//   SWSH203, gamme "Héros-V", variante Mentali-V [Promo SWSH201, UltraJeux
//   19896] reprise en ligne distincte ; Nymphali-V également disponible mais
//   non reprise). Boosters à majorité Stars
//   Étincelantes (2 swsh9 + 1 Styles de combat + 1 Ténèbres Embrasées,
//   confirmé pokemoncarte.com), sortie FR 25/05/2022 : carte générique mais
//   majorité fait foi.
// - swsh10 (Astres Radieux) : "Pokébox 2-2022 — Clamiral de Hisui-V"
//   (pokemoncarte.com, produit 6559, variantes Archeduc de Hisui-V/
//   Typhlosion de Hisui-V également disponibles). Boosters à majorité Astres
//   Radieux (2 swsh10 + 1 Styles de combat + 1 Poing de Fusion, confirmé
//   pokemoncarte.com), sortie 2022 (vague "Pokébox 2" suivant la gamme
//   Héros-V ci-dessus) : carte à thème Hisui (Pokemon Legends: Arceus, tie-in
//   de ce set) ET majorité de boosters d'accord.
// - swsh10.5 (Pokémon GO) : "Boîte Pokémon GO — Pikachu" (Promo SWSH234 /
//   Pokémon GO 027, variantes Ronflex [UltraJeux 21633] / Leuphorie
//   [UltraJeux 21634] reprises en lignes distinctes). Photo pokemoncarte.com
//   pour Pikachu (remplace Poképédia, peu fiable — cf. swsh1 ci-dessus),
//   UltraJeux pour les deux autres. 4 boosters 100% Pokémon GO (confirmé
//   Poképédia infobox), sortie FR 15/11/2022. Mono-set, aucune ambiguïté.
// - swsh11 (Origine Perdue) : "Pokébox Septembre 2022 — Giratina-V"
//   (pokemoncarte.com, produit 6585, variantes Gallame-V/Motisma-V également
//   disponibles). Boosters à parité stricte (2 Poing de Fusion + 2 Origine
//   Perdue), mais Giratina-VSTAR est le Pokémon de couverture incontesté
//   d'Origine Perdue/Lost Origin : la carte fait foi malgré l'absence de
//   majorité. Sortie FR septembre 2022.
// - swsh12.5 (Zénith Suprême) : "Pokébox — Électhor de Galar" (pokemoncarte.
//   com, produit 7551, variantes Artikodin de Galar [UltraJeux 23021] /
//   Sulfura de Galar [UltraJeux 23023] reprises en lignes distinctes). 4
//   boosters 100% Zénith
//   Suprême (confirmé pokemoncarte.com : "4 boosters 12.5"). Mono-set,
//   Électhor de Galar (Galarian Zapdos) est par ailleurs l'un des 3 oiseaux
//   légendaires de Galar réintroduits comme cartes-V par ce set (thème
//   central de Crown Zenith/Zénith Suprême).
//
// Sets recherchés mais ÉCARTÉS (cinquième passe) faute de Pokébox à
// carte/majorité valable trouvé malgré recherche sérieuse (catégorie
// complète Poképédia "Pokébox" [121 pages], catalogue complet pokemoncarte.
// com catégorie "Pokébox" [124 produits, les 11 pages parcourues
// intégralement], UltraJeux search3.php [quasiment infructueux sur ce bloc,
// produits sold-out non réindexés dans le stock courant], masterset.store,
// WebSearch ciblé noms anglais + "tin"/"V Box") :
// - swsh2 (Clash des Rebelles) : la gamme "Pokébox Février 2020"
//   (Gorythmic-V/Pyrobut-V/Lézargus-V, pokemoncarte.com 3672-3674) est en
//   réalité 100% dédiée aux 3 starters de swsh1 (Rillaboom/Cinderace/
//   Inteleon-V, tous exclusifs au set de base Épée et Bouclier, confirmé
//   Poképédia) et non à Clash des Rebelles malgré la date de sortie proche —
//   déjà distinct du choix retenu pour swsh1 ci-dessus (Zacian-V). Le
//   "Coffret Pachyradjah-V" (Copperajah-V, vedette de swsh2) trouvé
//   comporte systématiquement une carte grand format (même produit que
//   "Coffret — Clash des Rebelles" déjà utilisé côté Coffret) — hors
//   définition Pokébox. Aucun autre tin dédié à swsh2 trouvé.
// - swsh4 (Voltage Éclatant) : fournit la majorité des boosters (2/4) de LA
//   gamme "Forces-V" (Mew-V/Lucario-V/Flagadoss de Galar-V, cf. détail
//   ci-dessus) sans qu'aucune de ces 3 cartes n'y soit exclusive (toutes
//   swsh3 ou swsh3.5) — aucune carte Pokémon de Voltage Éclatant elle-même
//   (Pikachu VMAX, vedette du set) trouvée en vedette d'un Pokébox propre ;
//   seul un ETB existe pour ce set. Écarté faute de signal d'attribution
//   valable, même principe que sv04/sv06 dans la première passe.
// - swsh6 (Règne de Glace) : le seul produit trouvé avec Sylveroy Cavalier
//   du Froid-V/Cavalier d'Effroi-V (pokemoncarte.com 5813/5814) est un
//   Coffret À CARTE GRAND FORMAT (déjà "Coffret — Règne de Glace" côté
//   Coffret) — hors définition Pokébox. Aucun tin simple dédié trouvé.
// - swsh8 (Poing de Fusion) : aucun Pokébox dédié trouvé (Mew-VMAX/
//   Genesect-V/Hoopa-V, vedettes du set, n'apparaissent qu'en booster/ETB) ;
//   Poing de Fusion n'apparaît qu'en booster minoritaire (1/4) dans le
//   Pokébox Astres Radieux ci-dessus et à parité (2/4, sans majorité) dans
//   le Pokébox Origine Perdue ci-dessus, sans jamais fournir la carte-vedette
//   d'aucun des deux. Écarté faute de signal d'attribution valable.
// - swsh12 (Tempête Argentée) : aucun Pokébox dédié trouvé (Lugia-VSTAR,
//   vedette du set, n'apparaît qu'en ETB Pokémon Center exclusif US et en
//   booster/Display côté FR).
//
// Sixième passe : recherche complémentaire (variantes manquantes du bloc
// Écarlate et Violet + Méga-Évolution déjà couvert en première passe, sur
// demande explicite de l'utilisateur) + recherche fraîche sur les sets
// encore sans Pokébox. A permis de retrouver, dans les commentaires déjà
// présents dans ce fichier, 5 variantes documentées mais jamais reprises en
// ligne distincte (Koraidon-ex/sv01, Flâmigator-ex+Palmaval-ex/sv02,
// Fort-Ivoire-ex+Roue-de-Fer-ex/sv04.5) et 9 variantes de la gamme "Destinée
// Paradoxe"/sv05 (4) + "Méga Clair de Lune"/me02→me04 (2, cf. correctif
// ci-dessous) déjà partiellement documentées — cf. détail par set ci-dessus
// pour sv01/sv02/sv04.5/sv05/me02. Toutes vérifiées curl 200 + lecture
// visuelle (PV + absence de carte grand format), 13 nouvelles lignes créées.
//
// IMPORTANT — correctif me02 → me04 (Chaos Ascendant) : en vérifiant la
// fiche produit UltraJeux 32574 elle-même (pas seulement le commentaire
// préexistant dans ce fichier, qui n'avait jamais été vérifié à la source
// pour cette gamme précise), il s'avère que "Pokébox Méga Clair de Lune"
// (32574 Méga-Ectoplasma-ex / 32585 Méga-Mélodelfe-ex) est une sortie FR
// du 05/06/2026 (EAN 0196214139060, confirmé UltraJeux + destocktcg.fr +
// hitndrop.com + blazingtail.fr + investcollect.com, sources concordantes)
// dont la carte promo n'est PAS une carte de set Flammes Fantasmagoriques
// mais une promo générique "MEP" (Méga-Évolution Promo — MEP072
// Méga-Mélodelfe-ex / MEP073 Méga-Ectoplasma-ex, non exclusive à un set),
// et dont les boosters sont 2 Chaos Ascendant (me04) + 1 Équilibre Parfait
// (me03) + 1 Faille Paradoxe (sv04) par boîte (confirmé par la fiche
// UltraJeux elle-même : "4 boosters ... dont Écarlate et Violet – Faille
// Paradoxe"). Carte non exclusive → règle de majorité de boosters
// s'applique → rattachée à me04 (majorité 2/4 dans chaque boîte), pas me02.
// Corrigé en base (UPDATE nom + tcg_set_id + annee/date_sortie) : c'est
// aussi la réponse trouvée à la recherche fraîche demandée sur me04
// (Chaos Ascendant), qui était jusqu'ici classé "aucun Pokébox trouvé,
// set trop récent" — il en a bien un, simplement déjà présent dans ce
// fichier sous la mauvaise étiquette de set.
//
// Recherche fraîche (sets marqués "aucun Pokébox trouvé" avant cette passe,
// méthodologie : WebSearch ciblé par nom de set FR + "pokébox"/"tin", et
// vérification croisée UltraJeux/pokemoncarte.com/destocktcg.fr/Poképédia
// pour chaque piste) :
// - sv06 (Mascarade Crépusculaire) : creusé spécifiquement à la demande de
//   l'utilisateur. La gamme "Pokébox Choc Paradoxe" (Serpente-Eau-ex/
//   Vert-de-Fer-ex, déjà rattachée à sv05 ci-dessus) est vendue par
//   certains revendeurs (pokemoncarte.com, fnac.com) sous l'étiquette
//   "EV06 — Mascarade Crépusculaire" plutôt que EV05, cohérent avec sa
//   majorité de boosters sv06 (2/4) — mais ceci ne change pas l'analyse
//   déjà faite : la carte promo (Serpente-Eau-ex/Vert-de-Fer-ex) reste
//   exclusive à Forces Temporelles (sv05), qui l'emporte sur la majorité
//   par notre règle d'attribution. Aucune AUTRE gamme Pokébox distincte
//   trouvée pour sv06 (recherche ciblée Ogerpon-ex, Ursaking Lune
//   Vermeille-ex — vedettes du set — sans résultat en boîte métallique à
//   carte promo exclusive ; seul un "Coffret Premium Ogerpon-ex" existe,
//   catégorie Collection Premium différente du Pokébox, hors périmètre).
//   sv06 reste donc sans Pokébox propre malgré cette recherche approfondie.
// - sv06.5 (Fable Nébuleuse), sv07 (Couronne Stellaire), sv08.5 (Évolutions
//   Prismatiques), sv10.5b/sv10.5w (Foudre Noire/Flamme Blanche), me01
//   (Méga-Évolution), me03 (Équilibre Parfait), me05 (Nuit Noire) : aucun
//   nouveau produit trouvé depuis la recherche déjà documentée ci-dessus —
//   toujours écartés pour les mêmes raisons (boîtes cartonnées, Tin Cube
//   sans carte promo exclusive, Mini-Tin sans carte à code, ou set trop
//   récent). Pour sv07 en particulier, la gamme "Tin Cube 2025 — Ogerpon"
//   a été revérifiée : confirmé sans carte promo (3 boosters EV01/EV07/EV08
//   + 1 pièce collector uniquement, pas de carte brillante exclusive) —
//   écartée pour la même raison que documenté.
// - me04 (Chaos Ascendant) : trouvé — cf. correctif ci-dessus (gamme "Pokébox
//   Méga Clair de Lune", déjà présente dans ce fichier sous l'étiquette
//   me02, corrigée vers me04). Aucune AUTRE gamme distincte pour me04.
//
// Septième passe : premier Pokébox de l'ère EX (2003-2007), sur demande
// explicite de l'utilisateur qui a fourni sa propre photo de l'exemplaire
// physique pour confirmation ("Pokébox Gardiens Légendaires", boîte grise
// octogonale, bandeau des 9 symboles de type, logo Pokémon, bannière rouge
// "CARTES À JOUER ET À COLLECTIONNER" — photo utilisateur comparée et
// confirmée identique à celle trouvée ci-dessous).
// - ex9 (EX Émeraude) : "Pokébox Gardiens Légendaires — Rayquaza-EX" (carte
//   promo Nintendo Black Star #039, 2006 ; gamme également disponible en
//   Groudon-EX/Kyogre-EX, non recherchées ici). Produit extrêmement rare en
//   France — INTROUVABLE chez UltraJeux et pokemoncarte.com malgré recherche
//   sérieuse (seule une carte à l'unité BW47 sans rapport, et un doublon de
//   fiche menant à la photo déjà utilisée pour xy6/Ciel Rugissant, ont été
//   écartés en cours de route). Photo produit introuvable sur les
//   revendeurs habituels ; remplacée par une vignette YouTube haute
//   résolution (chaîne montrant l'ouverture de cette boîte précise, vidéo
//   "oXtCUDqzFuE") bien plus nette que la première photo coleka.com utilisée
//   initialement (~6 ko, très basse résolution) — la vignette contient des
//   Pikachu décoratifs ajoutés par le créateur de chaîne sur les côtés,
//   rognés par zoom (POKEBOX_BOX_ZOOM) plutôt que par recadrage de fichier.
//   Boosters égaux 1/4 EX Émeraude + 1/4 EX
//   Fantômes Holon + 1/4 EX Gardiens de Cristal + 1/4 EX Créateurs de Légende
//   (confirmé Poképédia pour la gamme sœur "Boîte Légende EX", MÊME
//   composition — aucune majorité possible) : rattaché à EX Émeraude (ex9)
//   par le thème, Rayquaza étant la légende de couverture du jeu vidéo
//   Pokémon Émeraude dont ce set est directement tiré.
//
const UJ = 'https://www.ultrajeux.com/images/produits/maxi/'
// Images Poképédia (images.pokepedia.fr n'existe pas, ce sont bien les
// fichiers hébergés sous www.pokepedia.fr/images/... eux-mêmes) utilisées
// pour les gammes XY jamais indexées par UltraJeux search3.php (produits
// trop anciens pour son catalogue courant).
const PP = 'https://www.pokepedia.fr/images/'
// Images pokemoncarte.com (produits FR "Version Française" pour sm9/sm11 —
// cf. réserve de vérification en tête de fichier pour sm11, photo de presse
// anglaise faute de mieux) et tcgplayer-cdn.tcgplayer.com (sm10, produit
// jamais indexé par un revendeur FR avec sa propre photo, cf. même réserve).
const PC9 = 'https://cdn3.pokemoncarte.com/4448-large_default/coffret-pokemon-coffret-pokemon-duo-de-choc-pikachu-et-zekrom-gx-pv-240.jpg'
const PC11 = 'https://cdn2.pokemoncarte.com/5028-large_default/pokebox-pokemon-pokebox-gx-escouade-carchacrok-giratina-gx-version-francaise.jpg'
const TCG10 = 'https://tcgplayer-cdn.tcgplayer.com/product/194736_in_1000x1000.jpg'
// Images Poképédia (images.../images/... hébergées directement par le wiki,
// pour les gammes jamais indexées comme produit à part entière par
// pokemoncarte.com) et pokemoncarte.com (produits FR, boîtes métalliques
// "V"/"V-STAR" de l'ère Épée et Bouclier, cinquième passe cf. détail plus
// bas — URLs complètes gardées telles quelles, le sous-domaine cdn1/cdn2/cdn3
// variant d'un produit à l'autre).
const PP2 = 'https://www.pokepedia.fr/images/'

const POKEBOX_SETS = [
  { id: 'sv01',   image: UJ + '23802.jpg' },  // Légendes de Paldea — Miraidon-ex
  { id: 'sv02',   image: UJ + '24295.jpg' },  // Partenaires de Paldea — Miascarade-ex
  { id: 'sv04.5', image: UJ + '25899.jpg' },  // EV4.5 — Dracaufeu-ex chromatique
  { id: 'sv05',   image: UJ + '27179.jpg' },  // Choc Paradoxe — Serpente-Eau-ex
  { id: 'sv08',   image: UJ + '29498.jpg' },  // Légendes Azur — Dialga-ex
  { id: 'sv09',   image: UJ + '30239.jpg' },  // Légendes Tranchantes — Zacian-ex
  { id: 'sv10',   image: UJ + '30916.jpg' },  // Team Rocket — Nidoking-ex de la Team Rocket
  { id: 'me02',   image: UJ + '32075.jpg' },  // Méga-Dracaufeu — Méga-Dracaufeu X-ex
  { id: 'me02.5', image: UJ + '32974.jpg' },  // Méga Puissances — Méga-Dracolosse EX
  // Deuxième passe : bloc Platine → Plasma (cf. détail par set en tête de
  // fichier).
  { id: 'pl1',    image: UJ + '2377.jpg' },   // Boîte Collector Zénith — Dialga NIV.X
  { id: 'pl2',    image: UJ + '2375.jpg' },   // Boîte Collector Zénith — Giratina NIV.X
  { id: 'pl3',    image: UJ + '2865.jpg' },   // Pokébox Prime 2010 — Aligatueur Prime
  { id: 'bw1',    image: UJ + '6668.jpg' },   // Pokébox Noir Et Blanc — Reshiram
  { id: 'bw3',    image: UJ + '7096.jpg' },   // Pokébox Noir Et Blanc — Majaspic
  { id: 'bw4',    image: UJ + '7100.jpg' },   // Pokébox Exclusive 2012 — Kyurem Ex
  { id: 'bw5',    image: UJ + '7489.jpg' },   // Pokébox Noël 2012 — Darkrai Ex
  { id: 'bw6',    image: UJ + '7491.jpg' },   // Pokébox Noël 2012 — Rayquaza Ex
  { id: 'bw7',    image: UJ + '8109.jpg' },   // Pokébox Exclusive 2013 — Kyurem Blanc Ex
  { id: 'bw8',    image: UJ + '8399.jpg' },   // Pokébox Noël 2013 — Lugia Ex
  { id: 'bw9',    image: UJ + '8400.jpg' },   // Pokébox Noël 2013 — Fulguris Ex
  // Troisième passe : bloc XY (cf. détail complet par set en tête de
  // fichier, y compris la logique de rattachement des variantes xy4/xy6/xy7
  // qui partagent une même gamme produit à composition de boosters
  // identique).
  { id: 'xy1',    image: UJ + '8841.jpg' },   // Pokébox Pâques 2014 — Xerneas EX (100% boosters XY)
  { id: 'xy3',    image: PP + "7/75/Bo%C3%AEte_Trio_Puissance_EX_Dracaufeu-EX.png" }, // Trio Puissance EX — Dracaufeu-EX
  { id: 'xy4',    image: PP + "b/b7/Bo%C3%AEte_Puissance_d%27un_autre_monde_Latios-EX.png" }, // Puissance d'un autre monde — Latios-EX
  { id: 'xy5',    image: UJ + '9614.jpg' },   // Pokébox Pâques 2015 — Groudon EX
  { id: 'xy6',    image: PP + "5/5f/Bo%C3%AEte_Puissance_d%27un_autre_monde_Rayquaza-EX.png" }, // Puissance d'un autre monde — Rayquaza-EX
  { id: 'xy7',    image: PP + "c/cd/Bo%C3%AEte_Puissance_d%27un_autre_monde_Hoopa-EX.png" }, // Puissance d'un autre monde — Hoopa-EX
  { id: 'xy9',    image: UJ + '10570.jpg' },  // Pokébox Pâques 2016 — Léviator EX Shiny (100% boosters Rupture Turbo)
  { id: 'xy10',   image: UJ + '11151.jpg' },  // Pokébox Noël 2016 — Zygarde EX
  { id: 'xy11',   image: UJ + '11436.jpg' },  // Pokébox — Volcanion EX
  // Quatrième passe : bloc Soleil et Lune (cf. détail complet par set en
  // tête de fichier, y compris la réserve de vérification photo anglaise
  // sur sm10/sm11).
  { id: 'sm1',    image: UJ + '11703.jpg' },  // Pâques 2017 — Solgaleo-GX (100% boosters Soleil et Lune)
  { id: 'sm2',    image: UJ + '11949.jpg' },  // Noël 2017 — Tokorico-GX (Tapu Koko-GX, exclusif sm2)
  { id: 'sm3',    image: UJ + '11999.jpg' },  // Noël 2017 — Ho-Oh-GX (exclusif sm3)
  { id: 'sm5',    image: UJ + '12270.jpg' },  // Pâques 2018 — Necrozma Ailes de l'Aurore-GX (exclusif sm5)
  { id: 'sm9',    image: PC9 },               // Duo de Choc — Pikachu et Zekrom-GX Escouade (exclusif sm9)
  { id: 'sm10',   image: TCG10 },             // Alliance Puissante — Lucario et Melmetal-GX (exclusif sm10, photo anglaise)
  { id: 'sm11',   image: PC11 },              // GX Escouade — Carchacrok et Giratina-GX (exclusif sm11, photo anglaise)
  { id: 'sm115',  image: UJ + '13872.jpg' },  // Noël 2019 SL11.5 — Léviator-GX (100% boosters Destinées Occultes)
  // Cinquième passe : bloc Épée et Bouclier (cf. détail complet par set en
  // tête de fichier, y compris la logique de rattachement des variantes
  // Forces-V Mew-V/Lucario-V qui partagent une même gamme produit à
  // composition de boosters identique).
  { id: 'swsh1',   image: PP2 + "b/b5/Bo%C3%AEte_L%C3%A9gendes_de_Galar_Zacian-V.png" }, // Légendes de Galar — Zacian-V (exclusif swsh1)
  { id: 'swsh3',   image: 'https://cdn3.pokemoncarte.com/6448-large_default/pokebox-pokemon-pokebox-fevrier-2021-forces-v-mew-v.jpg' }, // Forces-V — Mew-V (exclusif swsh3, 069/189)
  { id: 'swsh3.5', image: 'https://cdn2.pokemoncarte.com/6445-large_default/pokebox-pokemon-pokebox-fevrier-2021-forces-v-lucario-v.jpg' }, // Forces-V — Lucario-V (exclusif swsh3.5, 027/073)
  { id: 'swsh4.5', image: PP2 + "9/92/Bo%C3%AEte_Destin%C3%A9es_Radieuses_Fulgudog-V.png" }, // Destinées Radieuses — Fulgudog-V (100% mono-set)
  { id: 'swsh5',   image: 'https://cdn2.pokemoncarte.com/7149-large_default/pokebox-mai-2021-tyranocif-v-epee-et-bouclier-styles-de-combat.jpg' }, // Attaquants-V — Tyranocif-V (majorité swsh5)
  { id: 'swsh7',   image: PP2 + "e/eb/Bo%C3%AEte_%C3%89volutions_d%27%C3%89voli_Aquali-V.png" }, // Évolutions d'Évoli — Aquali-V (majorité + thème swsh7)
  { id: 'swsh9',   image: 'https://cdn3.pokemoncarte.com/7951-large_default/pokebox-pokemon-pokemon-pokebox-2022-noctali-v.jpg' }, // Héros-V — Noctali-V (majorité swsh9)
  { id: 'swsh10',  image: 'https://cdn1.pokemoncarte.com/8265-large_default/pokebox-pokemon-pokemon-pokebox-2-2022-clamiral-de-hisui-v.jpg' }, // Pokébox 2-2022 — Clamiral de Hisui-V (majorité + thème swsh10)
  { id: 'swsh10.5', image: PP2 + "7/78/Bo%C3%AEte_Pok%C3%A9mon_GO_Pikachu.png" }, // Pokémon GO — Pikachu (100% mono-set)
  { id: 'swsh11',  image: 'https://cdn1.pokemoncarte.com/8320-large_default/pokebox-pokemon-pokebox-septembe-2022-giratina-v.jpg' }, // Septembre 2022 — Giratina-V (exclusif thème swsh11)
  { id: 'swsh12.5', image: 'https://cdn2.pokemoncarte.com/9359-large_default/pokebox-electhor-de-galar-epee-et-bouclier125-zenith-supreme.jpg' }, // Électhor de Galar (100% mono-set)
]

async function fetchSetDetail(id) {
  try {
    const r = await fetch(`${BASE}/sets/${id}`)
    if (!r.ok) return null
    return r.json()
  } catch { return null }
}

// Repli si l'API tcgdex.net est injoignable (rencontré lors de la 2e passe :
// timeout réseau persistant sur api.tcgdex.net depuis cet environnement,
// alors qu'assets.tcgdex.net répondait) : réutilise le nom/date déjà en base
// pour ce même tcg_set_id via une autre catégorie (Display/Tripack, déjà
// alimentées par ce même endpoint tcgdex par le passé) plutôt que d'inventer
// les valeurs.
async function fetchSetDetailFallback(id) {
  // Restreint à Display/Tripack (toujours au format exact "Display — Nom" /
  // "Tripack — Nom") : Coffret/Bundle/Kit AP portent parfois un préfixe
  // supplémentaire ("Bundle — X", "Kit AP — Y") qui donnerait un nom erroné
  // une fois le préfixe de catégorie retiré.
  const r = await pool.query(
    `SELECT nom, date_sortie FROM referentiel WHERE tcg_set_id = $1 AND categorie IN ('Display', 'Tripack') LIMIT 1`,
    [id]
  )
  if (r.rows.length === 0) return null
  const row = r.rows[0]
  const name = row.nom.replace(/^(Display|Tripack) — /, '')
  const dateSortie = row.date_sortie ? new Date(row.date_sortie).toISOString().slice(0, 10) : null
  return { name, releaseDate: dateSortie }
}

async function main() {
  console.log('Récupération des détails des sets Pokébox...')
  const details = {}
  for (const { id } of POKEBOX_SETS) {
    details[id] = await fetchSetDetail(id) || await fetchSetDetailFallback(id)
    process.stdout.write(`\r${Object.keys(details).length}/${POKEBOX_SETS.length}`)
  }
  console.log('')

  const { rowCount } = await pool.query(`DELETE FROM referentiel WHERE categorie = 'Pokébox'`)
  console.log(`${rowCount} anciennes entrées supprimées`)

  let cnt = 0, skipped = 0
  for (const { id, image } of POKEBOX_SETS) {
    const d = details[id]
    if (!d) { skipped++; continue }
    const year = d.releaseDate ? parseInt(d.releaseDate.split('-')[0]) : null
    const dateSortie = d.releaseDate || null
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Pokébox', 'tcgdex-seed', 'tcgdex.dev', $2, $3, NULL, $4)
       ON CONFLICT (nom) DO UPDATE SET annee = $2, date_sortie = $3, tcg_set_id = $4, origine = 'tcgdex.dev'`,
      [`Pokébox — ${d.name}`, year, dateSortie, id]
    )
    cnt++
  }

  console.log(`\nInsérés — Pokébox : ${cnt} | ignorés : ${skipped}`)

  const check = await pool.query(
    `SELECT nom, annee, date_sortie FROM referentiel WHERE categorie = 'Pokébox' ORDER BY date_sortie`
  )
  console.log('\nBilan :')
  check.rows.forEach(r => console.log(`  ${r.nom} (${r.annee}, ${r.date_sortie})`))

  await pool.end()
  console.log('Terminé !')
}

main().catch(err => { console.error(err); process.exit(1) })
