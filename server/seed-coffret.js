import 'dotenv/config'
import { pool } from './db.js'

const BASE = 'https://api.tcgdex.net/v2/fr'

// "Coffret 4 Boosters" : boîte premium contenant 4 boosters d'un set précis
// (parfois complétés par 1-2 boosters d'un ou deux sets antérieurs — cf.
// détail ci-dessous) + 1 carte promo exclusive brillante + 1 carte grand
// format (lenticulaire), généralement centrée sur un Pokémon vedette précis.
// Comme Tripack/Kit AP, il existe souvent PLUSIEURS variantes par set (un
// Pokémon différent à chaque fois) — une seule retenue par set ici, celle
// dont la photo a été vérifiée (curl 200 + lecture visuelle) et qui est de
// bonne qualité. Format identifié comme relativement récent (repéré d'abord
// sur ME2.5 Méga-Évolution - Héros Transcendants) : recherché systématiquement
// sur toute l'ère Écarlate et Violet (sv01 à sv10.5, y compris les sets .5)
// et toute l'ère Méga-Évolution (me01 à me05, me02.5) contre UltraJeux
// (source principale, catégorie "Coffret 4 Boosters" — cf.
// https://www.ultrajeux.com/cat-0-4-513-pokemon-coffret-4-boosters.html,
// mais cette page catégorie ne liste que les produits encore en vente ; les
// produits plus anciens ont été retrouvés un par un via recherche ciblée par
// code de set UltraJeux "EV0X"/"ME0X" + "coffret-4-boosters"). Aucune trace
// trouvée sur les ères plus anciennes (Épée et Bouclier, Soleil et Lune...)
// malgré recherche — ce format n'existait pas encore, cohérent avec son
// apparition récente repérée sur Méga-Évolution.
//
// Beaucoup de ces coffrets (sv04 à sv10, me01) sont en réalité des produits
// "coffret 4 boosters [Pokémon vedette]" au contenu MIXTE : 2 boosters du set
// mis en avant + 1-2 boosters d'un ou deux sets antérieurs — seul format
// "Coffret 4 Boosters" jamais commercialisé pour ces sets (confirmé UltraJeux,
// description produit vérifiée pour chacun). Rattaché ici au set dont 2 des 4
// boosters proviennent (le set mis en avant par le nom/l'illustration du
// coffret). Seuls sv03.5 (151), sv04.5 (Destinées de Paldea), me02.5 (Héros
// Transcendants) et sv10.5 (Foudre Noire/Flamme Blanche) ont un contenu 100%
// mono-set (ou mono-paire de sets jumeaux pour sv10.5).
//
// Écartés faute de vrai Coffret 4 Boosters trouvé malgré recherche sérieuse
// (UltraJeux — recherche par code de set "EV0X"/"ME0X" + "coffret-4-boosters"
// et par nom de set, page catégorie complète, et web plus large) :
// - sv01 (Écarlate et Violet) : aucun Coffret 4 Boosters trouvé — seuls Kit
//   d'Avant-Première, Stade Stratégies et Combats, ETB, Display et boosters à
//   l'unité identifiés pour ce set.
// - sv02 (Évolutions à Paldea) : aucun Coffret 4 Boosters dédié trouvé — un
//   "Pokébox 4 Boosters" existe (gamme différente chez UltraJeux, sans carte
//   grand format lenticulaire) mais ne correspond pas à la définition
//   retenue ; sv02 n'apparaît sinon que comme booster complémentaire (1 sur 4)
//   dans les coffrets Zacian-ex de Nabil (sv09) et Dogrino-ex (sv04).
// - sv03 (Flammes Obsidiennes) : aucun Coffret 4 Boosters dédié trouvé (seuls
//   Dresseur d'Elite, Tripack, Stade, Display, boosters à l'unité) ; sv03
//   n'apparaît que comme booster complémentaire (1 sur 4) dans le coffret
//   Tomberro-ex (sv07).
// - sv06.5 (Fable Nébuleuse) : un "Collection Illustration - Scalpereur"
//   existe (4 boosters Fable Nébuleuse + 1 promo illustration rare Scalpereur
//   + 2 promos brillantes Scalpion/Scalproie) mais SANS carte grand format —
//   contenu vérifié sur la page produit UltraJeux (produit 27740), ne
//   correspond pas à la définition retenue (carte grand format lenticulaire
//   exigée), écarté.
// - sv08.5 (Évolutions Prismatiques) : une "Boîte surprise" existe (4
//   boosters + 1 promo brillante aléatoire parmi 9 Évoli-ex + 1 boîte de
//   rangement + 1 code) mais SANS carte grand format non plus (produit
//   UltraJeux 29911, contenu vérifié) — écarté pour la même raison.
// - me02 (Flammes Fantasmagoriques) : aucun Coffret 4 Boosters trouvé (seuls
//   Tripack, ETB, Bundle, Display, boosters à l'unité).
// - me03 (Équilibre Parfait) : aucun Coffret 4 Boosters trouvé (seuls
//   Tripack, ETB, Bundle, Display, boosters à l'unité) — set récent (mars
//   2026), pas encore décliné sous ce format au moment de la recherche.
// - me04 (Chaos Ascendant) : aucun Coffret 4 Boosters trouvé — set très
//   récent, seuls Tripack/ETB/Bundle/Display/boosters identifiés.
// - me05 (Nuit Noire) : aucun Coffret 4 Boosters trouvé — set le plus récent
//   du bloc (sorti juillet 2026), seuls ETB/Bundle/Display/boosters
//   identifiés au moment de la recherche.
//
// Détail par set retenu (contenu et photo produit UltraJeux vérifiée curl 200
// + lecture visuelle pour chacun — cf. COFFRET_BOX_MAP dans CataloguePage.jsx
// pour les URLs) :
// - sv04 (Faille Paradoxe) : "Coffret Dogrino-ex" — 2 boosters Faille
//   Paradoxe + 1 booster Évolutions à Paldea (sv02) + 1 booster Épée et
//   Bouclier antérieur + 1 promo brillante Dogrino-ex + 1 promo brillante
//   Grondogue + 1 carte grand format Dogrino-ex (produit UltraJeux 26095).
// - sv05 (Forces Temporelles) : "Coffret Tag-Tag-ex" — 2 boosters Forces
//   Temporelles + 1 booster Faille Paradoxe (sv04) + 1 booster Épée et
//   Bouclier antérieur + 1 promo brillante Tag-Tag-ex + 1 promo brillante
//   Gribouraigne + 1 carte grand format Tag-Tag-ex (produit 26502).
// - sv06 (Mascarade Crépusculaire) : "Coffret Superdofin-ex" — 2 boosters
//   Mascarade Crépusculaire + 1 booster Forces Temporelles (sv05) + 1
//   booster Faille Paradoxe (sv04) + cartes promo + carte grand format
//   Superdofin-ex (produit 27474).
// - sv07 (Couronne Stellaire) : "Coffret Tomberro-ex" — 2 boosters Couronne
//   Stellaire + 1 booster Mascarade Crépusculaire (sv06) + 1 booster Flammes
//   Obsidiennes (sv03) + promo Tomberro-ex/Toutombe + carte grand format
//   Tomberro-ex (produit 28129).
// - sv08 (Étincelles Déferlantes) : "Coffret Ursaking Lune Vermeille-ex" — 2
//   boosters Étincelles Déferlantes + 1 booster Couronne Stellaire (sv07) + 1
//   booster Épée et Bouclier antérieur + promos Hoothoot/Noarfang + carte
//   grand format Ursaking Lune Vermeille-ex (produit 28483).
// - sv09 (Aventures Ensemble) : "Coffret Zacian-ex de Nabil" — 2 boosters
//   Aventures Ensemble + 1 booster Étincelles Déferlantes (sv08) + 1 booster
//   Évolutions à Paldea (sv02) + promos Moumouton/Moumouflon de Nabil + carte
//   grand format Zacian-ex de Nabil (produit 29910).
// - sv10 (Rivalités Destinées) : "Coffret Mewtwo-ex de la Team Rocket" — 2
//   boosters Rivalités Destinées + 1 booster Aventures Ensemble (sv09) + 1
//   booster Forces Temporelles (sv05) + promos Meowth/Giovanni + carte grand
//   format Mewtwo-ex de la Team Rocket (produit 30318).
// - sv03.5 (151) : "Collection Électhor-ex" — 4 boosters 151, 1 carte
//   Électhor-ex double rare, 1 promo brillante Élektek, 1 carte grand format
//   Électhor-ex (produit 24571).
// - sv04.5 (Destinées de Paldea) : "Collection Paldea - Chochodile/Koraidon
//   ex" — 4 boosters Destinées de Paldea, 3 promos brillantes
//   (Poussacha/Chochodile/Coiffeton), 1 pin's Chochodile, 1 carte grand
//   format Koraidon-ex (produit 22486 — variantes Poussacha/Miraidon-ex et
//   Coiffeton/Koraidon-ex également disponibles, une seule retenue).
// - sv10.5b (Foudre Noire) / sv10.5w (Flamme Blanche) : même produit "Coffret
//   Collection Illustration Victini" — 2 boosters Foudre Noire + 2 boosters
//   Flamme Blanche + 2 promos Victini + 1 carte grand format illustration
//   rare Victini (produit 30750) — seul Coffret 4 Boosters trouvé pour cette
//   paire de sets jumeaux (une "Collection Poster" alternative existe mais
//   sans carte grand format, écartée). Rattaché aux DEUX sets (même image),
//   comme Tripack le fait pour d'autres sets jumeaux avec des photos propres.
// - me01 (Méga-Évolution) : "Coffret Méga-Kangourex-ex" — 2 boosters
//   Méga-Évolution + 1 booster Aventures Ensemble (sv09) + 1 booster
//   Mascarade Crépusculaire (sv06) + 1 promo brillante Méga-Kangourex-ex + 1
//   carte grand format lenticulaire Méga-Kangourex-ex (produit 31501 —
//   variante Méga-Latias-ex également disponible, une seule retenue).
// - me02.5 (Héros Transcendants) : "Coffret Méga-Méganium-ex" — 4 boosters
//   Héros Transcendants, 1 promo brillante Méga-Méganium-ex, 1 carte grand
//   format lenticulaire Méga-Méganium-ex (produit 32402 — variantes
//   Méga-Aligatueur-ex et Méga-Roitiflam-ex également disponibles, une seule
//   retenue). Set de référence identifié par l'utilisateur pour ce projet.
//
// Extension à l'ère Épée et Bouclier (swsh1 à swsh12.5) : format bien plus
// ancien que découvert initialement — existe dès 2020, mais sous un nom
// différent chez UltraJeux ("Coffret [Pokémon]-V"/"V-UNION" plutôt que
// "Coffret 4 Boosters [Pokémon]-ex"), rangé dans la MÊME catégorie UltraJeux
// (type-513, "coffret-4-boosters") et avec un contenu identique : 1 (ou
// plusieurs) carte(s) promo brillante(s) + 1 carte grand format (parfois un
// puzzle V-UNION en 4 morceaux qui reconstitue une carte géante, accepté
// comme équivalent) + 4 boosters + 1 carte à code. Contrairement à l'ère
// Écarlate et Violet, la plupart des coffrets swsh retenus sont 100%
// mono-set (les boosters ne sont PAS mélangés avec d'autres extensions) —
// seuls swsh5 et swsh10 font exception (mixtes, cf. détail ci-dessous).
// Recherche menée sur UltraJeux (nombreuses requêtes croisées : code de set
// EB0X + nom de Pokémon vedette + "carte grand format"/"V-UNION"/VMAX/VSTAR),
// complétée par DestockTCG, BlazingTail/Hikaru Distribution et recoupement
// Bulbapedia/Poképédia (liste des "V Box" officielles par set) pour les sets
// sans résultat direct.
//
// Passe de reprise (2026-09) : swsh1, swsh6, swsh7, swsh10 et swsh11,
// donnés pour introuvables lors d'une première passe qui s'était appuyée
// uniquement sur la page catégorie UltraJeux (stock actuel, incomplet pour
// les vieux produits swsh 2019-2023), ont en fait bien un Coffret — trouvés
// via recherche ciblée par nom de Pokémon vedette (fiches produit
// individuelles toujours accessibles même hors page catégorie) + recoupement
// Poképédia pour la composition exacte des boosters. Seuls swsh3 et swsh12
// restent réellement introuvables après cette reprise.
//
// Écartés faute de vrai Coffret 4 Boosters trouvé malgré recherche sérieuse
// (mêmes sources que ci-dessus, y compris lors de la reprise 2026-09) :
// - swsh3 (Ténèbres Embrasées) : seuls Dresseur d'Elite, Tripack, Display,
//   boosters à l'unité identifiés. Recherché spécifiquement pour chaque
//   Pokémon-V du set (Éthernatos, Mew, Flagadoss de Galar, Scolocendre,
//   Dracaufeu, Cizayox, Angoliath) : seuls trouvés des "Pokebox Boîte
//   Puissances-V" (Éthernatos-V produit 15875, Mew-V produit 16785,
//   Flagadoss de Galar-V produit 16787 — 4 boosters + 1 promo mais SANS
//   carte grand format, contenu vérifié sur chaque fiche produit, écartés)
//   et un "Coffret Éthernatos V-Max" (produit UltraJeux 17599 / EB03.5 chez
//   Hikaru Distribution — 5 boosters et non 4, mauvais format, écarté).
//   Aucun coffret 4 boosters avec Dracaufeu-V/-VMAX trouvé (existe pour
//   Célébrations 25 Ans et swsh3.5 La Voie du Maître uniquement, déjà
//   traités ailleurs). "Coffret Épée & Bouclier Angoliath VMAX" trouvé sur
//   cartespokemon.com mais c'est un deck 60 cartes (sans booster), écarté.
// - swsh12 (Tempête Argentée) : seul un deck "Championnats du Monde 2023
//   Lugia VSTAR" trouvé (format deck, pas coffret) — aucun coffret 4
//   boosters V/VSTAR dédié. "Coffret Premium Lugia-VSTAR" existe mais est
//   rattaché à Zénith Suprême (swsh12.5, Crown Zenith), pas à Tempête
//   Argentée. Recherché aussi pour Goupix d'Alola-VSTAR : rien trouvé au-delà
//   de l'ETB Dresseur d'Elite (8 boosters).
//
// Détail par set retenu (contenu et photo produit UltraJeux vérifiée curl
// 200 + lecture visuelle pour chacun — cf. COFFRET_BOX_MAP dans
// CataloguePage.jsx pour les URLs) :
// - swsh1 (Épée et Bouclier) : "Coffret Salarsen-V" (Zeraora-V) — 1 promo
//   brillante + 1 carte grand format brillante + 4 boosters + 1 carte à code
//   (produit UltraJeux 14783, contenu et set confirmés par la description
//   produit "EB01 Épée et Bouclier 1" — variante Miaouss V-Max également
//   disponible, produit 14717, une seule retenue).
// - swsh2 (Clash des Rebelles) : "Coffret Pachyradjah-V" (Copperajah-V,
//   vedette de l'ETB de ce set) — 1 promo brillante + 1 carte grand format
//   brillante + 4 boosters (produit UltraJeux 15249, contenu générique
//   "boosters du JCC Pokémon" mais Pachyradjah-V n'existe que dans swsh2).
// - swsh3.5 (La Voie du Maître) : "Collection Sorcilence-V" — 4 boosters La
//   Voie du Maître (100% mono-set) + 1 promo brillante + 1 carte grand
//   format brillante Sorcilence-V (produit 15984 — variante Moumouflon-V
//   également disponible, produit 15982, une seule retenue).
// - swsh4.5 (Destinées Radieuses) : "Collection Pikachu-V" — 4 boosters
//   EB4.5 Destinées Radieuses (100% mono-set) + 1 promo brillante + 1 carte
//   grand format brillante Pikachu-V (produit 16711).
// - swsh5 (Styles de combat) : "Coffret Shifours Poing Final-V" — 4
//   boosters EB05 + EB03 + SL05 (mixte, seul format 4 boosters trouvé pour
//   ce set) + 1 promo brillante + 1 carte grand format brillante Shifours
//   Poing Final-V (produit 17182).
// - swsh6 (Règne de Glace) : "Coffret Sylveroy Cavalier du Froid V" (Ice
//   Rider Calyrex V) — 1 promo brillante + 1 carte grand format brillante +
//   4 boosters (produit UltraJeux 18156, photo produit propre au coffret
//   vérifiée visuellement — le texte de description de la fiche UltraJeux
//   contient une erreur de copier-coller manifeste, la vraie photo confirme
//   sans ambiguïté "Coffret Sylveroy Cavalier du Froid V" ; variante
//   Cavalier d'Effroi également disponible, produit 18153, une seule
//   retenue). Sylveroy (Calyrex) n'existe que dans swsh6.
// - swsh7 (Évolution Céleste) a DEUX coffrets (exception au principe "un
//   set = une fiche", demandée explicitement) :
//   · "Coffret Dracolosse-V" (Dragonite V Box officiel) — 1 promo brillante
//     + 1 carte grand format brillante + 4 boosters + 1 carte à code
//     (produit UltraJeux 18686). Dracolosse-V (Dragonite V, carte 191/203)
//     n'existe que dans swsh7.
//   · "Coffret Drattak-V" — exclusivité King Jouet/Maxitoys Noël 2021 : 2
//     boosters Évolution Céleste + 1 Voltage Éclatant + 1 Alliance
//     Infaillible + carte promo Drattak-V (réédition EB03 Ténèbres
//     Embrasées 143/189) + carte grand format. Photo via
//     gradedcardcenter.com (Maxitoys/pokecardex bloquent le hotlinking).
// - swsh8 (Poing de Fusion) : "Coffret Hoopa-V" — 4 boosters + 1 promo
//   brillante + 1 carte grand format brillante Hoopa-V (produit 19060,
//   packaging visuel confirmé "Poing de Fusion").
// - swsh9 (Stars Étincelantes) : "Collection Spéciale Morpeko-V-UNION" — 4
//   boosters EB09 (100% mono-set) + 4 cartes promo formant le puzzle
//   Morpeko-V-UNION + 1 carte grand format Morpeko-V-UNION + 1 promo
//   Professeure Pimprenelle (produit 20222 — variante "Coffret Pikachu-V"
//   EB09 également disponible, produit 20221, celle avec grand format
//   classique retenue en priorité comme les autres sets).
// - swsh10 (Astres Radieux) : "Coffret Viridium-V" (Virizion V + promo
//   Keldeo) — 1 promo brillante Viridium-V + 1 promo Keldeo + 1 carte grand
//   format brillante Viridium-V + 4 boosters (produit UltraJeux 21635,
//   mixte : 2 boosters Astres Radieux + 2 boosters Origine Perdue, composition
//   confirmée via Poképédia — le seul coffret 4 boosters retrouvé touchant à
//   swsh10 ; retenu ici plutôt que pour swsh11 car la carte promo Keldeo
//   incluse est explicitement numérotée dans le set Astres Radieux [045] et
//   parce que swsh11 dispose déjà d'un coffret propre, cf. ci-dessous). Le
//   "Coffret Électrode de Hisui-V" (produit 22259, cf. plus haut dans ce
//   fichier pour la liste des sets écartés) a une composition différente (2
//   Origine Perdue + 1 Stars Étincelantes + 1 Poing de Fusion, aucun booster
//   Astres Radieux) et n'a donc pas été retenu pour swsh10.
// - swsh10.5 (Pokémon GO) : "Coffret 4 Boosters Pokémon GO — Noadkoko
//   d'Alola-V" — 4 boosters EB10.5 (100% mono-set, thème Pokémon GO
//   confirmé visuellement) + 1 promo + 1 carte grand format (produit 20663).
// - swsh11 (Origine Perdue) : "Coffret Simiabraz-V" (Infernape V Box
//   officiel) — 2 promos brillantes (Simiabraz-V + Pingoléon) + 1 carte
//   grand format brillante Simiabraz-V + 4 boosters (produit UltraJeux
//   21636, confirmé "Origine Perdue" par Poképédia et par plusieurs
//   revendeurs tiers ["Coffret Simiabraz V Origine Perdue"]). Simiabraz-V
//   (Infernape V) n'existe que dans swsh11.
// - swsh12.5 (Zénith Suprême) : "Coffret 4 Boosters — Regieleki-V" — 4
//   boosters EB12.5 (100% mono-set) + 1 promo brillante Regieleki-V + 1
//   carte grand format Regieleki-V + 1 promo Regidrago (produit 22623 —
//   variante Regidrago-V également disponible, produit 22624, une seule
//   retenue).
// Extension à l'ère Soleil et Lune (sm) : format identique (promo brillante
// + carte grand format + boosters + carte à code) mais marché français bien
// moins standardisé que swsh/sv — beaucoup de coffrets 2017-2019 mélangent
// des boosters de plusieurs extensions sans qu'aucune ne soit dominante, ou
// n'incluent pas de carte grand format ("Pokébox", écartées comme sv02).
// Recherche menée sur UltraJeux (recherche ciblée par nom de Pokémon-GX
// vedette propre à chaque set — la page catégorie ne couvre pas le stock
// 2017-2019) complétée par vérification précise de la composition des
// boosters via les fiches Poképédia de chaque coffret (l'info n'est pas
// toujours dans la description produit UltraJeux). Photo vérifiée curl 200 +
// lecture visuelle pour chacun (boîte française confirmée par la mention
// "CARTES À JOUER ET À COLLECTIONNER" sur le packaging).
//
// Détail par set retenu (cf. COFFRET_BOX_MAP dans CataloguePage.jsx pour les
// URLs) :
// - sm1 (Soleil et Lune) : "Coffret Lougaroc-GX" — 2 boosters Soleil et Lune
//   + 1 booster Offensive Vapeur (XY9) + 1 booster Evolutions (XY12), 1 promo
//   brillante + 1 carte grand format Lougaroc-GX (produit UltraJeux 11751).
// - sm2 (Gardiens Ascendants) : "Coffret Chelours-GX" — 4 boosters Gardiens
//   Ascendants (100% mono-set), produit 11843.
// - sm3 (Ombres Ardentes) : "Coffret Mimiqui" — 4 boosters Ombres Ardentes
//   (100% mono-set) ; carte Mimiqui Prism Star (pas GX), produit 12247.
// - sm3.5 (Légendes Brillantes) : "Coffret Darkrai-GX Chromatique" — 4
//   boosters Légendes Brillantes (100% mono-set), produit 13185 (variantes
//   Raichu-GX/Zoroark-GX également disponibles, une seule retenue).
// - sm4 (Invasion Carmin) : "Coffret Engloutyran-GX" — Ultra-Chimère
//   (Guzzlord) exclusif à ce set, mais boosters mixtes : 1 XY Evolutions + 1
//   Soleil et Lune (sm1) + 1 Ombres Ardentes (sm3) + 1 Invasion Carmin (sm4),
//   aucun set dominant à 2/4 — rattaché à sm4 par exclusivité du Pokémon
//   vedette (produit 12169).
// - sm5 (Ultra-Prisme) : "Coffret Lucario-GX" — 2 boosters Ultra-Prisme + 1
//   XY Evolutions + 1 Soleil et Lune (sm1), promo Lucario-GX (Promo SM 100),
//   sortie Pâques 2018 (produit 12269).
// - sm8 (Tonnerre Perdu) : "Coffret Éclaboussure Imposante-GX" (Escouade
//   Magicarpe & Wailord) — 2 boosters Tonnerre Perdu + 1 Ultra-Prisme + 1 XY
//   Evolutions, sorti 04/01/2019 (produit 13184).
// - sm10 (Alliance Infaillible) : "Collection Premium Tortank-GX" — 6
//   boosters (pas le format 4 standard, mais aucun coffret 4 boosters propre
//   trouvé pour ce set) : 2 Alliance Infaillible (maximum parmi les 6) + 1
//   XY Evolutions + 1 Soleil et Lune + 1 Tempête Céleste + 1 Tonnerre Perdu,
//   promo/jumbo Tortank-GX + pin's + jeton (produit 16047).
// - sm11 (Harmonie des Esprits) : "Coffret Mimiqui-GX" — 2 boosters
//   Harmonie des Esprits + 1 Tonnerre Perdu + 1 Gardiens Ascendants ; promo
//   Mimiqui-GX de Tonnerre Perdu réutilisée, exclusivité Carrefour Noël 2019
//   (produit 15458).
// - sm115 (Destinées Occultes) : "Destinées Occultes - Pouvoirs Premium" —
//   7 boosters 100% Destinées Occultes (mini-set spécial, jamais vendu en
//   booster box classique), 3 promos brillantes (Lunala Gold-GX, Solgaleo
//   Gold-GX, Rayquaza-GX) + 1 carte grand format Rayquaza-GX (produit 14052).
// - sm7 (Tempête Céleste) : "Coffret Lunala-GX" — 2 boosters Tempête Céleste
//   + 1 booster Invasion Carmin (sm4) + 1 booster XY Évolutions, 1 promo
//   brillante Lunala-GX + 1 carte grand format Lunala-GX (même illustration,
//   Promo SM 103), sorti 05/10/2018 (produit UltraJeux 12750, confirmé
//   Poképédia — variante combinée avec Solgaleo-GX également disponible,
//   produit 12751, contenu identique, la version Lunala seule retenue).
// - sm9 (Duo de Choc) : "Coffret Melmetal-GX" — 2 boosters Duo de Choc + 1
//   booster Lumière Interdite (sm6) + 1 booster Soleil et Lune (sm1), 1 promo
//   brillante Meltan + 1 promo brillante Melmetal-GX + 1 carte grand format
//   Melmetal-GX, exclusivité Toys "R" Us sortie 15/02/2019 (confirmé
//   Poképédia). Jamais distribué par UltraJeux (exclusivité fermée depuis) —
//   image via pokemoncarte.com (produit 3628), vérifiée visuellement comme
//   packaging français authentique ("CARTES À JOUER ET À COLLECTIONNER").
// - sm12 (Éclipse Cosmique) : "Collection Spéciale Pikachu-GX et Évoli-GX" —
//   c'est le "Coffret Pikachu-GX" signalé en tête de mission (UltraJeux
//   15456) : 2 boosters Éclipse Cosmique + 1 booster Harmonie des Esprits
//   (sm11, Unified Minds) + 1 booster XY Evolutions, 2 promos brillantes
//   Pikachu (normale + GX) + 2 promos brillantes Evoli (normale + GX) + 1
//   carte grand format Pikachu-GX + 1 carte à code. Produit officiel
//   "Pikachu-GX & Eevee-GX Special Collection" rattaché à Cosmic Eclipse
//   (SM12) chez TCGplayer/Bulbapedia (confirmé, pas un produit générique type
//   "Amis de Kanto") — packaging français vérifié visuellement.
//
// Passe de reprise (2026-09) : sm7, sm9 et sm12, donnés pour introuvables
// lors de la première passe, ont en fait bien un Coffret 4 Boosters (contenu
// et packaging FR vérifiés — cf. détail par set retenu ci-dessus). Recherche
// menée par recoupement du calendrier des sorties FR 2018/2019 (pokegraph,
// game-communauty, pokecardex) avec les fiches Poképédia de chaque coffret
// candidat (composition exacte des boosters), au-delà de la seule recherche
// par nom de Pokémon-GX vedette du set qui avait échoué à les trouver la
// première fois. Seul sm6 reste réellement introuvable après cette reprise.
//
// Écartés faute de coffret dominant/mono-set trouvé malgré recherche
// sérieuse (UltraJeux par nom de Pokémon-GX vedette + recoupement Poképédia,
// y compris pour les coffrets "Pokémon Légendaire"/tag-team mixtes dont
// aucune extension n'atteint 2 boosters sur 4) :
// - sm6 (Lumière Interdite) : GX vedettes du set (Amphinobi, Ultra-Necrozma,
//   Naganadel/Mandrillon, Dialga, Palkia, Xerneas, Yveltal, Zygarde, Lucario)
//   sans coffret 4 boosters dédié trouvé. Recherché systématiquement lors de
//   la reprise 2026-09 : "Coffret Zygarde-GX chromatique" (1 Gardiens
//   Ascendants + 1 Ultra-Prisme + 1 Lumière Interdite + 1 XY, aucun set
//   dominant, vérifié Poképédia) ; "Collection Légendes de Johto GX"
//   (Entei/Raikou, 5 boosters dont 2 Ultra-Prisme dominant → rattachable à
//   sm5 mais pas mieux que l'entrée déjà retenue, aucun booster Lumière
//   Interdite) ; "Collection avec Figurine Necrozma Ailes de l'Aurore" et
//   "Coffret Necrozma Crinière du Couchant" (dominante Tempête Céleste sm7,
//   aucun booster Lumière Interdite) ; ETB SL7.5 Mandrillon-GX (mauvaise
//   catégorie, 10 boosters 100% Majesté des Dragons) ; "Dossier Détective
//   Pikachu Amphinobi-GX" (boosters Détective Pikachu, hors sujet). Tous les
//   coffrets 2018 recensés dans le calendrier FR (pokegraph.com,
//   game-communauty.forumactif.com) entre mai et décembre 2018 passés en
//   revue : aucun n'a Lumière Interdite comme set dominant.
// - sm7 (Tempête Céleste) : RETENU lors de la reprise 2026-09, cf. détail
//   ci-dessus ("Coffret Lunala-GX"). Pistes écartées lors de la première
//   passe : le "Coffret Dracaufeu-GX Collection Premium" (Exclusif Noël,
//   produit 11966) a 6 boosters 100% Gardiens Ascendants/Ombres Ardentes
//   (aucun booster Tempête Céleste, vérifié visuellement) ; le "Coffret
//   Boréas-GX/Fulguris-GX" (produit 12695, sorti août 2018) contient 1
//   booster Tempête Céleste réparti à égalité avec Ombres Ardentes/
//   Ultra-Prisme/XY Evolutions (aucun set dominant).
// - sm9 (Duo de Choc) : RETENU lors de la reprise 2026-09, cf. détail
//   ci-dessus ("Coffret Melmetal-GX"). Pistes écartées : "Pokébox Escouade
//   Pikachu & Zekrom-GX" (4 boosters génériques "bloc Soleil & Lune", sans
//   carte grand format) ; "Tag Team GX Premium Collection Pikachu & Zekrom"
//   (10 boosters, contenu variable, jamais commercialisé en France) ;
//   "Coffret Pokémon Duo de Choc Pikachu et Zekrom GX PV240" (pokemoncarte.com
//   3362) — en réalité un tin métallique à l'emballage anglais ("Pokémon
//   Trading Card Game"), sans carte grand format visible, écarté après
//   vérification visuelle ; aucun coffret dédié trouvé pour Celebi &
//   Florizarre-GX ou Latias & Latios-GX (autres tag teams vedettes du set).
// - sm12 (Éclipse Cosmique) : RETENU lors de la reprise 2026-09, cf. détail
//   ci-dessus ("Collection Spéciale Pikachu-GX et Évoli-GX" — c'est la piste
//   "Coffret Pikachu-GX" signalée en tête de mission). Aucun autre coffret
//   dédié trouvé pour les autres GX vedettes du set (Solgaleo & Lunala-GX,
//   Escouade Dialga/Palkia/Arceus-GX, Tortank & Tiplouf-GX) au-delà du
//   Coffret Dresseur d'Élite (ETB, catégorie différente).
// Extension à l'ère XY (xy0 à xy12) : sur ce bloc (2013-2016), la mécanique
// est Pokémon-EX (pas encore GX/V) et le format "coffret" porte le nom du
// Pokémon-EX vedette ("Coffret [Pokémon]-EX") plutôt que le nom du set —
// UltraJeux ne l'indexe donc pas par nom de set (recherche "coffret " + nom
// de set quasi toujours infructueuse), il a fallu chercher par nom de
// Pokémon-EX. Recherche croisée : Bulbapedia "XY TCG Series merchandise"
// (liste exhaustive des box/collection anglophones avec leur contenu exact —
// nombre de boosters, set d'origine de la carte grand format) + UltraJeux
// (recherche ciblée par nom de Pokémon-EX) + Poképédia (fiches "Coffret
// [Pokémon]-EX", qui précisent souvent la version FRANÇAISE exacte — nombre
// et provenance des boosters, exclusivité enseigne, date de sortie FR —
// différente de la version internationale documentée par Bulbapedia) +
// pokemoncarte.com pour les produits jamais distribués par UltraJeux. Photo
// vérifiée curl 200 + lecture visuelle pour chacun (mention "CARTES À JOUER
// ET À COLLECTIONNER" confirmant le packaging français).
//
// Comme observé dès l'ère Soleil et Lune, une grande partie de ces coffrets
// XY ont un contenu de boosters MIXTE (souvent aucun booster du set indexé
// lui-même) alors que la carte grand format/promo est, elle, bien exclusive
// au set indexé — la carte fait foi, pas la composition des boosters
// (exception "boosters non rattachés à un set précis" déjà actée pour ce
// projet, appliquée ici systématiquement) :
// - xy1 (XY) : "Collection Xerneas"/"Collection Yveltal" — carte promo +
//   carte grand format Xerneas-EX (ou Yveltal-EX), exclusifs au set XY de
//   base, + 3 boosters — description UltraJeux indique "Étincelles" par
//   erreur de copier-coller (même défaut déjà rencontré sur swsh6) mais la
//   photo produit confirme sans ambiguïté "3 boosters du JCC Pokémon"
//   génériques (confirmé aussi par Bulbapedia : 3 boosters XY de base pour
//   la version internationale). Xerneas/Yveltal = duo emblématique du set XY
//   (couverture des deux versions de boosters). Une seule retenue (Xerneas,
//   produit UltraJeux 9291).
// - xy2 (Étincelles) : "Coffret Dracaufeu-EX" — carte grand format
//   Dracaufeu-EX imprimée dans Étincelles (Flashfire 11, réédition "Fire
//   Blast" de fin 2016), + 2 boosters Évolutions (xy12) + 1 Offensive Vapeur
//   (xy11) + 1 booster XY plus ancien aléatoire (produit UltraJeux 11439).
// - xy3 (Poings Furieux) : "Coffret Dracolosse-EX" — carte grand format
//   Dracolosse-EX imprimée dans Poings Furieux (108/111) + boosters Offensive
//   Vapeur/Impact des Destins mélangés (produit UltraJeux 14567).
// - xy4 (Vigueur Spectrale) : "Coffret Ectoplasma-EX" — carte grand format
//   Ectoplasma-EX imprimée dans Vigueur Spectrale (034/119) + boosters
//   Offensive Vapeur/Impact des Destins mélangés (produit UltraJeux 14568).
//   Deuxième variante : "Coffret Méga-Ectoplasma-EX Chromatique" (produit
//   12201, exclusivité Cultura Noël 2017) — sortie FR réelle 28/09/2017,
//   PAS 2014 (contrairement à la ligne Ectoplasma-EX ci-dessus, qui date
//   bien de la sortie du set) : si ce script est relancé, la boucle
//   générique et la reconstruction manuelle des groupes multi-lignes
//   réinitialiseront `annee`/`date_sortie` à la date de xy4 (2014) pour LES
//   DEUX lignes — repasser `annee = 2017, date_sortie = '2017-09-28'` sur
//   'Coffret — Vigueur Spectrale — Méga-Ectoplasma-EX Chromatique' après
//   coup si ça se reproduit.
// - xy5 (Primo-Choc) : "Collection Hoenn — Primo-Groudon-EX" — carte grand
//   format Primo-Groudon-EX imprimée dans Primo-Choc (055 ou 086/160,
//   mécanique Primo-Résurgence exclusive à ce set) + 3 boosters XY/Étincelles/
//   Poings Furieux + 3 cartes starters Hoenn + pin's (jamais distribué par
//   UltraJeux, image via pokemoncarte.com, packaging FR vérifié
//   visuellement ; variante Primo-Kyogre-EX également documentée, une seule
//   retenue).
// - xy6 (Ciel Rugissant) : "Coffret Rayquaza" — carte promo + carte grand
//   format Rayquaza (Promo XY 64), exclusif Amazon.fr Noël 2015, + 5 boosters
//   Étincelles/Poings Furieux/Origines Antiques (aucun booster Ciel
//   Rugissant lui-même, et la carte n'est pas non plus imprimée dans ce set —
//   mais Rayquaza (Méga-Rayquaza-EX) est la légende de couverture
//   incontestée de Ciel Rugissant/Roaring Skies, cf. Bulbapedia ; c'est le
//   seul "Coffret Rayquaza" français trouvé de cette ère, retenu à ce titre
//   malgré ce double écart, comme le Coffret Xerneas pour xy1). Photo via
//   Poképédia (produit jamais distribué par UltraJeux), packaging FR
//   vérifié visuellement. À ne pas confondre avec le "Coffret Rayquaza-EX"
//   (Auchan Noël 2015, boosters dominante Origines Antiques) écarté ici car
//   ni la carte ni les boosters ne sont rattachables proprement à Ciel
//   Rugissant OU à Origines Antiques à la fois.
// - xy7 (Origines Antiques) : "Coffret Méga-Tyranocif-EX" — carte grand
//   format M-Tyranocif-EX imprimée dans Origines Antiques (43/98) + 5
//   boosters 100% Soleil et Lune - Ombres Ardentes (sm3, aucun booster
//   Origines Antiques), exclusivité Auchan Noël 2017, sortie FR 29/09/2017
//   (produit UltraJeux 12200 — variante carte Tyranocif-EX simple également
//   disponible, la version M-Tyranocif-EX retenue).
// - xy9 (Rupture Turbo) : "Coffret Méga-Léviator Chromatique" — carte promo +
//   carte grand format M-Léviator-EX Chromatique, imprimées dans Rupture
//   Turbo (114-115/123) + 5 boosters, exclusivité La Grande Récré/Starjouet
//   Noël 2016 (produit UltraJeux 11825 ; variante "Coffret Cizayox-EX",
//   carte également imprimée dans Rupture Turbo 76/122, également
//   documentée — une seule retenue).
// - xy10 (Impact des Destins) : "Coffret Zygarde" — carte promo Zygarde (XY
//   152, générique) + carte grand format Zygarde-EX imprimée dans Impact des
//   Destins (54/124) + 5 boosters (3 Offensive Vapeur + 1 Impact des Destins
//   + 1 Rupture Turbo), exclusivité Cultura Noël 2016, sortie FR 29/09/2016
//   (produit UltraJeux 11826).
// - xy11 (Offensive Vapeur) : "Coffret Volcanion et Magearna" — 2 cartes
//   promo (Volcanion + Magearna) + carte grand format Volcanion-EX imprimée
//   dans Offensive Vapeur (026/114) + 5 boosters 100% Soleil et Lune - Ombres
//   Ardentes (sm3), exclusivité Amazon Noël 2017, sortie FR 29/09/2017
//   (jamais distribué par UltraJeux, image via pokemoncarte.com, packaging
//   FR vérifié visuellement).
// - xy12 (Évolutions) : "Coffret Mewtwo-EX" — carte promo + carte grand
//   format Mewtwo-EX (Promo XY 183, alternate art) + 2 boosters Évolutions +
//   1 Offensive Vapeur + 1 booster XY plus ancien aléatoire, exclusivité
//   UltraJeux Noël 2016 (produit UltraJeux 11351).
//
// g1 (Générations) : mini-extension spéciale "20 ans de Pokémon" (83 cartes,
// sortie JP 22/02/2016 selon TCGdex) jamais vendue en display/booster classique
// en boutique FR — uniquement via des coffrets thématiques centrés chacun sur
// un Pokémon-EX vedette. LE format retenu ici est la gamme "Collection Rouge &
// Bleu" (4 déclinaisons), qui correspond exactement à la définition Coffret 4
// Boosters de ce fichier : 1 carte promo Full Art brillante + 1 carte grand
// format (jumbo) brillante du même Pokémon-EX + 4 boosters 100% Générations
// (mono-set, aucun mélange avec d'autres extensions, contrairement à la
// plupart des autres coffrets XY listés ci-dessus) + 1 carte à code JCC
// Online. Boîte française confirmée par la mention "CARTES À JOUER ET À
// COLLECTIONNER" sur chaque packaging (vérifié curl 200 + lecture visuelle
// pour les 4). Exception explicite à la règle "un set = une fiche" (demandée
// par l'utilisateur, comme Célébrations/Évolution Céleste/Épée et
// Bouclier/Alliance Infaillible/Origines Antiques/Vigueur Spectrale/Harmonie
// des Esprits ci-dessus) : les 4 variantes retenues, une par Pokémon vedette :
// - "Coffret — Générations — Dracaufeu-EX" (Charizard-EX, imprimée dans g1
//   n°11) — sortie FR 18/06/2016 (produit UltraJeux 10972).
// - "Coffret — Générations — Tortank-EX" (Blastoise-EX, imprimée dans g1
//   n°17) — sortie FR 18/06/2016 (produit UltraJeux 10971).
// - "Coffret — Générations — Florizarre-EX" (Venusaur-EX, imprimée dans g1
//   n°1) — sortie FR 17/09/2016 (produit UltraJeux 11195).
// - "Coffret — Générations — Pikachu-EX" — sortie FR 14/09/2016 (produit
//   UltraJeux 11196). Pikachu-EX n'apparaît pas dans la liste des 83 cartes
//   g1 de TCGdex (set g1 contient seulement "Pikachu" n°26/RC29, pas de
//   variante EX) : la carte promo/jumbo de ce coffret est donc une carte
//   Promo XY hors numérotation g1, même exception déjà acceptée pour
//   d'autres coffrets de cette ère (Coffret XY/Xerneas, Coffret Ciel
//   Rugissant/Rayquaza, cf. ci-dessus) — rattachée à g1 par le nom officiel
//   du coffret et les 4 boosters 100% Générations qu'il contient.
// Recherché mais écarté : les "DuoPacks" g1 officiels (Mew/Celebi/Jirachi/
// Manaphy/Darkrai/Shaymin/Arceus, sortis mars-nov. 2016, 2 boosters +
// 1 promo chacun) n'ont PAS de carte grand format — ne correspondent pas à
// la définition retenue pour la catégorie Coffret, écartés comme les
// "Pokébox"/"Duo Pack" déjà exclus ailleurs dans ce fichier. Aucune 5ᵉ
// variante trouvée malgré recherche (des pistes "Snorlax"/"Ninetales-EX"/
// "Jolteon-EX" mentionnées dans une recherche précédente n'ont abouti à
// aucun produit réel identifiable sur UltraJeux/Poképédia/pokesumo.com —
// seules les 4 déclinaisons Rouge & Bleu ci-dessus sont vérifiées comme de
// vrais coffrets photographiés). Sources : pokepedia.fr ("Collection Rouge &
// Bleu Dracaufeu-EX"), ultrajeux.com (fiches produit 10972/10971/11195/
// 11196), pokecardex.com (calendrier FR 2016).
//
// Écartés faute de vrai Coffret 4 boosters + carte grand format trouvé
// malgré recherche sérieuse (Bulbapedia "XY TCG Series merchandise" +
// UltraJeux + Poképédia + pokemoncarte.com) :
// - xy0 (Bienvenue à Kalos) : seule la "Kalos Starter Collection" (déc.
//   2013) s'en approche, mais elle ne contient que 2 boosters Noir & Blanc
//   (aucun booster ni carte XY) + un pin's, sans carte grand format —
//   format "coffret 4 boosters + carte géante" pas encore lancé à cette date
//   (le tout premier, Xerneas/Yveltal Jumbo Collection, sort avec xy1 en
//   février 2014). Aucun autre coffret Mewtwo/Kalos de cette période trouvé.
// - xy8 (Impulsion Turbo) : le seul coffret anglophone identifié
//   (Aurorus-EX Box, boosters à dominante Impulsion Turbo) n'a jamais de
//   version française trouvée (UltraJeux, pokemoncarte.com : aucun résultat
//   "VF") ; la "Mega Mewtwo Box" (carte grand format M-Mewtwo-EX imprimée
//   dans Impulsion Turbo, distribuée en Europe en remplacement de la Mega
//   Mewtwo Collection nord-américaine) a été explicitement écartée après
//   vérification sur la fiche Poképédia de la carte : "Cette carte existe
//   également au format Jumbo (uniquement en anglais) dans la Mega Mewtwo
//   Box" — packaging anglais confirmé, ne passe pas le filtre "vraiment
//   française" de ce projet.
const COFFRET_SETS = [
  'sv04', 'sv05', 'sv06', 'sv07', 'sv08', 'sv09', 'sv10',
  'sv03.5', 'sv04.5', 'sv10.5b', 'sv10.5w',
  'me01', 'me02.5',
  'swsh1', 'swsh2', 'swsh3.5', 'swsh4.5', 'swsh5', 'swsh6', 'swsh7', 'swsh8',
  'swsh9', 'swsh10', 'swsh10.5', 'swsh11', 'swsh12.5',
  'sm1', 'sm2', 'sm3', 'sm3.5', 'sm4', 'sm5', 'sm7', 'sm8', 'sm9', 'sm10',
  'sm11', 'sm12', 'sm115',
  'xy1', 'xy2', 'xy3', 'xy4', 'xy5', 'xy7', 'xy9', 'xy10', 'xy11', 'xy12',
  'g1',
  // xy6 (Ciel Rugissant) retiré : la seule photo trouvée (pokepedia.fr,
  // "Coffret Rayquaza") ne se chargeait pas de façon fiable — supprimé sur
  // demande de l'utilisateur plutôt que de garder une fiche sans image.
  // Célébrations, Évolution Céleste (swsh7), Épée et Bouclier (swsh1),
  // Alliance Infaillible (sm10) ET Origines Antiques (xy7) : exception à la
  // règle "un set = une fiche" — l'utilisateur a demandé plusieurs variantes
  // pour chacun ('Coffret — Célébrations — Dracaufeu-V' / '— Nymphali
  // Obscur-V' ; 'Coffret — Évolution Céleste — Dracolosse-V' / '— Drattak-V'
  // ; 'Coffret — Épée et Bouclier — Salarsen-V' / '— Miaouss-VMAX' / '—
  // Zacian-V' / '— Zamazenta-V' ; 'Coffret — Alliance Infaillible —
  // Tortank-GX' / '— Reshiram et Dracaufeu-GX' ; 'Coffret — Origines
  // Antiques — Méga-Tyranocif-EX' / '— Kyogre' / '— Groudon' ; 'Coffret —
  // Vigueur Spectrale — Ectoplasma-EX' / '— Méga-Ectoplasma-EX
  // Chromatique' ; 'Coffret — Harmonie des Esprits — Mimiqui-GX' / '—
  // Méga-Ténéfix et Tyranocif-GX' ; 'Coffret — Générations — Dracaufeu-EX' /
  // '— Tortank-EX' / '— Florizarre-EX' / '— Pikachu-EX', gamme "Collection
  // Rouge & Bleu", 4 variantes 100% mono-set g1 — cf. détail dans le bloc de
  // commentaires g1 plus bas) ; 'Coffret — Zénith Suprême — Regieleki-V' /
  // '— Regidrago-V' / '— Zacian-V Chromatique' / '— Zamazenta-V Chromatique'
  // (ces deux derniers = Collection Premium avec figurine, 11 boosters, à
  // ne pas confondre avec les deux premiers = Collection classique 4
  // boosters), ajoutées à la main. Ne pas
  // relancer ce script tel quel sans réappliquer ces exceptions : la boucle
  // générique ci-dessous ne produit qu'UNE ligne par tcg_set_id et
  // écraserait chaque groupe au profit d'une seule fiche générique.
  'cel25',
  'sm7.5', // Majesté des Dragons — Coffret Drattak-GX (photo anglaise, acceptée à défaut de version FR)
]

async function fetchSetDetail(id) {
  try {
    const r = await fetch(`${BASE}/sets/${id}`)
    if (!r.ok) return null
    return r.json()
  } catch { return null }
}

async function main() {
  console.log('Récupération des détails des sets Coffret...')
  const details = {}
  for (const id of COFFRET_SETS) {
    details[id] = await fetchSetDetail(id)
    process.stdout.write(`\r${Object.keys(details).length}/${COFFRET_SETS.length}`)
  }
  console.log('')

  const { rowCount } = await pool.query(`DELETE FROM referentiel WHERE categorie = 'Coffret'`)
  console.log(`${rowCount} anciennes entrées supprimées`)

  let cnt = 0, skipped = 0
  for (const id of COFFRET_SETS) {
    const d = details[id]
    if (!d) { skipped++; continue }
    const year = d.releaseDate ? parseInt(d.releaseDate.split('-')[0]) : null
    const dateSortie = d.releaseDate || null
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Coffret', 'tcgdex-seed', 'tcgdex.dev', $2, $3, NULL, $4)
       ON CONFLICT (nom) DO UPDATE SET annee = $2, date_sortie = $3, tcg_set_id = $4, origine = 'tcgdex.dev'`,
      [`Coffret — ${d.name}`, year, dateSortie, id]
    )
    cnt++
  }

  console.log(`\nInsérés — Coffret : ${cnt} | ignorés : ${skipped}`)

  const check = await pool.query(
    `SELECT nom, annee, date_sortie FROM referentiel WHERE categorie = 'Coffret' ORDER BY date_sortie`
  )
  console.log('\nBilan :')
  check.rows.forEach(r => console.log(`  ${r.nom} (${r.annee}, ${r.date_sortie})`))

  await pool.end()
  console.log('Terminé !')
}

main().catch(err => { console.error(err); process.exit(1) })
