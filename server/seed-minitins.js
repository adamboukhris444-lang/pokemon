import 'dotenv/config'
import { pool } from './db.js'

const BASE = 'https://api.tcgdex.net/v2/fr'

// Le Mini Tin (petite boîte métallique : 2 boosters + 1 jeton + 1 carte
// exclusive + 1 code JCC Pokémon Live), vendu en caisse grossiste "Display de
// 10 Mini-Tins" (parfois 8, cf. commentaire par set), n'existe pas pour tous
// les sets Écarlate et Violet / Méga-Évolution : uniquement pour les sets
// "X.5" (spéciaux, façon 151 / Destinées de Paldea / Fable Nébuleuse /
// Évolutions Prismatiques / Foudre Noire-Flamme Blanche), pour EV03+EV04
// (display combiné "Magnifique Paldéa") et pour tous les sets Méga-Évolution
// (individuellement pour me01 et me02.5, combiné ME03+ME04 pour "Illumis").
// Vérifié un par un contre plusieurs revendeurs FR (UltraJeux, DestockTCG,
// BlazingTail, Hikaru Distribution, Missplaybros) — aucune vraie photo de
// caisse Display trouvée pour sv01, sv02, sv05, sv06, sv07, sv09, sv10 ni
// me02 malgré recherche : mêmes 6 sets mainline que ceux sans Bundle
// (cf. seed-bundles.js), plus sv01/sv02/me02 qui n'ont jamais eu ce format.
//
// Le format existe aussi pour l'ère Épée et Bouclier (swsh), mais de façon
// bien plus limitée : la plupart des sets mainline (swsh1, swsh2, swsh3,
// swsh3.5, swsh4, swsh5, swsh6, swsh7, swsh8, swsh12) n'ont jamais eu de
// Mini Tin — uniquement des displays de boosters classiques et/ou des tins
// à l'effigie d'un Pokémon (V/VMAX) vendus à l'unité, pas au format "2
// boosters + jeton + carte" en display grossiste. Les deux séries "Galar
// Pals" et "Galar Power" (2020) ressemblent à des Mini Tin mais contiennent
// un assortiment ALÉATOIRE de boosters (pas garanti un set précis, parfois
// mélangeant plusieurs blocs) : exclues, elles ne correspondent à aucun
// tcg_set_id précis. Confirmés avec contenu garanti et vraie photo de
// caisse Display : swsh4.5 (Destinées Radieuses), swsh10+swsh11 (display
// combiné "Pouvoir de Kanto", 1 booster Astres Radieux + 1 booster Origine
// Perdue par tin), swsh10.5 (Pokémon GO), swsh12.5 (Zénith Suprême). swsh9
// (Stars Étincelantes) a bien un Mini Tin réel mais vendu uniquement en
// coffret Costco "Lot de 5" avec cartes promo — pas de vraie caisse
// "Display" grossiste trouvée malgré recherche sérieuse : exclu.
//
// Aucun set de l'ère Soleil et Lune (sm) n'a ce format : le "Mini Tin" à
// contenu garanti (2 boosters d'un set précis + jeton + carte, vendu en
// caisse "Display" grossiste) n'existe tout simplement pas pour cette ère.
// Recherche set par set (sm1 à sm12, sm3.5, sm7.5, sm115) chez UltraJeux,
// DestockTCG, BlazingTail, Hikaru Distribution, PokeStation, CPC, Nîmes
// Collections, Poke-Geek : aucune vraie caisse Display Mini-Tin trouvée pour
// aucun set. Une source de référence FR (liste chronologique complète des
// mini tins JCC Pokémon, margxt.fr) confirme que le tout premier produit
// "mini tin" de l'histoire du JCC est sorti en septembre 2019, tout à la fin
// de l'ère Soleil et Lune : "Pouvoir de Kanto" / "Amis de Kanto" (nom
// réutilisé plus tard pour le vrai display swsh10+swsh11 ci-dessus) — et ces
// deux séries 2019 contiennent des boosters "d'extensions variées" (modèle
// ALÉATOIRE, confirmé par plusieurs revendeurs et par Poképédia), donc
// exactement le même piège que "Galar Pals"/"Galar Power" côté swsh : non
// rattachables à un tcg_set_id précis, exclues. Le format à contenu garanti
// n'a démarré qu'avec Destinées Radieuses (swsh4.5, 2021).
const MINITIN_SETS = [
  'sv03', 'sv03.5', 'sv04', 'sv04.5', 'sv06.5', 'sv08.5',
  'sv10.5b', 'sv10.5w', 'me01', 'me02.5', 'me03', 'me04',
  'swsh4.5', 'swsh10', 'swsh10.5', 'swsh11', 'swsh12.5',
]

async function fetchSetDetail(id) {
  try {
    const r = await fetch(`${BASE}/sets/${id}`)
    if (!r.ok) return null
    return r.json()
  } catch { return null }
}

async function main() {
  console.log('Récupération des détails des sets Mini Tin...')
  const details = {}
  for (const id of MINITIN_SETS) {
    details[id] = await fetchSetDetail(id)
    process.stdout.write(`\r${Object.keys(details).length}/${MINITIN_SETS.length}`)
  }
  console.log('')

  const { rowCount } = await pool.query(`DELETE FROM referentiel WHERE categorie = 'Mini Tin'`)
  console.log(`${rowCount} anciennes entrées supprimées`)

  let cnt = 0, skipped = 0
  for (const id of MINITIN_SETS) {
    const d = details[id]
    if (!d) { skipped++; continue }
    const year = d.releaseDate ? parseInt(d.releaseDate.split('-')[0]) : null
    const dateSortie = d.releaseDate || null
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Mini Tin', 'tcgdex-seed', 'tcgdex.dev', $2, $3, NULL, $4)
       ON CONFLICT (nom) DO UPDATE SET annee = $2, date_sortie = $3, tcg_set_id = $4, origine = 'tcgdex.dev'`,
      [`Mini Tin — ${d.name}`, year, dateSortie, id]
    )
    cnt++
  }

  console.log(`\nInsérés — Mini Tin : ${cnt} | ignorés : ${skipped}`)

  const check = await pool.query(
    `SELECT nom, annee, date_sortie FROM referentiel WHERE categorie = 'Mini Tin' ORDER BY date_sortie`
  )
  console.log('\nBilan :')
  check.rows.forEach(r => console.log(`  ${r.nom} (${r.annee}, ${r.date_sortie})`))

  await pool.end()
  console.log('Terminé !')
}

main().catch(err => { console.error(err); process.exit(1) })
