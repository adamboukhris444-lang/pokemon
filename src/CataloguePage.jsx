import { useEffect, useState } from 'react'
import { API } from './api.js'
import SetPage from './SetPage.jsx'
import AddToCollectionButton from './AddToCollectionButton.jsx'

// Extrait le setId depuis une URL logo TCGdex :
// https://assets.tcgdex.net/fr/me/me04/logo.webp → 'me04'
function setIdFromLogo(url) {
  if (!url || !url.includes('assets.tcgdex.net')) return null
  const parts = url.split('/')
  const last = parts[parts.length - 1]
  if (!last.startsWith('logo')) return null
  return parts[parts.length - 2]
}

// Construit l'URL du logo TCGdex depuis un setId (ex: base1 → .../fr/base/base1/logo.png)
function logoUrlFromSetId(setId, lang = 'fr') {
  if (!setId) return null
  const prefix = setId.match(/^([a-z]+)/)?.[1]
  if (!prefix) return null
  return `https://assets.tcgdex.net/${lang}/${prefix}/${setId}/logo.png`
}

// Mapping ETB nom → { logo TCGdex, nom de série }
const ETB_LOGO_MAP = {
  // tcg_set_id réel "30th" (confirmé tcgdex après sa sortie mondiale
  // simultanée du 16/09/2026) — pas encore de logo officiel disponible côté
  // tcgdex. Le préfixe numérique "30th" ne correspond à aucune entrée
  // SERIE_BY_PREFIX (regex alpha uniquement) : fond neutre par défaut,
  // sans conséquence puisque ce champ "serie" n'est de toute façon pas lu.
  'ETB — 30e Anniversaire':                       { logo: null, serie: '30e Anniversaire' },
  'ETB — Écarlate et Violet':                     { logo: 'https://assets.tcgdex.net/fr/sv/sv01/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Écarlate et Violet — Miraidon':          { logo: 'https://assets.tcgdex.net/fr/sv/sv01/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Évolutions à Paldea':                    { logo: 'https://assets.tcgdex.net/fr/sv/sv02/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Flammes Obsidiennes':                    { logo: 'https://assets.tcgdex.net/fr/sv/sv03/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — 151':                                     { logo: 'https://assets.tcgdex.net/fr/sv/sv03.5/logo.webp',  serie: 'Écarlate et Violet' },
  'ETB — Faille Paradoxe':                        { logo: 'https://assets.tcgdex.net/fr/sv/sv04/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Faille Paradoxe — Rugissement de Lune': { logo: 'https://assets.tcgdex.net/fr/sv/sv04/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Destinées de Paldea':                    { logo: 'https://assets.tcgdex.net/fr/sv/sv04.5/logo.webp',  serie: 'Écarlate et Violet' },
  'ETB — Forces Temporelles':                     { logo: 'https://assets.tcgdex.net/fr/sv/sv05/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Mascarade Crépusculaire':                { logo: 'https://assets.tcgdex.net/fr/sv/sv06/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Couronne Stellaire':                     { logo: 'https://assets.tcgdex.net/fr/sv/sv07/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Étincelles Déferlantes':                 { logo: 'https://assets.tcgdex.net/fr/sv/sv08/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Évolutions Prismatiques':                { logo: 'https://assets.tcgdex.net/fr/sv/sv08.5/logo.webp',  serie: 'Écarlate et Violet' },
  'ETB — Aventures Ensemble':                     { logo: 'https://assets.tcgdex.net/fr/sv/sv09/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Rivalités Destinées':                    { logo: 'https://assets.tcgdex.net/fr/sv/sv10/logo.webp',     serie: 'Écarlate et Violet' },
  'ETB — Flamme Blanche':                         { logo: 'https://assets.tcgdex.net/fr/sv/sv10.5w/logo.webp', serie: 'Écarlate et Violet' },
  'ETB — Foudre Noire':                           { logo: 'https://assets.tcgdex.net/fr/sv/sv10.5b/logo.webp', serie: 'Écarlate et Violet' },
  'ETB — Épée et Bouclier':                       { logo: 'https://assets.tcgdex.net/fr/swsh/swsh1/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Épée et Bouclier — Zacian':              { logo: 'https://assets.tcgdex.net/fr/swsh/swsh1/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Clash des Rebelles':                     { logo: 'https://assets.tcgdex.net/fr/swsh/swsh2/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Ténèbres Embrasées':                     { logo: 'https://assets.tcgdex.net/fr/swsh/swsh3/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Voltage Éclatant':                       { logo: 'https://assets.tcgdex.net/fr/swsh/swsh4/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Destinées Radieuses Coffre Étincelant':  { logo: 'https://assets.tcgdex.net/fr/swsh/swsh4.5/logo.webp',  serie: 'Épée et Bouclier' },
  'ETB — Styles de combat':                       { logo: 'https://assets.tcgdex.net/fr/swsh/swsh5/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Règne de Glace':                         { logo: 'https://assets.tcgdex.net/fr/swsh/swsh6/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Évolution Céleste':                      { logo: 'https://assets.tcgdex.net/fr/swsh/swsh7/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Poing de Fusion':                        { logo: 'https://assets.tcgdex.net/fr/swsh/swsh8/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Stars Étincelantes':                     { logo: 'https://assets.tcgdex.net/fr/swsh/swsh9/logo.webp',    serie: 'Épée et Bouclier' },
  'ETB — Astres Radieux':                         { logo: 'https://assets.tcgdex.net/fr/swsh/swsh10/logo.webp',   serie: 'Épée et Bouclier' },
  'ETB — Origine Perdue':                         { logo: 'https://assets.tcgdex.net/fr/swsh/swsh11/logo.webp',   serie: 'Épée et Bouclier' },
  'ETB — Tempête Argentée':                       { logo: 'https://assets.tcgdex.net/fr/swsh/swsh12/logo.webp',   serie: 'Épée et Bouclier' },
  'ETB — Zénith Suprême':                         { logo: 'https://assets.tcgdex.net/fr/swsh/swsh12.5/logo.webp', serie: 'Épée et Bouclier' },
  'ETB — Pokémon GO':                             { logo: 'https://assets.tcgdex.net/fr/swsh/swsh10.5/logo.webp', serie: 'Épée et Bouclier' },
  'ETB — Célébrations':                           { logo: 'https://assets.tcgdex.net/fr/cel/cel25/logo.webp',    serie: 'Célébrations' },
  'ETB — Duo de Choc':                            { logo: 'https://assets.tcgdex.net/fr/sm/sm9/logo.webp',        serie: 'Soleil et Lune' },
  'ETB — Alliance Infaillible':                   { logo: 'https://assets.tcgdex.net/fr/sm/sm10/logo.webp',       serie: 'Soleil et Lune' },
  'ETB — Harmonie des Esprits':                   { logo: 'https://assets.tcgdex.net/fr/sm/sm11/logo.webp',       serie: 'Soleil et Lune' },
  'ETB — Éclipse Cosmique':                       { logo: 'https://assets.tcgdex.net/fr/sm/sm12/logo.webp',       serie: 'Soleil et Lune' },
  'ETB — Destinées Occultes':                     { logo: 'https://assets.tcgdex.net/fr/sm/sm115/logo.webp',      serie: 'Soleil et Lune' },
  'ETB — Légendes Brillantes':                    { logo: 'https://assets.tcgdex.net/fr/sm/sm3.5/logo.webp',      serie: 'Soleil et Lune' },
  'ETB — Majesté Des Dragons':                    { logo: 'https://assets.tcgdex.net/fr/sm/sm7.5/logo.webp',      serie: 'Soleil et Lune' },
  'ETB — Lumière Interdite':                      { logo: 'https://assets.tcgdex.net/fr/sm/sm6/logo.webp',        serie: 'Soleil et Lune' },
  'ETB — Tempête Céleste':                        { logo: 'https://assets.tcgdex.net/fr/sm/sm7/logo.webp',        serie: 'Soleil et Lune' },
  'ETB — Tonnerre Perdu':                         { logo: 'https://assets.tcgdex.net/fr/sm/sm8/logo.webp',        serie: 'Soleil et Lune' },
  'ETB — Ultra-Prisme':                           { logo: 'https://assets.tcgdex.net/fr/sm/sm5/logo.webp',        serie: 'Soleil et Lune' },
  'ETB — Méga-Évolution':                         { logo: 'https://assets.tcgdex.net/fr/me/me01/logo.webp',      serie: 'Méga-Évolution' },
  'ETB — Méga-Évolution — Méga-Lucario':          { logo: 'https://assets.tcgdex.net/fr/me/me01/logo.webp',      serie: 'Méga-Évolution' },
  'ETB — Flammes Fantasmagoriques':               { logo: 'https://assets.tcgdex.net/fr/me/me02/logo.webp',      serie: 'Méga-Évolution' },
  'ETB — Héros Transcendants':                    { logo: 'https://assets.tcgdex.net/fr/me/me02.5/logo.webp',    serie: 'Méga-Évolution' },
  'ETB — Équilibre Parfait':                      { logo: 'https://assets.tcgdex.net/fr/me/me03/logo.webp',      serie: 'Méga-Évolution' },
  'ETB — Chaos Ascendant':                        { logo: 'https://assets.tcgdex.net/fr/me/me04/logo.webp',      serie: 'Méga-Évolution' },
  'ETB — Nuit Noire':                             { logo: 'https://assets.tcgdex.net/fr/me/me05/logo.png',       serie: 'Méga-Évolution' },
}

const BT = 'https://www.blazingtail.fr/'
const PC = 'https://cdn1.pokemoncarte.com/'
const HK = 'https://cdn.shopify.com/s/files/1/0798/3313/7485/files/'
const UJ = 'https://www.ultrajeux.com/images/produits/maxi/'
const JC = 'https://joshscards.com/cdn/shop/products/'
const LP = 'https://cdn.shopify.com/s/files/1/0637/5863/1152/files/'

// Photos boîte ETB officielle (priorité sur logo de série)
const ETB_BOX_MAP = {
  'ETB — 30e Anniversaire':                      UJ + '32960.jpg', // sortie mondiale simultanée 16/09/2026
  // ── Écarlate et Violet ──────────────────────────────────────────────────
  'ETB — Écarlate et Violet':                    'https://hikarudistribution.com/cdn/shop/files/ETBEV01Koraidon.png?v=1756395827&width=1214',
  'ETB — Écarlate et Violet — Miraidon':         'https://hikarudistribution.com/cdn/shop/files/ETBEV01Miraidon.png?v=1756395159&width=1214',
  'ETB — Évolutions à Paldea':                   BT + '69760-product_main/etb-pokemon-ev02-evolutions-a-paldea.jpg',
  'ETB — Flammes Obsidiennes':                   BT + '69751-product_main/etb-pokemon-ev03-flammes-obsidiennes.jpg',
  'ETB — 151':                                   BT + '69768-product_main/etb-pokemon-ev35-151.jpg',
  'ETB — Faille Paradoxe':                       'https://hikarudistribution.com/cdn/shop/files/etb-faille-paradoxe-ev-4.png?v=1730971252&width=1214',
  'ETB — Faille Paradoxe — Rugissement de Lune': 'https://hikarudistribution.com/cdn/shop/files/CoffretDresseurd_Elite_FailleParadoxe-ETBEV04.png?v=1757063565&width=1214',
  'ETB — Destinées de Paldea':                   BT + '69765-product_main/etb-pokemon-ev45-destinees-de-paldea.jpg',
  'ETB — Forces Temporelles':                    'https://hikarudistribution.com/cdn/shop/files/CoffretDresseurd_Elite-ETB-ForcesTemporelles-EV05-Francais.png?v=1756398114&width=1214',
  'ETB — Forces Temporelles — Phyllali de Fer':  'https://hikarudistribution.com/cdn/shop/files/ProductUltimate20482048-2_64f0a776-f456-4673-a166-55e885237bc3.png?v=1756398484&width=1214',
  'ETB — Mascarade Crépusculaire':               BT + '69747-product_main/etb-pokemon-ev06-mascarade-crepusculaire.jpg',
  'ETB — Couronne Stellaire':                    BT + '69766-product_main/etb-pokemon-ev07-couronne-stellaire.jpg',
  'ETB — Étincelles Déferlantes':                BT + '69761-product_main/etb-pokemon-ev08-etincelles-deferlantes.jpg',
  'ETB — Évolutions Prismatiques':               BT + '69759-product_main/etb-pokemon-ev85-evolutions-prismatiques.jpg',
  'ETB — Aventures Ensemble':                    BT + '69767-product_main/etb-pokemon-ev09-aventures-ensemble.jpg',
  'ETB — Rivalités Destinées':                   BT + '69748-product_main/etb-pokemon-ev10-rivalites-destinees.jpg',
  'ETB — Flamme Blanche':                        BT + '69753-product_main/etb-pokemon-ev105r-flamme-blanche.jpg',
  'ETB — Foudre Noire':                          BT + '69750-product_main/etb-pokemon-ev105z-foudre-noire.jpg',
  // ── Épée et Bouclier ────────────────────────────────────────────────────
  // Deux illustrations pour ce set : Zamazenta (rouge sur bleu) et Zacian (bleu sur rouge)
  'ETB — Épée et Bouclier':                      'https://hikarudistribution.com/cdn/shop/files/Product_Ultimate_20482048-12_0272cc6d-0976-4864-b378-7c43fa7686bf.png?v=1757067651&width=1214',
  'ETB — Épée et Bouclier — Zacian':             'https://www.ultrajeux.com/images/produits/maxi/14712.jpg',
  'ETB — Clash des Rebelles':                    'https://hikarudistribution.com/cdn/shop/files/CopiedeProductUltimate2-4.png?v=1757000065&width=1214',
  'ETB — Ténèbres Embrasées':                    'https://www.ultrajeux.com/images/produits/maxi/15762.jpg',
  'ETB — Voltage Éclatant':                      'https://hikarudistribution.com/cdn/shop/files/Product_Ultimate_20482048-14_640fca57-406a-4e99-bf60-009f250fb8da.png?v=1757067759&width=1214',
  'ETB — Destinées Radieuses Coffre Étincelant': 'https://hikarudistribution.com/cdn/shop/files/ProductUltimate20482048_f49b8c16-5767-42d6-88b1-56d2ec290eac.png?v=1755041794&width=1214',
  'ETB — Styles de combat':                      'https://hikarudistribution.com/cdn/shop/files/CoffretDresseurd_Elite-ETB-StyledeCombat-EB05.png?v=1758124912&width=1214',
  'ETB — Styles de combat — Frappe Unique':      'https://hikarudistribution.com/cdn/shop/files/CoffretDresseurd_Elite-ETB-StyledeCombat-EB05-2.png?v=1758124880&width=1214',
  'ETB — Règne de Glace':                        'https://hikarudistribution.com/cdn/shop/files/etb-regne-de-glace-eb-6.png?v=1730971534&width=1214',
  'ETB — Règne de Glace — Cavalier d\'Effroi':   'https://hikarudistribution.com/cdn/shop/files/ProductUltimate20482048-20_de936f44-9821-44e0-9172-99ac577fb174.png?v=1756407652&width=1214',
  'ETB — Évolution Céleste':                     'https://hikarudistribution.com/cdn/shop/files/etb-evolution-celeste-eb-7.png?v=1730971108&width=1214',
  'ETB — Évolution Céleste — Évoli':             'https://hikarudistribution.com/cdn/shop/files/CopiedeProductUltimate2_55e20a46-4726-4dae-b669-c7899c5e2e9d.png?v=1758122085&width=1214',
  'ETB — Poing de Fusion':                       'https://hikarudistribution.com/cdn/shop/files/CopiedeProductUltimate2-2.png?v=1756991277&width=1214',
  'ETB — Stars Étincelantes':                    'https://hikarudistribution.com/cdn/shop/files/coffret_Dresseur_d_Elite_-_Stars_Etincelantes_-_EB09_-_Francais.png?v=1756991035&width=1214',
  'ETB — Astres Radieux':                        'https://hikarudistribution.com/cdn/shop/files/etb-astres-radieux-eb-10.png?v=1730926357&width=1214',
  'ETB — Origine Perdue':                        'https://hikarudistribution.com/cdn/shop/files/etb-origine-perdue-eb-11.png?v=1730971398&width=1214',
  'ETB — Tempête Argentée':                      'https://hikarudistribution.com/cdn/shop/files/etb-tempete-argentee-eb-12.png?v=1730971663&width=1214',
  'ETB — Zénith Suprême':                        BT  + '71408-product_main/pokemon-etb-zenith-supreme-eb125-coffret-dresseur-delite-en-francais.jpg',
  'ETB — Pokémon GO':                            'https://www.ultrajeux.com/images/produits/maxi/20759.jpg',
  'ETB — Célébrations':                          'https://hikarudistribution.com/cdn/shop/files/etb-celebration-eb-7-5.png?v=1730971005&width=1214',
  // ── Soleil et Lune (hikarudistribution.com — boîtes scellées) ──────────
  'ETB — Ultra-Prisme':         'https://hikarudistribution.com/cdn/shop/files/CoffretDresseurd_EliteSoleiletLune_ETBUltraPrisme-SL05-2.png?v=1756732356&width=1214',
  'ETB — Lumière Interdite':    'https://hikarudistribution.com/cdn/shop/files/CopiedeProductUltimate2-4_db380535-dfbb-4a83-8352-857e1a067c5e.png?v=1758123123&width=1214',
  'ETB — Tempête Céleste':      'https://hikarudistribution.com/cdn/shop/files/CoffretDresseurd_Elite-ETB-TempeteCeleste-SL07.png?v=1758124821&width=1214',
  'ETB — Tonnerre Perdu':       'https://hikarudistribution.com/cdn/shop/files/CopiedeProductUltimate2-3_5eba6701-57c7-4ced-bdf4-088cb9d7342d.png?v=1758122901&width=1214',
  'ETB — Duo de Choc':          'https://hikarudistribution.com/cdn/shop/files/Product_Ultimate_20482048-7_25893fd5-0637-49d9-8514-2b1c9212c3a4.png?v=1757067231&width=1214',
  'ETB — Alliance Infaillible': 'https://hikarudistribution.com/cdn/shop/files/Product_Ultimate_20482048-9_4f7c1cc6-ef6e-48fa-97da-48a76ddc794d.png?v=1757067485&width=1214',
  'ETB — Harmonie des Esprits': 'https://hikarudistribution.com/cdn/shop/files/Product_Ultimate_20482048-5_bfb35c42-be89-4635-b427-e4b78561fdc7.png?v=1757067145&width=1214',
  'ETB — Éclipse Cosmique':     'https://hikarudistribution.com/cdn/shop/files/CopiedeProductUltimate2-2_91dca634-5fa1-4a20-b229-02c0db9b052f.png?v=1758122653&width=1214',
  'ETB — Légendes Brillantes':  'https://hikarudistribution.com/cdn/shop/files/Coffret_Dresseur_d_Elite_Legendes_Brillantes.png?width=1214',
  'ETB — Destinées Occultes':   'https://www.ultrajeux.com/images/produits/maxi/13954.jpg',
  'ETB — Majesté Des Dragons':  'https://www.ultrajeux.com/images/produits/maxi/12705.jpg',
  // ── Méga-Évolution ──────────────────────────────────────────────────────
  'ETB — Méga-Évolution':                        'https://hikarudistribution.com/cdn/shop/files/MegaEvolutionetbgardevoir.png?v=1760511831&width=1214',
  'ETB — Méga-Évolution — Méga-Lucario':         'https://hikarudistribution.com/cdn/shop/files/MegaEvolutionetbLucario.png?v=1760511820&width=1214',
  'ETB — Flammes Fantasmagoriques':              BT + '69705-product_main/etb-pokemon-flammes-fantasmagoriques-me02.jpg',
  'ETB — Héros Transcendants':                   BT + '76253-product_main/etb-pokemon-heros-transcendants-me025.jpg',
  'ETB — Équilibre Parfait':                     BT + '76729-product_main/etb-pokemon-equilibre-parfait-me03.jpg',
  'ETB — Chaos Ascendant':                       BT + '80536-product_main/etb-pokemon-chaos-ascendant-me04.jpg',
  'ETB — Nuit Noire':                            BT + '85210-product_main/etb-pokemon-nuit-noire-me05.jpg',
}

// Les photos produit ne cadrent pas la boîte à la même échelle d'une source à
// l'autre : à hauteur de rendu égale, la boîte occupe entre 72 % et 92 % du
// cadre selon l'image. Ce facteur ramène chacune à l'échelle de ses voisines.
// Photos produit des displays (boîtes de boosters). Relevées sur le catalogue
// blazingtail, qui ne référence que les sets encore commercialisés : les séries
// antérieures à Épée et Bouclier 6 sont épuisées et gardent donc leur logo.
const DISPLAY_BOX_MAP = {
  // ── Méga-Évolution ──────────────────────────────────────────────────────
  'Display — Nuit Noire':                 BT + '85201-product_main/display-pokemon-nuit-noire-me05.jpg',
  'Display — Chaos Ascendant':            BT + '80537-product_main/display-pokemon-chaos-ascendant-me04.jpg',
  'Display — Équilibre Parfait':          BT + '76731-product_main/display-pokemon-equilibre-parfait-me03.jpg',
  'Display — Flammes Fantasmagoriques':   BT + '69715-product_main/display-pokemon-flammes-fantasmagoriques-me02.jpg',
  'Display — Méga-Évolution':             BT + '69780-product_main/display-pokemon-mega-evolution-me01.jpg',
  // ── Écarlate et Violet ──────────────────────────────────────────────────
  'Display — Rivalités Destinées':        BT + '70075-product_main/display-pokemon-ev10-rivalites-destinees.jpg',
  'Display — Aventures Ensemble':         BT + '70085-product_main/display-pokemon-ev09-aventures-ensemble.jpg',
  'Display — Étincelles Déferlantes':     BT + '70082-product_main/display-pokemon-ev08-etincelles-deferlantes.jpg',
  'Display — Couronne Stellaire':         BT + '70084-product_main/display-pokemon-ev07-couronne-stellaire.jpg',
  'Display — Mascarade Crépusculaire':    BT + '70076-product_main/display-pokemon-ev06-mascarade-crepusculaire.jpg',
  'Display — Forces Temporelles':         BT + '70077-product_main/display-pokemon-ev05-forces-temporelles.jpg',
  'Display — Faille Paradoxe':            BT + '70080-product_main/display-pokemon-ev04-faille-paradoxe.jpg',
  'Display — Flammes Obsidiennes':        BT + '70079-product_main/display-pokemon-ev03-flammes-obsidiennes.jpg',
  'Display — Évolutions à Paldea':        BT + '70081-product_main/display-pokemon-ev02-evolutions-a-paldea.jpg',
  'Display — Écarlate et Violet':         BT + '70083-product_main/display-pokemon-ev01-ecarlate-et-violet-jcc.jpg',
  // ── Épée et Bouclier ────────────────────────────────────────────────────
  'Display — Tempête Argentée':           BT + '70068-product_main/display-pokemon-eb12-tempete-argentee.jpg',
  'Display — Origine Perdue':             BT + '70072-product_main/display-pokemon-eb11-origine-perdue.jpg',
  'Display — Astres Radieux':             BT + '70074-product_main/display-pokemon-eb10-astres-radieux.jpg',
  'Display — Stars Étincelantes':         BT + '70078-product_main/display-pokemon-eb09-stars-etincelantes.jpg',
  'Display — Poing de Fusion':            BT + '70071-product_main/display-pokemon-eb08-poing-de-fusion.jpg',
  'Display — Évolution Céleste':          BT + '70073-product_main/display-pokemon-eb07-evolution-celeste.jpg',
  'Display — Règne de Glace':             BT + '70070-product_main/display-pokemon-eb06-regne-de-glace.jpg',
  // Sets plus anciens, absents de blazingtail : photos pokemoncarte, contrôlées
  // une à une (boîte française, non inversée, fond blanc).
  'Display — Styles de combat':   PC + '6802-thickbox_default/booster-pokemon-display-36-boosters-eb05-styles-de-combat-fr.jpg',
  'Display — Voltage Éclatant':   PC + '6405-thickbox_default/display-36-boosters-epee-et-bouclier-voltage-eclatant-eb04-images-differentes.jpg',
  'Display — Ténèbres Embrasées': PC + '6046-thickbox_default/display-36-boosters-epee-et-bouclier-tenebres-embrasees.jpg',

  // Sets absents des deux sources précédentes : photos hikarudistribution.
  // Leur fond rose n'est accordé qu'aux cartes Écarlate et Violet, d'où un zoom
  // (ETB_BOX_ZOOM) qui le repousse hors du cadre ; trois sont de plus inversées
  // en miroir et redressées par DISPLAY_BOX_MIRRORED.
  'Display — Clash des Rebelles':   HK + 'Product_Ultimate_20482048-10_64be3180-3427-4597-bd40-f9fcb8962bec.png?v=1757067531',
  'Display — Harmonie des Esprits': HK + 'ProductUltimate20482048-2_73c61416-7136-49d7-abf9-2c49fe46e1f1.png?v=1757066033',
  // UltraJeux ne photographie ces deux sets qu'en boosters étalés à plat :
  // seul hikarudistribution les montre en display, comme leurs voisines.
  'Display — Primo-Choc':           HK + 'Display-XYPrimoChoc-Francais.png?v=1758189388',
  'Display — Étincelles':           HK + 'Display-XYEtincelles-Francais.png?v=1758189865',
  // ── Noir & Blanc, XY de base ────────────────────────────────────────────
  // Seules les deux premières existent en vue studio. Pour les trois autres,
  // aucun fournisseur n'a mieux qu'une photo de la boîte sous film : produit
  // et langue corrects, mais reflets du plastique et cadrage plus lâche.
  'Display — Tempète Plasma':       HK + 'Display-NoiretBlanc-TempetePlasma-Francais.png?v=1758191620',
  'Display — Frontières Franchies': HK + 'Display-NoiretBlanc-FrontieresFranchies-Francais.png?v=1758191878',
  'Display — Dragons Éxaltés':      HK + 'Display-NoiretBlanc-DragonsExaltes-Francais.png',
  'Display — Explorateurs Obscurs': HK + 'Display-NoiretBlanc-ExplorateursObscures-Francais-2.png',
  'Display — Destinées Futures':    HK + 'Display-NoiretBlanc-DestineesFutures-Francais.png',
  'Display — Nobles Victoires':     HK + 'Display-NoiretBlanc-NoblesVictoires-Francais.png',
  'Display — Noir & Blanc':         HK + 'Display-NoiretBlanc-Francais.png',
  'Display — HeartGold SoulSilver': HK + 'Display-HeartgoldSoulsilver-Francais.png',
  'Display — Pouvoirs Émergents':   UJ + '6737.jpg',
  // Cette série-ci n'existe qu'en version allemande chez Hikaru, faute de
  // mieux : bon produit, mauvaise langue sur l'emballage.
  'Display — Triomphant':           HK + 'Display-HSTriomphe-Francais-2.png',
  // Remplacées par de bonnes photos studio joshscards.com (anglais, accepté
  // explicitement) : les précédentes (hikaru) étaient sous film plastique
  // avec un filigrane "Ultimate Collectors" surdimensionné.
  'Display — Indomptable':          JC + '481a0ee1-a676-5966-a2d4-d194e51f9b32_1024x.jpg',
  'Display — Déchaînement':         JC + '8ac75f95-c9ab-50ec-abbb-0f3161291ad3_1024x.png',
  // Ces dix séries EX (2003-2007) n'ont aucune photo disponible en français :
  // seule joshscards.com (US) les a photographiées, à leur taille native
  // (pas de zoom dans ETB_BOX_ZOOM pour celles-ci).
  'Display — EX Gardiens du Pouvoir': 'https://joshscards.com/cdn/shop/products/7858a357-ec8b-5f18-bf95-11d5e1ffab6c.jpg?v=1690536994',
  'Display — EX Île des Dragons':     JC + '1e0d8bc2-6cde-5e19-9552-63a3580ef951_1024x.jpg',
  'Display — EX Gardiens de Cristal': JC + '663c8044-cd09-52d3-9e63-9ff210b74332_1024x.png',
  'Display — EX Fantômes Holon':      JC + 'c5b420db-5c9f-507b-a7d9-1904f0a28dd9_1024x.png',
  'Display — EX Créateurs de légendes': JC + 'ad161f8e-fc98-5c54-974f-48eb11891670_1024x.jpg',
  'Display — EX Espèces Delta':       JC + 'bd777961-4fb8-59cd-a996-7299fd0d496f_1024x.jpg',
  // Corrigé : ex10 = « Unseen Forces » en anglais, pas « Hidden Legends » (ex5,
  // qui est en réalité « EX Légendes Oubliées » — voir plus bas).
  'Display — EX Forces Cachées':      LP + 'Untitled-2_-_2025-01-26T161639.520.png',
  'Display — EX Émeraude':            JC + 'adae05ff2ee972c89cb672a76462f05c_1024x.png',
  'Display — EX Deoxys':              JC + '99f03162-6ca6-5774-a10c-0ab384e037fb_1024x.png',
  'Display — EX Rouge Feu & Vert Feuille': JC + 'd965f928-0597-5df8-9fcb-984e905aded4_1024x.png',

  // ── Wizards (1999-2000), photos loosepacks.com — vue en volume ────────────
  'Display — Set de Base':  LP + 'Untitled-2-2025-11-17T120834.744.png',
  'Display — Jungle':       LP + 'Myproject-1-2023-08-01T193450.952.png',
  'Display — Fossile':      LP + 'Myproject-1-2023-07-06T123217.710.png',
  'Display — Team Rocket':  LP + 'Untitled-2_-_2024-10-26T153801.779.png',
  'Display — Neo Genesis':  LP + 'Untitled-2024-05-03T222205.262.png',
  'Display — Neo Discovery':  LP + 'Untitled-2_-_2024-10-26T153949.781.png',
  'Display — Neo Revelation': LP + 'Untitled-2_-_2024-10-26T154844.114.png',
  'Display — Neo Destiny':    LP + 'Myproject-1-2023-08-01T195045.434.png',
  'Display — Expedition':     LP + 'Untitled-1_-_2025-04-05T165734.088.png',
  'Display — Aquapolis':      LP + 'Untitled-2_-_2025-03-01T171620.436.png',
  'Display — EX Rubis & Saphir':           LP + 'Untitled-2_-_2025-03-09T175249.114.png',
  'Display — EX Tempête de sable':         LP + 'Untitled_-_2024-06-25T235940.301.png',
  'Display — EX Dragon':                   LP + 'Untitled-2_-_2024-11-15T102616.386.png',
  'Display — EX Team Magma vs Team Aqua':  LP + 'Untitled-2023-12-26T212149.193.png',
  // Le vrai nom anglais de ce set est « Hidden Legends » (ex5) : image déjà
  // utilisée par erreur sur « EX Forces Cachées », corrigé plus haut.
  'Display — EX Légendes Oubliées':        JC + 'bec215ba-146e-5132-9cb5-4887562480c3_1024x.jpg',
  // Remplacées par des photos studio propres (allemand, faute de mieux en FR/EN —
  // accepté explicitement) : les précédentes (hikaru) étaient sous film plastique
  // avec un filigrane "Ultimate Collectors" surdimensionné.
  'Display — Explosion Plasma':     'https://www.cardport.de/media/catalog/product/cache/9d08971813a040f8f96067a40f75c615/image/81005ba5/pokemon-bw10-plasma-blaster-booster-display-de.jpeg',
  'Display — Glaciation Plasma':    'https://www.cardport.de/media/catalog/product/cache/9d08971813a040f8f96067a40f75c615/image/8362c500/pokemon-bw09-plasma-frost-booster-display-de.jpeg',
  // Remplacée par une photo studio propre (anglais, faute de mieux en FR/DE —
  // accepté explicitement) : la précédente (hikaru) était sous film plastique
  // avec un filigrane "Ultimate Collectors" surdimensionné.
  'Display — XY':                   'https://collectorsemporium.com/cdn/shop/files/81geu2vzg6l._ul1001.jpg?v=1686340819&width=1946',
  'Display — Alliance Infaillible': HK + 'Display-AllianceInfaillible-SL10-Francais.png?v=1758125167',

  // Photos UltraJeux : prise de vue studio en perspective, boîte française,
  // cadrée bord à bord. Ni zoom ni redressement nécessaires — c'est le rendu
  // que produisent déjà les autres displays.
  'Display — Éclipse Cosmique':     UJ + '14057.jpg',
  'Display — Épée et Bouclier':     UJ + '14701.jpg',
  // ── Soleil et Lune, XY ──────────────────────────────────────────────────
  'Display — Duo de Choc':          UJ + '13104.jpg',
  'Display — Tonnerre Perdu':       UJ + '12727.jpg',
  'Display — Tempête Céleste':      UJ + '12536.jpg',
  'Display — Lumière Interdite':    UJ + '12356.jpg',
  'Display — Ultra-Prisme':         UJ + '12184.jpg',
  'Display — Invasion Carmin':      UJ + '12010.jpg',
  'Display — Ombres Ardentes':      UJ + '11942.jpg',
  'Display — Gardiens Ascendants':  UJ + '11803.jpg',
  'Display — Soleil et Lune':       UJ + '11489.jpg',
  'Display — Évolutions':           UJ + '11328.jpg',
  'Display — Offensive Vapeur':     UJ + '11109.jpg',
  'Display — Impact des Destins':   UJ + '10722.jpg',
  'Display — Rupture Turbo':        UJ + '10343.jpg',
  'Display — Impulsion Turbo':      UJ + '10168.jpg',
  'Display — Origines Antiques':    UJ + '9943.jpg',
  'Display — Ciel Rugissant':       UJ + '9768.jpg',
  'Display — Vigueur Spectrale':    UJ + '9329.jpg',
  // ── Diamant & Perle, Platine ────────────────────────────────────────────
  'Display — Trésors Mystérieux':  LP + 'Untitled_-_2024-07-18T122658.776.png',
  'Display — Merveilles Secrètes': LP + 'Untitled-1_-_2024-11-23T220034.831.png',
  'Display — Duels au Sommets':    LP + 'Untitled-2-2025-10-22T214645.250.png',
  'Display — Aube Majestueuse':    LP + 'Untitled_-_2024-07-26T124720.013.png',
  'Display — Éveil des Légendes':  LP + 'Untitled_-_2024-07-18T122650.201.png',
  'Display — Tempête':             LP + 'Untitled_-_2024-07-26T125210.345.png',
  'Display — Rivaux Émergeants':   LP + 'Rising-Rivals-Booster-Box.png',
  'Display — Vainqueurs Suprêmes': LP + 'AK-31_1.png',
  'Display — Poings Furieux':       UJ + '9168.jpg',
  // Sets de base introuvables en photo chez tous les revendeurs FR/EN usuels
  // (LoosePacks lui-même n'en vend qu'à l'unité, 449 $ et 799 $ le booster) :
  // seule cette fiche LoosePacks — non indexée par leur moteur de recherche
  // interne, retrouvée par une recherche externe — en a une vraie photo.
  'Display — Diamant & Perle': LP + 'Untitled_-_2024-07-14T011912.901.png?v=1720937960',
  'Display — Platine':         LP + 'Untitled-2024-03-31T095306.810.png?v=1711896793',
}

// Photos caisse "Display de 10 Mini-Tins" (parfois 8 selon le set — cf.
// commentaires par entrée). Uniquement les sets où ce SKU existe réellement en
// photo — cf. server/seed-minitins.js pour la liste vérifiée. sv03 et sv04
// partagent une seule caisse combinée ("Magnifique Paldéa", 8 tins), tout
// comme sv10.5b/sv10.5w ("Unys", 8 tins) et me03/me04 ("Illumis", 10 tins) :
// même image pour les deux fiches de chaque paire. Idem côté Épée et
// Bouclier pour swsh10/swsh11 (display combiné "Pouvoir de Kanto", 10 tins).
const MINITIN_BOX_MAP = {
  'Mini Tin — 151':                     UJ + '31126.jpg',
  'Mini Tin — Destinées de Paldea':     'https://missplaybros.com/wp-content/uploads/2025/11/Display-Mini-Tins-Destinees-de-Paldea-Pokemon-EV4.5.jpg',
  'Mini Tin — Flammes Obsidiennes':     HK + 'ProductUltimate20482048-3_a24c5f3f-d59f-4ed6-9a17-d6e758798018.png?v=1755161089&width=1214', // display combiné "Magnifique Paldéa" (8 tins, EV03+EV04)
  'Mini Tin — Faille Paradoxe':         HK + 'ProductUltimate20482048-3_a24c5f3f-d59f-4ed6-9a17-d6e758798018.png?v=1755161089&width=1214', // idem
  'Mini Tin — Fable Nébuleuse':         'https://en.destocktcg.fr/assets/uploads/products/lot-de-10-mini-tin-fable-nebuleuse-fr-sv6-5-ev6-5-pokemon-669bd6f3a302e.jpg',
  'Mini Tin — Évolutions Prismatiques': UJ + '29387.jpg', // Display de 8 Mini-Tin (thème Évoli, pas 10)
  'Mini Tin — Foudre Noire':            'https://en.destocktcg.fr/assets/uploads/products/display-de-8-mini-tin-foudre-noire-flamme-blanche-fr-sv10-5-ev10-5-pokemon-687964c345764.jpg', // display combiné "Unys" (8 tins, EV10.5)
  'Mini Tin — Flamme Blanche':          'https://en.destocktcg.fr/assets/uploads/products/display-de-8-mini-tin-foudre-noire-flamme-blanche-fr-sv10-5-ev10-5-pokemon-687964c345764.jpg', // idem
  'Mini Tin — Méga-Évolution':          UJ + '31142.jpg',
  'Mini Tin — Héros Transcendants':     UJ + '32077.jpg',
  'Mini Tin — Équilibre Parfait':       BT + '85226-product_main/pokemon-mini-tin-illumis-en-francais.jpg', // display combiné "Illumis" (10 tins, ME03+ME04)
  'Mini Tin — Chaos Ascendant':         BT + '85226-product_main/pokemon-mini-tin-illumis-en-francais.jpg', // idem
  'Mini Tin — Destinées Radieuses':     'https://snooop.gg/cdn/shop/files/pokemon-display-mini-tin-destinees-radieuses.png?v=1759138179&width=2400',
  // Renommée sur demande explicite en "XY Évolutions" — la photo montre en
  // réalité la caisse combinée "Pouvoir de Kanto" (Astres Radieux EB10 +
  // Origine Perdue EB11), pas XY Évolutions (qui n'a jamais eu de Mini Tin).
  'Mini Tin — XY Évolutions':          'https://www.guizettefamily.com/wp-content/uploads/2025/12/Display-Mini-Tins-Kanto.png',
  'Mini Tin — Origine Perdue':          'https://www.guizettefamily.com/wp-content/uploads/2025/12/Display-Mini-Tins-Kanto.png', // idem
  'Mini Tin — Pokémon GO':              'https://mgs-shop.fr/wp-content/uploads/2022/05/display-tin-pogo.jpg',
  'Mini Tin — Zénith Suprême':          'https://www.antretemps.com/upload/image/pokemon-eb125---mini-tin-p-image-45465-grande.png',
  'Mini Tin — Célébrations':            'https://pokemagic.fr/cdn/shop/products/pokemagic-pokemon-display-minitins-celebrations-FR.jpg?v=1756421947&width=1445', // Display de 8 Mini-Tin des 25 ans
}

// Zoom des photos Mini Tin : même méthode que BUNDLE_BOX_ZOOM (moyenne
// géométrique largeur × hauteur occupée par la caisse dans le cadre carré,
// zoom = 1/√(larg.×haut.), référence 100%/100% → 1.00). Mesures empiriques :
const MINITIN_BOX_ZOOM = {
  'Mini Tin — 151':                     1.15, // 78.8% larg. / 96.2% haut. du cadre (1000x1000)
  'Mini Tin — Destinées de Paldea':     1.67, // 52.8% larg. / 68.0% haut. du cadre (800x800) — grande marge blanche
  'Mini Tin — Flammes Obsidiennes':     1.18, // 79.1% larg. / 90.4% haut. du cadre (1214x1214)
  'Mini Tin — Faille Paradoxe':         1.18, // idem (même photo)
  'Mini Tin — Fable Nébuleuse':         1.13, // 78.0% larg. / 99.8% haut. du cadre (1200x1200)
  'Mini Tin — Évolutions Prismatiques': 1.14, // 77.8% larg. / 99.8% haut. du cadre (1000x1000)
  'Mini Tin — Foudre Noire':            1.15, // 77.0% larg. / 98.0% haut. du cadre (1200x1200)
  'Mini Tin — Flamme Blanche':          1.15, // idem (même photo)
  'Mini Tin — Méga-Évolution':          1.14, // 77.4% larg. / 99.8% haut. du cadre (1000x1000)
  'Mini Tin — Héros Transcendants':     1.14, // 77.4% larg. / 99.6% haut. du cadre (1000x1000)
  'Mini Tin — Équilibre Parfait':       1.35, // 77.2% larg. / 70.7% haut. du cadre (285x399) — photo blazingtail portrait
  'Mini Tin — Chaos Ascendant':         1.35, // idem (même photo)
  'Mini Tin — Destinées Radieuses':     1.37, // 64.2% larg. / 83.2% haut. du cadre (2400x2400)
  'Mini Tin — XY Évolutions':          1.27, // 69.6% larg. / 89.4% haut. du cadre (500x500)
  'Mini Tin — Origine Perdue':          1.27, // idem (même photo)
  'Mini Tin — Pokémon GO':              1.01, // 98.4% larg. / 99.0% haut. du cadre (500x500) — photo quasi pleine bordure
  'Mini Tin — Zénith Suprême':          1.00, // 99.7% larg. / 99.7% haut. du cadre (788x1023) — photo antretemps quasi pleine bordure
  'Mini Tin — Célébrations':            1.22, // ~65% larg. / ~92% haut. du cadre — photo pokemagic, faible marge
}

const BUNDLE_BOX_MAP = {
  'Bundle — 151':                    'https://en.destocktcg.fr/assets/uploads/products/151-display-de-10-bundles-pokemon-fr-151-sv3-5-ev3-5-677710c46a457.jpg',
  'Bundle — Destinées de Paldea':    'https://en.destocktcg.fr/assets/uploads/products/destinees-de-paldea-display-de-10-bundles-pokemon-fr-sv4-5-ev4-5-677ef7af29cf1.jpg',
  'Bundle — Fable Nébuleuse':        UJ + '27960.jpg', // Display de 10 Bundles (le 27959 était la boîte à l'unité)
  'Bundle — Évolutions Prismatiques':'https://en.destocktcg.fr/assets/uploads/products/evolutions-prismatiques-display-de-10-bundles-pokemon-fr-sv8-5-ev8-5-6929f0843ffe9.jpg',
  'Bundle — Foudre Noire':           UJ + '30854.jpg', // Display de 10 Bundles (le 30856 était la boîte à l'unité)
  'Bundle — Flamme Blanche':         UJ + '30853.jpg', // Display de 10 Bundles (le 30855 était la boîte à l'unité)
  'Bundle — Héros Transcendants':    UJ + '32403.jpg', // Display de 10 Bundles
}

const BUNDLE_BOX_ZOOM = {
  // Photos de caisse "Display de 10 Bundles" (couvercle ouvert relevé) :
  // la caisse elle-même n'occupe que ~80% larg. / ~73% haut. du cadre carré
  // (marge au-dessus pour le couvercle relevé) — zoomées pour revenir à une
  // taille perçue proche des photos de boîte à l'unité (~85-100%).
  'Bundle — 151':                     1.3,
  'Bundle — Destinées de Paldea':     1.3,
  'Bundle — Fable Nébuleuse':         1.3,
  'Bundle — Évolutions Prismatiques': 1.3,
  'Bundle — Foudre Noire':            1.3,
  'Bundle — Flamme Blanche':          1.3,
  'Bundle — Héros Transcendants':     1.3,
}

// "Kit AP" : boîte individuelle "Bundle de 6 Boosters" (à l'unité, pas la
// caisse de 10 — cf. BUNDLE_BOX_MAP pour celle-ci). Nom choisi explicitement
// par l'utilisateur. Couvre tous les sets où ce SKU existe, y compris ceux
// sans caisse de 10 trouvée — cf. server/seed-kitap.js.
const KITAP_BOX_MAP = {
  'Kit AP — 151':                     UJ + '24456.jpg',
  'Kit AP — Destinées de Paldea':     UJ + '26094.jpg',
  'Kit AP — Forces Temporelles':      'https://www.pokezenith.com/1505-large_default/pokemon-bundle-de-6-boosters-ev05-forces-temporelles.jpg',
  'Kit AP — Mascarade Crépusculaire': 'https://www.pokezenith.com/1503-large_default/pokemon-bundle-de-6-boosters-ev06-mascarade-crepusculaire.jpg',
  'Kit AP — Fable Nébuleuse':         UJ + '27959.jpg',
  'Kit AP — Couronne Stellaire':      'https://cdn.chocobonplan.com/medias/75948/pack-de-boosters-couronne-stellaire-ev07-visuel-produit.png',
  'Kit AP — Étincelles Déferlantes':  'https://www.pokezenith.com/1507-large_default/pokemon-bundle-de-6-boosters-ev08-etincelles-deferlantes.jpg',
  'Kit AP — Évolutions Prismatiques': UJ + '29696.jpg',
  'Kit AP — Aventures Ensemble':      'https://hikarudistribution.com/cdn/shop/files/ProductUltimate20482048-4_6dec9dbd-5523-4655-a84f-f301a657704b.png',
  'Kit AP — Rivalités Destinées':     'https://www.pokezenith.com/1509-large_default/pokemon-bundle-de-6-boosters-ev10-rivalites-destinees.jpg',
  'Kit AP — Foudre Noire':            UJ + '30856.jpg',
  'Kit AP — Flamme Blanche':          UJ + '30855.jpg',
  'Kit AP — Héros Transcendants':     UJ + '32083.jpg',
  'Kit AP — Équilibre Parfait':       UJ + '32277.jpg',
  'Kit AP — Méga-Évolution':          'https://www.pokezenith.com/636-large_default/pokemon-bundle-de-6-boosters-me01-mega-evolution.jpg',
  'Kit AP — Flammes Fantasmagoriques':UJ + '31500.jpg',
  'Kit AP — Chaos Ascendant':         UJ + '32480.jpg',
}

const KITAP_BOX_ZOOM = {
  // Photos pokezenith (marge blanche généreuse autour de la boîte, ~60%
  // larg. / ~68% haut. du cadre carré) : zoomées pour revenir à une taille
  // perçue proche des autres Kit AP (~85%).
  'Kit AP — Rivalités Destinées':    1.55,
  'Kit AP — Étincelles Déferlantes': 1.55,
  'Kit AP — Méga-Évolution':         1.2,
  // Photo hikaru (gabarit "ProductUltimate2048x2048", boîte ~54% larg. /
  // ~68% haut. du cadre — encore plus de marge que les pokezenith).
  'Kit AP — Aventures Ensemble':     1.6,
}

// "Tripack 3 Boosters" : boîte contenant 3 boosters d'un set précis + 1 carte
// promo exclusive + 1 code Pokémon TCG Live (ou 1 jeton sur les ères
// antérieures aux codes — Platine, HeartGold SoulSilver, Noir et Blanc),
// généralement centrée sur un Pokémon précis. Plusieurs variants existent
// souvent par set (Pokémon vedette différent) — un seul retenu par set, cf.
// server/seed-tripack.js pour la méthodologie de recherche/vérification
// complète et la liste des sets écartés faute de vrai Tripack trouvé
// (hgss2, sv03.5/151, sm3, sm7, sm11, et tout le bloc EX 2003-2007 : ex1-ex6,
// ex8-ex16, dp1-dp5 — jamais commercialisé sous ce format en France).
// Toutes les URLs vérifiées : curl 200 + lecture visuelle (bon set, français,
// packaging Tripack ou équivalent "Collection avec Pin's"/"Collection
// Autocollant Réajustable" au contenu identique).
const TRIPACK_BOX_MAP = {
  // Diamant & Perle (UltraJeux les nomme "Pack 3 Boosters"). Blister MIXTE :
  // 2 boosters Tempête + 1 booster Éveil des Légendes (dp6, set précédent) +
  // 1 carte promo + 1 pièce collector — même schéma que l'ère Platine/HGSS
  // qui suit. ex12-ex16 et dp1-dp5 écartés faute de Pack 3 Boosters dédié
  // trouvé — cf. server/seed-tripack.js pour le détail des recherches.
  // dp6 (Éveil des Légendes) n'a volontairement PAS d'entrée ici : l'unique
  // photo produit dispo chez UltraJeux (produit 1460) est en réalité celle
  // du produit 1544 ci-dessous (digest identique) — elle montre le contenu
  // du pack Tempête (2 boosters Tempête + 1 booster Éveil des Légendes +
  // promo Magnezone), pas celui du pack Éveil des Légendes (2 boosters
  // Éveil des Légendes + 1 booster Aube Majestueuse + promo Latias). Le
  // produit est bien réel (confirmé par la description et le GTIN
  // UltraJeux) mais sans photo vérifiée le composant retombe sur le logo du
  // set (mécanisme de fallback existant) plutôt que d'afficher une photo
  // incorrecte.
  'Tripack — Tempête':                 UJ + '1544.jpg', // Magnezone ; + 1 booster Éveil des Légendes

  // Platine / HeartGold SoulSilver (UltraJeux les nomme "Pack 3 Boosters" —
  // nom d'origine de l'ère, pas encore "Tripack"). Blisters MIXTES officiels :
  // 2 boosters du set nommé + 1 booster d'un set antérieur + 1 carte promo +
  // 1 jeton — seul format "3 boosters" jamais commercialisé pour ces sets,
  // cf. server/seed-tripack.js pour le détail par set et les sources.
  // hgss2 (Déchaînement) écarté faute de Pack 3 Boosters dédié trouvé — il
  // n'apparaît que comme booster bonus dans le pack HS-Indomptable (hgss3).
  'Tripack — Platine':                 UJ + '2379.jpg', // Tortank ; + 1 booster Diamant & Perle Tempête
  'Tripack — Rivaux Émergeants':       UJ + '7921.jpg', // Vortente ; + 1 booster Platine
  'Tripack — Vainqueurs Suprêmes':     UJ + '7918.jpg', // promo dresseur "Porte de départ" ; + 1 booster Rivaux Émergeants
  'Tripack — HeartGold SoulSilver':    UJ + '5507.jpg', // Pikachu ; + 1 booster Diamant & Perle Tempête
  'Tripack — Indomptable':             UJ + '6119.jpg', // Lokhlass ; + 1 booster Déchaînement
  'Tripack — Triomphant':              UJ + '6282.jpg', // Mackogneur ; + 1 booster Indomptable (nommé "HS-Triomphe" par UltraJeux)

  // Noir et Blanc (UltraJeux les nomme "Pack 3 Boosters" — même produit, nom
  // d'origine de l'ère). Blisters MIXTES officiels : 2 boosters du set nommé
  // + 1 booster du set précédent (bw1 excepté : 2 boosters Noir & Blanc + 1
  // booster de la série HGSS précédente "L'Appel des Légendes") + 1 carte
  // promo + 1 jeton — seul format "3 boosters" jamais commercialisé pour ces
  // sets. bw2 (Pouvoirs Émergents), bw3 (Nobles Victoires), bw5
  // (Explorateurs Obscurs) et bw9 (Glaciation Plasma, seul un Pack 2
  // Boosters existe) écartés faute de Pack 3 Boosters dédié trouvé — ces
  // sets n'apparaissent que comme booster bonus dans le pack du set suivant,
  // cf. server/seed-tripack.js.
  'Tripack — Noir & Blanc':            UJ + '6558.jpg',  // promo aléatoire (visuel Poké Ball) ; + 1 booster "L'Appel des Légendes"
  'Tripack — Destinées Futures':       UJ + '7137.jpg',  // Luxio ; coffret mixte incluant un booster Nobles Victoires
  'Tripack — Dragons Éxaltés':         UJ + '7713.jpg',  // Lugulabre ; + 1 booster Explorateurs Obscurs
  'Tripack — Frontières Franchies':    UJ + '8046.jpg',  // Pingoléon ; + 1 booster Dragons Éxaltés
  'Tripack — Tempète Plasma':          UJ + '8191.jpg',  // Pharamp ; + 1 booster Frontières Franchies
  'Tripack — Explosion Plasma':        UJ + '8614.jpg',  // Lucario ; + 1 booster Glaciation Plasma

  // XY (UltraJeux les nomme "Pack 3 Boosters" plutôt que "Tripack 3
  // Boosters" — même produit, nom d'origine plus ancien). xy0 (Bienvenue à
  // Kalos, decks uniquement) et xy11 (Offensive Vapeur, aucun 3-boosters
  // trouvé) écartés, cf. server/seed-tripack.js.
  'Tripack — XY':                      UJ + '8811.jpg',  // Léviator
  'Tripack — Étincelles':              UJ + '8907.jpg',  // Mackogneur
  'Tripack — Poings Furieux':          UJ + '10175.jpg', // Némélios, coffret "Pack Nemelios" (3 boosters + 1 booster bonus + promo)
  'Tripack — Vigueur Spectrale':       UJ + '9334.jpg',  // Darkrai
  'Tripack — Primo-Choc':              UJ + '9546.jpg',  // Couafarel
  'Tripack — Ciel Rugissant':          UJ + '9772.jpg',  // Pandarbare
  'Tripack — Origines Antiques':       UJ + '9948.jpg',  // Sépiatroce
  'Tripack — Impulsion Turbo':         UJ + '10159.jpg', // Ténéfix
  'Tripack — Rupture Turbo':           UJ + '10568.jpg', // Noctali
  'Tripack — Impact des Destins':      UJ + '10719.jpg', // Prismillon
  'Tripack — Évolutions':              UJ + '11325.jpg', // Roussil

  // Soleil et Lune
  'Tripack — Soleil et Lune':          UJ + '11495.jpg', // Flamiaou
  'Tripack — Gardiens Ascendants':     UJ + '11795.jpg', // Lucanon
  'Tripack — Légendes Brillantes':     UJ + '11987.jpg', // Pikachu, Collection avec Pin's
  'Tripack — Invasion Carmin':         UJ + '12009.jpg', // Lucario
  'Tripack — Ultra-Prisme':            UJ + '12189.jpg', // Porygon-Z
  'Tripack — Lumière Interdite':       UJ + '12358.jpg', // Regigigas
  'Tripack — Majesté Des Dragons':     UJ + '12757.jpg', // Latias, Collection avec Pin's
  'Tripack — Tonnerre Perdu':          UJ + '12732.jpg', // Noadkoko d'Alola
  'Tripack — Duo de Choc':             UJ + '13125.jpg', // Deoxys
  'Tripack — Alliance Infaillible':    UJ + '13360.jpg', // Jungko
  'Tripack — Destinées Occultes':      UJ + '13874.jpg', // Mewtwo, Collection avec Pin's
  'Tripack — Éclipse Cosmique':        UJ + '14063.jpg', // Celebi

  // Épée et Bouclier
  'Tripack — Épée et Bouclier':        UJ + '14708.jpg', // Ponyta de Galar
  'Tripack — Clash des Rebelles':      UJ + '15096.jpg', // Rayquaza
  'Tripack — Ténèbres Embrasées':      UJ + '15990.jpg', // Pikachu
  'Tripack — La Voie du Maître':       UJ + '15988.jpg', // Arène de Greenbury, Collection avec Pin's
  'Tripack — Voltage Éclatant':        UJ + '16242.jpg', // Larméléon
  'Tripack — Destinées Radieuses':     UJ + '16715.jpg', // Dedenne, Collection Folle Aventure avec Pin's
  'Tripack — Styles de combat':        UJ + '17036.jpg', // Voltali
  'Tripack — Règne de Glace':          UJ + '17686.jpg', // Ronflex
  'Tripack — Évolution Céleste':       UJ + '18154.jpg', // Bekaglaçon
  'Tripack — Poing de Fusion':         UJ + '18632.jpg', // Mentali
  'Tripack — Stars Étincelantes':      UJ + '19644.jpg', // Givrali
  'Tripack — Astres Radieux':          UJ + '20374.jpg', // Nymphali
  'Tripack — Pokémon GO':              UJ + '21871.jpg', // Carapuce, coffret rigide "3 Boosters + 1 Carte Promo + Pin's"
  'Tripack — Origine Perdue':          UJ + '20960.jpg', // Dimoret
  'Tripack — Tempête Argentée':        UJ + '21866.jpg', // Manaphy
  'Tripack — Zénith Suprême':          UJ + '22627.jpg', // Pyrobut, Collection avec Pin's

  // Écarlate et Violet / Méga-Évolution
  'Tripack — Écarlate et Violet':      UJ + '23018.jpg', // Oyacata
  'Tripack — Évolutions à Paldea':     UJ + '23456.jpg', // Forgerette
  'Tripack — Flammes Obsidiennes':     UJ + '24071.jpg', // Évoli
  'Tripack — Faille Paradoxe':         UJ + '24912.jpg', // Cryodo
  'Tripack — Destinées de Paldea':     'https://www.monpokestore.fr/cdn/shop/files/Pokemon-Tripack-EV4-5-Destinees-de-Paldea-monpokestore.jpg?v=1725212229&width=1500', // Toutombe, Collection Autocollant Réajustable
  'Tripack — Forces Temporelles':      UJ + '26266.jpg', // Mélo
  'Tripack — Mascarade Crépusculaire': UJ + '27176.jpg', // Vrombotor
  'Tripack — Fable Nébuleuse':         UJ + '27737.jpg', // Pêchaminus
  'Tripack — Couronne Stellaire':      UJ + '27938.jpg', // Forgelina
  'Tripack — Étincelles Déferlantes':  UJ + '28477.jpg', // Maraiste
  'Tripack — Évolutions Prismatiques': UJ + '29248.jpg', // Givrali, Collection Autocollant Réajustable
  'Tripack — Aventures Ensemble':      UJ + '29908.jpg', // Yanmega
  'Tripack — Rivalités Destinées':     UJ + '30262.jpg', // Kangourex
  'Tripack — Foudre Noire':            UJ + '30748.jpg', // Symbios, Collection Autocollant Réajustable
  'Tripack — Flamme Blanche':          UJ + '30749.jpg', // Sidérella, Collection Autocollant Réajustable
  'Tripack — Méga-Évolution':          UJ + '31101.jpg', // Psykokwak
  'Tripack — Flammes Fantasmagoriques':UJ + '31499.jpg', // Farfuret
  'Tripack — Héros Transcendants':     UJ + '31911.jpg', // Fantominus, Collection Autocollant Réajustable
  'Tripack — Équilibre Parfait':       UJ + '32278.jpg', // Germignon
  'Tripack — Chaos Ascendant':         UJ + '32481.jpg', // Reptincel
  'Tripack — Nuit Noire':              UJ + '32810.jpg', // Opermine
}

// "Coffret 4 Boosters" : boîte premium contenant 4 boosters d'un set précis
// (parfois complétés par 1-2 boosters d'un ou deux sets antérieurs, seul
// format jamais commercialisé pour ces sets) + 1 carte promo exclusive
// brillante + 1 carte grand format lenticulaire, généralement centrée sur un
// Pokémon vedette précis. Plusieurs variants existent souvent par set — un
// seul retenu par set, cf. server/seed-coffret.js pour la méthodologie de
// recherche/vérification complète, le détail du contenu par set et la liste
// des sets écartés faute de vrai Coffret 4 Boosters trouvé (sv01, sv02, sv03,
// sv06.5, sv08.5, me02, me03, me04, me05 — jamais commercialisé sous ce
// format, ou format "Boîte surprise"/"Collection Illustration" équivalent
// mais sans carte grand format). Toutes les URLs vérifiées : curl 200 +
// lecture visuelle (bon set, français, packaging "Coffret 4 Boosters"
// identifiable).
const COFFRET_BOX_MAP = {
  'Coffret — Célébrations — Nymphali Obscur-V': UJ + '18421.jpg', // 4 mini-boosters Célébrations (4 cartes) + 2 boosters bonus
  'Coffret — Célébrations — Dracaufeu-V':       UJ + '18420.jpg', // idem
  // Pas de version française trouvée malgré recherche poussée (UltraJeux,
  // pokemoncarte.com, Voggt...) : photo anglaise "Dragon Majesty" acceptée
  // explicitement par l'utilisateur à défaut de mieux (comme Bundle —
  // Évolutions Prismatiques).
  'Coffret — Majesté Des Dragons':      'https://cdn3.pokemoncarte.com/4241-large_default/pokemon-coffret-sl75-majeste-des-dragons-drattak-gx.jpg',
  'Coffret — Faille Paradoxe':          UJ + '26095.jpg', // Dogrino-ex ; + 1 booster Évolutions à Paldea + 1 booster Épée et Bouclier
  'Coffret — Forces Temporelles':       UJ + '26502.jpg', // Tag-Tag-ex ; + 1 booster Faille Paradoxe + 1 booster Épée et Bouclier
  'Coffret — Mascarade Crépusculaire':  UJ + '27474.jpg', // Superdofin-ex ; + 1 booster Forces Temporelles + 1 booster Faille Paradoxe
  'Coffret — Couronne Stellaire':       UJ + '28129.jpg', // Tomberro-ex ; + 1 booster Mascarade Crépusculaire + 1 booster Flammes Obsidiennes
  'Coffret — Étincelles Déferlantes':   UJ + '28483.jpg', // Ursaking Lune Vermeille-ex ; + 1 booster Couronne Stellaire + 1 booster Épée et Bouclier
  'Coffret — Aventures Ensemble':       UJ + '29910.jpg', // Zacian-ex de Nabil ; + 1 booster Étincelles Déferlantes + 1 booster Évolutions à Paldea
  'Coffret — Rivalités Destinées':      UJ + '30318.jpg', // Mewtwo-ex de la Team Rocket ; + 1 booster Aventures Ensemble + 1 booster Forces Temporelles
  'Coffret — 151':                      UJ + '24571.jpg', // Électhor-ex, Collection Électhor-ex (100% mono-set)
  'Coffret — Destinées de Paldea':      UJ + '22486.jpg', // Chochodile/Koraidon-ex, Collection Paldea (100% mono-set)
  // Même produit pour les deux sets jumeaux (aucun Coffret 4 Boosters
  // mono-set trouvé pour l'un ou l'autre séparément) : 2 boosters Foudre
  // Noire + 2 boosters Flamme Blanche, Collection Illustration Victini.
  'Coffret — Foudre Noire':             UJ + '30750.jpg',
  'Coffret — Flamme Blanche':           UJ + '30750.jpg',
  'Coffret — Méga-Évolution':           UJ + '31501.jpg', // Méga-Kangourex-ex ; + 1 booster Aventures Ensemble + 1 booster Mascarade Crépusculaire
  'Coffret — Héros Transcendants':      UJ + '32402.jpg', // Méga-Méganium-ex, set de référence (100% mono-set)

  // Ère Épée et Bouclier (swsh) : format identique mais nommé "Coffret
  // [Pokémon]-V"/"V-UNION" chez UltraJeux plutôt que "Coffret 4 Boosters
  // [Pokémon]-ex" — même catégorie UltraJeux (coffret-4-boosters), même
  // contenu (promo brillante + carte grand format + 4 boosters + code).
  // Écartés faute de coffret trouvé malgré recherche approfondie (swsh3,
  // swsh12 uniquement — swsh1/swsh6/swsh7/swsh10/swsh11 retrouvés lors
  // d'une reprise 2026-09) : cf. détail dans server/seed-coffret.js.
  'Coffret — Épée et Bouclier — Salarsen-V':  UJ + '14783.jpg', // Zeraora-V, 100% mono-set
  'Coffret — Épée et Bouclier — Miaouss-VMAX': UJ + '14717.jpg', // 100% mono-set
  // "Collection Galar" : boosters "de diverses extensions" (aléatoire, pas
  // rattaché à un set précis) — même cas qu'Amis de Kanto, mais rattaché ici
  // à swsh1 sur demande explicite de l'utilisateur (Zacian/Zamazenta = duo
  // emblématique EB01). Plusieurs variantes par Pokémon (Ouistempo/Flambino/
  // Larméléon), une seule retenue par carte grand format.
  'Coffret — Épée et Bouclier — Zacian-V':    UJ + '14064.jpg', // Ouistempo
  'Coffret — Épée et Bouclier — Zamazenta-V': UJ + '14074.jpg', // Flambino
  'Coffret — Clash des Rebelles':       UJ + '15249-cartes-a-collectionner-pokemon-coffret-pachyradjah-v.jpg', // Pachyradjah-V (Copperajah-V)
  'Coffret — La Voie du Maître':        UJ + '15984-cartes-a-collectionner-pokemon-coffret-eb35-la-voie-du-maitre-sorcilence-v.jpg', // Sorcilence-V (100% mono-set)
  'Coffret — Destinées Radieuses':      UJ + '16711-cartes-a-collectionner-pokemon-coffret-eb45-destinees-radieuses-pikachu-v.jpg', // Pikachu-V (100% mono-set)
  'Coffret — Styles de combat':         UJ + '17182-cartes-a-collectionner-pokemon-coffret-4-boosters-shifours-poing-final-v.jpg', // Shifours Poing Final-V ; + boosters EB03 + SL05 (mixte)
  'Coffret — Règne de Glace':           UJ + '18156.jpg', // Sylveroy Cavalier du Froid-V (Ice Rider Calyrex-V), n'existe que dans swsh6
  'Coffret — Évolution Céleste — Dracolosse-V': UJ + '18686.jpg', // Dragonite V Box officiel
  // Exclusivité King Jouet/Maxitoys (Noël 2021) : 2 boosters Évolution
  // Céleste + 1 Voltage Éclatant + 1 Alliance Infaillible + carte promo
  // Drattak-V (réédition EB03 Ténèbres Embrasées 143/189) + carte grand
  // format. Image via gradedcardcenter.com (Maxitoys/pokecardex bloquent
  // le hotlinking direct), vérifiée visuellement : boîte française.
  'Coffret — Évolution Céleste — Drattak-V': 'https://cdn.gradedcardcenter.com/cdn-cgi/image/width=800,fit=contain,format=webp,quality=65/item/jXl-A-NC7irhUu8XuRXbr',
  'Coffret — Poing de Fusion':          UJ + '19060-cartes-a-collectionner-pokemon-coffret-eb08-epee-et-bouclier-hoopa-v.jpg', // Hoopa-V
  'Coffret — Stars Étincelantes':       UJ + '20222-cartes-a-collectionner-pokemon-coffret-4-boosters-eb09-epee-et-bouclier-9-morpeko-v-union.jpg', // Collection Spéciale Morpeko-V-UNION (100% mono-set)
  'Coffret — Astres Radieux':           UJ + '21635.jpg', // Viridium-V + promo Keldeo ; 2 boosters Astres Radieux + 2 boosters Origine Perdue (mixte)
  'Coffret — Pokémon GO':               UJ + '20663-cartes-a-collectionner-pokemon-coffret-4-boosters-pokemon-go-noadkoko-d-alola.jpg', // Noadkoko d'Alola-V (100% mono-set)
  'Coffret — Origine Perdue':           UJ + '21636.jpg', // Simiabraz-V (Infernape V Box officiel), 100% mono-set (confirmé Poképédia)
  'Coffret — Zénith Suprême — Regieleki-V': UJ + '22623-cartes-a-collectionner-pokemon-coffret-4-boosters-eb125-zenith-supreme-regieleki-v.jpg', // 100% mono-set
  'Coffret — Zénith Suprême — Regidrago-V': 'https://cdn2.pokemoncarte.com/9355-large_default/pokemon-coffret-collection-eb125-zenith-supreme-regidrago-v.jpg', // idem, autre version
  'Coffret — Zénith Suprême — Zacian-V Chromatique':    UJ + '24148.jpg', // Collection Premium avec figurine, 11 boosters
  'Coffret — Zénith Suprême — Zamazenta-V Chromatique': UJ + '24149.jpg', // idem, autre version

  // Ère Soleil et Lune (sm) : format identique (promo brillante + carte
  // grand format + boosters + carte à code) mais marché français bien moins
  // standardisé que swsh/sv — beaucoup de coffrets de cette époque mélangent
  // des boosters de plusieurs extensions sans qu'aucune ne soit dominante,
  // ou n'incluent pas de carte grand format (Pokébox, exclues). Recherche
  // menée sur UltraJeux (recherche ciblée par nom de Pokémon-GX vedette
  // propre à chaque set, la page catégorie ne couvrant pas le stock 2017-
  // 2019) + vérification précise de la composition des boosters via
  // Poképédia quand la fiche produit UltraJeux ne la précisait pas. Chaque
  // photo vérifiée curl 200 + lecture visuelle (boîte française confirmée :
  // mention "CARTES À JOUER ET À COLLECTIONNER"). sm7/sm9/sm12 retrouvés lors
  // d'une reprise 2026-09 par recoupement du calendrier des sorties FR
  // 2018-2019 avec Poképédia (composition exacte des boosters), au-delà de
  // la seule recherche par nom de Pokémon-GX vedette. Seul sm6 (Lumière
  // Interdite) reste introuvable après cette reprise — détail des pistes
  // explorées et rejetées dans server/seed-coffret.js.
  'Coffret — Soleil et Lune':        UJ + '11751.jpg', // Lougaroc-GX ; 2 boosters Soleil et Lune + 1 Offensive Vapeur (XY9) + 1 Evolutions (XY12)
  'Coffret — Gardiens Ascendants':   UJ + '11843.jpg', // Chelours-GX (100% mono-set)
  'Coffret — Ombres Ardentes':       UJ + '12247.jpg', // Mimiqui — carte Prism Star, pas GX (100% mono-set)
  'Coffret — Légendes Brillantes':   UJ + '13185.jpg', // Darkrai-GX Chromatique (100% mono-set)
  'Coffret — Invasion Carmin':       UJ + '12169.jpg', // Engloutyran-GX, Ultra-Chimère exclusif à ce set ; boosters mixtes (XY Evolutions/Soleil et Lune/Ombres Ardentes/Invasion Carmin)
  'Coffret — Ultra-Prisme':          UJ + '12269.jpg', // Coffret Lucario-GX ; 2 boosters Ultra-Prisme + 1 XY Evolutions + 1 Soleil et Lune
  'Coffret — Tempête Céleste':       UJ + '12750.jpg', // Coffret Lunala-GX ; 2 boosters Tempête Céleste + 1 Invasion Carmin + 1 XY Évolutions
  'Coffret — Tonnerre Perdu':        UJ + '13184.jpg', // Éclaboussure Imposante-GX (Escouade Magicarpe & Wailord) ; 2 boosters Tonnerre Perdu + 1 Ultra-Prisme + 1 XY Evolutions
  // Exclusivité Toys "R" Us (Fév. 2019), jamais distribuée par UltraJeux :
  // image via pokemoncarte.com, vérifiée visuellement (boîte française).
  'Coffret — Duo de Choc':           'https://cdn2.pokemoncarte.com/4840-large_default/coffret-pokemon-coffret-melmetal-gx-4-boosters.jpg', // Coffret Melmetal-GX ; 2 boosters Duo de Choc + 1 Lumière Interdite + 1 Soleil et Lune
  'Coffret — Alliance Infaillible — Tortank-GX':  UJ + '16047.jpg', // Collection Premium (6 boosters) ; 2 boosters Alliance Infaillible, maximum parmi les 6
  // "Coffret Escouade Reshiram et Dracaufeu-GX + Figurines" : 4 boosters
  // "série Soleil et Lune Aléatoire" (pas de set fixe) — même exception que
  // Collection Galar (Zacian/Zamazenta), acceptée explicitement par
  // l'utilisateur. Rattaché à sm10 : Reshiram/Dracaufeu-GX Escouade est la
  // carte vedette de ce set. Image via pokemoncarte.com (photo UltraJeux
  // indisponible pour ce produit).
  'Coffret — Alliance Infaillible — Reshiram et Dracaufeu-GX': 'https://cdn3.pokemoncarte.com/4639-large_default/coffret-pokemon-coffret-escouade-reshiram-et-dracaufeu-gx-figurines.jpg',
  'Coffret — Harmonie des Esprits — Mimiqui-GX': UJ + '15458.jpg', // exclusivité Carrefour Noël 2019 ; 2 boosters Harmonie des Esprits + 1 Tonnerre Perdu + 1 Gardiens Ascendants
  // Méga-Ténéfix et Tyranocif-GX (Escouade, imprimée dans le set) ; 1 EB01 +
  // 2 EB03 + 1 SL04 (boosters mélangés).
  'Coffret — Harmonie des Esprits — Méga-Ténéfix et Tyranocif-GX': UJ + '28009.jpg',
  // "Coffret Pikachu-GX" signalé en tête de mission — c'est bien un coffret
  // rattaché à un set précis (Cosmic Eclipse / Éclipse Cosmique), pas un
  // produit générique type "Amis de Kanto" (confirmé TCGplayer/Bulbapedia :
  // "Pikachu-GX & Eevee-GX Special Collection" = SM12).
  'Coffret — Éclipse Cosmique':      UJ + '15456.jpg', // Collection Spéciale Pikachu-GX et Évoli-GX ; 2 boosters Éclipse Cosmique + 1 Harmonie des Esprits + 1 XY Evolutions
  'Coffret — Destinées Occultes':    UJ + '14052.jpg', // Destinées Occultes - Pouvoirs Premium ; 7 boosters 100% Destinées Occultes, carte grand format Rayquaza-GX

  // Ère XY (2013-2016, mécanique Pokémon-EX) : le format "coffret" porte le
  // nom du Pokémon-EX vedette plutôt que le nom du set, et les boosters sont
  // très souvent mélangés (parfois aucun booster du set indexé lui-même) —
  // seule la carte grand format/promo fait foi de l'exclusivité au set,
  // même exception déjà appliquée à d'autres ères (cf. server/seed-coffret.js
  // pour le détail complet, sets écartés et sources de chaque entrée).
  'Coffret — XY':                    UJ + '9291.jpg', // Collection Xerneas ; 3 boosters génériques (description UltraJeux "Étincelles" erronée, photo confirme "boosters du JCC Pokémon")
  'Coffret — Étincelles':            UJ + '11439.jpg', // Dracaufeu-EX (Flashfire 11, réédition Fire Blast) ; 2 Évolutions + 1 Offensive Vapeur + 1 XY ancien
  'Coffret — Poings Furieux':        UJ + '14567.jpg', // Dracolosse-EX (108/111, imprimée dans le set) ; boosters Offensive Vapeur/Impact des Destins mélangés
  'Coffret — Vigueur Spectrale — Ectoplasma-EX': UJ + '14568.jpg', // 034/119, imprimée dans le set ; boosters Offensive Vapeur/Impact des Destins mélangés
  // M Ectoplasma-EX (035/119, imprimée dans le set) ; 5 boosters 100% Soleil
  // et Lune - Ombres Ardentes ; exclusivité Cultura Noël 2017.
  'Coffret — Vigueur Spectrale — Méga-Ectoplasma-EX Chromatique': UJ + '12201.jpg',
  // Jamais distribué par UltraJeux : image via pokemoncarte.com, packaging FR vérifié visuellement.
  'Coffret — Primo-Choc':            'https://cdn1.pokemoncarte.com/1651-large_default/coffret-pokemon-coffret-collection-hoenn-mega-primo-groudon-ex-pv-240.jpg', // Collection Hoenn — Primo-Groudon-EX (imprimée dans le set) ; 3 boosters XY/Étincelles/Poings Furieux + starters Hoenn
  // Jamais distribué par UltraJeux : image via Poképédia, packaging FR vérifié visuellement.
  'Coffret — Origines Antiques — Méga-Tyranocif-EX': UJ + '12200.jpg', // 43/98, imprimée dans le set ; 5 boosters 100% Soleil et Lune - Ombres Ardentes, exclusivité Auchan Noël 2017
  // 2 boosters Origines Antiques + 1 Poings Furieux + promo/jumbo Kyogre
  // (XY51) ; sortie FR sept. 2015.
  'Coffret — Origines Antiques — Kyogre': UJ + '10267.jpg',
  // Coffret jumeau du précédent (même contenu, promo/jumbo Groudon à la place).
  'Coffret — Origines Antiques — Groudon': UJ + '10268.jpg',
  'Coffret — Rupture Turbo':         UJ + '11825.jpg', // Méga-Léviator-EX Chromatique (114-115/123, imprimée dans le set) ; exclusivité La Grande Récré/Starjouet Noël 2016
  'Coffret — Impact des Destins':    UJ + '11826.jpg', // Zygarde-EX (54/124, imprimée dans le set) ; 5 boosters Offensive Vapeur/Impact des Destins/Rupture Turbo, exclusivité Cultura Noël 2016
  // Jamais distribué par UltraJeux : image via pokemoncarte.com, packaging FR vérifié visuellement.
  'Coffret — Offensive Vapeur':      'https://cdn2.pokemoncarte.com/4065-large_default/coffret-pokemon-coffret-volcanion-et-magearna.jpg', // Volcanion et Magearna ; carte grand format Volcanion-EX (026/114, imprimée dans le set) ; 5 boosters 100% Soleil et Lune - Ombres Ardentes, exclusivité Amazon Noël 2017
  'Coffret — Évolutions':            UJ + '11351.jpg', // Mewtwo-EX (Promo XY 183, alternate art) ; 2 Évolutions + 1 Offensive Vapeur + 1 XY ancien, exclusivité UltraJeux Noël 2016

  // g1 (Générations, "20 ans de Pokémon") : mini-set spécial jamais vendu en
  // display/booster classique, uniquement via coffrets thématiques. Gamme
  // "Collection Rouge & Bleu" (4 déclinaisons) : 1 promo Full Art + 1 carte
  // grand format du même Pokémon-EX + 4 boosters 100% Générations (mono-set)
  // + 1 carte à code. Boîte française confirmée ("CARTES À JOUER ET À
  // COLLECTIONNER"). Détail complet et sources dans server/seed-coffret.js.
  'Coffret — Générations — Dracaufeu-EX':  UJ + '10972.jpg', // Charizard-EX, imprimée dans g1 (n°11) ; sortie FR 18/06/2016
  'Coffret — Générations — Tortank-EX':    UJ + '10971.jpg', // Blastoise-EX, imprimée dans g1 (n°17) ; sortie FR 18/06/2016
  'Coffret — Générations — Florizarre-EX': UJ + '11195.jpg', // Venusaur-EX, imprimée dans g1 (n°1) ; sortie FR 17/09/2016
  // Pikachu-EX n'existe pas dans les 83 cartes g1 (set g1 n'a que "Pikachu"
  // n°26/RC29, pas de variante EX) : carte promo/jumbo hors numérotation g1,
  // même exception déjà acceptée pour d'autres coffrets XY (Coffret XY/
  // Xerneas, Coffret Ciel Rugissant/Rayquaza).
  'Coffret — Générations — Pikachu-EX':    UJ + '11196.jpg', // sortie FR 14/09/2016
}

const COFFRET_BOX_ZOOM = {
  // Photos UltraJeux/pokemoncarte "Zénith Suprême" : boîtes en perspective
  // 3/4 avec marge blanche au-dessus/en dessous, mesurées individuellement.
  'Coffret — Zénith Suprême — Regidrago-V': 1.05,               // boîte ~96% haut. du cadre (déjà quasi pleine)
  'Coffret — Zénith Suprême — Zacian-V Chromatique': 1.36,      // boîte ~74% haut. du cadre
  'Coffret — Zénith Suprême — Zamazenta-V Chromatique': 1.36,   // idem, même gabarit photo
  // Photo pokemoncarte.com (750x600) : boîte + figurines centrées avec une
  // marge blanche généreuse au-dessus/en dessous (~77% larg. / ~62% haut. du
  // cadre) — zoomée pour revenir à une taille perçue proche des autres Coffret.
  'Coffret — Alliance Infaillible — Reshiram et Dracaufeu-GX': 1.45,
  // Photo pokemoncarte.com (750x600) : boîte occupe seulement 66,4% larg. /
  // 60,7% haut. du cadre (marge blanche nette au-dessus/en dessous).
  'Coffret — Primo-Choc': 1.58,
  // Photos UltraJeux "Collection Rouge & Bleu" : même gabarit visuel mais
  // résolutions et marges différentes par photo (mesurées individuellement,
  // pas un zoom uniforme) — calibrées pour un rendu de même taille perçue.
  'Coffret — Générations — Dracaufeu-EX': 1.47,  // 800x800, boîte ~92% larg. / ~50% haut.
  'Coffret — Générations — Tortank-EX': 1.47,    // 500x500, boîte ~94% larg. / ~51% haut.
  'Coffret — Générations — Pikachu-EX': 1.47,    // 500x500, boîte ~94% larg. / ~51% haut.
  'Coffret — Générations — Florizarre-EX': 1.17, // 1000x1000, boîte ~94% larg. / ~78% haut. (déjà plus grande dans le cadre)
}

// Pokébox : boîte métallique premium (1 promo brillante exclusive + ~4
// boosters + 1 carte à code, SANS carte grand format — c'est ce qui la
// distingue du Coffret ci-dessus). Première passe : Écarlate et Violet +
// Méga-Évolution uniquement (cf. server/seed-pokebox.js pour le détail
// complet des sets retenus/écartés et les sources de chaque entrée).
const POKEBOX_BOX_MAP = {
  'Pokébox — Écarlate et Violet — Miraidon-ex':  UJ + '23802.jpg', // Légendes de Paldea
  'Pokébox — Écarlate et Violet — Koraidon-ex':  UJ + '23803.jpg', // idem, même gamme
  'Pokébox — Évolutions à Paldea — Miascarade-ex': UJ + '24295.jpg', // Partenaires de Paldea
  'Pokébox — Évolutions à Paldea — Flâmigator-ex': UJ + '24294.jpg', // idem, même gamme
  'Pokébox — Évolutions à Paldea — Palmaval-ex':   UJ + '24296.jpg', // idem
  'Pokébox — Destinées de Paldea — Dracaufeu-ex':  UJ + '25899.jpg', // EV4.5 — chromatique Téracristal (100% mono-set)
  'Pokébox — Destinées de Paldea — Fort-Ivoire-ex': UJ + '25897.jpg', // idem, même gamme
  'Pokébox — Destinées de Paldea — Roue-de-Fer-ex': UJ + '25898.jpg', // idem
  'Pokébox — Forces Temporelles — Serpente-Eau-ex': UJ + '27179.jpg', // Choc Paradoxe
  'Pokébox — Forces Temporelles — Vert-de-Fer-ex':  UJ + '27181.jpg', // idem, même gamme
  'Pokébox — Forces Temporelles — Roc-de-Fer-ex':   UJ + '27964.jpg', // Destinée Paradoxe
  'Pokébox — Forces Temporelles — Chef-de-Fer-ex':  UJ + '27965.jpg', // idem, même gamme
  'Pokébox — Forces Temporelles — Feu-Perçant-ex':  UJ + '27962.jpg', // idem
  'Pokébox — Forces Temporelles — Ire-Foudre-ex':   UJ + '27963.jpg', // idem
  'Pokébox — Étincelles Déferlantes — Dialga-ex':  UJ + '29498.jpg', // Légendes Azur
  'Pokébox — Étincelles Déferlantes — Kyogre-ex':  UJ + '29496.jpg', // idem, même gamme
  'Pokébox — Étincelles Déferlantes — Xerneas-ex': UJ + '29497.jpg', // idem
  'Pokébox — Aventures Ensemble — Zacian-ex':   UJ + '30239.jpg', // Légendes Tranchantes
  'Pokébox — Aventures Ensemble — Koraidon-ex': UJ + '30240.jpg', // idem, même gamme
  'Pokébox — Rivalités Destinées — Nidoking-ex': UJ + '30916.jpg', // Team Rocket
  'Pokébox — Rivalités Destinées — Mewtwo-ex':   UJ + '30917.jpg', // idem, même gamme
  'Pokébox — Rivalités Destinées — Persian-ex':  UJ + '30915.jpg', // idem
  'Pokébox — Flammes Fantasmagoriques — Méga-Dracaufeu X-ex': UJ + '32075.jpg', // Méga-Dracaufeu
  'Pokébox — Flammes Fantasmagoriques — Méga-Dracaufeu Y-ex': UJ + '32076.jpg', // idem, même gamme
  'Pokébox — Chaos Ascendant — Méga-Ectoplasma-ex':  UJ + '32574.jpg', // Méga Clair de Lune (juin 2026)
  'Pokébox — Chaos Ascendant — Méga-Mélodelfe-ex':   UJ + '32585.jpg', // idem, même gamme
  'Pokébox — Héros Transcendants — Méga-Dracolosse EX': UJ + '32974.jpg', // Méga Puissances
  'Pokébox — Héros Transcendants — Méga-Darkrai EX':    UJ + '32973.jpg', // idem, même gamme
  'Pokébox — Héros Transcendants — Méga-Zeraora EX':    UJ + '32972.jpg', // idem

  // Deuxième passe : bloc Platine → Plasma (2009-2013, cf. détail complet
  // et réserve de vérification sur pl1/pl2/pl3 dans server/seed-pokebox.js).
  'Pokébox — Platine — Dialga NIV.X':  UJ + '2377.jpg', // Boîte Collector Zénith
  'Pokébox — Platine — Shaymin NIV.X': UJ + '2376.jpg', // idem, même gamme (photo anglaise, cf. note pl1/pl2)
  'Pokébox — Rivaux Émergeants':           UJ + '2375.jpg', // Boîte Collector Zénith — Giratina NIV.X (même gamme que Platine, cf. note)
  'Pokébox — Vainqueurs Suprêmes':         UJ + '2865.jpg', // Pokébox Prime 2010 — Aligatueur Prime (4 boosters 100% Vainqueurs Suprêmes)
  'Pokébox — Noir & Blanc':                UJ + '6668.jpg', // Pokébox Noir Et Blanc — Reshiram
  'Pokébox — Nobles Victoires':            UJ + '7096.jpg', // Pokébox Noir Et Blanc — Majaspic
  'Pokébox — Destinées Futures':           UJ + '7100.jpg', // Pokébox Exclusive 2012 — Kyurem Ex
  'Pokébox — Explorateurs Obscurs':        UJ + '7489.jpg', // Pokébox Noël 2012 — Darkrai Ex
  'Pokébox — Dragons Éxaltés':             UJ + '7491.jpg', // Pokébox Noël 2012 — Rayquaza Ex
  'Pokébox — Frontières Franchies':        UJ + '8109.jpg', // Pokébox Exclusive 2013 — Kyurem Blanc Ex
  'Pokébox — Tempète Plasma':              UJ + '8399.jpg', // Pokébox Noël 2013 — Lugia Ex (FR)
  'Pokébox — Glaciation Plasma':           UJ + '8400.jpg', // Pokébox Noël 2013 — Fulguris Ex (FR)

  // Troisième passe : bloc XY (2014-2016, cf. détail complet et logique de
  // rattachement des variantes xy4/xy6/xy7 dans server/seed-pokebox.js).
  'Pokébox — XY — Xerneas EX':       UJ + '8841.jpg', // Pokébox Pâques 2014 (100% boosters XY)
  'Pokébox — XY — Yveltal EX':       UJ + '8842.jpg', // idem, même gamme
  // Images UltraJeux (plutôt que Poképédia, dont les fichiers ne chargent
  // pas de manière fiable chez l'utilisateur — repli logo de série constaté).
  'Pokébox — Poings Furieux — Dracaufeu-EX':  UJ + '9347.jpg', // Trio Puissance EX
  'Pokébox — Poings Furieux — Tortank-EX':    UJ + '9349.jpg', // idem
  'Pokébox — Poings Furieux — Florizarre-EX': UJ + '9348.jpg', // idem
  'Pokébox — Vigueur Spectrale':     UJ + '10174.jpg', // Puissance d'un autre monde — Latios-EX
  'Pokébox — Primo-Choc — Groudon EX': UJ + '9614.jpg', // Pokébox Pâques 2015
  'Pokébox — Primo-Choc — Kyogre EX':  UJ + '9615.jpg', // idem, même gamme
  'Pokébox — Ciel Rugissant':        UJ + '10172.jpg', // Puissance d'un autre monde — Rayquaza-EX
  'Pokébox — Origines Antiques':     UJ + '10173.jpg', // Puissance d'un autre monde — Hoopa-EX
  'Pokébox — Rupture Turbo — Léviator-EX': UJ + '10570.jpg', // Pokébox Pâques 2016 — Léviator EX Shiny (100% boosters Rupture Turbo)
  'Pokébox — Rupture Turbo — Mewtwo-EX':   UJ + '10571.jpg', // idem, même gamme
  'Pokébox — Rupture Turbo — Mackogneur-EX': UJ + '10569.jpg', // idem
  'Pokébox — Impact des Destins — Zygarde EX':       UJ + '11151.jpg', // Pokébox Noël 2016
  'Pokébox — Impact des Destins — Xerneas EX Shiny': UJ + '11149.jpg', // idem, même gamme "Boîte Kalos chromatique"
  'Pokébox — Impact des Destins — Yveltal EX Shiny': UJ + '11150.jpg', // idem
  'Pokébox — Offensive Vapeur':      UJ + '11436.jpg', // Pokébox — Volcanion EX

  // Quatrième passe : bloc Soleil et Lune (2017-2019, cf. détail complet et
  // réserve de vérification photo anglaise sur sm10/sm11 dans
  // server/seed-pokebox.js).
  'Pokébox — Soleil et Lune — Solgaleo-GX': UJ + '11703.jpg', // Pâques 2017 — Solgaleo-GX (100% boosters Soleil et Lune)
  'Pokébox — Soleil et Lune — Lunala-GX':   UJ + '11705.jpg', // idem, même gamme
  'Pokébox — Gardiens Ascendants — Tokorico-GX': UJ + '11949.jpg', // Noël 2017 — Tapu Koko-GX (exclusif à ce set)
  'Pokébox — Gardiens Ascendants — Tokotoro-GX': UJ + '11948.jpg', // idem, même gamme — Tapu Bulu-GX (exclusif à ce set)
  'Pokébox — Gardiens Ascendants — Nymphali-GX': UJ + '12707.jpg', // Boîte Célébration d'Évolutions, Noël 2018 — Sylveon-GX 92a/145, alt-art exclusive à ce set (pas un promo SM générique)
  'Pokébox — Ombres Ardentes — Ho-Oh-GX':     UJ + '11999.jpg', // Noël 2017 — Ho-Oh-GX (exclusif à ce set)
  'Pokébox — Ombres Ardentes — Marshadow-GX': UJ + '12000.jpg', // idem, même gamme
  'Pokébox — Ombres Ardentes — Necrozma-GX':  UJ + '12001.jpg', // idem, même gamme
  'Pokébox — Ultra-Prisme — Necrozma Ailes de l\'Aurore-GX': UJ + '12270.jpg', // Pâques 2018 — Necrozma Ailes de l'Aurore-GX (exclusif à ce set)
  'Pokébox — Ultra-Prisme — Necrozma Crinière du Couchant-GX': UJ + '12271.jpg', // idem, même gamme
  'Pokébox — Ultra-Prisme — Phyllali-GX': 'https://cdn1.pokemoncarte.com/4234-large_default/pokebox-pokemon-pokebox-phyllali-gx-pv200-sm146.jpg', // Boîte Célébration d'Évolutions, Noël 2018 — SM146, réédition de Leafeon-GX (Ultra-Prisme 13/156), exclusif à ce set
  'Pokébox — Ultra-Prisme — Givrali-GX': 'https://cdn1.pokemoncarte.com/4229-large_default/pokebox-pokemon-pokebox-givrali-gx.jpg', // idem, SM147, réédition de Glaceon-GX (Ultra-Prisme), exclusif à ce set
  'Pokébox — Duo de Choc — Pikachu et Zekrom-GX': 'https://cdn3.pokemoncarte.com/4448-large_default/coffret-pokemon-coffret-pokemon-duo-de-choc-pikachu-et-zekrom-gx-pv-240.jpg', // Pikachu et Zekrom-GX Escouade (exclusif à ce set)
  'Pokébox — Duo de Choc — Celebi et Florizarre-GX': '/images/pokebox-celebi-florizarre-gx.jpg', // idem, même gamme "Escouade GX" ; vignette YouTube recadrée localement (emoji/fond retirés), photo boutique introuvable
  'Pokébox — Duo de Choc — Pyroli-GX': UJ + '13379.jpg', // Pâques 2019, gamme "Pouvoirs Élémentaires", boosters incluant Duo de Choc SL9 (pas de carte exclusive trouvée, catégorisation pokemoncarte.com "sl9-duo-choc") — photo UltraJeux, meilleure qualité que pokemoncarte.com
  'Pokébox — Duo de Choc — Voltali-GX': UJ + '13381.jpg', // idem, même gamme
  'Pokébox — Duo de Choc — Aquali-GX': UJ + '13380.jpg', // idem, même gamme
  'Pokébox — Alliance Infaillible — Lucario et Melmetal-GX': 'https://tcgplayer-cdn.tcgplayer.com/product/194736_in_1000x1000.jpg', // Boîte Alliance Puissante (exclusif à ce set, photo anglaise faute de mieux)
  'Pokébox — Alliance Infaillible — Mewtwo et Mew-GX':       'https://tcgplayer-cdn.tcgplayer.com/product/194735_in_1000x1000.jpg', // idem, même gamme, photo anglaise
  'Pokébox — Harmonie des Esprits':    'https://cdn2.pokemoncarte.com/5028-large_default/pokebox-pokemon-pokebox-gx-escouade-carchacrok-giratina-gx-version-francaise.jpg', // Carchacrok et Giratina-GX Escouade (exclusif à ce set, photo anglaise faute de mieux)
  'Pokébox — Destinées Occultes — Léviator-GX':  UJ + '13872.jpg', // Noël 2019 SL11.5, 100% boosters Destinées Occultes
  'Pokébox — Destinées Occultes — Dracaufeu-GX': UJ + '13871.jpg', // idem
  'Pokébox — Destinées Occultes — Raichu-GX':    UJ + '13870.jpg', // idem

  // Cinquième passe : bloc Épée et Bouclier (2020-2023, cf. détail complet et
  // logique de rattachement des variantes Forces-V Mew-V/Lucario-V dans
  // server/seed-pokebox.js).
  // Photos parkage.com plutôt que Poképédia : les fichiers Poképédia (même
  // les miniatures 500px) ne chargent pas de façon fiable chez l'utilisateur
  // (retombée sur le logo de série constatée malgré ce premier correctif).
  'Pokébox — Épée et Bouclier — Zacian-V':    'https://embedded.parkage.com/files/img/products/pokemon/pokebox/pokebox_zacian.jpg', // Légendes de Galar (duo avec Zamazenta-V)
  'Pokébox — Épée et Bouclier — Zamazenta-V': 'https://embedded.parkage.com/files/img/products/pokemon/pokebox/pokebox_zamazenta.jpg', // idem, autre version
  // Gamme distincte "Partenaires de Galar" (starters évolués, EB01 févr. 2020) —
  // à ne pas confondre avec Zacian-V/Zamazenta-V ci-dessus (gamme "Légendes
  // de Galar") ni avec les starters de base Ouistempo/Flambino/Larméléon
  // (même produit que Coffret — Épée et Bouclier — Salarsen-V/Miaouss-VMAX,
  // non repris ici pour ne pas dupliquer).
  'Pokébox — Épée et Bouclier — Gorythmic-V': UJ + '14799.jpg', // Rillaboom-V
  'Pokébox — Épée et Bouclier — Lézargus-V':  UJ + '14798.jpg', // Inteleon-V
  'Pokébox — Épée et Bouclier — Pyrobut-V':   UJ + '14800.jpg', // Cinderace-V
  'Pokébox — Ténèbres Embrasées':  'https://cdn3.pokemoncarte.com/6448-large_default/pokebox-pokemon-pokebox-fevrier-2021-forces-v-mew-v.jpg', // Forces-V — Mew-V (exclusif à ce set, 069/189)
  'Pokébox — La Voie du Maître':   'https://cdn2.pokemoncarte.com/6445-large_default/pokebox-pokemon-pokebox-fevrier-2021-forces-v-lucario-v.jpg', // Forces-V — Lucario-V (exclusif à ce set, 027/073)
  'Pokébox — Destinées Radieuses — Fulgudog-V':  'https://snooop.gg/cdn/shop/files/pokebox_pokemon_fr_destinees-radieuses_fulgudog_box.png?v=1741959872&width=2400', // 5 boosters 100% mono-set (photo snooop.gg, remplace Poképédia peu fiable)
  'Pokébox — Destinées Radieuses — Blancoton-V': UJ + '17676.jpg', // idem, même gamme
  'Pokébox — Destinées Radieuses — Nigosier-V':  UJ + '17204.jpg', // idem
  'Pokébox — Styles de combat':    'https://cdn2.pokemoncarte.com/7149-large_default/pokebox-mai-2021-tyranocif-v-epee-et-bouclier-styles-de-combat.jpg', // Attaquants-V — Tyranocif-V (majorité de boosters)
  'Pokébox — Évolution Céleste — Aquali-V': 'https://cdn1.pokemoncarte.com/7441-large_default/pokebox-aquali-v-pv-210-septembre-2021-francais.jpg', // Évolutions d'Évoli (majorité + thème), photo pokemoncarte.com (remplace Poképédia peu fiable)
  'Pokébox — Évolution Céleste — Voltali-V': UJ + '18234.jpg', // idem, 2 boosters Évolution Céleste + 1 Règne de Glace + 1 Alliance Infaillible
  'Pokébox — Évolution Céleste — Pyroli-V': UJ + '18233.jpg', // idem
  'Pokébox — Stars Étincelantes — Noctali-V': UJ + '19894.jpg', // Héros-V (majorité de boosters), photo UltraJeux (meilleure qualité que pokemoncarte.com)
  'Pokébox — Stars Étincelantes — Mentali-V': UJ + '19896.jpg', // idem, même gamme
  'Pokébox — Astres Radieux':      'https://cdn1.pokemoncarte.com/8265-large_default/pokebox-pokemon-pokemon-pokebox-2-2022-clamiral-de-hisui-v.jpg', // Pokébox 2-2022 — Clamiral de Hisui-V (majorité + thème)
  'Pokébox — Pokémon GO — Pikachu':    'https://cdn3.pokemoncarte.com/8328-large_default/pokebox-pokemon-pokebox-pokemon-go-eb105-pikachu.jpg', // 4 boosters 100% mono-set, photo pokemoncarte.com (remplace Poképédia peu fiable)
  'Pokébox — Pokémon GO — Ronflex':    UJ + '21633.jpg', // idem, même gamme
  'Pokébox — Pokémon GO — Leuphorie':  UJ + '21634.jpg', // idem
  'Pokébox — Origine Perdue':      'https://cdn1.pokemoncarte.com/8320-large_default/pokebox-pokemon-pokebox-septembe-2022-giratina-v.jpg', // Septembre 2022 — Giratina-V (thème, cover legend)
  'Pokébox — Zénith Suprême — Électhor de Galar': 'https://cdn2.pokemoncarte.com/9359-large_default/pokebox-electhor-de-galar-epee-et-bouclier125-zenith-supreme.jpg', // 100% mono-set
  'Pokébox — Zénith Suprême — Artikodin de Galar': UJ + '23021.jpg', // idem, même gamme
  'Pokébox — Zénith Suprême — Sulfura de Galar':   UJ + '23023.jpg', // idem
  // Pokébox "Gardiens Légendaires" (2006, ère EX) : produit très rare en
  // France, introuvable chez UltraJeux/pokemoncarte.com — seule photo
  // trouvée est celle, en basse résolution, de coleka.com (catalogue de
  // collectionneurs), confirmée conforme à une photo envoyée par
  // l'utilisateur de son propre exemplaire. Boosters égaux 1/4 EX Émeraude +
  // 1/4 EX Fantômes Holon + 1/4 EX Gardiens de Cristal + 1/4 EX Créateurs de
  // Légende (aucune majorité) : rattaché à EX Émeraude par le thème (Rayquaza
  // est la légende de couverture du jeu vidéo Pokémon Émeraude).
  'Pokébox — EX Émeraude — Rayquaza-EX': 'https://img.youtube.com/vi/oXtCUDqzFuE/maxresdefault.jpg', // vignette YouTube (miniature "Réception Spéciale #2"), bien plus nette que coleka.com — boîte centrée, Pikachu décoratifs sur les côtés à rogner par zoom
}

// Zooms mesurés pour aligner le remplissage vertical du cadre sur la
// référence Zacian-V (boîte quasi bord-à-bord). zoom = 1 / (hauteur boîte
// visible / hauteur totale de l'image source), mesuré programmatiquement
// (bounding box du contenu non-blanc) puis vérifié visuellement.
const POKEBOX_BOX_ZOOM = {
  'Pokébox — Duo de Choc — Pyroli-GX':  1.18, // photo UltraJeux, quasi pleine bordure
  'Pokébox — Duo de Choc — Voltali-GX': 1.18, // idem
  'Pokébox — Duo de Choc — Aquali-GX':  1.18, // idem
  'Pokébox — EX Émeraude — Rayquaza-EX': 1.6, // vignette YouTube 1280x720 : zoom pour rogner les Pikachu décoratifs sur les côtés
  'Pokébox — Évolution Céleste — Aquali-V': 1.9, // photo pokemoncarte.com, grande marge blanche
  'Pokébox — Ultra-Prisme — Phyllali-GX': 1.32, // idem
  'Pokébox — Ultra-Prisme — Givrali-GX':  1.32, // idem
  'Pokébox — Rivalités Destinées':         1.14, // fines marges blanches haut/bas (coins d'octogone)
  'Pokébox — Noir & Blanc':                1.09, // petites marges haut/bas
  'Pokébox — Nobles Victoires':            1.09, // petites marges haut/bas
  'Pokébox — Destinées Futures':           1.10, // petites marges haut/bas
  'Pokébox — Explorateurs Obscurs':        1.13, // marges haut/bas un peu plus marquées
  'Pokébox — Dragons Éxaltés':             1.10, // petites marges haut/bas
  'Pokébox — Tempète Plasma':              1.10, // petites marges haut/bas
  'Pokébox — Glaciation Plasma':           1.10, // petites marges haut/bas
  'Pokébox — Rupture Turbo — Léviator-EX': 1.09, // petites marges haut/bas
  'Pokébox — Rupture Turbo — Mewtwo-EX':   1.09, // petites marges haut/bas
  'Pokébox — Duo de Choc — Pikachu et Zekrom-GX': 2.12, // très larges marges blanches haut/bas (photo boutique)
  'Pokébox — Harmonie des Esprits':        1.17, // marges blanches haut/bas notables
  'Pokébox — Astres Radieux':              1.17, // marges blanches haut/bas notables
}

// "Duo Pack" : petit blister de 2 boosters (souvent de deux extensions
// différentes) + 1 (ou 3) carte(s) promo brillante(s) + 1 jeton/pièce
// collector, vendu à un rythme quasi mensuel depuis 2012 (ère Noir & Blanc)
// jusqu'à aujourd'hui. Toutes les photos ci-dessous sont des JPEG UltraJeux
// (images/produits/maxi/<id>.jpg), vérifiées une par une (curl 200 +
// lecture visuelle : mention "PV" et packaging français cohérent) — jamais
// Poképédia comme URL finale (règle établie ailleurs dans ce fichier : les
// fichiers Poképédia ne chargent pas de façon fiable chez l'utilisateur).
// cf. server/seed-duopack.js pour le détail complet de la recherche
// set-par-set, l'attribution de chaque tcg_set_id et les groupes
// multi-variantes.
const DUOPACK_BOX_MAP = {
  // Noir & Blanc Explorateurs Obscurs (bw5) — juillet 2012
  'Duo Pack — Explorateurs Obscurs — Lucario': UJ + '7486.jpg',
  'Duo Pack — Explorateurs Obscurs — Persian': UJ + '7487.jpg',
  // XY Poings Furieux (xy3) — août 2014
  'Duo Pack — Poings Furieux — Desséliande': UJ + '9172.jpg',
  'Duo Pack — Poings Furieux — Cupcanaille': UJ + '9170.jpg',
  // XY Origines Antiques (xy7) — août puis décembre 2015
  'Duo Pack — Origines Antiques — Sepiatroce': UJ + '10000.jpg',
  'Duo Pack — Origines Antiques — Drattak': UJ + '10001.jpg',
  'Duo Pack — Origines Antiques — Méga-Mewtwo X': UJ + '10265.jpg',
  'Duo Pack — Origines Antiques — Méga-Mewtwo Y': UJ + '10266.jpg',
  // XY Offensive Vapeur (xy11) — août 2016
  'Duo Pack — Offensive Vapeur — Rayquaza': UJ + '11118.jpg',
  'Duo Pack — Offensive Vapeur — Créfadet': UJ + '11117.jpg',
  // XY Évolutions (xy12) — novembre 2016
  'Duo Pack — Évolutions — Amphinobi': UJ + '11440.jpg',
  'Duo Pack — Évolutions — Smogogo': UJ + '11441.jpg',
  // Soleil et Lune Ombres Ardentes (sm3) — août 2017
  'Duo Pack — Ombres Ardentes — Cosmog': UJ + '11946.jpg',
  "Duo Pack — Ombres Ardentes — Miaouss d'Alola": UJ + '11947.jpg',
  // Soleil et Lune (sm1) — janvier 2018
  "Duo Pack — Pokémon d'Alola": UJ + '12180.jpg',
  // Soleil et Lune Invasion Carmin (sm4) — août 2018
  'Duo Pack — Regice, Registeel et Regirock': UJ + '12535.jpg',
  // Soleil et Lune Harmonie des Esprits (sm11) — janvier 2020
  'Duo Pack — Harmonie des Esprits — Sarmuraï': UJ + '14591.jpg',
  'Duo Pack — Harmonie des Esprits — Silvallié': UJ + '14590.jpg',
  // Épée et Bouclier (swsh1) — janvier 2021
  'Duo Pack — Pokémon de Galar': UJ + '16507.jpg',
  // Épée et Bouclier Voltage Éclatant (swsh4) — 2021
  'Duo Pack — Ronflex, Morpeko et Verpom': UJ + '18397.jpg',
  // Épée et Bouclier Poing de Fusion (swsh8) — janvier 2022
  'Duo Pack — Boréas, Fulguris et Démétéros': UJ + '19402.jpg',
  // Épée et Bouclier Évolution Céleste (swsh7) — octobre 2022
  'Duo Pack — Artikodin de Galar, Électhor de Galar et Sulfura de Galar': UJ + '21625.jpg',
  // Épée et Bouclier Tempête Argentée (swsh12) — janvier 2023
  'Duo Pack — Artikodin, Électhor et Sulfura': UJ + '22260.jpg',
  // Écarlate et Violet (sv01) — octobre 2023
  'Duo Pack — Carmadura, Vrombotor et Tomberro': UJ + '24879.jpg',
  // Écarlate et Violet Évolutions à Paldea (sv02) — rentrée 2023 / avril 2024
  'Duo Pack — Rentrée 2023 — Gourmelet': UJ + '24032.jpg',
  'Duo Pack — Rentrée 2023 — Olivini': UJ + '24033.jpg',
  'Duo Pack — Superdofin, Glaivodo et Gigansel': UJ + '26504.jpg',
  // Écarlate et Violet (sv01) — janvier 2024
  'Duo Pack — Pohmarmotte': UJ + '25608.jpg',
  // Écarlate et Violet Mascarade Crépusculaire (sv06) — rentrée 2024 / mars 2025
  'Duo Pack — Rentrée 2024 — Ampibidou': UJ + '27573.jpg',
  'Duo Pack — Rentrée 2024 — Ectoplasma': UJ + '27611.jpg',
  'Duo Pack — Félicanis, Fortusimia et Favianos': UJ + '30021.jpg',
  // Écarlate et Violet Faille Paradoxe (sv04) — août puis octobre 2024
  'Duo Pack — Cléopsytra': UJ + '27748.jpg',
  'Duo Pack — Latios, Zekrom et Palkia': UJ + '28131.jpg',
  // Écarlate et Violet Couronne Stellaire (sv07) — janvier 2025
  'Duo Pack — Pondralugon': UJ + '29307.jpg',
  // Écarlate et Violet Rivalités Destinées (sv10) — octobre 2025
  'Duo Pack — Tyranocif de la Team Rocket': UJ + '31140.jpg',
  // Méga-Évolution (me01) — janvier 2026
  'Duo Pack — Raikou': UJ + '31919.jpg',
  // Méga-Évolution Flammes Fantasmagoriques (me02) — mars 2026
  'Duo Pack — Mystherbe, Ortide et Rafflesia': UJ + '32177.jpg',
  // Méga-Évolution Nuit Noire (me05) — août 2026
  'Duo Pack — Zarude': UJ + '32901.jpg',
  // g1 (Générations) — "Collection Pokémon Fabuleux", mars à novembre 2016 :
  // 10 modèles, chacun 2 boosters Générations + 1 carte promo brillante d'un
  // Pokémon fabuleux/légendaire (Promo XY 110 à 119). cf. server/seed-duopack.js.
  'Duo Pack — Générations — Mew': UJ + '10565.jpg',
  'Duo Pack — Générations — Celebi': UJ + '10566.jpg',
  'Duo Pack — Générations — Jirachi': UJ + '10790.jpg',
  'Duo Pack — Générations — Darkrai': UJ + '10791.jpg',
  'Duo Pack — Générations — Arceus': UJ + '11153.jpg',
  'Duo Pack — Générations — Manaphy': UJ + '11154.jpg',
  'Duo Pack — Générations — Shaymin': UJ + '11155.jpg',
  'Duo Pack — Générations — Victini': UJ + '11317.jpg',
  'Duo Pack — Générations — Genesect': UJ + '11318.jpg',
  'Duo Pack — Générations — Keldeo': UJ + '11319.jpg',
}

// Zooms estimés visuellement (marge blanche haut/bas notable sur les photos
// UltraJeux les plus anciennes ou les plus récentes) ; les entrées absentes
// remplissent déjà quasiment tout le cadre (fond du blister bord-à-bord) et
// n'ont besoin d'aucun zoom.
const DUOPACK_BOX_ZOOM = {
  'Duo Pack — Origines Antiques — Sepiatroce': 1.15,
  'Duo Pack — Origines Antiques — Drattak': 1.15,
  'Duo Pack — Origines Antiques — Méga-Mewtwo X': 1.2,
  'Duo Pack — Origines Antiques — Méga-Mewtwo Y': 1.2,
  'Duo Pack — Harmonie des Esprits — Sarmuraï': 1.15,
  'Duo Pack — Harmonie des Esprits — Silvallié': 1.15,
  'Duo Pack — Superdofin, Glaivodo et Gigansel': 1.1,
  'Duo Pack — Pohmarmotte': 1.1,
  'Duo Pack — Cléopsytra': 1.1,
  'Duo Pack — Pondralugon': 1.1,
  'Duo Pack — Félicanis, Fortusimia et Favianos': 1.05,
  'Duo Pack — Raikou': 1.1,
  'Duo Pack — Mystherbe, Ortide et Rafflesia': 1.05,
  'Duo Pack — Zarude': 1.1,
  // g1 Générations — Collection Pokémon Fabuleux (photos UltraJeux carrées à
  // fond blanc studio) : Mew/Celebi/Jirachi/Darkrai quasi bord-à-bord (97-99%
  // larg./haut. du cadre, pas de zoom nécessaire) ; Arceus/Manaphy/Shaymin un
  // peu plus de marge (89% larg./haut.) ; Victini/Genesect/Keldeo la marge la
  // plus notable (85% larg./haut.).
  'Duo Pack — Générations — Arceus': 1.15,
  'Duo Pack — Générations — Manaphy': 1.15,
  'Duo Pack — Générations — Shaymin': 1.15,
  'Duo Pack — Générations — Victini': 1.2,
  'Duo Pack — Générations — Genesect': 1.2,
  'Duo Pack — Générations — Keldeo': 1.2,
}

// "UPC" (Ultra-Premium Collection) : très gros coffret haut de gamme
// (généralement 16-18 boosters + cartes promo brillantes/métal + accessoires
// premium type deck box/playmat). Recherche complète documentée dans
// server/seed-upc.js (7 éditions françaises confirmées, 2021-2025 ; Hidden
// Fates 2019 et Zacian/Zamazenta 2020 écartés faute d'édition FR confirmée).
// Photos UltraJeux, toutes vérifiées curl 200 + lecture visuelle (packaging
// français confirmé : "CARTES À JOUER ET À COLLECTIONNER", "ATTENTION !
// DANGER D'ÉTOUFFEMENT").
const UPC_BOX_MAP = {
  'UPC — Célébrations 25 Ans — Pikachu et Dracaufeu': 'https://www.ultrajeux.com/images/produits/maxi/18417.jpg',
  'UPC — Dracaufeu':                                   'https://www.ultrajeux.com/images/produits/maxi/21959.jpg',
  'UPC — Mew-ex':                                      'https://www.ultrajeux.com/images/produits/maxi/24569.jpg',
  'UPC — Amphinobi-ex':                                '/images/upc-amphinobi-ex.jpg', // photo antretemps.com, vue de face (demande utilisateur, remplace la photo UltraJeux en perspective)
  'UPC — Terapagos-ex':                                'https://www.ultrajeux.com/images/produits/maxi/28480.jpg',
  'UPC — Méga-Dracaufeu X-ex':                         'https://www.ultrajeux.com/images/produits/maxi/31456.jpg',
  'UPC — Sulfura-ex de la Team Rocket':                '/images/upc-sulfura-ex-team-rocket.jpg', // vignette YouTube recadrée localement, vue de face (demande utilisateur, remplace la photo UltraJeux en perspective)
  'UPC — Évolutions Prismatiques — Évoli-ex':          'https://www.ultrajeux.com/images/produits/maxi/30237.jpg', // gamme "Collection Super-Premium"
  // Sortie FR 06/11/2026 (à venir) : contient le booster "Classic Collection"
  // garanti (réimpressions historiques type Dracaufeu Set de Base). Seule
  // image trouvée à ce jour : rendu promo pré-sortie en anglais (aucune photo
  // FR confirmée existante avant la sortie) — à remplacer dès que possible.
  'UPC — 30e Anniversaire — Mentali-ex': 'https://lorenzone.fr/cdn/shop/files/UPC-Ultra-Premium-Mentali-ex-Journee-30ans-Pokemon-FR-LorenZone.png?v=1783169480',
  'UPC — 30e Anniversaire — Noctali-ex': 'https://lorenzone.fr/cdn/shop/files/UPC-Ultra-Premium-Noctali-ex-Soiree-30ans-Pokemon-FR-LorenZone.png?v=1783200988',
}
// Zoom = 1 / ratio de remplissage vertical mesuré (Python/Pillow, bbox du
// contenu non-blanc sur les images UltraJeux 1000x1000, marges haut/bas
// dues au cadrage en perspective 3/4 des boîtes) :
const UPC_BOX_ZOOM = {
  // Zooms réduits par rapport au remplissage plein cadre théorique : au-delà
  // de ~1.2-1.25, l'agrandissement CSS (transform scale) rend l'image floue
  // à l'écran plutôt que de vraiment gagner en netteté — mieux vaut une
  // marge blanche résiduelle qu'un flou.
  'UPC — Célébrations 25 Ans — Pikachu et Dracaufeu': 1.15, // fillH 72.6%
  'UPC — Dracaufeu':                                   1.10, // fillH 79.6%
  'UPC — Mew-ex':                                      1.05, // fillH 83.0%
  'UPC — Terapagos-ex':                                1.05, // fillH 83.0%
  'UPC — Méga-Dracaufeu X-ex':                         1.15, // fillH 70.2%
  'UPC — Évolutions Prismatiques — Évoli-ex':          1.10, // marge blanche modérée
  'UPC — 30e Anniversaire — Mentali-ex': 1.15, // rendu promo, marge blanche
  'UPC — 30e Anniversaire — Noctali-ex': 1.15, // idem
}

// Photos publiées à l'envers par la boutique : redressées à l'affichage.
export const DISPLAY_BOX_MIRRORED = new Set([
  'Display — Clash des Rebelles',
  'Display — Harmonie des Esprits',
])

// Photos publiées la tête en bas (scan/recadrage de la boutique) : redressées
// à 180° à l'affichage.
const ROTATE_180 = new Set([
  'Tripack — Rivaux Émergeants',
])

// Mesures faites sur la boîte englobante réelle. Le fond de référence n'est
// plus le pixel du coin (0,0) — parfois déjà dans la boîte sur les photos
// cadrées bord à bord — mais la couleur dominante d'un échantillon de bordure
// (les 3 px extérieurs des 4 côtés). L'exclusion des 12 % supérieurs pour
// ignorer le filigrane ne s'applique qu'aux photos hikarudistribution : elle
// avait été appliquée par erreur à toutes les sources, ce qui amputait la
// hauteur mesurée des boîtes BlazingTail/UltraJeux/JoshsCards cadrées bord à
// bord (jusqu'à 12 points de hauteur perdus) et les sous-zoomait par rapport
// aux photos à marge généreuse — cause du déséquilibre de taille signalé.
export const ETB_BOX_ZOOM = {
  // Displays : zoom cible la MOYENNE GÉOMÉTRIQUE largeur × hauteur de la
  // boîte rendue (√(largeur×hauteur)), calibrée sur Display — Tempête
  // Argentée (référence demandée). Cette métrique approxime la surface
  // perçue de la boîte à l'écran, seul terrain d'entente possible quand
  // largeur et hauteur ne peuvent pas être égalées simultanément par un
  // simple facteur d'échelle (les cadrages sources ont des proportions
  // différentes). cf. scratchpad/zoom_block2.txt pour le détail du calcul.
  'Display — Nuit Noire':                     1.23, // 70.9% larg. / 69.9% haut. du cadre (285x399)
  'Display — Chaos Ascendant':                1.60, // 66.7% larg. / 63.9% haut. du cadre (285x399)
  'Display — Équilibre Parfait':              0.89, // 98.3% larg. / 97.0% haut. du cadre (285x399)
  'Display — Flammes Fantasmagoriques':       0.87, // 100.0% larg. / 100.0% haut. du cadre (292x399)
  'Display — Méga-Évolution':                 1.33, // 64.2% larg. / 88.0% haut. du cadre (399x399)
  'Display — Rivalités Destinées':            1.42, // 60.4% larg. / 83.0% haut. du cadre (399x399)
  'Display — Aventures Ensemble':             1.20, // 72.4% larg. / 99.5% haut. du cadre (399x399)
  'Display — Étincelles Déferlantes':         0.99, // 99.7% larg. / 100.0% haut. du cadre (290x399)
  'Display — Couronne Stellaire':             1.51, // 64.9% larg. / 87.5% haut. du cadre (399x399)
  'Display — Mascarade Crépusculaire':        0.98, // 100.0% larg. / 100.0% haut. du cadre (298x399)
  'Display — Forces Temporelles':             0.99, // 99.7% larg. / 100.0% haut. du cadre (293x399)
  'Display — Faille Paradoxe':                1.18, // 73.2% larg. / 100.0% haut. du cadre (399x399)
  'Display — Flammes Obsidiennes':            1.45, // 61.2% larg. / 77.4% haut. du cadre (399x399)
  'Display — Évolutions à Paldea':            0.99, // 99.7% larg. / 99.0% haut. du cadre (296x399)
  'Display — Écarlate et Violet':             0.98, // 99.7% larg. / 99.0% haut. du cadre (302x399)
  'Display — Tempête Argentée':               1.00, // 100.0% larg. / 100.0% haut. du cadre (301x399) — référence
  'Display — Origine Perdue':                 0.90, // 99.7% larg. / 100.0% haut. du cadre (302x399)
  'Display — Astres Radieux':                 1.48, // 61.2% larg. / 82.5% haut. du cadre (399x399)
  'Display — Stars Étincelantes':             1.61, // 56.6% larg. / 74.9% haut. du cadre (399x399)
  'Display — Poing de Fusion':                1.21, // 76.2% larg. / 100.0% haut. du cadre (399x399)
  'Display — Évolution Céleste':              1.48, // 61.2% larg. / 83.0% haut. du cadre (399x399)
  'Display — Règne de Glace':                 1.21, // 77.7% larg. / 100.0% haut. du cadre (399x399)
  'Display — Styles de combat':               1.18, // 78.5% larg. / 99.9% haut. du cadre (800x800)
  'Display — Voltage Éclatant':               1.21, // 76.6% larg. / 99.9% haut. du cadre (800x800)
  'Display — Ténèbres Embrasées':             1.83, // 50.7% larg. / 65.1% haut. du cadre (800x800)
  'Display — Clash des Rebelles':             1.18, // 71.7% larg. / 87.5% haut. du cadre (2048x2048)
  'Display — Harmonie des Esprits':           1.16, // 69.5% larg. / 82.0% haut. du cadre (2048x2048)
  'Display — Primo-Choc':                     1.30, // 67.7% larg. / 87.3% haut. du cadre (2048x2048)
  'Display — Étincelles':                     1.30, // 68.0% larg. / 87.4% haut. du cadre (2048x2048)
  'Display — Tempète Plasma':                 1.30, // 67.1% larg. / 87.5% haut. du cadre (2048x2048)
  'Display — Frontières Franchies':           1.30, // 67.0% larg. / 87.5% haut. du cadre (2048x2048)
  'Display — Dragons Éxaltés':                1.20, // 68.3% larg. / 87.4% haut. du cadre (2048x2048)
  'Display — Explorateurs Obscurs':           1.22, // 66.5% larg. / 85.4% haut. du cadre (2048x2048)
  'Display — Destinées Futures':              1.20, // 68.5% larg. / 86.6% haut. du cadre (2048x2048)
  'Display — Nobles Victoires':               1.22, // 65.7% larg. / 86.6% haut. du cadre (2048x2048)
  'Display — Noir & Blanc':                   1.15, // 66.8% larg. / 87.4% haut. du cadre (2048x2048)
  'Display — HeartGold SoulSilver':           1.32, // 66.0% larg. / 87.1% haut. du cadre (2048x2048)
  'Display — Pouvoirs Émergents':             0.85, // 99.5% larg. / 99.7% haut. du cadre (800x1062)
  'Display — Triomphant':                     1.24, // 64.1% larg. / 84.7% haut. du cadre (2048x2048)
  'Display — Indomptable':                    1.02, // 96.8% larg. / 98.1% haut. du cadre (968x1275) — photo joshscards.com
  'Display — Déchaînement':                   1.15, // 73.4% larg. / 97.0% haut. du cadre (500x500) — photo joshscards.com
  'Display — EX Île des Dragons':             0.95, // 98.8% larg. / 100.0% haut. du cadre (1024x927)
  'Display — EX Gardiens de Cristal':         0.83, // 99.4% larg. / 100.0% haut. du cadre (1024x905)
  'Display — EX Fantômes Holon':              0.92, // 96.5% larg. / 99.7% haut. du cadre (710x581)
  'Display — EX Créateurs de légendes':       0.95, // 100.0% larg. / 99.9% haut. du cadre (1024x924)
  'Display — EX Espèces Delta':               1.00, // 96.2% larg. / 96.6% haut. du cadre (450x411)
  'Display — EX Forces Cachées':              1.64, // 67.3% larg. / 54.9% haut. du cadre (1080x1080)
  'Display — EX Émeraude':                    0.95, // 100.0% larg. / 100.0% haut. du cadre (1024x935)
  'Display — EX Deoxys':                      0.97, // 99.4% larg. / 99.6% haut. du cadre (777x716)
  'Display — EX Rouge Feu & Vert Feuille':    0.98, // 98.8% larg. / 99.6% haut. du cadre (1024x975)
  'Display — EX Gardiens du Pouvoir':         0.93, // 100.0% larg. / 100.0% haut. du cadre (550x489)
  'Display — Set de Base':                    1.71, // 65.1% larg. / 52.3% haut. du cadre (1080x1080)
  'Display — Jungle':                         1.71, // 56.8% larg. / 53.7% haut. du cadre (3024x2715)
  'Display — Fossile':                        1.68, // 65.0% larg. / 39.4% haut. du cadre (3024x4032)
  'Display — Team Rocket':                    1.75, // 61.5% larg. / 53.2% haut. du cadre (1080x1080)
  'Display — Neo Genesis':                    1.62, // 67.3% larg. / 56.6% haut. du cadre (1080x1080)
  'Display — Neo Discovery':                  1.74, // 62.3% larg. / 53.2% haut. du cadre (1080x1080)
  'Display — Neo Revelation':                 1.75, // 61.8% larg. / 52.9% haut. du cadre (1080x1080)
  'Display — Neo Destiny':                    1.71, // 57.6% larg. / 53.0% haut. du cadre (3024x2715)
  'Display — Expedition':                     1.71, // 63.1% larg. / 53.8% haut. du cadre (1080x1080)
  'Display — Aquapolis':                      1.71, // 64.0% larg. / 52.9% haut. du cadre (1080x1080)
  'Display — EX Rubis & Saphir':              1.71, // 63.7% larg. / 53.2% haut. du cadre (1080x1080)
  'Display — EX Tempête de sable':            1.71, // 61.5% larg. / 55.5% haut. du cadre (1080x1080)
  'Display — EX Dragon':                      1.67, // 66.2% larg. / 53.8% haut. du cadre (1080x1080)
  'Display — EX Team Magma vs Team Aqua':     1.71, // 61.2% larg. / 55.3% haut. du cadre (1080x1080)
  'Display — EX Légendes Oubliées':           1.02, // 94.1% larg. / 93.6% haut. du cadre (1024x937)
  'Display — Explosion Plasma':                2.65, // 36.7% larg. / 36.4% haut. du cadre (1000x1320) — photo cardport.de, grande marge blanche
  'Display — Glaciation Plasma':               2.65, // 37.0% larg. / 36.3% haut. du cadre (1000x1320) — photo cardport.de, grande marge blanche
  'Display — XY':                             1.13, // 94.2% larg. / 95.6% haut. du cadre (1001x890) — photo collectorsemporium.com
  'Display — Alliance Infaillible':           1.24, // 68.8% larg. / 87.5% haut. du cadre (2048x2048)
  'Display — Éclipse Cosmique':               1.15, // 77.6% larg. / 98.2% haut. du cadre (500x500)
  'Display — Épée et Bouclier':               1.14, // 76.6% larg. / 99.9% haut. du cadre (1000x1000)
  'Display — Duo de Choc':                    1.14, // 78.8% larg. / 99.8% haut. du cadre (500x500)
  'Display — Tonnerre Perdu':                 1.14, // 78.2% larg. / 99.8% haut. du cadre (500x500)
  'Display — Tempête Céleste':                1.14, // 78.2% larg. / 99.8% haut. du cadre (500x500)
  'Display — Lumière Interdite':              1.28, // 78.2% larg. / 99.8% haut. du cadre (500x500)
  'Display — Ultra-Prisme':                   1.28, // 78.2% larg. / 99.8% haut. du cadre (500x500)
  'Display — Invasion Carmin':                1.13, // 78.2% larg. / 99.8% haut. du cadre (500x500)
  'Display — Ombres Ardentes':                1.13, // 78.4% larg. / 99.9% haut. du cadre (732x732)
  'Display — Gardiens Ascendants':            1.13, // 78.2% larg. / 99.8% haut. du cadre (500x500)
  'Display — Soleil et Lune':                 1.21, // 73.7% larg. / 93.8% haut. du cadre (600x600)
  'Display — Évolutions':                     1.28, // 78.2% larg. / 99.8% haut. du cadre (500x500)
  'Display — Offensive Vapeur':               1.24, // 71.4% larg. / 90.8% haut. du cadre (1089x1089)
  'Display — Impact des Destins':             1.24, // 71.2% larg. / 90.8% haut. du cadre (600x600)
  'Display — Rupture Turbo':                  1.15, // 77.2% larg. / 99.8% haut. du cadre (600x600)
  'Display — Impulsion Turbo':                1.15, // 77.6% larg. / 99.0% haut. du cadre (500x500)
  'Display — Origines Antiques':              1.15, // 77.6% larg. / 99.8% haut. du cadre (500x500)
  'Display — Ciel Rugissant':                 1.15, // 77.4% larg. / 99.9% haut. du cadre (900x900)
  'Display — Vigueur Spectrale':              1.13, // 78.0% larg. / 99.8% haut. du cadre (578x578)
  'Display — Trésors Mystérieux':             1.69, // 62.6% larg. / 55.5% haut. du cadre (1080x1080)
  'Display — Merveilles Secrètes':            1.67, // 65.6% larg. / 54.5% haut. du cadre (1080x1080)
  'Display — Duels au Sommets':               1.64, // 64.0% larg. / 57.3% haut. du cadre (1080x1080)
  'Display — Aube Majestueuse':               1.69, // 62.8% larg. / 55.7% haut. du cadre (1000x1000)
  'Display — Éveil des Légendes':             1.67, // 62.6% larg. / 56.2% haut. du cadre (1080x1080)
  'Display — Tempête':                        1.69, // 62.8% larg. / 55.7% haut. du cadre (1000x1000)
  'Display — Rivaux Émergeants':              1.74, // 62.3% larg. / 53.1% haut. du cadre (1080x1080)
  'Display — Vainqueurs Suprêmes':            1.69, // 62.9% larg. / 55.6% haut. du cadre (1080x1080)
  'Display — Poings Furieux':                 1.13, // 78.2% larg. / 99.8% haut. du cadre (500x500)
  'Display — Diamant & Perle':                1.74, // 61.2% larg. / 54.7% haut. du cadre (1080x1080)
  'Display — Platine':                        1.61, // 65.6% larg. / 58.4% haut. du cadre (1080x1080)

  // ETB (hors displays)
  'ETB — Chaos Ascendant':      1.25, // aligné sur Nuit Noire
  'ETB — 151':                  0.92, // occupe 98,5 % du cadre
  'ETB — Flammes Obsidiennes':  0.95, // occupe 95,2 %
  'ETB — Évolutions à Paldea':  0.95, // occupe 95,5 %
  'ETB — Épée et Bouclier — Zacian': 1.02,
  'ETB — Majesté Des Dragons':       1.18, // occupe 76,8 % → aligné sur les 261 px voisins
  // Photos hikaru carrées (1214x1214) où la boîte n'occupe que 79-87 % du
  // cadre : sans zoom, le fond transparent sous la boîte laisse un bandeau
  // de la couleur de la carte visible entre l'image et le bouton Ajouter.
  'ETB — Destinées Radieuses Coffre Étincelant': 1.19, // 85.3% larg. / 79.5% haut.
  'ETB — Styles de combat':                      1.16, // 86.8% larg. / 82.8% haut.
  'ETB — Styles de combat — Frappe Unique':      1.15, // 87.6% larg. / 83.4% haut.
  'ETB — Règne de Glace':                        1.08, // 95.5% larg. / 86.7% haut.
  'ETB — Règne de Glace — Cavalier d\'Effroi':   1.17, // 86.1% larg. / 82.1% haut.
}

// Photos dont le fond blanc est incrusté dans l'image (les autres sont
// transparentes ou déjà accordées au fond de carte). En les réduisant, ce fond
// laisserait un rectangle blanc visible : `multiply` le fond dans la carte.
export const ETB_BOX_WHITE_BG = new Set([
  'ETB — 30e Anniversaire', // photo UltraJeux sur fond blanc
  'ETB — Évolutions à Paldea',
  'ETB — Épée et Bouclier — Zacian', // photos UltraJeux sur fond blanc
  'ETB — Majesté Des Dragons',
  'Display — Explosion Plasma', // photo cardport.de sur fond blanc
  'Display — Glaciation Plasma', // photo cardport.de sur fond blanc
  'Display — XY', // photo collectorsemporium.com sur fond blanc
  'Display — Indomptable', // photo joshscards.com sur fond blanc
  'Display — Déchaînement', // photo joshscards.com sur fond blanc
  // Displays : chez blazingtail, 15 photos sur 22 sont des JPEG à fond blanc,
  // les 7 autres des PNG transparents qui se fondent déjà d'eux-mêmes.
  'Display — Nuit Noire',
  'Display — Flammes Fantasmagoriques',
  'Display — Méga-Évolution',
  'Display — Rivalités Destinées',
  'Display — Aventures Ensemble',
  'Display — Étincelles Déferlantes',
  'Display — Mascarade Crépusculaire',
  'Display — Faille Paradoxe',
  'Display — Flammes Obsidiennes',
  'Display — Écarlate et Violet',
  'Display — Tempête Argentée',
  'Display — Origine Perdue',
  'Display — Stars Étincelantes',
  'Display — Poing de Fusion',
  'Display — Règne de Glace',
  'Display — Éclipse Cosmique', // photos UltraJeux sur fond blanc
  'Display — Épée et Bouclier',
  'Display — Duo de Choc',
  'Display — Tonnerre Perdu',
  'Display — Tempête Céleste',
  'Display — Lumière Interdite',
  'Display — Ultra-Prisme',
  'Display — Invasion Carmin',
  'Display — Ombres Ardentes',
  'Display — Gardiens Ascendants',
  'Display — Soleil et Lune',
  'Display — Évolutions',
  'Display — Impact des Destins',
  'Display — Rupture Turbo',
  'Display — Impulsion Turbo',
  'Display — Origines Antiques',
  'Display — Vigueur Spectrale',
  'Display — Offensive Vapeur',
  'Display — Ciel Rugissant',
  'Display — Poings Furieux',
  'Display — Pouvoirs Émergents',
  // Bundles : photos de caisse "Display de 10 Bundles" sur fond blanc studio.
  'Bundle — 151',
  'Bundle — Destinées de Paldea',
  'Bundle — Fable Nébuleuse',
  'Bundle — Évolutions Prismatiques',
  'Bundle — Foudre Noire',
  'Bundle — Flamme Blanche',
  'Bundle — Héros Transcendants',
  // Mini Tins : photos de caisse "Display de 10 (ou 8) Mini-Tins" sur fond
  // blanc studio (une seule, légèrement rosée, mais assez claire pour le
  // même traitement — Flammes Obsidiennes / Faille Paradoxe).
  'Mini Tin — 151',
  'Mini Tin — Destinées de Paldea',
  'Mini Tin — Flammes Obsidiennes',
  'Mini Tin — Faille Paradoxe',
  'Mini Tin — Fable Nébuleuse',
  'Mini Tin — Évolutions Prismatiques',
  'Mini Tin — Foudre Noire',
  'Mini Tin — Flamme Blanche',
  'Mini Tin — Méga-Évolution',
  'Mini Tin — Héros Transcendants',
  'Mini Tin — Équilibre Parfait',
  'Mini Tin — Chaos Ascendant',
  'Mini Tin — XY Évolutions',    // photo guizettefamily sur fond blanc (display combiné "Pouvoir de Kanto")
  'Mini Tin — Origine Perdue',    // idem
  'Mini Tin — Célébrations',      // photo pokemagic sur fond blanc
  // Kit AP : photos studio fond blanc (mêmes sources que Bundle — 151 etc.).
  // Couronne Stellaire (fond illustré) et Aventures Ensemble (fond rose uni
  // Hikaru) exclues, comme leurs équivalents Bundle.
  'Kit AP — 151',
  'Kit AP — Destinées de Paldea',
  'Kit AP — Forces Temporelles',
  'Kit AP — Mascarade Crépusculaire',
  'Kit AP — Fable Nébuleuse',
  'Kit AP — Étincelles Déferlantes',
  'Kit AP — Évolutions Prismatiques',
  'Kit AP — Rivalités Destinées',
  'Kit AP — Couronne Stellaire',
  'Kit AP — Foudre Noire',
  'Kit AP — Flamme Blanche',
  'Kit AP — Héros Transcendants',
  'Kit AP — Équilibre Parfait',
  'Kit AP — Méga-Évolution',
  'Kit AP — Flammes Fantasmagoriques',
  'Kit AP — Chaos Ascendant',
  // Tripack : photos studio UltraJeux sur fond blanc (blisters classiques ET
  // les 3 coffrets rigides "Collection avec Pin's" sm3.5/sm7.5/sm115, dont le
  // fond de photo produit est également blanc). Exclues : les coffrets
  // rigides "Collection avec Pin's"/"Collection Autocollant Réajustable" plus
  // récents dont le fond de photo est illustré/à motif (swsh3.5, swsh4.5,
  // swsh10.5, swsh12.5, sv08.5, sv10.5b, sv10.5w, me02.5), Destinées de
  // Paldea (photo monpokestore à fond illustré) et Fable Nébuleuse (seule
  // exception parmi les blisters classiques : fond noir à motif jusqu'aux
  // bords, pas blanc).
  'Tripack — Soleil et Lune',
  'Tripack — Gardiens Ascendants',
  'Tripack — Légendes Brillantes',
  'Tripack — Invasion Carmin',
  'Tripack — Ultra-Prisme',
  'Tripack — Lumière Interdite',
  'Tripack — Majesté Des Dragons',
  'Tripack — Tonnerre Perdu',
  'Tripack — Duo de Choc',
  'Tripack — Alliance Infaillible',
  'Tripack — Destinées Occultes',
  'Tripack — Éclipse Cosmique',
  'Tripack — Épée et Bouclier',
  'Tripack — Clash des Rebelles',
  'Tripack — Ténèbres Embrasées',
  'Tripack — Voltage Éclatant',
  'Tripack — Styles de combat',
  'Tripack — Règne de Glace',
  'Tripack — Évolution Céleste',
  'Tripack — Poing de Fusion',
  'Tripack — Stars Étincelantes',
  'Tripack — Astres Radieux',
  'Tripack — Origine Perdue',
  'Tripack — Tempête Argentée',
  'Tripack — Écarlate et Violet',
  'Tripack — Évolutions à Paldea',
  'Tripack — Flammes Obsidiennes',
  'Tripack — Faille Paradoxe',
  'Tripack — Forces Temporelles',
  'Tripack — Mascarade Crépusculaire',
  'Tripack — Couronne Stellaire',
  'Tripack — Étincelles Déferlantes',
  'Tripack — Aventures Ensemble',
  'Tripack — Rivalités Destinées',
  'Tripack — Méga-Évolution',
  'Tripack — Flammes Fantasmagoriques',
  'Tripack — Équilibre Parfait',
  'Tripack — Chaos Ascendant',
  'Tripack — Nuit Noire',
  // XY : seuls Ciel Rugissant/Origines Antiques/Impulsion Turbo/Rupture
  // Turbo/Impact des Destins ont une vraie photo studio à fond blanc.
  // XY/Étincelles/Vigueur Spectrale/Primo-Choc ont un visuel plein cadre
  // (motif géométrique coloré jusqu'aux bords, sans fond blanc), Évolutions a
  // un fond bleu nuit illustré plein cadre, et Poings Furieux (coffret rigide
  // "Pack Nemelios") a un packaging rouge/orange plein cadre — tous exclus.
  'Tripack — Ciel Rugissant',
  'Tripack — Origines Antiques',
  'Tripack — Impulsion Turbo',
  'Tripack — Rupture Turbo',
  'Tripack — Impact des Destins',
  // Coffret 4 Boosters : toutes les photos UltraJeux retenues sont des JPEG
  // (donc fond blanc incrusté, pas de transparence) sur fond blanc studio.
  'Coffret — Faille Paradoxe',
  'Coffret — Forces Temporelles',
  'Coffret — Mascarade Crépusculaire',
  'Coffret — Couronne Stellaire',
  'Coffret — Étincelles Déferlantes',
  'Coffret — Aventures Ensemble',
  'Coffret — Rivalités Destinées',
  'Coffret — 151',
  'Coffret — Destinées de Paldea',
  'Coffret — Foudre Noire',
  'Coffret — Flamme Blanche',
  'Coffret — Méga-Évolution',
  'Coffret — Héros Transcendants',
  // Ère Soleil et Lune (sm) : mêmes réserves que ci-dessus, uniquement les
  // photos à fond blanc studio retenues (Ombres Ardentes, Tonnerre Perdu et
  // Harmonie des Esprits ont un visuel plein cadre coloré, exclus).
  'Coffret — Soleil et Lune',
  'Coffret — Gardiens Ascendants',
  'Coffret — Légendes Brillantes',
  'Coffret — Invasion Carmin',
  'Coffret — Ultra-Prisme',
  'Coffret — Alliance Infaillible — Tortank-GX',
  'Coffret — Destinées Occultes',
  // g1 (Générations) : gamme "Collection Rouge & Bleu", 4 photos UltraJeux
  // (JPEG fond blanc studio comme les autres coffrets ci-dessus).
  'Coffret — Générations — Dracaufeu-EX',
  'Coffret — Générations — Tortank-EX',
  'Coffret — Générations — Florizarre-EX',
  'Coffret — Générations — Pikachu-EX',
  // Noir et Blanc : aucune des 6 photos UltraJeux retenues n'a de fond
  // blanc — chacune a un visuel plein cadre illustré propre au set (noir/
  // blanc partagé, motif hexagonal doré, jungle, banquise, plasma, flammes
  // rayées) — toutes exclues de ce Set.
  // Pokébox : toutes les photos UltraJeux retenues sont des JPEG (donc fond
  // blanc incrusté, pas de transparence) sur fond blanc studio, comme les
  // Coffret UltraJeux ci-dessus.
  'Pokébox — Écarlate et Violet — Miraidon-ex',
  'Pokébox — Écarlate et Violet — Koraidon-ex',
  'Pokébox — Évolutions à Paldea — Miascarade-ex',
  'Pokébox — Évolutions à Paldea — Flâmigator-ex',
  'Pokébox — Évolutions à Paldea — Palmaval-ex',
  'Pokébox — Destinées de Paldea — Dracaufeu-ex',
  'Pokébox — Destinées de Paldea — Fort-Ivoire-ex',
  'Pokébox — Destinées de Paldea — Roue-de-Fer-ex',
  'Pokébox — Forces Temporelles — Serpente-Eau-ex',
  'Pokébox — Forces Temporelles — Vert-de-Fer-ex',
  'Pokébox — Forces Temporelles — Roc-de-Fer-ex',
  'Pokébox — Forces Temporelles — Chef-de-Fer-ex',
  'Pokébox — Forces Temporelles — Feu-Perçant-ex',
  'Pokébox — Forces Temporelles — Ire-Foudre-ex',
  'Pokébox — Étincelles Déferlantes — Dialga-ex',
  'Pokébox — Étincelles Déferlantes — Kyogre-ex',
  'Pokébox — Étincelles Déferlantes — Xerneas-ex',
  'Pokébox — Aventures Ensemble — Zacian-ex',
  'Pokébox — Aventures Ensemble — Koraidon-ex',
  'Pokébox — Rivalités Destinées — Nidoking-ex',
  'Pokébox — Rivalités Destinées — Mewtwo-ex',
  'Pokébox — Flammes Fantasmagoriques — Méga-Dracaufeu X-ex',
  'Pokébox — Flammes Fantasmagoriques — Méga-Dracaufeu Y-ex',
  'Pokébox — Chaos Ascendant — Méga-Ectoplasma-ex',
  'Pokébox — Chaos Ascendant — Méga-Mélodelfe-ex',
  'Pokébox — Héros Transcendants — Méga-Dracolosse EX',
  'Pokébox — Héros Transcendants — Méga-Darkrai EX',
  'Pokébox — Héros Transcendants — Méga-Zeraora EX',
  // Deuxième passe (Platine → Plasma) : même situation, JPEG UltraJeux sur
  // fond blanc studio.
  'Pokébox — Platine — Dialga NIV.X',
  'Pokébox — Platine — Shaymin NIV.X',
  'Pokébox — Rivaux Émergeants',
  'Pokébox — Vainqueurs Suprêmes',
  'Pokébox — Noir & Blanc',
  'Pokébox — Nobles Victoires',
  'Pokébox — Destinées Futures',
  'Pokébox — Explorateurs Obscurs',
  'Pokébox — Dragons Éxaltés',
  'Pokébox — Frontières Franchies',
  'Pokébox — Tempète Plasma',
  'Pokébox — Glaciation Plasma',
  // Cinquième passe (Épée et Bouclier) : image Poképédia Zacian-V exportée en
  // PNG opaque (pas de canal alpha, fond blanc cuit dans le fichier — à la
  // différence des autres PNG Poképédia/pokemoncarte de cette même passe,
  // qui ont un canal alpha transparent et n'ont pas besoin de ce traitement)
  // + photos pokemoncarte.com JPEG (donc fond blanc incrusté, même situation
  // que les JPEG UltraJeux ci-dessus).
  'Pokébox — Évolution Céleste — Aquali-V', // photo pokemoncarte.com sur fond blanc
  'Pokébox — Pokémon GO — Pikachu', // idem
  'Pokébox — Ténèbres Embrasées',
  'Pokébox — La Voie du Maître',
  'Pokébox — Styles de combat',
  'Pokébox — Astres Radieux',
  'Pokébox — Origine Perdue',
  'Pokébox — Zénith Suprême — Électhor de Galar',
  // Duo Pack g1 Générations — Collection Pokémon Fabuleux : les 10 photos
  // UltraJeux retenues sont des JPEG carrés à fond blanc studio uni (mesuré
  // 251-255 sur chaque canal aux 4 coins), comme les autres catégories
  // ci-dessus. Les 38 autres Duo Pack déjà en base ont des photos de blister
  // cadrées bord à bord sans fond blanc identifiable (pas dans ce Set).
  'Duo Pack — Générations — Mew',
  'Duo Pack — Générations — Celebi',
  'Duo Pack — Générations — Jirachi',
  'Duo Pack — Générations — Darkrai',
  'Duo Pack — Générations — Arceus',
  'Duo Pack — Générations — Manaphy',
  'Duo Pack — Générations — Shaymin',
  'Duo Pack — Générations — Victini',
  'Duo Pack — Générations — Genesect',
  'Duo Pack — Générations — Keldeo',
  // UPC (Ultra-Premium Collection) : les 7 photos UltraJeux retenues sont
  // toutes des JPEG carrés (1000x1000) sur fond blanc studio, cadrage en
  // perspective 3/4 avec marges haut/bas (cf. UPC_BOX_ZOOM pour le détail des
  // ratios mesurés).
  'UPC — Célébrations 25 Ans — Pikachu et Dracaufeu',
  'UPC — Dracaufeu',
  'UPC — Mew-ex',
  'UPC — Amphinobi-ex',
  'UPC — Terapagos-ex',
  'UPC — Méga-Dracaufeu X-ex',
  'UPC — Évolutions Prismatiques — Évoli-ex',
])

// Couleurs et noms de série selon le préfixe du setId TCGdex
const SERIE_BY_PREFIX = {
  sv:    { name: 'Écarlate et Violet',       bg: 'bg-red-50' },
  swsh:  { name: 'Épée et Bouclier',         bg: 'bg-blue-50' },
  sm:    { name: 'Soleil et Lune',           bg: 'bg-yellow-50' },
  me:    { name: 'Méga-Évolution',           bg: 'bg-purple-50' },
  cel:   { name: 'Célébrations',             bg: 'bg-amber-50' },
  xy:    { name: 'XY',                       bg: 'bg-green-50' },
  bw:    { name: 'Noir et Blanc',            bg: 'bg-gray-100' },
  dp:    { name: 'Diamant et Perle',         bg: 'bg-blue-100' },
  hgss:  { name: 'HeartGold & SoulSilver',   bg: 'bg-yellow-100' },
  pl:    { name: 'Platine',                  bg: 'bg-zinc-100' },
  ex:    { name: 'EX',                       bg: 'bg-orange-50' },
  neo:   { name: 'Néo',                      bg: 'bg-teal-50' },
  ecard: { name: 'E-Card',                   bg: 'bg-emerald-50' },
  base:  { name: 'Wizards',                  bg: 'bg-gray-50' },
}

// Logo représentatif de chaque bloc, pris sur son tout premier set (celui de
// TCGdex — pas toujours disponible : base1 (Set de Base) n'a pas de logo,
// remplacé par base2 (Jungle)). Même ordre du plus récent au plus ancien que
// SERIE_BY_PREFIX, pour l'onglet Promo tant qu'aucun produit n'y est catalogué.
const PROMO_BLOCKS = [
  { name: 'Écarlate et Violet',     logo: 'https://assets.tcgdex.net/fr/sv/sv01/logo.png' },
  { name: 'Épée et Bouclier',       logo: 'https://assets.tcgdex.net/fr/swsh/swsh1/logo.png' },
  { name: 'Soleil et Lune',         logo: 'https://assets.tcgdex.net/fr/sm/sm1/logo.png' },
  { name: 'Méga-Évolution',         logo: 'https://assets.tcgdex.net/fr/me/me01/logo.png' },
  { name: 'Célébrations',           logo: 'https://assets.tcgdex.net/fr/swsh/cel25/logo.png' },
  { name: 'XY',                     logo: 'https://assets.tcgdex.net/fr/xy/xy1/logo.png' },
  { name: 'Noir et Blanc',          logo: 'https://assets.tcgdex.net/fr/bw/bw1/logo.png' },
  { name: 'Diamant et Perle',       logo: 'https://assets.tcgdex.net/fr/dp/dp1/logo.png' },
  { name: 'HeartGold & SoulSilver', logo: 'https://assets.tcgdex.net/fr/hgss/hgss1/logo.png' },
  { name: 'Platine',                logo: 'https://assets.tcgdex.net/fr/pl/pl1/logo.png' },
  { name: 'EX',                     logo: 'https://assets.tcgdex.net/fr/ex/ex1/logo.png' },
  { name: 'Néo',                    logo: 'https://assets.tcgdex.net/fr/neo/neo1/logo.png' },
  { name: 'E-Card',                 logo: 'https://assets.tcgdex.net/fr/ecard/ecard1/logo.png' },
  { name: 'Wizards',                logo: 'https://assets.tcgdex.net/fr/base/base2/logo.png' },
]

function getSerieInfo(setId) {
  if (!setId) return null
  const prefix = setId.match(/^([a-z]+)/)?.[1]
  return SERIE_BY_PREFIX[prefix] || null
}

function ProductCard({ item, onSetClick, onPreview, token, onLogin, owned }) {
  // phase 0 = logo FR (DB ou construit), phase 1 = logo EN construit, phase 2 = emoji
  const [logoPhase, setLogoPhase] = useState(0)

  const mapped = ETB_LOGO_MAP[item.nom]
  // Les deux catégories ont leur propre table de photos ; à défaut, la carte
  // retombe sur le logo de la série via les phases suivantes.
  const boxPhoto = ETB_BOX_MAP[item.nom] || DISPLAY_BOX_MAP[item.nom] || BUNDLE_BOX_MAP[item.nom] || MINITIN_BOX_MAP[item.nom] || KITAP_BOX_MAP[item.nom] || TRIPACK_BOX_MAP[item.nom] || COFFRET_BOX_MAP[item.nom] || POKEBOX_BOX_MAP[item.nom] || DUOPACK_BOX_MAP[item.nom] || UPC_BOX_MAP[item.nom]
  const boxZoom = ETB_BOX_ZOOM[item.nom] || BUNDLE_BOX_ZOOM[item.nom] || MINITIN_BOX_ZOOM[item.nom] || KITAP_BOX_ZOOM[item.nom] || COFFRET_BOX_ZOOM[item.nom] || POKEBOX_BOX_ZOOM[item.nom] || DUOPACK_BOX_ZOOM[item.nom] || UPC_BOX_ZOOM[item.nom]
  const boxWhiteBg = ETB_BOX_WHITE_BG.has(item.nom)
  const boxMirrored = DISPLAY_BOX_MIRRORED.has(item.nom)
  const boxUpsideDown = ROTATE_180.has(item.nom)

  // Zoom et redressement se cumulent : un seul `transform` peut être appliqué,
  // les poser séparément ferait que le second écrase le premier.
  const boxTransform = [
    boxZoom ? `scale(${boxZoom})` : null,
    boxMirrored ? 'scaleX(-1)' : null,
    boxUpsideDown ? 'rotate(180deg)' : null,
  ].filter(Boolean).join(' ') || null
  const setId = item.tcg_set_id || (mapped ? setIdFromLogo(mapped.logo) : null)
  const serie = getSerieInfo(setId)

  // phase 0 = photo boîte officielle, phase 1 = logo FR (DB ou construit), phase 2 = logo EN, phase 3 = emoji
  const logoSrc = logoPhase === 0
    ? (boxPhoto || item.image_url || mapped?.logo || logoUrlFromSetId(setId, 'fr'))
    : logoPhase === 1
    ? (item.image_url || mapped?.logo || logoUrlFromSetId(setId, 'fr'))
    : logoPhase === 2
    ? logoUrlFromSetId(setId, 'en')
    : null

  function handleImgError() {
    // si phase 0 sans photo boîte → sauter directement au logo EN (phase 2)
    setLogoPhase(p => (p === 0 && !boxPhoto) ? 2 : p + 1)
  }

  function handleClick() {
    if (onPreview && boxPhoto) {
      onPreview({ nom: item.nom, image: logoSrc })
    } else if (setId && onSetClick) {
      onSetClick(setId, item.nom.replace(/^(ETB — |Display — )/, ''), logoSrc)
    }
  }
  const clickable = (onPreview && boxPhoto) || setId

  return (
    <div
      className={`bg-white border-2 border-gray-200 rounded-xl overflow-hidden transition-colors flex flex-col ${clickable ? 'cursor-pointer hover:border-poke-dark hover:shadow-md' : ''}`}
      onClick={clickable ? handleClick : undefined}
    >
      {/* Hauteur du cadre : les displays sont calées en h-full sur cette valeur
          puis zoomées (ETB_BOX_ZOOM) pour une taille perçue homogène entre
          elles ; l'augmenter les agrandit toutes proportionnellement, sans
          changer leur taille relative les unes par rapport aux autres. */}
      <div className={`h-[20rem] flex items-center justify-center overflow-hidden ${serie ? serie.bg : 'bg-gray-50'}`}>
        {logoSrc ? (
          <img
            src={logoSrc}
            alt={item.nom}
            className={boxPhoto && logoPhase === 0
              // fond blanc → `multiply` l'efface ; l'ombre portée suivrait le
              // rectangle de l'image plutôt que la boîte, donc on l'omet
              ? `h-full w-auto object-contain ${boxWhiteBg ? 'mix-blend-multiply' : 'drop-shadow-lg'}`
              : 'w-full h-auto'}
            style={boxTransform && boxPhoto && logoPhase === 0 ? { transform: boxTransform } : undefined}
            loading="lazy"
            onError={handleImgError}
          />
        ) : (
          <div className="flex items-center justify-center text-gray-300">
            <span className="text-5xl">{item.categorie === 'ETB' ? '🎁' : '📦'}</span>
          </div>
        )}
      </div>

      <div className="p-3 flex flex-col gap-0.5 flex-1">
        <div className="flex items-center justify-between gap-1">
          {serie && <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">{serie.name}</span>}
          {item.annee && <span className="text-[10px] text-gray-400 font-semibold ml-auto">{item.annee}</span>}
        </div>
        <p className="font-bold text-sm leading-snug">
          {item.nom.replace(/^(ETB — |Display — )/, '')}
        </p>

        {/* `logoSrc` est l'image réellement affichée : ce que l'utilisateur
            voit est donc ce qui sera enregistré dans sa collection. */}
        <div className="mt-2">
          <AddToCollectionButton
            token={token}
            onLogin={onLogin}
            owned={owned}
            payload={{ nom: item.nom, type: 'scelle', image: logoSrc }}
          />
        </div>
      </div>
    </div>
  )
}

const EXTRA_ETBS = [
  { id: 'extra-swsh1-2', nom: 'ETB — Épée et Bouclier — Zacian',            categorie: 'ETB', tcg_set_id: 'swsh1', annee: 2020, image_url: null },
  { id: 'extra-swsh5-2', nom: 'ETB — Styles de combat — Frappe Unique',      categorie: 'ETB', tcg_set_id: 'swsh5', annee: 2021, image_url: null },
  { id: 'extra-swsh6-2', nom: 'ETB — Règne de Glace — Cavalier d\'Effroi',   categorie: 'ETB', tcg_set_id: 'swsh6', annee: 2021, image_url: null },
  { id: 'extra-swsh7-2', nom: 'ETB — Évolution Céleste — Évoli',              categorie: 'ETB', tcg_set_id: 'swsh7', annee: 2021, image_url: null },
  { id: 'extra-me01-2',  nom: 'ETB — Méga-Évolution — Méga-Lucario',           categorie: 'ETB', tcg_set_id: 'me01',  annee: 2025, image_url: null },
  { id: 'extra-sv1-2',   nom: 'ETB — Écarlate et Violet — Miraidon',          categorie: 'ETB', tcg_set_id: 'sv01',  annee: 2023, image_url: null },
  { id: 'extra-sv4-2',   nom: 'ETB — Faille Paradoxe — Rugissement de Lune', categorie: 'ETB', tcg_set_id: 'sv04',  annee: 2023, image_url: null },
  { id: 'extra-sv5-2',   nom: 'ETB — Forces Temporelles — Phyllali de Fer',  categorie: 'ETB', tcg_set_id: 'sv05',  annee: 2024, image_url: null },
]

function TabPanel({ categorie, onSetClick, token, onLogin }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [findingImages, setFindingImages] = useState(false)
  const [imgMsg, setImgMsg] = useState(null)
  // Coffret : la photo montre le contenu réel (boosters, promo, jouets) —
  // cliquer zoome dessus plutôt que d'ouvrir les cartes du set, qui
  // n'inclueraient ni la promo exclusive ni les accessoires de la boîte.
  const [previewItem, setPreviewItem] = useState(null)
  // Noms déjà possédés (scellés) : survit à un rechargement, contrairement au
  // seul état local du bouton d'ajout.
  const [ownedNames, setOwnedNames] = useState(new Set())

  useEffect(() => {
    setItems([])
    setLoading(true)
    setSearch('')
    setImgMsg(null)
    fetch(`${API}/api/catalogue?categorie=${categorie}`)
      .then(r => r.json())
      .then(setItems)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [categorie])

  useEffect(() => {
    if (!token) { setOwnedNames(new Set()); return }
    fetch(`${API}/api/items`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(items => setOwnedNames(new Set(
        items.filter(i => i.type === 'scelle').map(i => i.nom)
      )))
      .catch(() => setOwnedNames(new Set()))
  }, [token])

  async function handleFindImages() {
    setFindingImages(true)
    setImgMsg(null)
    try {
      const res = await fetch(`${API}/api/catalogue/find-images`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categorie }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erreur.')
      setImgMsg(`✅ ${data.updated ?? 0} image(s) mise(s) à jour.`)
      const r2 = await fetch(`${API}/api/catalogue?categorie=${categorie}`)
      setItems(await r2.json())
    } catch (err) {
      setImgMsg(`❌ ${err.message}`)
    } finally {
      setFindingImages(false)
    }
  }

  const allItems = (() => {
    if (categorie !== 'ETB') return items
    const result = []
    for (const item of items) {
      result.push(item)
      EXTRA_ETBS.forEach(e => { if (e.tcg_set_id === item.tcg_set_id) result.push(e) })
    }
    return result
  })()
  const filtered = allItems.filter(i => {
    const q = search.trim().toLowerCase()
    return !q || i.nom.toLowerCase().includes(q)
  })

  const withImg = items.filter(i => i.image_url).length

  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-3 mb-5 items-start sm:items-center">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={`Rechercher un ${categorie}...`}
          className="flex-1 px-4 py-2.5 rounded-full border-2 border-gray-300 focus:border-poke-dark outline-none text-sm"
        />
        <div className="flex flex-col items-end gap-1 shrink-0">
          <button
            onClick={handleFindImages}
            disabled={findingImages}
            className="px-4 py-2 rounded-full border-2 border-poke-dark bg-poke-yellow font-bold text-sm cursor-pointer disabled:opacity-60 hover:bg-yellow-300 transition-colors whitespace-nowrap"
          >
            {findingImages ? '⏳ Recherche images...' : '🖼️ Trouver images officielles'}
          </button>
          {items.length > 0 && (
            <span className="text-xs text-gray-400">{withImg}/{items.length} avec image</span>
          )}
        </div>
      </div>

      {imgMsg && <p className="text-center text-sm font-semibold mb-4">{imgMsg}</p>}

      {loading && <p className="text-center text-gray-500 my-10">Chargement...</p>}

      {!loading && filtered.length === 0 && (
        <div className="text-center my-12 text-gray-400">
          {categorie === 'Promo' ? (
            <>
              <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4 max-w-3xl mx-auto mb-4">
                {PROMO_BLOCKS.map(b => (
                  <img key={b.name} src={b.logo} alt={b.name} title={b.name} className="h-12 w-auto object-contain" />
                ))}
              </div>
              <p className="font-semibold text-gray-600">Aucune promo cataloguée pour l'instant</p>
            </>
          ) : (
            <>
              <p className="text-4xl mb-3">{categorie === 'ETB' ? '🎁' : categorie === 'Bundle' ? '🎒' : '📦'}</p>
              <p className="font-semibold text-gray-600">
                {search ? 'Aucun résultat' : `Aucun ${categorie} trouvé`}
              </p>
            </>
          )}
          {!search && (
            <p className="text-sm mt-1">Exécutez <code className="bg-gray-100 px-1 rounded">node server/seed-catalogue.js</code> pour peupler le catalogue.</p>
          )}
        </div>
      )}

      {/* La grille déborde de <main> (max-w-5xl) pour occuper toute la largeur
          de la fenêtre : sans cela, 5 colonnes réduiraient les cartes à
          179 px et rogneraient les photos d'ETB, dont la hauteur est fixe
          (h-72). Recentrage par marge, jamais par `transform`, qui
          casserait le positionnement des enfants `fixed`. Une 6e colonne
          prend le relais au-delà de 1536px pour éviter des cartes trop
          larges sur très grand écran. */}
      <div className="[--bleed:calc(100vw_-_3rem)] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-5">
        {filtered.map(item => (
          <ProductCard
            key={item.id}
            item={item}
            onSetClick={onSetClick}
            onPreview={(categorie === 'Coffret' || categorie === 'Pokébox' || categorie === 'Duo Pack' || categorie === 'UPC') ? setPreviewItem : undefined}
            token={token}
            onLogin={onLogin}
            owned={ownedNames.has(item.nom)}
          />
        ))}
      </div>

      {previewItem && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={() => setPreviewItem(null)}>
          <div className="bg-white rounded-2xl p-4 max-w-lg w-full shadow-xl" onClick={e => e.stopPropagation()}>
            <img src={previewItem.image} alt={previewItem.nom} className="w-full rounded-lg object-contain max-h-[75vh]" />
            <p className="mt-3 text-center font-bold text-sm">{previewItem.nom.replace(/^(Coffret|Pokébox) — /, '')}</p>
            <button onClick={() => setPreviewItem(null)} className="mt-3 w-full py-2 rounded-full border-2 border-poke-dark font-bold hover:bg-gray-50">Fermer</button>
          </div>
        </div>
      )}
    </div>
  )
}

const TABS = [
  { key: 'ETB',     label: 'ETB',     emoji: '🎁', title: 'Elite Trainer Box' },
  { key: 'Display', label: 'Display', emoji: '📦', title: 'Displays' },
  { key: 'Bundle',  label: 'Bundle',  emoji: '🎒', title: 'Bundles' },
  { key: 'Mini Tin', label: 'Mini Tin', emoji: '🥫', title: 'Mini Tins' },
  { key: 'Kit AP',   label: 'Kit AP',   emoji: '🧃', title: 'Kit AP' },
  { key: 'Tripack',  label: 'Tripack',  emoji: '🎴', title: 'Tripacks' },
  { key: 'Coffret',  label: 'Coffret',  emoji: '💎', title: 'Coffrets' },
  { key: 'Pokébox',  label: 'Pokébox',  emoji: '🛢️', title: 'Pokébox' },
  { key: 'Duo Pack', label: 'Duo Pack', emoji: '✌️', title: 'Duo Pack' },
  { key: 'UPC',      label: 'UPC',      emoji: '👑', title: 'Ultra-Premium Collection' },
]

export default function CataloguePage({ token, onLogin }) {
  const [tab, setTab] = useState('ETB')
  const [selectedSet, setSelectedSet] = useState(null) // { setId, name, logo }
  const activeTab = TABS.find(t => t.key === tab)

  if (selectedSet) {
    return (
      <SetPage
        setId={selectedSet.setId}
        setName={selectedSet.name}
        setLogo={selectedSet.logo}
        token={token}
        onLogin={onLogin}
        onBack={() => setSelectedSet(null)}
      />
    )
  }

  function handleSetClick(setId, name, logo) {
    setSelectedSet({ setId, name, logo })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="py-4 pb-10">
      <h1 className="text-center text-3xl font-bold mb-1">
        {activeTab.emoji} {activeTab.title}
      </h1>
      <p className="text-center text-sm text-gray-400 mb-6">
        Catalogue complet depuis 1999 · du plus récent au plus ancien
      </p>

      <div className="flex justify-center gap-3 mb-6">
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-6 py-2.5 rounded-full border-2 border-poke-dark font-bold text-sm cursor-pointer transition-colors ${
              tab === t.key ? 'bg-poke-yellow' : 'bg-white hover:bg-gray-50'
            }`}
          >
            {t.emoji} {t.label}
          </button>
        ))}
      </div>

      <TabPanel key={tab} categorie={tab} onSetClick={handleSetClick} token={token} onLogin={onLogin} />
    </div>
  )
}
