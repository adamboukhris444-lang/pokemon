import { useEffect, useMemo, useState } from 'react'
import { API } from './api.js'
import TransactionsPanel from './TransactionsPanel.jsx'
import MaBourse from './MaBourse.jsx'
import { photoProduit, ETB_BOX_ZOOM, DISPLAY_BOX_MIRRORED, ETB_BOX_WHITE_BG } from './CataloguePage.jsx'
import { ETAT_OPTIONS } from './AddItemPage.jsx'
import { Stat, Segmented, Empty, Modal, Holo, CountUp, tonDe, Choix } from './ui.jsx'
import { ArticleImage, Vitrine } from './market.jsx'
import { usePhotoRecadree } from './BoiteDemiDisplay3D.jsx'
import ScanClasseur from './ScanClasseur.jsx'

// Style inspiré des badges d'état CardMarket (NM, EX, GD, PL, PO) : un code
// court + une couleur par palier, du meilleur état (vert) au plus abîmé (rouge).
const ETAT_BADGES = {
  'Near Mint': { code: 'NM', className: 'bg-emerald-100 text-emerald-700 border-emerald-300' },
  'Excellent': { code: 'EX', className: 'bg-lime-100 text-lime-700 border-lime-300' },
  'Bon état': { code: 'GD', className: 'bg-[#fff4cc] text-[#7a5b00] border-[#f0d77a]' },
  'Joué': { code: 'PL', className: 'bg-orange-100 text-orange-700 border-orange-300' },
  'Abîmé': { code: 'PO', className: 'bg-down/10 text-down border-down/30' },
  'Gradée': { code: 'GR', className: 'bg-purple-100 text-purple-700 border-purple-300' },
}
// Carte gradée dont aucune vente n'est encore relevée dans sa note : la cote de
// la carte brute serait fausse, on l'annonce donc en attente.
const coteGradeeAttendue = (item) => item.cote_source === 'catalogue:gradee_a_relever' && String(item.etat || '').startsWith('Gradée')
const TITRE_COTE_ATTENDUE = 'Aucune vente eBay française relevée pour cette note : la cote arrive avec le prochain relevé quotidien.'

const NOTES_PAR_SOCIETE = {
  PSA: ['10', '9', '8', '7'],
  CGC: ['10', '9,5', '9', '8,5'],
  BGS: ['10', '9,5', '9', '8,5'],
  PCA: ['10', '9,5', '9', '8,5'],
  'Collect Aura': ['10', '9,5', '9', '8,5'],
  SGC: ['10', '9,5', '9'],
  Ace: ['10', '9', '8'],
}
const ETAT_BADGE_EMPTY = { code: '—', className: 'bg-surface-2 text-ink-soft border-line' }

function euro(val) {
  return Number(val).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatMaj(item) {
  if (!item.cote_updated_at) return '—'
  const d = new Date(item.cote_updated_at)
  const date = d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' })
  return item.cote_source ? `${date} · ${item.cote_source}` : date
}

function SortTh({ label, field, sortBy, sortDir, onSort, className = '' }) {
  const active = sortBy === field
  return (
    <th className={`cursor-pointer select-none hover:text-ink transition-colors ${active ? 'text-ink' : ''} ${className}`}
      onClick={() => onSort(field)} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      {label}
      <span className={`ml-1 text-xs ${active ? '' : 'opacity-30'}`}>{active ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
    </th>
  )
}

function IconTable() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
      <rect x="0" y="0" width="16" height="3" rx="1"/>
      <rect x="0" y="5" width="16" height="3" rx="1"/>
      <rect x="0" y="10" width="16" height="3" rx="1"/>
    </svg>
  )
}

function IconGrid() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
      <rect x="0" y="0" width="7" height="7" rx="1"/>
      <rect x="9" y="0" width="7" height="7" rx="1"/>
      <rect x="0" y="9" width="7" height="7" rx="1"/>
      <rect x="9" y="9" width="7" height="7" rx="1"/>
    </svg>
  )
}

// Types de produits scellés, dans l'ordre du catalogue, pour les boutons de
// l'onglet Items. Le type est le début du nom (« ETB — Règne Delta »).
const TYPES_PRODUIT = [
  { value: 'ETB', label: 'ETB' }, { value: 'Display', label: 'Display' }, { value: 'Demi-Display', label: 'Demi-Display' },
  { value: 'Display Bundle', label: 'Display de bundle' }, { value: 'Bundle', label: 'Bundle' }, { value: 'Mini Tin', label: 'Display de mini tins' },
  { value: 'Mini Tin seule', label: 'Mini Tin seule' },
  { value: 'Kit AP', label: 'Kit AP' }, { value: 'Tripack', label: 'Tripack' }, { value: 'Coffret', label: 'Coffret' },
  { value: 'Pokébox', label: 'Pokébox' }, { value: 'Duo Pack', label: 'Duo Pack' }, { value: 'UPC', label: 'UPC' },
  { value: 'Autres', label: 'Autres' },
]
// Le plus long type par lequel commence le nom (« Demi-Display » avant « Display »).
function typeProduit(nom) {
  const n = String(nom || '').toLowerCase()
  const t = TYPES_PRODUIT.filter((x) => x.value !== 'Autres' && n.startsWith(x.value.toLowerCase()))
    .sort((a, b) => b.value.length - a.value.length)[0]
  return t ? t.value : 'Autres'
}

// Raretés TCGdex (françaises) regroupées pour les boutons de l'onglet Cartes.
// Une rareté inconnue ou absente (carte pas encore relue) va dans « Gold & autres ».
const GROUPES_RARETE = [
  { value: 'commune', label: 'Communes', raretes: ['Commune', 'Peu Commune', 'Rare', 'Holo Rare', 'Rare Holo', 'Sans Rareté'] },
  { value: 'ex', label: 'ex', raretes: ['Double rare', 'Ultra Rare', 'Holo Rare V', 'Holo Rare VMAX', 'Holo Rare VSTAR', 'Rare Holo LV.X', 'Mega Attack Rare'] },
  { value: 'ar', label: 'AR', raretes: ['Illustration rare', 'Shiny rare', 'Radieux Rare'] },
  // Alternatives : SAR, et V / VMAX / VSTAR / GX (Escouades comprises) alternatives,
  // repérées côté serveur (item.alternative, voir infosRarete).
  { value: 'alt', label: 'Alternatives', raretes: ['Illustration spéciale rare'] },
  { value: 'autres', label: 'Gold & autres', raretes: [] },
  // Rééditions de cartes anciennes de 30ᵉ Anniversaire (TCGdex « 30th-c-… »,
  // sans rareté) : leur propre bouton, avant tout autre classement.
  { value: 'reprint30', label: 'Reprints 30 ans', raretes: [] },
  // Cartes promo (Black Star Promos SVP, MEP, SWSH…, rareté « Promo ») : à part,
  // quelle que soit leur rareté.
  { value: 'promo', label: 'Promos', raretes: ['Promo'] },
]
// Extensions promo TCGdex (svp-…, mep-…, swshp-…).
const SET_PROMO = /^(svp|mep|swshp|smp|xyp|bwp|hgssp|dpp|np|basep|wp)-/i
// Gold : arc-en-ciel, gold et chromatiques (les alternatives sont repérées avant).
const RARETES_GOLD = ['Hyper rare', 'Méga Hyper Rare', 'Magnifique rare', 'Chromatique ultra rare', 'Shiny rare V', 'Shiny rare VMAX']
// Pokémon EX / ex / GX / V… : toujours dans « ex », quelle que soit leur rareté
// (les EX de Noir et Blanc normales sont « Rare » chez TCGdex).
const SUFFIXE_EX = /(?:^|[s-])(V|VMAX|VSTAR|V-ASTRO|V-UNION|GX|EX|ex)$/
// Bloc EX (2003-2007, sets TCGdex ex1 à ex16) : « Dracaufeu ex », avec une
// espace, et rareté « Rare » chez TCGdex.
const SET_BLOC_EX = /^ex\d/
const NOM_EX_ESPACE = /\sex$/
// Identifiant TCGdex d'une carte de galerie : « swsh11tg-TG06 », « swsh12.5gg-GG35 ».
const CARTE_GALERIE = /-(TG|GG)\d+$/i
// « Éthernatos VMAX », « Pikachu V »… : la mécanique après une espace ou un tiret.
const MECANIQUE_GALERIE = /[\s\-‐-–](V|VMAX|VSTAR|V-ASTRO|V-UNION|GX|EX|ex)$/
export function groupeRarete(carte) {
  if (/^30th-c-/.test(carte.carte_id || '')) return 'reprint30'
  if (SET_PROMO.test(carte.carte_id || '') || carte.rarete === 'Promo') return 'promo'
  if (carte.alternative) return 'alt'
  // Galeries de Dresseurs (TG, Épée et Bouclier) et Galerie de Galar (GG, Zénith
  // Suprême) : illustrations pleine carte que TCGdex note « Rare ». Ce sont les
  // AR de l'époque ; leurs V / VMAX / VSTAR restent dans « ex ».
  if (CARTE_GALERIE.test(carte.carte_id || '') && !MECANIQUE_GALERIE.test((carte.nom || '').trim())) return 'ar'
  if (GROUPES_RARETE.find((g) => g.value === 'ar').raretes.includes(carte.rarete)) return 'ar'
  if (RARETES_GOLD.includes(carte.rarete)) return 'autres'
  const nom = (carte.nom || '').trim()
  if (SUFFIXE_EX.test(nom) || NOM_EX_ESPACE.test(nom)) return 'ex'
  return GROUPES_RARETE.find((g) => g.raretes.includes(carte.rarete))?.value || 'autres'
}

// Sous-boutons de « ex » : l'époque, tirée de l'identifiant TCGdex de la carte
// (bw = Noir et Blanc, xy = XY…). Les cartes ex/EX sont réparties en trois
// sous-boutons : « ex du bloc EX », « ex normales » (sans les Méga) et
// « ex Full Art » (toutes les ex/EX full art, Méga comprises).
// Chaque carte n'est comptée que dans un sous-bouton.
const FAMILLES_EX = [
  { value: 'tous', label: 'Toutes' },
  { value: 'bloc-ex', label: 'ex du bloc EX' },
  { value: 'ex', label: 'ex normales' },
  { value: 'fa', label: 'ex Full Art' },
  { value: 'nb', label: 'EX Noir & Blanc', sets: /^(bw|dv1|bwp)/ },
  { value: 'xy', label: 'EX XY', sets: /^(xy|g1|dc1)/ },
  { value: 'gx', label: 'GX', sets: /^(sm|det1)/ },
  { value: 'v', label: 'V / VMAX / VSTAR', sets: /^(swsh|cel25|pgo)/ },
  { value: 'autres', label: 'Autres' },
]
const NOM_EX = /(?:^|[\s-])ex$/         // « ex » en minuscules (Écarlate & Violet, 30e anniversaire…)
const NOM_EX_TOUS = /(?:^|[\s-])(ex|EX)$/ // ex et EX, toutes époques
const NOM_MEGA = /^(M[ée]ga[\s-]|M-)/i  // Méga-Dracaufeu X-ex, M-Latios EX…
// Même liste que server/cartes.js (infosRarete).
const RARETES_NORMALES = new Set(['Commune', 'Peu Commune', 'Rare', 'Holo Rare', 'Rare Holo', 'Double rare', 'Holo Rare V', 'Holo Rare VMAX', 'Holo Rare VSTAR'])
export function familleEx(carte) {
  const id = carte.carte_id || ''
  const nom = (carte.nom || '').trim()
  if (SET_BLOC_EX.test(id)) return 'bloc-ex'
  // Rééditions du bloc EX dans la Collection Classique 30e Anniversaire
  // (Cizayox ex, 2006 → 30th-c-025) : seules ex du set écrites « … ex ».
  if (/^30th-c-/.test(id) && NOM_EX_ESPACE.test(nom)) return 'bloc-ex'
  // Une rareté de carte normale n'est jamais une full art, même si un ancien
  // calcul l'a marquée ainsi (Pikachu-ex n° 054 du 30e Anniversaire).
  if (carte.full_art && !RARETES_NORMALES.has(carte.rarete) && NOM_EX_TOUS.test(nom)) return 'fa'
  if (NOM_EX.test(nom) && !NOM_MEGA.test(nom)) return 'ex'
  if (NOM_MEGA.test(nom) && NOM_EX.test(nom)) return 'autres'
  return FAMILLES_EX.find((f) => f.sets?.test(id))?.value || 'autres'
}

// Sous-boutons de « Alternatives » : la mécanique, tirée de la fin du nom
// (« Mewtwo-GX », « Phyllali VMAX », « Méga-Gardevoir ex »…). Les cinq
// mécaniques restent toujours visibles ; « Autres » (dresseurs,
// Pokémon sans mécanique…) seulement s'il contient des cartes.
const FAMILLES_ALT = [
  { value: 'tous', label: 'Toutes' },
  // La mécanique peut être suivie du dresseur : « Ampibidou-ex de Mashynn ».
  // Tirets : normal, insécable (« Méga-Rayquaza‑ex ») et autres variantes.
  { value: 'ex', label: 'ex', nom: /[\s\-‐-–](ex|EX)(?=\s|$)/ },
  { value: 'gx', label: 'GX', nom: /[\s\-‐-–]GX(?=\s|$)/i },
  { value: 'vmax', label: 'VMAX', nom: /[\s\-‐-–]VMAX(?=\s|$)/i },
  { value: 'vstar', label: 'VSTAR', nom: /[\s\-‐-–](VSTAR|V-ASTRO)(?=\s|$)/i },
  { value: 'v', label: 'V', nom: /[\s\-‐-–]V(?=\s|$)/ },
  { value: 'autres', label: 'Autres' },
]
export function familleAlt(carte) {
  const nom = (carte.nom || '').trim()
  return FAMILLES_ALT.find((f) => f.nom?.test(nom))?.value || 'autres'
}

// Sous-boutons de « AR » : la série, tirée de l'identifiant TCGdex de la carte.
// Les cinq séries restent toujours visibles ; « Autres » seulement s'il
// contient des cartes. Le set 30ᵉ Anniversaire (30th-…) est de l'ère Méga Évolution.
const SERIES_AR = [
  { value: 'tous', label: 'Toutes' },
  { value: 'xy', label: 'XY', sets: /^(xy|g1|dc1)/i },
  { value: 'sl', label: 'Soleil et Lune', sets: /^(sm|det1)/i },
  { value: 'eb', label: 'Épée et Bouclier', sets: /^(swsh|cel25|pgo)/i },
  { value: 'ev', label: 'Écarlate et Violet', sets: /^sv/i },
  { value: 'me', label: 'Méga Évolution', sets: /^(me|30th-)/i },
  { value: 'autres', label: 'Autres' },
]
export function serieAr(carte) {
  const id = carte.carte_id || ''
  return SERIES_AR.find((s) => s.sets?.test(id))?.value || 'autres'
}

// Origine d'une carte : achetée à l'unité ou tirée d'un booster (« packée »).
// Sépare leur plus-value dans l'onglet Plus-value.
function OrigineCarte({ item, onChange, enCours }) {
  const actuelle = item.origine === 'achat' ? 'achat' : 'pack'
  return (
    <div className="inline-flex rounded-full border border-line bg-screen p-0.5 text-xs font-semibold" role="group" aria-label="Origine de la carte">
      {[['achat', 'Achetée'], ['pack', 'Packée']].map(([v, label]) => (
        <button key={v} type="button" aria-pressed={actuelle === v} disabled={enCours}
          onClick={() => actuelle !== v && onChange(item, v)}
          className={`px-2.5 py-0.5 rounded-full cursor-pointer transition-colors disabled:opacity-60 ${actuelle === v ? 'bg-nuit text-white' : 'text-ink-soft hover:text-ink'}`}>
          {label}
        </button>
      ))}
    </div>
  )
}

// Identification complète d'un exemplaire de carte : langue imprimée et
// variante (même extension et même numéro, prix parfois très différent).
// Non précisé = français, version normale.
const LANGUES_CARTE = [['Français', 'FR'], ['Anglais', 'EN'], ['Japonais', 'JP'], ['Allemand', 'DE'], ['Italien', 'IT'],
  ['Espagnol', 'ES'], ['Portugais', 'PT'], ['Coréen', 'KR'], ['Chinois', 'CN']]
const VARIANTES_CARTE = ['Normale', 'Reverse', 'Édition 1', 'Tamponnée', 'Pokémon Center']
const codeLangue = (l) => (LANGUES_CARTE.find(([n]) => n === l) || [null, 'FR'])[1]

function ItemCard({ index = 0, item, changerOrigine, origineEnCours, editing, editValue, saving, confirmDelete, setEditValue, setEditing, setConfirmDelete, saveEdit, deleteItem, handleKeyDown, setPreviewUrl, startEdit, openAchats }) {
  const qty = Number(item.quantite ?? 1)
  const achat = Number(item.prix_achat || 0) * qty
  const cote = Number(item.cote_actuelle || 0) * qty
  const gain = cote - achat
  const pct = achat !== 0 ? (gain / achat) * 100 : 0
  const isEditingCote = editing?.id === item.id && editing?.field === 'cote_actuelle'
  const isEditingEtat = editing?.id === item.id && editing?.field === 'etat'
  const isEditingLangue = editing?.id === item.id && editing?.field === 'langue'
  const isEditingVariante = editing?.id === item.id && editing?.field === 'variante'
  const isDel = confirmDelete === item.id

  const isCarte = item.type === 'carte'
  const Cadre = isCarte ? 'div' : Holo
  // Une carte sans état précisé est comptée Near Mint (prix compris).
  const etatAffiche = item.etat || (item.type === 'carte' ? 'Near Mint' : null)
  // « Gradée — PSA 10 » : badge des cartes gradées, la note s'affiche au survol.
  const etatBadge = etatAffiche ? (ETAT_BADGES[etatAffiche.startsWith('Gradée') ? 'Gradée' : etatAffiche] || ETAT_BADGE_EMPTY) : ETAT_BADGE_EMPTY

  // Même calage que le Catalogue (ETB_BOX_ZOOM) : un zoom relatif au conteneur
  // reproduit le même remplissage visuel quelle que soit la hauteur du cadre.
  const boxZoom = ETB_BOX_ZOOM[item.nom]
  const boxWhiteBg = ETB_BOX_WHITE_BG.has(item.nom)
  const boxMirrored = DISPLAY_BOX_MIRRORED.has(item.nom)
  const boxTransform = [
    boxZoom ? `scale(${boxZoom})` : null,
    boxMirrored ? 'scaleX(-1)' : null,
  ].filter(Boolean).join(' ') || null

  // Items : photos aux marges blanches très variables (l'ETB Chaos Ascendant
  // n'occupe qu'une petite partie de la sienne). Recadrées sur la boîte, elles
  // remplissent le cadre ; photo d'origine le temps du recadrage.
  // Photo actuelle du catalogue d'abord : une photo remplacée au catalogue l'est
  // aussi pour les items déjà en collection (leur image est figée à l'ajout).
  // Booster d'une illustration choisie : sa propre image, pas l'éventail du catalogue.
  const photo = isCarte ? null : (item.variante && item.image) || photoProduit(item.nom, { exacte: true }) || item.image || photoProduit(item.nom)
  const photoRecadree = usePhotoRecadree(photo)

  return (
    // Scellés : même cadre holo que les fiches du Catalogue ; les cartes ont déjà le leur sur l'image.
    <Cadre {...(isCarte ? {} : { max: 6 })} style={{ '--i': Math.min(index, 20) }} className={`rise bg-surface border rounded-[18px] overflow-hidden flex flex-col transition-colors ${isDel ? 'border-down' : 'border-line hover:border-ink'}`}>
      {/* Image — les cartes sont calées en largeur (w-full h-auto), comme dans
          le Catalogue (SetPage), pour la même taille perçue ; les scellés
          gardent le cadre à hauteur fixe zoomé (ETB_BOX_ZOOM). */}
      {isCarte ? (
        <div className="relative w-full cursor-pointer px-6 pt-6 pb-4 bg-gradient-to-b from-surface-2 to-transparent" style={{ perspective: '1000px' }}
          onClick={() => item.image && setPreviewUrl(item.image)}>
          {item.image
            ? <Holo className="carte-3d w-full overflow-hidden" max={14}><img src={item.image} alt={item.nom} className="w-full block" /></Holo>
            : <ArticleImage src={null} categorie="Carte" className="w-full aspect-[63/88]" />
          }
        </div>
      ) : (
        <div className="cursor-pointer" onClick={() => photo && setPreviewUrl(photo)}>
          <Vitrine src={photoRecadree || photo} alt={item.nom} className="h-[22rem]" padding="p-4"
            imgStyle={boxMirrored ? { transform: 'scaleX(-1)' } : undefined} />
        </div>
      )}

      {/* Infos */}
      <div className={`${isCarte ? 'p-3' : 'p-4'} flex flex-col gap-2 flex-1`}>
        <div>
          <p className="font-display font-bold leading-snug">{isCarte ? item.nom : item.nom.replace(/^(ETB|Display|Bundle|Coffret|Pokébox|UPC|Tripack|Mini Tin|Kit AP|Duo Pack|Booster) — /, '')}</p>
          <p className="text-xs text-ink-soft mt-0.5">
            {item.type === 'carte' ? 'Carte' : (item.nom.match(/^(ETB|Display|Bundle|Coffret|Pokébox|UPC|Tripack|Mini Tin|Kit AP|Duo Pack|Booster) — /)?.[1] || 'Scellé')}
            {item.type !== 'carte' && item.variante && `, illustration ${item.variante}`}
            {item.type === 'carte' && item.set_extension && `, ${item.set_extension}`}
            {item.type === 'carte' && item.numero_carte && `, n° ${item.numero_carte}`}
          </p>
        </div>

        {/* Chiffres */}
        <div className={`grid ${isCarte ? 'grid-cols-4' : 'grid-cols-3'} gap-1 text-center items-start`}>
          {/* Prix de revient moyen : dérivé des achats, donc non modifiable ici.
              À 0 €, il signale un ajout catalogue dont le prix reste à saisir. */}
          <button
            type="button"
            onClick={openAchats}
            className="cursor-pointer group"
            title="Voir mes achats"
          >
            <p className="text-xs text-ink-soft">Achat moy.</p>
            <p className={`text-sm font-bold tabular group-hover:underline ${achat === 0 ? 'text-[#b45309]' : ''}`}>
              {Number(item.prix_achat || 0).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €
            </p>
          </button>
          <div>
            <p className="text-xs text-ink-soft">Cote</p>
            {coteGradeeAttendue(item)
              ? <p className="text-xs font-semibold text-ink-soft leading-tight mt-0.5" title={TITRE_COTE_ATTENDUE}>À relever</p>
              : <p className="text-sm font-bold tabular">{Number(item.cote_actuelle || 0).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €</p>}
          </div>
          <div>
            <p className="text-xs text-ink-soft">+/−</p>
            <p className={`text-sm font-bold tabular ${gain >= 0 ? 'text-up' : 'text-down'}`}>
              {pct >= 0 ? '+' : ''}{pct.toFixed(0)} %
            </p>
          </div>
          {/* État — inspiré des badges de gradation CardMarket (NM/EX/GD/PL/PO) */}
          {isCarte && (
            <button
              type="button"
              onClick={() => startEdit(item, 'etat')}
              className="cursor-pointer group flex flex-col items-center"
              title={etatAffiche || 'Définir l\'état de la carte'}
            >
              <p className="text-xs text-ink-soft">État</p>
              <span className={`inline-block mt-0.5 px-1.5 py-[1px] rounded border text-xs font-bold leading-tight group-hover:brightness-95 ${etatBadge.className}`}>
                {etatBadge.code}
              </span>
            </button>
          )}
        </div>

        {/* Édition cote */}
        {isEditingCote ? (
          <div className="flex items-center gap-1">
            <input type="number" step="0.01" min="0" value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onKeyDown={handleKeyDown} autoFocus
              className="field flex-1 w-0 py-1 text-sm"
            />
            <button onClick={saveEdit} disabled={saving} className="btn btn-primary btn-sm" aria-label="Enregistrer">OK</button>
            <button onClick={() => setEditing(null)} className="btn btn-ghost btn-sm" aria-label="Annuler">✕</button>
          </div>
        ) : null}

        {/* Édition état */}
        {isEditingEtat ? (
          <div className="flex items-center gap-1">
            <Choix value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onKeyDown={handleKeyDown} autoFocus
              className="field flex-1 w-0 py-1 text-sm"
            >
              <option value="">— Non défini —</option>
              {ETAT_OPTIONS.filter((o) => o !== 'Gradée').map((o) => <option key={o} value={o}>{o}</option>)}
              {/* Carte gradée : sa cote vient des ventes eBay de cette société et de cette note. */}
              {Object.entries(NOTES_PAR_SOCIETE).map(([societe, notes]) => (
                <optgroup key={societe} label={`Gradée ${societe}`}>
                  {notes.map((n) => <option key={n} value={`Gradée — ${societe} ${n}`}>{societe} {n}</option>)}
                </optgroup>
              ))}
              {editValue?.startsWith('Gradée') && !/ \d/.test(editValue) && <option value={editValue}>{editValue}</option>}
            </Choix>
            <button onClick={saveEdit} disabled={saving} className="btn btn-primary btn-sm" aria-label="Enregistrer">OK</button>
            <button onClick={() => setEditing(null)} className="btn btn-ghost btn-sm" aria-label="Annuler">✕</button>
          </div>
        ) : null}

        {/* Langue et variante de l'exemplaire (même extension et même numéro). */}
        {isCarte && (
          <div className="flex items-center justify-between gap-2 text-xs">
            <button type="button" onClick={() => startEdit(item, 'langue')} className="cursor-pointer hover:text-ink text-ink-soft"
              title={item.langue ? `Langue : ${item.langue}` : 'Langue non précisée (supposée française)'}>
              Langue <span className="font-bold text-ink">{codeLangue(item.langue)}{item.langue ? '' : '?'}</span>
            </button>
            <button type="button" onClick={() => startEdit(item, 'variante')} className="cursor-pointer hover:text-ink text-ink-soft"
              title="Variante de l'exemplaire">
              Variante <span className="font-bold text-ink">{item.variante || 'Normale'}</span>
            </button>
          </div>
        )}
        {isEditingLangue || isEditingVariante ? (
          <div className="flex items-center gap-1">
            <Choix value={editValue} onChange={(e) => setEditValue(e.target.value)} onKeyDown={handleKeyDown} autoFocus
              className="field flex-1 w-0 py-1 text-sm">
              <option value="">— Non précisé —</option>
              {isEditingLangue
                ? LANGUES_CARTE.map(([n]) => <option key={n} value={n}>{n}</option>)
                : VARIANTES_CARTE.map((v) => <option key={v} value={v}>{v}</option>)}
            </Choix>
            <button onClick={saveEdit} disabled={saving} className="btn btn-primary btn-sm" aria-label="Enregistrer">OK</button>
            <button onClick={() => setEditing(null)} className="btn btn-ghost btn-sm" aria-label="Annuler">✕</button>
          </div>
        ) : null}

        {isCarte && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-ink-soft">Origine</span>
            <OrigineCarte item={item} onChange={changerOrigine} enCours={origineEnCours === item.id} />
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center gap-2 mt-auto pt-2 border-t border-line text-xs font-semibold">
          <span className="tabular text-ink-soft">×{qty}</span>
          <button onClick={openAchats} className="hover:underline cursor-pointer">Achats</button>
          <button onClick={() => startEdit(item, 'cote_actuelle')} className="hover:underline cursor-pointer">Cote</button>
          {qty > 0 && (
            <a href={`/publier/${item.id}`} className="ml-1 px-2.5 py-1 rounded-full bg-poke-yellow text-on-accent hover:brightness-105 transition-[filter]"
              title="Publier une annonce pour cet article sur la Marketplace">Vendre</a>
          )}
          <div className="ml-auto">
            {isDel ? (
              <span className="flex gap-1">
                <button onClick={() => deleteItem(item.id)} className="text-white bg-down rounded-full px-2 py-0.5 cursor-pointer">Supprimer</button>
                <button onClick={() => setConfirmDelete(null)} className="text-ink-soft hover:text-ink cursor-pointer">Annuler</button>
              </span>
            ) : (
              <button onClick={() => setConfirmDelete(item.id)} className="text-ink-soft hover:text-down cursor-pointer">Supprimer</button>
            )}
          </div>
        </div>
      </div>
    </Cadre>
  )
}

export default function ItemsPage({ token, user, onLogin }) {
  const [items, setItems] = useState([])
  const [origineEnCours, setOrigineEnCours] = useState(null)
  const changerOrigine = async (item, origine) => {
    setOrigineEnCours(item.id)
    try {
      const res = await fetch(`${API}/api/items/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ origine }),
      })
      if (!res.ok) throw new Error()
      const updated = await res.json()
      setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)))
    } catch {
      setEditError("L'origine de la carte n'a pas pu être enregistrée.")
    } finally {
      setOrigineEnCours(null)
    }
  }
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
  const [editValue, setEditValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [filter, setFilter] = useState('scelle')
  // Onglet Cartes : groupe de rareté affiché (voir GROUPES_RARETE).
  const [rarete, setRarete] = useState('commune')
  // Bouton « ex » : sous-familles (voir FAMILLES_EX). S'ouvre sur « ex
  // normales » (demande utilisateur) ; « Toutes » si la collection n'en a pas.
  const [familleExChoisie, setFamilleEx] = useState('ex')
  // Bouton « Alternatives » : sous-familles ex / GX / VMAX / V (voir FAMILLES_ALT).
  const [familleAltChoisie, setFamilleAlt] = useState('tous')
  // Bouton « AR » : sous-boutons par série (voir SERIES_AR).
  const [serieArChoisie, setSerieAr] = useState('tous')
  // Onglet Items : type de produit affiché (ETB, Display, Duo Pack…), « tous » par défaut.
  const [typeItem, setTypeItem] = useState('tous')
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [sortBy, setSortBy] = useState('cote_actuelle')
  const [sortDir, setSortDir] = useState('desc')
  const [viewMode, setViewMode] = useState(() => localStorage.getItem('collection-vue') || 'cards')
  // Item dont l'historique d'achat est ouvert en fenêtre. Les achats ne sont
  // chargés qu'à l'ouverture, par AchatsPanel.
  const [achatsItem, setAchatsItem] = useState(null)

  function setView(mode) { setViewMode(mode); localStorage.setItem('collection-vue', mode) }

  // Le serveur renvoie l'item recalculé après chaque mutation d'achat : on
  // remplace la ligne en place plutôt que de recharger toute la collection.
  // La fenêtre ouverte est rafraîchie aussi, pour que son titre et ses totaux
  // suivent le recalcul.
  const applyItem = (updated) => {
    // Une vente qui épuise le stock fait quitter l'item à la fois de la
    // collection (comme le fait déjà GET /api/items côté serveur) et de la
    // fenêtre d'achats ouverte, sans quoi il restait affiché jusqu'au
    // prochain rechargement de page.
    if (Number(updated.quantite) <= 0) {
      setItems((prev) => prev.filter((i) => i.id !== updated.id))
      setAchatsItem((cur) => (cur && cur.id === updated.id ? null : cur))
      return
    }
    setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)))
    setAchatsItem((cur) => (cur && cur.id === updated.id ? updated : cur))
  }

  // Échap ferme la fenêtre des achats, comme pour les autres modales.
  useEffect(() => {
    if (!achatsItem) return
    const onKey = (e) => { if (e.key === 'Escape') setAchatsItem(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [achatsItem])

  useEffect(() => {
    if (!token) { setLoading(false); return }
    const charger = () => fetch(`${API}/api/items`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => { if (!r.ok) throw new Error(); return r.json() })
    charger()
      .then(setItems)
      .catch(() => setError('Impossible de charger la collection.'))
      .finally(() => setLoading(false))
    // Cotes alignées sur les prix du catalogue (scellés et cartes), puis la liste est relue.
    fetch(`${API}/api/items/cotes-auto`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : { maj: 0 }))
      .then((d) => { if (d.maj > 0 || d.raretes > 0) return charger().then(setItems) })
      .catch(() => {})
  }, [token])

  // Synchro forcée des cotes sur les prix du catalogue. null | 'pending' | message
  const [sync, setSync] = useState(null)
  async function synchroniser() {
    setSync('pending')
    try {
      const r = await fetch(`${API}/api/items/cotes-auto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ force: true }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Synchronisation impossible.')
      const liste = await fetch(`${API}/api/items`, { headers: { Authorization: `Bearer ${token}` } }).then((x) => x.json())
      if (Array.isArray(liste)) setItems(liste)
      setSync(d.maj > 0 ? `${d.maj} cote${d.maj > 1 ? 's' : ''} mise${d.maj > 1 ? 's' : ''} à jour sur ${d.verifies} article${d.verifies > 1 ? 's' : ''}.` : 'Toutes les cotes sont déjà à jour.')
    } catch (e) {
      setSync(e.message)
    }
  }

  function startEdit(item, field) {
    setEditing({ id: item.id, field })
    setEditError(null)
    // prix_achat et quantite ne sont plus éditables : ils dérivent des achats.
    if (field === 'cote_actuelle') setEditValue(Number(item.cote_actuelle).toFixed(2))
    else if (field === 'etat') setEditValue(item.etat ?? (item.type === 'carte' ? 'Near Mint' : ''))
    else if (field === 'langue' || field === 'variante') setEditValue(item[field] ?? '')
    else setEditValue(item.image ?? '')
  }

  async function saveEdit() {
    const { id, field } = editing
    setSaving(true)
    setEditError(null)
    try {
      const body = field === 'cote_actuelle'
        ? { cote_actuelle: Number(editValue) }
        : field === 'etat'
        ? { etat: editValue || null }
        : field === 'langue' || field === 'variante'
        ? { [field]: editValue || null }
        : { image: editValue || null }
      const res = await fetch(`${API}/api/items/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      })
      if (!res.ok) throw new Error()
      const updated = await res.json()
      setItems((prev) => prev.map((i) => (i.id === id ? updated : i)))
      setEditing(null)
      // Nouvel état ou nouvelle langue : la cote est recalculée tout de suite
      // (prix de cette langue, de cet état), puis la collection est relue.
      if (field === 'langue' || field === 'etat') {
        fetch(`${API}/api/items/cotes-auto`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
          .then((r) => (r.ok ? fetch(`${API}/api/items`, { headers: { Authorization: `Bearer ${token}` } }) : null))
          .then((r) => (r?.ok ? r.json() : null))
          .then((liste) => { if (Array.isArray(liste)) setItems(liste) })
          .catch(() => {})
      }
    } catch {
      setEditError('Erreur lors de la mise à jour.')
    } finally {
      setSaving(false)
    }
  }

  async function deleteItem(id) {
    try {
      const res = await fetch(`${API}/api/items/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error()
      setItems((prev) => prev.filter((i) => i.id !== id))
      setConfirmDelete(null)
    } catch {
      setEditError('Impossible de supprimer cet item.')
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') saveEdit()
    if (e.key === 'Escape') setEditing(null)
  }

  function toggleSort(field) {
    if (sortBy === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortBy(field); setSortDir('asc') }
  }

  // « Tout » n'inclut plus les cartes : elles ne s'affichent que sous l'onglet
  // « Cartes », jamais mélangées aux scellés.
  // Boutons de rareté : les quatre groupes demandés, plus « Gold & autres » s'il contient des cartes.
  const cartesCollection = items.filter((i) => i.type === 'carte')
  const boutonsRarete = GROUPES_RARETE
    .map((g) => ({ value: g.value, label: g.label, count: cartesCollection.filter((i) => groupeRarete(i) === g.value).length }))
    .filter((g) => !['autres', 'reprint30', 'promo'].includes(g.value) || g.count > 0)
  // Sous-boutons de « ex », vides masqués (sauf « Toutes »).
  const cartesEx = cartesCollection.filter((i) => groupeRarete(i) === 'ex')
  const boutonsEx = FAMILLES_EX
    .map((f) => ({ value: f.value, label: f.label, count: f.value === 'tous' ? cartesEx.length : cartesEx.filter((i) => familleEx(i) === f.value).length }))
    .filter((f) => f.value === 'tous' || f.count > 0)
  // Sous-bouton choisi masqué (aucune carte) : retour sur « Toutes ».
  const familleExActive = boutonsEx.some((f) => f.value === familleExChoisie) ? familleExChoisie : 'tous'
  // Sous-boutons de « Alternatives » : seul « Autres » est masqué quand il est vide.
  const cartesAlt = cartesCollection.filter((i) => groupeRarete(i) === 'alt')
  const boutonsAlt = FAMILLES_ALT
    .map((f) => ({ value: f.value, label: f.label, count: f.value === 'tous' ? cartesAlt.length : cartesAlt.filter((i) => familleAlt(i) === f.value).length }))
    .filter((f) => f.value !== 'autres' || f.count > 0)
  const familleAltActive = boutonsAlt.some((f) => f.value === familleAltChoisie) ? familleAltChoisie : 'tous'
  // Sous-boutons de « AR » : seul « Autres » est masqué quand il est vide.
  const cartesAr = cartesCollection.filter((i) => groupeRarete(i) === 'ar')
  const boutonsAr = SERIES_AR
    .map((s) => ({ value: s.value, label: s.label, count: s.value === 'tous' ? cartesAr.length : cartesAr.filter((i) => serieAr(i) === s.value).length }))
    .filter((s) => s.value !== 'autres' || s.count > 0)
  const serieArActive = boutonsAr.some((s) => s.value === serieArChoisie) ? serieArChoisie : 'tous'

  // Boutons de l'onglet Items : les types de produits présents dans la collection,
  // dans l'ordre du catalogue, chacun avec son nombre.
  const typesItems = TYPES_PRODUIT
    .map((t) => ({ value: t.value, label: t.label, count: items.filter((i) => (i.type || 'scelle') === 'scelle' && typeProduit(i.nom) === t.value).length }))
    .filter((t) => t.count > 0)
  const typeItemActif = typesItems.some((t) => t.value === typeItem) ? typeItem : 'tous'

  const filtered = items.filter((i) => {
    const t = i.type || 'scelle'
    if (filter !== 'carte') return t === 'scelle' && (typeItemActif === 'tous' || typeProduit(i.nom) === typeItemActif)
    if (t !== 'carte' || groupeRarete(i) !== rarete) return false
    if (rarete === 'alt') return familleAltActive === 'tous' || familleAlt(i) === familleAltActive
    if (rarete === 'ar') return serieArActive === 'tous' || serieAr(i) === serieArActive
    return rarete !== 'ex' || familleExActive === 'tous' || familleEx(i) === familleExActive
  })

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      let av, bv
      switch (sortBy) {
        case 'nom': av = (a.nom || '').toLowerCase(); bv = (b.nom || '').toLowerCase(); break
        case 'prix_achat': av = Number(a.prix_achat); bv = Number(b.prix_achat); break
        case 'cote_actuelle': av = Number(a.cote_actuelle); bv = Number(b.cote_actuelle); break
        case 'gain':
          av = (Number(a.cote_actuelle) - Number(a.prix_achat)) * Number(a.quantite ?? 1)
          bv = (Number(b.cote_actuelle) - Number(b.prix_achat)) * Number(b.quantite ?? 1)
          break
        default: av = a.id; bv = b.id
      }
      if (av === bv) return 0
      return sortDir === 'asc' ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1)
    })
  }, [filtered, sortBy, sortDir])

  const totalQty = filtered.reduce((s, i) => s + Number(i.quantite ?? 1), 0)
  const totalAchat = filtered.reduce((s, i) => s + Number(i.prix_achat || 0) * Number(i.quantite ?? 1), 0)
  const totalCote = filtered.reduce((s, i) => s + Number(i.cote_actuelle || 0) * Number(i.quantite ?? 1), 0)
  const totalGain = totalCote - totalAchat
  const totalPct = totalAchat !== 0 ? (totalGain / totalAchat) * 100 : null
  const gainDe = (i) => (Number(i.cote_actuelle || 0) - Number(i.prix_achat || 0)) * Number(i.quantite ?? 1)
  const meilleure = filtered.length ? filtered.reduce((m, i) => (gainDe(i) > gainDe(m) ? i : m)) : null

  if (!user && !loading) {
    return (
      <Empty title="Connecte-toi pour voir ta collection" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>
        Ta collection, sa valeur et ta plus-value sont enregistrées dans ton compte.
      </Empty>
    )
  }

  return (
    <div className="pb-16">
      {/* Preview modal */}
      <Modal open={!!previewUrl} onClose={() => setPreviewUrl(null)} title="Aperçu">
        {previewUrl && <img src={previewUrl} alt="Aperçu de l'article" className="w-full rounded-xl object-contain max-h-[70vh] bg-screen" />}
      </Modal>

      <Modal open={!!achatsItem} onClose={() => setAchatsItem(null)} title={achatsItem?.nom || ''} width="max-w-xl">
        {achatsItem && (
          <>
            <p className="text-sm text-ink-soft -mt-2 mb-4">
              {achatsItem.type === 'carte' ? 'Carte' : 'Scellé'}, <strong className="text-ink">{Number(achatsItem.quantite || 0)}</strong> exemplaire{Number(achatsItem.quantite || 0) > 1 ? 's' : ''} en collection
            </p>
            <TransactionsPanel itemId={achatsItem.id} token={token} onItemChange={applyItem} />
          </>
        )}
      </Modal>

      <div className="pt-6 mb-4 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-4xl sm:text-5xl">Ma collection</h1>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={synchroniser} disabled={sync === 'pending'} className="btn cursor-pointer"
            title="Aligne la cote de chaque article sur le prix affiché au catalogue (hors cotes saisies à la main)">
            {sync === 'pending' ? 'Synchronisation…' : 'Synchroniser les prix'}
          </button>
          <ScanClasseur token={token} onAjoute={() => fetch(`${API}/api/items`, { headers: { Authorization: `Bearer ${token}` } })
            .then((r) => (r.ok ? r.json() : null)).then((l) => { if (l) setItems(l) }).catch(() => {})} />
          <a href="/rachat" className="btn">Faire racheter ma collection</a>
        </div>
      </div>
      {sync && sync !== 'pending' && <p className="text-sm text-ink-soft -mt-2 mb-3">{sync}</p>}

      {/* Filtres + vue */}
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <Segmented label="Type d'article" value={filter} onChange={setFilter} options={[
          { value: 'scelle', label: 'Items', count: items.filter((i) => (i.type || 'scelle') === 'scelle').length },
          { value: 'carte', label: 'Cartes', count: items.filter((i) => i.type === 'carte').length },
        ]} />
        <div className="inline-flex bg-surface border border-line rounded-full p-1" role="group" aria-label="Affichage">
          {[['table', 'tableau', <IconTable key="t" />], ['cards', 'en cartes', <IconGrid key="g" />]].map(([mode, label, icon]) => (
            <button key={mode} onClick={() => setView(mode)} aria-pressed={viewMode === mode} title={`Vue ${label}`}
              className={`p-2 rounded-full cursor-pointer transition-colors ${viewMode === mode ? 'bg-ink text-surface' : 'text-ink-soft hover:text-ink'}`}>
              {icon}<span className="sr-only">Vue {label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Items : types de produits (ETB, Display, Duo Pack…), rangée qui défile. */}
      {filter !== 'carte' && typesItems.length > 1 && (
        <div className="mb-4 overflow-x-auto">
          <Segmented label="Type de produit" value={typeItemActif} onChange={setTypeItem}
            options={[{ value: 'tous', label: 'Tous', count: items.filter((i) => (i.type || 'scelle') === 'scelle').length }, ...typesItems]} />
        </div>
      )}

      {/* Cartes : rangement par rareté (communes, ex, AR, alternatives…). */}
      {filter === 'carte' && (
        <div className="mb-4 overflow-x-auto">
          <Segmented label="Rareté des cartes" value={rarete} onChange={setRarete} options={boutonsRarete} />
        </div>
      )}
      {filter === 'carte' && rarete === 'ex' && (
        <div className="mb-4 overflow-x-auto">
          <Segmented label="Famille des cartes ex" value={familleExActive} onChange={setFamilleEx} options={boutonsEx} />
        </div>
      )}
      {filter === 'carte' && rarete === 'ar' && (
        <div className="mb-4 overflow-x-auto">
          <Segmented label="Série des cartes AR" value={serieArActive} onChange={setSerieAr} options={boutonsAr} />
        </div>
      )}
      {filter === 'carte' && rarete === 'alt' && (
        <div className="mb-4 overflow-x-auto">
          <Segmented label="Famille des cartes alternatives" value={familleAltActive} onChange={setFamilleAlt} options={boutonsAlt} />
        </div>
      )}

      {/* Tri en mode cartes */}
      {viewMode === 'cards' && sorted.length > 0 && (
        <div className="flex gap-2 mb-4 flex-wrap items-center">
          <span className="text-sm text-ink-soft mr-1">Trier par</span>
          {[
            { field: 'id', label: 'Ajout' },
            { field: 'nom', label: 'Nom' },
            { field: 'prix_achat', label: 'Achat' },
            { field: 'cote_actuelle', label: 'Cote' },
            { field: 'gain', label: '+/−' },
          ].map(({ field, label }) => (
            <button key={field} onClick={() => toggleSort(field)}
              className={`px-3 py-1.5 rounded-full text-sm font-semibold cursor-pointer transition-colors ${sortBy === field ? 'bg-ink text-surface' : 'bg-surface border border-line hover:border-ink'}`}
            >
              {label} {sortBy === field ? (sortDir === 'asc' ? '↑' : '↓') : ''}
            </button>
          ))}
        </div>
      )}

      {editError && <p className="panel px-4 py-3 text-down text-sm mb-3 font-semibold">{editError}</p>}
      {loading && <div className="grid gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-16" />)}</div>}
      {error && <p className="panel p-5 text-down font-semibold">{error}</p>}

      {!loading && !error && (
        <>
          {sorted.length > 0 && viewMode === 'cards' && (
            // Même débordement large que le Catalogue (SetPage), pour les deux
            // onglets : 6 colonnes dans le seul <main> (max-w-5xl) donneraient
            // des cartes plus petites qu'ailleurs.
            // Scellés : même largeur que le Catalogue, 4 colonnes au plus (demande utilisateur).
            <div className={filter === 'scelle'
              ? '[--bleed:calc(100vw_-_3rem)] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)]'
              : '[--bleed:min(1560px,calc(100vw_-_3rem))] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)]'}>
              <div className={filter === 'scelle'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6'
                : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6'}>
                {sorted.map((item, i) => (
                  <ItemCard
                    index={i}
                    key={item.id}
                    item={item}
                    changerOrigine={changerOrigine}
                    origineEnCours={origineEnCours}
                    editing={editing}
                    editValue={editValue}
                    saving={saving}
                    confirmDelete={confirmDelete}
                    setEditValue={setEditValue}
                    setEditing={setEditing}
                    setConfirmDelete={setConfirmDelete}
                    saveEdit={saveEdit}
                    deleteItem={deleteItem}
                    handleKeyDown={handleKeyDown}
                    setPreviewUrl={setPreviewUrl}
                    startEdit={startEdit}
                    openAchats={() => setAchatsItem(item)}
                  />
                ))}
              </div>
            </div>
          )}
          {sorted.length > 0 && viewMode === 'table' ? (
            <div className="panel overflow-hidden"><div className="overflow-x-auto">
              <table className="tableau min-w-[820px]">
                <thead>
                  <tr>
                    <SortTh label="Article" field="nom" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} />
                    <th className="num">Qté</th>
                    <SortTh label="Achat moy." field="prix_achat" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} />
                    <SortTh label="Cote actuelle" field="cote_actuelle" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} />
                    <SortTh label="Plus-value" field="gain" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} />
                    <th className="num">%</th>
                    <th>Mise à jour</th>
                    <th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((item) => {
                    const qty = Number(item.quantite ?? 1)
                    const achat = Number(item.prix_achat || 0) * qty
                    const cote = Number(item.cote_actuelle || 0) * qty
                    const gain = cote - achat
                    const pct = achat !== 0 ? (gain / achat) * 100 : 0
                    const isEditingCote = editing?.id === item.id && editing?.field === 'cote_actuelle'
                    const isEditingImg = editing?.id === item.id && editing?.field === 'image'
                    const isDel = confirmDelete === item.id

                    return (
                      <tr key={item.id} className={isDel ? 'bg-down/10' : ''}>
                        {/* Article : miniature (clic = aperçu) et nom */}
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <button onClick={() => (item.image ? setPreviewUrl(item.image) : startEdit(item, 'image'))} title={item.image ? 'Agrandir' : 'Ajouter une image'}
                              className="shrink-0 cursor-pointer rounded-md overflow-hidden hover:ring-2 hover:ring-ink transition">
                              <ArticleImage src={item.image} nom={item.nom} alt="" categorie={item.type === 'carte' ? 'Carte' : null}
                                className={item.type === 'carte' ? 'w-16 h-[5.5rem] p-1' : 'w-24 h-24 p-1.5'} />
                            </button>
                            <div className="min-w-0">
                              <p className="font-semibold">{item.nom}</p>
                              <p className="text-xs text-ink-soft mt-0.5">
                                {item.type === 'carte' ? [item.set_extension, item.numero_carte && `n° ${item.numero_carte}`, item.etat].filter(Boolean).join(', ') : 'Scellé'}
                                {' · '}
                                <button onClick={() => startEdit(item, 'image')} className="underline underline-offset-2 hover:text-ink cursor-pointer">
                                  {item.image ? "Changer l'image" : 'Ajouter une image'}
                                </button>
                              </p>
                              {item.type === 'carte' && (
                                <div className="mt-1.5">
                                  <OrigineCarte item={item} onChange={changerOrigine} enCours={origineEnCours === item.id} />
                                </div>
                              )}
                              {isEditingImg && (
                                <span className="flex items-center gap-1 mt-1.5">
                                  <input type="url" value={editValue} onChange={(e) => setEditValue(e.target.value)} onKeyDown={handleKeyDown} autoFocus
                                    placeholder="https://…" aria-label="Adresse de l'image" className="field py-1 text-sm w-56" />
                                  <button onClick={saveEdit} disabled={saving} className="btn btn-primary btn-sm">OK</button>
                                  <button onClick={() => setEditing(null)} className="btn btn-ghost btn-sm" aria-label="Annuler">✕</button>
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Quantité — somme des achats, non modifiable directement */}
                        <td className="num">{qty}</td>

                        {/* Prix de revient moyen — dérivé des achats */}
                        <td className="px-4 py-3">
                          <button
                            onClick={() => setAchatsItem(item)}
                            title="Voir mes achats"
                            className={`tabular whitespace-nowrap underline-offset-2 hover:underline cursor-pointer ${Number(item.prix_achat || 0) === 0 ? 'text-[#b45309] font-semibold' : ''}`}
                          >
                            {euro(item.prix_achat)} €
                          </button>
                        </td>

                        {/* Cote */}
                        <td className="px-4 py-3">
                          {isEditingCote ? (
                            <span className="flex items-center gap-1">
                              <input type="number" step="0.01" min="0" value={editValue}
                                onChange={(e) => setEditValue(e.target.value)}
                                onKeyDown={handleKeyDown} autoFocus
                                className="field w-24 py-1 text-sm"
                              />
                              <button onClick={saveEdit} disabled={saving} className="btn btn-primary btn-sm" aria-label="Enregistrer">OK</button>
                              <button onClick={() => setEditing(null)} className="btn btn-ghost btn-sm" aria-label="Annuler">✕</button>
                            </span>
                          ) : (
                            <button onClick={() => startEdit(item, 'cote_actuelle')} title="Modifier la cote"
                              className="tabular whitespace-nowrap underline decoration-dotted underline-offset-4 hover:decoration-solid cursor-pointer">
                              {coteGradeeAttendue(item) ? <span title={TITRE_COTE_ATTENDUE}>À relever</span> : <>{euro(item.cote_actuelle)} €</>}
                            </button>
                          )}
                        </td>

                        {/* Gain */}
                        <td className={`px-4 py-3 font-semibold whitespace-nowrap tabular ${gain >= 0 ? 'text-up' : 'text-down'}`}>
                          {gain >= 0 ? '+' : ''}{euro(gain)} €
                        </td>
                        <td className={`num font-semibold ${pct >= 0 ? 'text-up' : 'text-down'}`}>
                          {pct >= 0 ? '+' : ''}{pct.toFixed(1)} %
                        </td>

                        {/* MAJ */}
                        <td className="px-4 py-3 text-xs text-ink-soft whitespace-nowrap">{formatMaj(item)}</td>

                        {/* Supprimer */}
                        <td className="px-3 py-3">
                          {isDel ? (
                            <span className="flex flex-col gap-1">
                              <button onClick={() => deleteItem(item.id)} className="text-xs text-white bg-down rounded-full px-2.5 py-1 font-semibold whitespace-nowrap cursor-pointer">
                                Supprimer
                              </button>
                              <button onClick={() => setConfirmDelete(null)} className="text-xs text-ink-soft hover:text-ink cursor-pointer">Annuler</button>
                            </span>
                          ) : (
                            <button
                              onClick={() => setConfirmDelete(item.id)}
                              className="text-xs text-ink-soft hover:text-down font-semibold transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Supprimer
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td className="num">{totalQty}</td>
                    <td className="num">{euro(totalAchat)} €</td>
                    <td className="num">{euro(totalCote)} €</td>
                    <td className={`num ${totalGain >= 0 ? 'text-up' : 'text-down'}`}>{totalGain >= 0 ? '+' : ''}{euro(totalGain)} €</td>
                    <td className={`num ${totalGain >= 0 ? 'text-up' : 'text-down'}`}>{totalPct !== null ? `${totalPct >= 0 ? '+' : ''}${totalPct.toFixed(1)} %` : '–'}</td>
                    <td colSpan={2}></td>
                  </tr>
                </tfoot>
              </table>
            </div></div>
          ) : null}
          {sorted.length === 0 && (
            <Empty title={filter === 'scelle' ? 'Aucun item dans ta collection' : `Aucune carte « ${GROUPES_RARETE.find((g) => g.value === rarete)?.label} » dans ta collection`}>
              Ajoute-en depuis le Catalogue, le Pokédex ou la page Ajouter.
            </Empty>
          )}
        </>
      )}

      {/* Valeur de la collection, sous les articles */}
      {!loading && !error && items.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-12 mb-6">
          <Stat index={0} accent label="Valeur actuelle" value={<CountUp value={totalCote} format={(n) => `${euro(n)} €`} />}
            sub={`${totalQty} exemplaire${totalQty > 1 ? 's' : ''}, ${filtered.length} article${filtered.length > 1 ? 's' : ''}`} />
          <Stat index={1} label="Investi" value={<CountUp value={totalAchat} format={(n) => `${euro(n)} €`} />} />
          <Stat index={2} label="Plus-value latente" tone={tonDe(totalGain)}
            value={<CountUp value={totalGain} format={(n) => `${n >= 0 ? '+' : ''}${euro(n)} €`} />}
            sub={totalPct !== null ? `${totalPct >= 0 ? '+' : ''}${totalPct.toFixed(1)} % sur le prix d'achat` : undefined} />
          <Stat index={3} label="Meilleure ligne" tone={meilleure && tonDe(gainDe(meilleure))}
            value={meilleure ? `${gainDe(meilleure) >= 0 ? '+' : ''}${euro(gainDe(meilleure))} €` : '–'} sub={meilleure?.nom} />
        </div>
      )}

      {!loading && !error && items.length > 0 && <MaBourse token={token} />}

    </div>
  )
}
