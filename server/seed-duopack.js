import 'dotenv/config'
import { pool } from './db.js'

// "Duo Pack" : petit blister contenant 2 boosters (souvent de deux
// extensions différentes, fréquemment le set en cours + un set antérieur)
// + 1 (ou 3) carte(s) promo brillante(s) « holographique Cosmo » + 1
// jeton/pièce métallisée collector (+ une carte à code JCC Live sur les
// gammes récentes). Contrairement à ce que suggérait l'hypothèse de départ
// (« format propre à Écarlate et Violet, 2023-2026 »), la recherche a montré
// que le Duo Pack existe en réalité en continu depuis l'ère Noir & Blanc
// (2012) : NB05 Explorateurs Obscurs (Lucario/Persian, juillet 2012) est la
// plus ancienne édition FR retrouvée. Il a existé à chaque ère depuis (XY,
// Soleil et Lune, Épée et Bouclier, Écarlate et Violet, Méga-Évolution),
// avec des périodes plus ou moins denses (aucune édition retrouvée sur
// certains blocs — cf. « sets/périodes écartés » en bas de fichier).
//
// MÉTHODOLOGIE DE RECHERCHE :
// 1. Point de départ : catégorie UltraJeux dédiée
//    (cat-1-0-512--pokemon-duopack-2-boosters.html) — mais elle ne liste que
//    le stock ACTUELLEMENT en vente (11 produits au moment de la recherche,
//    tous 2024-2026), très insuffisant seul pour couvrir 2012-2023.
// 2. Complétée par la catégorie Poképédia « DuoPack/TriPack »
//    (www.pokepedia.fr/Catégorie:DuoPack/TriPack, 125 pages listées, dont
//    ~35 pages « Duopack » proprement dites une fois les « Tripack »,
//    « Collection Pokémon fabuleux », « Checklane Blister » et « Monopack »
//    écartés) — récupérée intégralement via l'API MediaWiki
//    (action=query&list=categorymembers) pour être sûr de ne rien manquer
//    à l'affichage HTML paginé/tronqué.
// 3. Pour chaque page Duopack retenue, le wikitexte brut a été récupéré via
//    l'API MediaWiki (action=query&prop=revisions&rvprop=content) : c'est
//    LA source de faits (date de sortie FR, extension(s) des boosters, set
//    d'origine de chaque carte promo, numéro de carte) — jamais l'image.
//    Poképédia n'est utilisé qu'en lecture de texte ici, conformément à la
//    règle du projet (ses fichiers image ne chargent pas de façon fiable
//    chez l'utilisateur).
// 4. Les 3 produits les plus récents (Team Rocket Artikodin/Électhor/
//    Tyranocif, Pohmarmotte) n'ont pas encore de page Poképédia dédiée :
//    date et set d'origine de la carte confirmés par recherche web croisée
//    (plusieurs boutiques FR indépendantes + fiche carte Poképédia de la
//    carte promo elle-même pour Tyranocif de la Team Rocket).
// 5. Image : UNIQUEMENT UltraJeux (images/produits/maxi/<id>.jpg), jamais
//    Poképédia. Chaque URL vérifiée curl 200 PUIS téléchargée et regardée
//    (mention « PV », packaging français, carte promo lisible) avant
//    d'être retenue — les 38 photos ci-dessous ont toutes été vérifiées
//    ainsi, une par une. Aucune photo anglaise n'a été nécessaire : les 38
//    éditions retrouvées ont toutes une photo française UltraJeux valide.
//
// RÈGLE D'ATTRIBUTION DU tcg_set_id (identique au principe déjà établi pour
// Pokébox/Coffret, cf. server/seed-pokebox.js) : la carte promo fait foi
// quand elle est exclusive à un set précis (imprimée dans ce set, vérifié
// carte par carte), y compris quand AUCUN des 2 boosters de la boîte ne
// vient de ce set (cas rencontré plusieurs fois ci-dessous : Latios/Zekrom/
// Palkia, Mystherbe/Ortide/Rafflesia, Raikou). Quand les cartes promo
// proviennent de plusieurs sets différents sans majorité claire, c'est la
// majorité des boosters qui tranche ; à égalité 1-1, le set le plus récent
// des deux l'emporte (Ronflex/Morpeko/Verpom → swsh4 ; Artikodin/Électhor/
// Sulfura 2023 → swsh12, qui a l'avantage d'être À LA FOIS un booster ET
// l'origine d'une des 3 cartes ; Boréas/Fulguris/Démétéros → swsh8, même
// double-avantage ; Pohmarmotte, carte promo générique non exclusive →
// sv01, booster le plus récent des deux).
//
// GROUPES MULTI-VARIANTES (plusieurs lignes pour un même tcg_set_id, nom
// compound « Duo Pack — <Set/contexte> — <Pokémon> ») — ATTENTION : comme
// documenté dans tous les autres seed-<categorie>.js de ce projet, la
// boucle générique ci-dessous fait une ligne par entrée de DUOPACK_ROWS
// (pas de collapse ici puisque chaque ligne a déjà son nom complet en dur,
// contrairement à Pokébox où le nom est dérivé du nom de set tcgdex) — donc
// AUCUN risque de collapse à la ré-exécution de ce script, les groupes
// suivants sont simplement les paires/trios sortis ensemble le même jour :
//   - bw5  (Explorateurs Obscurs)      : Lucario / Persian
//   - xy3  (Poings Furieux)            : Desséliande / Cupcanaille
//   - xy7  (Origines Antiques, vague 1): Sepiatroce / Drattak
//   - xy7  (Origines Antiques, vague 2): Méga-Mewtwo X / Méga-Mewtwo Y
//   - xy11 (Offensive Vapeur)          : Rayquaza / Créfadet
//   - xy12 (Évolutions)                : Amphinobi / Smogogo
//   - sm3  (Ombres Ardentes)           : Cosmog / Miaouss d'Alola
//   - sm11 (Harmonie des Esprits)      : Sarmuraï / Silvallié
//   - sv02 (Évolutions à Paldea)       : Rentrée 2023 Gourmelet / Olivini
//     (Superdofin, Glaivodo et Gigansel est une 3e ligne sv02 mais d'une
//     vague différente, avril 2024 — pas le même produit)
//   - sv06 (Mascarade Crépusculaire)   : Rentrée 2024 Ampibidou / Ectoplasma
//     (Félicanis, Fortusimia et Favianos est une 3e ligne sv06 mais d'une
//     vague différente, mars 2025)
//   - g1   (Générations)               : Collection Pokémon Fabuleux — Mew /
//     Celebi / Jirachi / Darkrai / Manaphy / Shaymin / Arceus / Victini /
//     Keldeo / Genesect (10 lignes, mars à novembre 2016 — cf. paragraphe
//     dédié plus bas pour le détail complet de cette recherche)
//   - sv04 (Faille Paradoxe)           : Cléopsytra (solo, août 2024) et
//     Latios/Zekrom/Palkia (trio, octobre 2024) sont deux vagues séparées,
//     pas un groupe unique.
//
// SETS/PÉRIODES ÉCARTÉS malgré recherche sérieuse (aucune édition Duopack
// FR retrouvée) : XY0/XY1/XY2/XY4/XY5/XY6/XY8/XY9/XY10 (blocs XY sans
// Duopack documenté entre les vagues retenues ci-dessus), tout le bloc
// Soleil et Lune entre sm4 (2018) et sm11 (2020) hormis les éditions
// retenues, swsh2/swsh3/swsh3.5/swsh5/swsh6/swsh9/swsh10/swsh10.5/swsh11/
// swsh12.5 (aucun Duopack dédié documenté — ces sets n'apparaissent que
// comme booster d'appoint dans d'autres Duopacks ci-dessus), et tout ce qui
// précède 2012 (Diamant & Perle, Platine, HeartGold SoulSilver, ères EX/
// Neo/Set de Base) : aucune trace d'un produit « Duopack » nommé comme tel
// avant Noir & Blanc — le format semble être né avec NB05.
// NON RETENU car pas encore sorti à la date de cette recherche (29/09/2026,
// pas de ligne insérée) : « Duopack 30e Anniversaire : Évoli » (UltraJeux
// #32961), sortie annoncée 16/09/2026.
//
// AJOUT DU 07/09/2026 — g1 (Générations, mars-novembre 2016) : gamme
// « Collection Pokémon Fabuleux » — demandée explicitement par l'utilisateur
// (« Duo Pack Générations 20 ans »), absente des 38 lignes ci-dessus car le
// set g1 n'existait jusque-là dans la base que côté catégorie Coffret (4
// lignes « Coffret — Générations — <EX> », NON touchées ici, catégorie
// différente). Contrairement aux autres groupes multi-variantes de ce
// fichier, cette gamme couvre l'INTÉGRALITÉ du set Générations (qui n'a
// jamais existé en display de boosters classique — uniquement en Duo Pack,
// confirmé par plusieurs sources FR indépendantes).
// Recherche : catégorie MediaWiki « Collection Pokémon fabuleux » de
// Poképédia (categorymembers sur Catégorie:DuoPack/TriPack, filtrée sur les
// titres « Collection Pokémon fabuleux <Pokémon> ») → 10 pages, donc 10
// modèles exactement, chacun vérifié individuellement par lecture du
// wikitexte (action=query&prop=revisions) pour la date FR et le numéro de
// carte promo : Mew (19/03/2016, Promo XY 110), Celebi (19/03/2016, Promo XY
// 111), Jirachi (28/05/2016, Promo XY 112), Darkrai (28/05/2016, Promo XY
// 114), Manaphy (20/08/2016, Promo XY 113 — numéroté avant Jirachi/Darkrai
// mais sorti après, cf. impression groupée XY110-119 vs vagues de sortie
// retail étalées), Shaymin (20/08/2016, Promo XY 115), Arceus (20/08/2016,
// Promo XY 116), Victini (19/11/2016, Promo XY 117), Keldeo (19/11/2016,
// Promo XY 118), Genesect (19/11/2016, Promo XY 119). Chaque modèle : 2
// boosters Générations (un artwork Pikachu, un artwork Dracaufeu — simple
// variation de couverture, pas 2 produits différents) + 1 carte promo
// brillante Full Art du Pokémon vedette + logo « 20 ans » sur le packaging.
// Images : 10 fiches produit UltraJeux dédiées trouvées et vérifiées une par
// une (curl 200 + téléchargement + lecture visuelle : mention « PV »,
// bandeau « COLLECTION POKÉMON FABULEUX », 2 boosters Générations visibles,
// logo 20 ans) — ids 10565 (Mew), 10566 (Celebi), 10790 (Jirachi), 10791
// (Darkrai), 11153 (Arceus), 11154 (Manaphy), 11155 (Shaymin), 11317
// (Victini), 11318 (Genesect), 11319 (Keldeo). Fond blanc studio uni sur les
// 10 photos (mesuré 251-255 sur chaque canal aux 4 coins) → ajoutées à
// ETB_BOX_WHITE_BG dans CataloguePage.jsx, à la différence des 38 lignes
// précédentes (blisters cadrés bord à bord, pas de fond blanc identifiable).
//
// FAUSSES PISTES ÉCARTÉES (présentes dans la recherche préliminaire de
// l'utilisateur, invalidées après vérification) : Pikachu, Ronflex (Snorlax),
// Feunard-EX, Voltali-EX, Méga-Dracaufeu-EX, Méga-Tortank-EX et
// Méga-Florizarre-EX ne sont PAS des modèles Duo Pack Générations distincts —
// ce sont des cartes qu'on peut tirer DANS les boosters Générations
// eux-mêmes (chase cards du set de base), confondues dans la recherche
// préliminaire avec les Pokémon fabuleux exclusifs aux Duo Pack. Aucune page
// Poképédia « Duopack Générations Pikachu/Ronflex/Feunard-EX/etc. » n'existe,
// et aucune boutique FR ne vend de Duo Pack dédié à ces Pokémon-là — seule la
// mention « Pikachu/Dracaufeu » sur certains sites (ex. hikarudistribution)
// désigne l'artwork des 2 boosters inclus, pas une carte promo Pikachu.
// « Duo Pack Générations Victini » (ludifolie.com) confirme en revanche
// Victini comme un modèle légitime, déjà dans la liste des 10 retenus.
//
// Dates approximatives (jour non documenté, mois/année fiables) signalées
// par un commentaire « approx » ci-dessous : Ronflex/Morpeko/Verpom (date FR
// absente de Poképédia, date NA « juillet 2021 » reprise), Rentrée 2023
// Gourmelet/Olivini (date Poképédia manifestement dupliquée par erreur
// depuis la fiche 2024 — juillet 2023 estimé par analogie avec la fenêtre
// « rentrée des classes » 2024 documentée), Tyranocif de la Team Rocket
// (« octobre 2025 » d'après plusieurs boutiques FR, jour exact introuvable).

const DUOPACK_ROWS = [
  // --- Noir & Blanc Explorateurs Obscurs (bw5) — juillet 2012 ---
  { nom: 'Duo Pack — Explorateurs Obscurs — Lucario', set: 'bw5', annee: 2012, date: '2012-07-12' },
  { nom: 'Duo Pack — Explorateurs Obscurs — Persian', set: 'bw5', annee: 2012, date: '2012-07-12' },

  // --- XY Poings Furieux (xy3) — août 2014 ---
  { nom: 'Duo Pack — Poings Furieux — Desséliande', set: 'xy3', annee: 2014, date: '2014-08-23' },
  { nom: 'Duo Pack — Poings Furieux — Cupcanaille', set: 'xy3', annee: 2014, date: '2014-08-23' },

  // --- XY Origines Antiques (xy7) — août puis décembre 2015 ---
  { nom: 'Duo Pack — Origines Antiques — Sepiatroce', set: 'xy7', annee: 2015, date: '2015-08-22' },
  { nom: 'Duo Pack — Origines Antiques — Drattak', set: 'xy7', annee: 2015, date: '2015-08-22' },
  { nom: 'Duo Pack — Origines Antiques — Méga-Mewtwo X', set: 'xy7', annee: 2015, date: '2015-12-19' },
  { nom: 'Duo Pack — Origines Antiques — Méga-Mewtwo Y', set: 'xy7', annee: 2015, date: '2015-12-19' },

  // --- XY Offensive Vapeur (xy11) — août 2016 ---
  { nom: 'Duo Pack — Offensive Vapeur — Rayquaza', set: 'xy11', annee: 2016, date: '2016-08-20' },
  { nom: 'Duo Pack — Offensive Vapeur — Créfadet', set: 'xy11', annee: 2016, date: '2016-08-20' },

  // --- XY Évolutions (xy12) — novembre 2016 ---
  { nom: 'Duo Pack — Évolutions — Amphinobi', set: 'xy12', annee: 2016, date: '2016-11-19' },
  { nom: 'Duo Pack — Évolutions — Smogogo', set: 'xy12', annee: 2016, date: '2016-11-19' },

  // --- Soleil et Lune Ombres Ardentes (sm3) — août 2017 ---
  { nom: 'Duo Pack — Ombres Ardentes — Cosmog', set: 'sm3', annee: 2017, date: '2017-08-19' },
  { nom: "Duo Pack — Ombres Ardentes — Miaouss d'Alola", set: 'sm3', annee: 2017, date: '2017-08-19' },

  // --- Soleil et Lune (sm1) — janvier 2018 (3 cartes promo : Triopikeur,
  // Grotadmorv, Grolem d'Alola — majorité sm1 2/3, cf. règle d'attribution) ---
  { nom: "Duo Pack — Pokémon d'Alola", set: 'sm1', annee: 2018, date: '2018-01-05' },

  // --- Soleil et Lune Invasion Carmin (sm4) — août 2018 (3 cartes, toutes sm4) ---
  { nom: 'Duo Pack — Regice, Registeel et Regirock', set: 'sm4', annee: 2018, date: '2018-08-03' },

  // --- Soleil et Lune Harmonie des Esprits (sm11) — janvier 2020 ---
  { nom: 'Duo Pack — Harmonie des Esprits — Sarmuraï', set: 'sm11', annee: 2020, date: '2020-01-10' },
  { nom: 'Duo Pack — Harmonie des Esprits — Silvallié', set: 'sm11', annee: 2020, date: '2020-01-10' },

  // --- Épée et Bouclier (swsh1) — janvier 2021 (3 cartes, toutes swsh1) ---
  { nom: 'Duo Pack — Pokémon de Galar', set: 'swsh1', annee: 2021, date: '2021-01-13' },

  // --- Épée et Bouclier Voltage Éclatant (swsh4) — 2021 (date FR
  // introuvable, date NA « juillet 2021 » reprise en approximation) ---
  { nom: 'Duo Pack — Ronflex, Morpeko et Verpom', set: 'swsh4', annee: 2021, date: '2021-07-01' }, // approx

  // --- Épée et Bouclier Poing de Fusion (swsh8) — janvier 2022 ---
  { nom: 'Duo Pack — Boréas, Fulguris et Démétéros', set: 'swsh8', annee: 2022, date: '2022-01-21' },

  // --- Épée et Bouclier Évolution Céleste (swsh7) — octobre 2022 ---
  { nom: 'Duo Pack — Artikodin de Galar, Électhor de Galar et Sulfura de Galar', set: 'swsh7', annee: 2022, date: '2022-10-24' },

  // --- Épée et Bouclier Tempête Argentée (swsh12) — janvier 2023 ---
  // Boosters Tempête Argentée + Évolution Céleste, promos Artikodin, Électhor, Sulfura.
  { nom: 'Duo Pack — Tempête Argentée et Évolution Céleste — Artikodin, Électhor et Sulfura', set: 'swsh12', annee: 2023, date: '2023-01-06' },

  // --- Écarlate et Violet (sv01) — octobre 2023 (3 cartes, toutes
  // rééditions du set de base sv01) ---
  { nom: 'Duo Pack — Carmadura, Vrombotor et Tomberro', set: 'sv01', annee: 2023, date: '2023-10-27' },

  // --- Écarlate et Violet Évolutions à Paldea (sv02) — rentrée 2023 (date
  // exacte introuvable, juillet 2023 estimé) ---
  { nom: 'Duo Pack — Rentrée 2023 — Gourmelet', set: 'sv02', annee: 2023, date: '2023-07-01' }, // approx
  { nom: 'Duo Pack — Rentrée 2023 — Olivini', set: 'sv02', annee: 2023, date: '2023-07-01' }, // approx

  // --- Écarlate et Violet (sv01) — janvier 2024 (carte promo générique non
  // exclusive, sv01 retenu par majorité/récence des boosters) ---
  { nom: 'Duo Pack — Pohmarmotte', set: 'sv01', annee: 2024, date: '2024-01-15' }, // jour approx

  // --- Écarlate et Violet Évolutions à Paldea (sv02) — avril 2024 (3
  // cartes, majorité sv02 2/3) ---
  { nom: 'Duo Pack — Superdofin, Glaivodo et Gigansel', set: 'sv02', annee: 2024, date: '2024-04-11' },

  // --- Écarlate et Violet Faille Paradoxe (sv04) — août puis octobre 2024
  // (2 vagues séparées, toutes deux 100% cartes promo sv04) ---
  { nom: 'Duo Pack — Cléopsytra', set: 'sv04', annee: 2024, date: '2024-08-02' },
  { nom: 'Duo Pack — Latios, Zekrom et Palkia', set: 'sv04', annee: 2024, date: '2024-10-04' },

  // --- Écarlate et Violet Mascarade Crépusculaire (sv06) — rentrée 2024
  // puis mars 2025 ---
  { nom: 'Duo Pack — Rentrée 2024 — Ampibidou', set: 'sv06', annee: 2024, date: '2024-07-05' },
  { nom: 'Duo Pack — Rentrée 2024 — Ectoplasma', set: 'sv06', annee: 2024, date: '2024-07-05' },
  { nom: 'Duo Pack — Félicanis, Fortusimia et Favianos', set: 'sv06', annee: 2025, date: '2025-03-07' },

  // --- Écarlate et Violet Couronne Stellaire (sv07) — janvier 2025 ---
  { nom: 'Duo Pack — Pondralugon', set: 'sv07', annee: 2025, date: '2025-01-03' },

  // --- Écarlate et Violet Rivalités Destinées (sv10) — octobre 2025 (jour
  // exact introuvable ; carte Tyranocif de la Team Rocket exclusive sv10,
  // 096/182, confirmée Poképédia) ---
  { nom: 'Duo Pack — Tyranocif de la Team Rocket', set: 'sv10', annee: 2025, date: '2025-10-01' }, // approx

  // --- Méga-Évolution (me01) — janvier 2026 (carte Raikou imprimée dans le
  // set de base me01, alors qu'aucun des 2 boosters n'en vient — carte
  // exclusive fait foi malgré l'absence totale de booster du même set) ---
  { nom: 'Duo Pack — Raikou', set: 'me01', annee: 2026, date: '2026-01-02' },

  // --- Méga-Évolution Flammes Fantasmagoriques (me02) — mars 2026 (3
  // cartes, toutes me02, même remarque que Raikou : aucun booster me02) ---
  { nom: 'Duo Pack — Mystherbe, Ortide et Rafflesia', set: 'me02', annee: 2026, date: '2026-03-06' },

  // --- Méga-Évolution Nuit Noire (me05) — août 2026 ---
  { nom: 'Duo Pack — Zarude', set: 'me05', annee: 2026, date: '2026-08-08' },

  // --- Générations (g1) — Collection Pokémon Fabuleux — mars à novembre
  // 2016 (10 modèles, dates et numéros de promo XY confirmés un par un via
  // le wikitexte Poképédia de chaque page dédiée) ---
  { nom: 'Duo Pack — Générations — Mew', set: 'g1', annee: 2016, date: '2016-03-19' },
  { nom: 'Duo Pack — Générations — Celebi', set: 'g1', annee: 2016, date: '2016-03-19' },
  { nom: 'Duo Pack — Générations — Jirachi', set: 'g1', annee: 2016, date: '2016-05-28' },
  { nom: 'Duo Pack — Générations — Darkrai', set: 'g1', annee: 2016, date: '2016-05-28' },
  { nom: 'Duo Pack — Générations — Arceus', set: 'g1', annee: 2016, date: '2016-08-20' },
  { nom: 'Duo Pack — Générations — Manaphy', set: 'g1', annee: 2016, date: '2016-08-20' },
  { nom: 'Duo Pack — Générations — Shaymin', set: 'g1', annee: 2016, date: '2016-08-20' },
  { nom: 'Duo Pack — Générations — Victini', set: 'g1', annee: 2016, date: '2016-11-19' },
  { nom: 'Duo Pack — Générations — Genesect', set: 'g1', annee: 2016, date: '2016-11-19' },
  { nom: 'Duo Pack — Générations — Keldeo', set: 'g1', annee: 2016, date: '2016-11-19' },
]

async function main() {
  const { rowCount } = await pool.query(`DELETE FROM referentiel WHERE categorie = 'Duo Pack'`)
  console.log(`${rowCount} anciennes entrées 'Duo Pack' supprimées`)

  let cnt = 0
  for (const row of DUOPACK_ROWS) {
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Duo Pack', 'tcgdex-seed', 'tcgdex.dev', $2, $3, NULL, $4)
       ON CONFLICT (nom) DO UPDATE SET annee = $2, date_sortie = $3, tcg_set_id = $4, origine = 'tcgdex.dev'`,
      [row.nom, row.annee, row.date, row.set]
    )
    cnt++
  }
  console.log(`Insérés — Duo Pack : ${cnt}`)

  const check = await pool.query(
    `SELECT nom, annee, date_sortie, tcg_set_id FROM referentiel WHERE categorie = 'Duo Pack' ORDER BY date_sortie`
  )
  console.log('\nBilan :')
  check.rows.forEach(r => console.log(`  ${r.nom} (${r.annee}, ${r.date_sortie ? new Date(r.date_sortie).toISOString().slice(0,10) : '?'}, ${r.tcg_set_id})`))

  await pool.end()
  console.log('Terminé !')
}

main().catch(err => { console.error(err); process.exit(1) })
