import { useEffect, useMemo, useState } from 'react'
import { API } from './api.js'
import TransactionsPanel from './TransactionsPanel.jsx'
import { ETB_BOX_ZOOM, DISPLAY_BOX_MIRRORED, ETB_BOX_WHITE_BG } from './CataloguePage.jsx'
import { ETAT_OPTIONS } from './AddItemPage.jsx'

// Style inspiré des badges d'état CardMarket (NM, EX, GD, PL, PO) : un code
// court + une couleur par palier, du meilleur état (vert) au plus abîmé (rouge).
const ETAT_BADGES = {
  'Near Mint': { code: 'NM', className: 'bg-emerald-100 text-emerald-700 border-emerald-300' },
  'Excellent': { code: 'EX', className: 'bg-lime-100 text-lime-700 border-lime-300' },
  'Bon état': { code: 'GD', className: 'bg-amber-100 text-amber-700 border-amber-300' },
  'Joué': { code: 'PL', className: 'bg-orange-100 text-orange-700 border-orange-300' },
  'Abîmé': { code: 'PO', className: 'bg-red-100 text-red-700 border-red-300' },
  'Gradée': { code: 'GR', className: 'bg-purple-100 text-purple-700 border-purple-300' },
}
const ETAT_BADGE_EMPTY = { code: '—', className: 'bg-gray-100 text-gray-400 border-gray-200' }

function euro(val) {
  return Number(val).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatMaj(item) {
  if (!item.cote_updated_at) return '—'
  const d = new Date(item.cote_updated_at)
  const date = d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' })
  return item.cote_source ? `${date} · ${item.cote_source}` : date
}

function StatCard({ label, value, sub, accent }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-col gap-0.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">{label}</p>
      <p className={`text-xl font-bold ${accent || 'text-poke-dark'}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400">{sub}</p>}
    </div>
  )
}

function SortTh({ label, field, sortBy, sortDir, onSort, className = '' }) {
  const active = sortBy === field
  return (
    <th
      className={`px-4 py-3 text-left bg-poke-dark text-white cursor-pointer select-none hover:bg-gray-700 transition-colors whitespace-nowrap ${className}`}
      onClick={() => onSort(field)}
    >
      {label}
      <span className="ml-1 text-xs">
        {active ? (sortDir === 'asc' ? '↑' : '↓') : <span className="opacity-30">↕</span>}
      </span>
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

function ItemCard({ item, editing, editValue, saving, confirmDelete, setEditValue, setEditing, setConfirmDelete, saveEdit, deleteItem, handleKeyDown, setPreviewUrl, startEdit, openAchats }) {
  const qty = Number(item.quantite ?? 1)
  const achat = Number(item.prix_achat || 0) * qty
  const cote = Number(item.cote_actuelle || 0) * qty
  const gain = cote - achat
  const pct = achat !== 0 ? (gain / achat) * 100 : 0
  const isEditingCote = editing?.id === item.id && editing?.field === 'cote_actuelle'
  const isEditingEtat = editing?.id === item.id && editing?.field === 'etat'
  const isDel = confirmDelete === item.id

  const isCarte = item.type === 'carte'
  const etatBadge = item.etat ? (ETAT_BADGES[item.etat] || ETAT_BADGE_EMPTY) : ETAT_BADGE_EMPTY

  // Même calage que le Catalogue (ETB_BOX_ZOOM) : un zoom relatif au conteneur
  // reproduit le même remplissage visuel quelle que soit la hauteur du cadre.
  const boxZoom = ETB_BOX_ZOOM[item.nom]
  const boxWhiteBg = ETB_BOX_WHITE_BG.has(item.nom)
  const boxMirrored = DISPLAY_BOX_MIRRORED.has(item.nom)
  const boxTransform = [
    boxZoom ? `scale(${boxZoom})` : null,
    boxMirrored ? 'scaleX(-1)' : null,
  ].filter(Boolean).join(' ') || null

  return (
    <div className={`bg-white border-2 rounded-xl overflow-hidden flex flex-col transition-colors ${isDel ? 'border-red-400' : 'border-gray-200 hover:border-poke-dark'}`}>
      {/* Image — les cartes sont calées en largeur (w-full h-auto), comme dans
          le Catalogue (SetPage), pour la même taille perçue ; les scellés
          gardent le cadre à hauteur fixe zoomé (ETB_BOX_ZOOM). */}
      {isCarte ? (
        <div className="relative w-full cursor-pointer" onClick={() => item.image && setPreviewUrl(item.image)}>
          {item.image
            ? <img src={item.image} alt={item.nom} className="w-full rounded-t-[10px] shadow-md" />
            : <div className="w-full aspect-[2/3] bg-blue-50 flex items-center justify-center"><span className="text-4xl">🃏</span></div>
          }
        </div>
      ) : (
        <div
          className="h-72 bg-red-50 flex items-center justify-center cursor-pointer overflow-hidden"
          onClick={() => item.image && setPreviewUrl(item.image)}
        >
          {item.image
            ? <img
                src={item.image}
                alt={item.nom}
                className={`h-full w-auto object-contain ${boxWhiteBg ? 'mix-blend-multiply' : 'drop-shadow-lg'}`}
                style={boxTransform ? { transform: boxTransform } : undefined}
              />
            : <span className="text-4xl">📦</span>
          }
        </div>
      )}

      {/* Infos */}
      <div className="p-3 flex flex-col gap-2 flex-1">
        <div>
          <p className="font-bold text-sm leading-snug capitalize">{item.nom}</p>
          <p className="text-[11px] text-black font-bold mt-0.5">
            {item.type === 'carte' ? 'Carte' : 'Scellé'}
            {item.type === 'carte' && item.set_extension && ` · ${item.set_extension}`}
            {item.type === 'carte' && item.numero_carte && ` · #${item.numero_carte}`}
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
            <p className="text-[10px] text-black uppercase font-bold">Achat moy.</p>
            <p className={`text-xs font-bold text-black group-hover:text-poke-dark group-hover:underline ${achat === 0 ? 'text-amber-600' : ''}`}>
              {Number(item.prix_achat || 0).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €
            </p>
          </button>
          <div>
            <p className="text-[10px] text-black uppercase font-bold">Cote</p>
            <p className="text-xs font-bold text-black">{Number(item.cote_actuelle || 0).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €</p>
          </div>
          <div>
            <p className="text-[10px] text-black uppercase font-bold">+/−</p>
            <p className={`text-xs font-bold ${gain >= 0 ? 'text-green-700' : 'text-red-600'}`}>
              {pct >= 0 ? '+' : ''}{pct.toFixed(0)} %
            </p>
          </div>
          {/* État — inspiré des badges de gradation CardMarket (NM/EX/GD/PL/PO) */}
          {isCarte && (
            <button
              type="button"
              onClick={() => startEdit(item, 'etat')}
              className="cursor-pointer group flex flex-col items-center"
              title={item.etat || 'Définir l\'état de la carte'}
            >
              <p className="text-[10px] text-black uppercase font-bold">État</p>
              <span className={`inline-block mt-0.5 px-1.5 py-[1px] rounded border text-[10px] font-bold leading-tight group-hover:brightness-95 ${etatBadge.className}`}>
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
              className="flex-1 border-2 border-poke-dark rounded px-2 py-0.5 text-sm w-0"
            />
            <button onClick={saveEdit} disabled={saving} className="text-green-700 font-bold text-lg">✓</button>
            <button onClick={() => setEditing(null)} className="text-gray-400 font-bold text-lg">✕</button>
          </div>
        ) : null}

        {/* Édition état */}
        {isEditingEtat ? (
          <div className="flex items-center gap-1">
            <select value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onKeyDown={handleKeyDown} autoFocus
              className="flex-1 border-2 border-poke-dark rounded px-2 py-0.5 text-sm w-0"
            >
              <option value="">— Non défini —</option>
              {ETAT_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
            <button onClick={saveEdit} disabled={saving} className="text-green-700 font-bold text-lg">✓</button>
            <button onClick={() => setEditing(null)} className="text-gray-400 font-bold text-lg">✕</button>
          </div>
        ) : null}

        {/* Actions */}
        <div className="flex items-center gap-1.5 mt-auto pt-1 border-t border-gray-100">
          <span className="text-[11px] text-black font-bold">×{qty}</span>
          <button onClick={openAchats} className="text-[11px] text-black font-bold hover:text-poke-dark">🧾 achats</button>
          <button onClick={() => startEdit(item, 'cote_actuelle')} className="text-[11px] text-black font-bold hover:text-poke-dark">✏️ cote</button>
          <div className="ml-auto">
            {isDel ? (
              <span className="flex gap-1">
                <button onClick={() => deleteItem(item.id)} className="text-[11px] text-white bg-red-600 rounded px-1.5 py-0.5 font-semibold">OK</button>
                <button onClick={() => setConfirmDelete(null)} className="text-[11px] text-black font-bold hover:text-gray-700">Annuler</button>
              </span>
            ) : (
              <button onClick={() => setConfirmDelete(item.id)} className="flex items-center gap-1 text-xs text-black font-bold hover:text-red-600" title="Supprimer">
                🗑 Supprimer
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function ItemsPage({ token, user, onLogin }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
  const [editValue, setEditValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [filter, setFilter] = useState('scelle')
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [sortBy, setSortBy] = useState('id')
  const [sortDir, setSortDir] = useState('asc')
  const [viewMode, setViewMode] = useState(() => localStorage.getItem('collection-view') || 'table')
  // Item dont l'historique d'achat est ouvert en fenêtre. Les achats ne sont
  // chargés qu'à l'ouverture, par AchatsPanel.
  const [achatsItem, setAchatsItem] = useState(null)

  function setView(mode) { setViewMode(mode); localStorage.setItem('collection-view', mode) }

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
    fetch(`${API}/api/items`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => { if (!r.ok) throw new Error(); return r.json() })
      .then(setItems)
      .catch(() => setError('Impossible de charger la collection.'))
      .finally(() => setLoading(false))
  }, [token])

  function startEdit(item, field) {
    setEditing({ id: item.id, field })
    setEditError(null)
    // prix_achat et quantite ne sont plus éditables : ils dérivent des achats.
    if (field === 'cote_actuelle') setEditValue(Number(item.cote_actuelle).toFixed(2))
    else if (field === 'etat') setEditValue(item.etat ?? '')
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
  const filtered = items.filter((i) => {
    const t = i.type || 'scelle'
    return filter === 'carte' ? t === 'carte' : t === 'scelle'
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

  if (!user && !loading) {
    return (
      <div className="text-center my-16">
        <div className="text-5xl mb-4">🔒</div>
        <p className="font-bold text-gray-700 text-lg mb-5">Connectez-vous pour voir votre collection</p>
        <button onClick={onLogin} className="px-6 py-2.5 rounded-full border-2 border-poke-dark bg-poke-yellow font-bold cursor-pointer hover:bg-yellow-300 transition-colors">
          Se connecter
        </button>
      </div>
    )
  }

  return (
    <div className="py-4 pb-10">
      {/* Preview modal */}
      {previewUrl && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={() => setPreviewUrl(null)}>
          <div className="bg-white rounded-2xl p-4 max-w-lg w-full shadow-xl" onClick={(e) => e.stopPropagation()}>
            <img src={previewUrl} alt="aperçu" className="w-full rounded-lg object-contain max-h-96" />
            <button onClick={() => setPreviewUrl(null)} className="mt-3 w-full py-2 rounded-full border-2 border-poke-dark font-bold hover:bg-gray-50">Fermer</button>
          </div>
        </div>
      )}

      {achatsItem && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={() => setAchatsItem(null)}>
          <div className="bg-white rounded-2xl p-4 max-w-xl w-full shadow-xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <p className="font-bold text-lg capitalize mb-0.5">{achatsItem.nom}</p>
            <p className="text-sm text-gray-600 font-medium mb-3">
              {achatsItem.type === 'carte' ? 'Carte' : 'Scellé'}
              {' · '}<strong className="text-gray-900">{Number(achatsItem.quantite || 0)}</strong> ex. en collection
            </p>
            <TransactionsPanel itemId={achatsItem.id} token={token} onItemChange={applyItem} />
            <button onClick={() => setAchatsItem(null)} className="mt-3 w-full py-2 rounded-full border-2 border-poke-dark font-bold hover:bg-gray-50 cursor-pointer">
              Fermer
            </button>
          </div>
        </div>
      )}

      <h1 className="text-center text-3xl font-bold mb-6">Ma Collection</h1>

      {/* Stats cards */}
      {!loading && !error && items.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <StatCard label="Items" value={totalQty} sub={`${filtered.length} ligne${filtered.length !== 1 ? 's' : ''}`} />
          <StatCard label="Investi" value={`${euro(totalAchat)} €`} />
          <StatCard label="Valeur actuelle" value={`${euro(totalCote)} €`} />
          <StatCard
            label="Plus/Moins-value"
            value={`${totalGain >= 0 ? '+' : ''}${euro(totalGain)} €`}
            sub={totalPct !== null ? `${totalPct >= 0 ? '+' : ''}${totalPct.toFixed(1)} %` : undefined}
            accent={totalGain >= 0 ? 'text-green-700' : 'text-red-700'}
          />
        </div>
      )}

      {/* Filters + toggle vue */}
      <div className="flex justify-center items-center gap-2 mb-4 flex-wrap">
        {[
          { id: 'scelle', label: 'Scellés' },
          { id: 'carte', label: 'Cartes' },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`px-4 py-1.5 rounded-full border-2 border-poke-dark font-semibold text-sm cursor-pointer transition-colors ${
              filter === f.id ? 'bg-poke-yellow' : 'bg-white hover:bg-gray-50'
            }`}
          >
            {f.label}
          </button>
        ))}
        <div className="flex gap-1 ml-2">
          <button
            onClick={() => setView('table')}
            title="Vue tableau"
            className={`p-2 rounded-lg border-2 border-poke-dark cursor-pointer transition-colors ${viewMode === 'table' ? 'bg-poke-yellow' : 'bg-white hover:bg-gray-50'}`}
          ><IconTable /></button>
          <button
            onClick={() => setView('cards')}
            title="Vue cartes"
            className={`p-2 rounded-lg border-2 border-poke-dark cursor-pointer transition-colors ${viewMode === 'cards' ? 'bg-poke-yellow' : 'bg-white hover:bg-gray-50'}`}
          ><IconGrid /></button>
        </div>
      </div>

      {/* Tri en mode cartes */}
      {viewMode === 'cards' && sorted.length > 0 && (
        <div className="flex justify-center gap-2 mb-4 flex-wrap">
          {[
            { field: 'id', label: 'Ajout' },
            { field: 'nom', label: 'Nom' },
            { field: 'prix_achat', label: 'Achat' },
            { field: 'cote_actuelle', label: 'Cote' },
            { field: 'gain', label: '+/−' },
          ].map(({ field, label }) => (
            <button key={field} onClick={() => toggleSort(field)}
              className={`px-3 py-1 rounded-full border text-xs font-semibold cursor-pointer transition-colors ${sortBy === field ? 'border-poke-dark bg-poke-dark text-white' : 'border-gray-300 bg-white hover:bg-gray-50'}`}
            >
              {label} {sortBy === field ? (sortDir === 'asc' ? '↑' : '↓') : ''}
            </button>
          ))}
        </div>
      )}

      {editError && <p className="text-center text-red-700 text-sm mb-3 font-medium">{editError}</p>}
      {loading && <p className="text-center text-gray-500 my-10">Chargement de la collection...</p>}
      {error && <p className="text-center text-red-700 my-8">{error}</p>}

      {!loading && !error && (
        <>
          {sorted.length > 0 && viewMode === 'cards' && (
            // Même débordement large que le Catalogue (SetPage), pour les deux
            // onglets : 6 colonnes dans le seul <main> (max-w-5xl) donneraient
            // des cartes plus petites qu'ailleurs.
            <div className="[--bleed:min(1560px,calc(100vw_-_3rem))] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)]">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-5">
                {sorted.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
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
            <div className="overflow-x-auto rounded-xl shadow-sm border border-gray-200">
              <table className="w-full border-collapse bg-white min-w-[820px]">
                <thead>
                  <tr>
                    <th className="px-4 py-3 text-left bg-poke-dark text-white w-14 text-sm">Image</th>
                    <SortTh label="Nom" field="nom" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} />
                    <th className="px-4 py-3 text-left bg-poke-dark text-white w-16 text-sm">Qté</th>
                    <SortTh label="Achat moy." field="prix_achat" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} />
                    <SortTh label="Cote actuelle" field="cote_actuelle" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} />
                    <SortTh label="+/− value" field="gain" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort} />
                    <th className="px-4 py-3 text-left bg-poke-dark text-white text-sm">%</th>
                    <th className="px-4 py-3 text-left bg-poke-dark text-white text-sm whitespace-nowrap">Dernière MAJ</th>
                    <th className="px-4 py-3 bg-poke-dark w-10"></th>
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
                      <tr key={item.id} className={`border-b border-gray-100 ${isDel ? 'bg-red-50' : 'hover:bg-gray-50'} transition-colors`}>
                        {/* Image */}
                        <td className="px-4 py-3">
                          {isEditingImg ? (
                            <span className="flex items-center gap-1">
                              <input
                                type="text" value={editValue}
                                onChange={(e) => setEditValue(e.target.value)}
                                onKeyDown={handleKeyDown} autoFocus
                                placeholder="https://..."
                                className="w-32 border-2 border-poke-dark rounded px-2 py-0.5 text-sm"
                              />
                              <button onClick={saveEdit} disabled={saving} className="text-green-700 font-bold text-lg">✓</button>
                              <button onClick={() => setEditing(null)} className="text-gray-400 font-bold text-lg">✕</button>
                            </span>
                          ) : item.image ? (
                            <span className="flex items-center gap-1.5">
                              <button onClick={() => setPreviewUrl(item.image)} title="Voir l'image">🖼️</button>
                              <button onClick={() => startEdit(item, 'image')} className="text-gray-300 hover:text-poke-dark text-xs" title="Modifier">✏️</button>
                            </span>
                          ) : (
                            <button onClick={() => startEdit(item, 'image')} className="text-xs text-gray-300 hover:text-poke-dark whitespace-nowrap">+ image</button>
                          )}
                        </td>

                        {/* Nom */}
                        <td className="px-4 py-3">
                          <p className="capitalize font-medium text-sm">{item.nom}</p>
                          {item.type === 'carte' && (
                            <p className="text-xs text-gray-400 mt-0.5">
                              {[item.set_extension, item.numero_carte, item.etat].filter(Boolean).join(' · ')}
                            </p>
                          )}
                        </td>

                        {/* Quantité — somme des achats, non modifiable directement */}
                        <td className="px-4 py-3">
                          <span className="text-sm">{qty}</span>
                        </td>

                        {/* Prix de revient moyen — dérivé des achats */}
                        <td className="px-4 py-3">
                          <button
                            onClick={() => setAchatsItem(item)}
                            title="Voir mes achats"
                            className={`flex items-center gap-1.5 text-sm whitespace-nowrap hover:underline ${Number(item.prix_achat || 0) === 0 ? 'text-amber-600 font-semibold' : ''}`}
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
                                className="w-20 border-2 border-poke-dark rounded px-2 py-0.5 text-sm"
                              />
                              <button onClick={saveEdit} disabled={saving} className="text-green-700 font-bold text-lg">✓</button>
                              <button onClick={() => setEditing(null)} className="text-gray-400 font-bold text-lg">✕</button>
                            </span>
                          ) : (
                            <span className="flex items-center gap-1.5 text-sm whitespace-nowrap">
                              {euro(item.cote_actuelle)} €
                              <button onClick={() => startEdit(item, 'cote_actuelle')} className="text-gray-300 hover:text-poke-dark text-xs">✏️</button>
                            </span>
                          )}
                        </td>

                        {/* Gain */}
                        <td className={`px-4 py-3 font-semibold text-sm whitespace-nowrap ${gain >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                          {gain >= 0 ? '+' : ''}{euro(gain)} €
                        </td>
                        <td className={`px-4 py-3 font-semibold text-sm whitespace-nowrap ${pct >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                          {pct >= 0 ? '+' : ''}{pct.toFixed(1)} %
                        </td>

                        {/* MAJ */}
                        <td className="px-4 py-3 text-xs text-gray-400 whitespace-nowrap">{formatMaj(item)}</td>

                        {/* Supprimer */}
                        <td className="px-3 py-3">
                          {isDel ? (
                            <span className="flex flex-col gap-1">
                              <button onClick={() => deleteItem(item.id)} className="text-xs text-white bg-red-600 rounded px-2 py-0.5 font-semibold whitespace-nowrap hover:bg-red-700">
                                Confirmer
                              </button>
                              <button onClick={() => setConfirmDelete(null)} className="text-xs text-gray-500 hover:text-gray-700">Annuler</button>
                            </span>
                          ) : (
                            <button
                              onClick={() => setConfirmDelete(item.id)}
                              className="flex items-center gap-1 text-xs text-gray-400 hover:text-red-600 font-medium transition-colors whitespace-nowrap"
                              title="Supprimer"
                            >
                              🗑 Supprimer
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-gray-50">
                    <td className="px-4 py-3 border-t-2 border-poke-dark"></td>
                    <td className="px-4 py-3 font-bold border-t-2 border-poke-dark text-sm">Total</td>
                    <td className="px-4 py-3 font-bold border-t-2 border-poke-dark text-sm">{totalQty}</td>
                    <td className="px-4 py-3 font-bold border-t-2 border-poke-dark text-sm whitespace-nowrap">{euro(totalAchat)} €</td>
                    <td className="px-4 py-3 font-bold border-t-2 border-poke-dark text-sm whitespace-nowrap">{euro(totalCote)} €</td>
                    <td className={`px-4 py-3 font-bold border-t-2 border-poke-dark text-sm whitespace-nowrap ${totalGain >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                      {totalGain >= 0 ? '+' : ''}{euro(totalGain)} €
                    </td>
                    <td className={`px-4 py-3 font-bold border-t-2 border-poke-dark text-sm ${totalGain >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                      {totalPct !== null ? `${totalPct >= 0 ? '+' : ''}${totalPct.toFixed(1)} %` : '—'}
                    </td>
                    <td className="px-4 py-3 border-t-2 border-poke-dark" colSpan={2}></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : null}
          {sorted.length === 0 && (
            <div className="text-center my-12 text-gray-400">
              <div className="text-4xl mb-3">📦</div>
              <p className="font-semibold text-gray-600">
                {`Aucun ${filter === 'scelle' ? 'scellé' : 'carte'} dans votre collection`}
              </p>
              <p className="text-sm mt-1 text-gray-400">Ajoutez vos premiers items via « Ajouter ».</p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
