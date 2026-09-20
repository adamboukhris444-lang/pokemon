import { useEffect, useState, useMemo } from 'react'
import { API } from './api.js'
import AddToCollectionButton from './AddToCollectionButton.jsx'

function CardSkeleton() {
  return (
    <div className="animate-pulse flex flex-col items-center">
      <div className="bg-gray-200 rounded-xl w-full aspect-[2/3]" />
      <div className="mt-1.5 w-8 h-3 bg-gray-200 rounded" />
    </div>
  )
}

function CardPlaceholder({ name, number }) {
  return (
    <div className="w-full aspect-[2/3] rounded-xl bg-gradient-to-br from-amber-50 to-yellow-100 border-2 border-amber-200 flex flex-col items-center justify-center gap-1 p-2">
      <span className="text-2xl">🃏</span>
      <span className="text-[10px] text-amber-700 font-medium text-center leading-tight line-clamp-3">{name}</span>
      <span className="text-[9px] text-amber-500 font-mono">{number}</span>
    </div>
  )
}

function CardTile({ card, onZoom, setName, token, onLogin, owned }) {
  // 0 = scan français, 1 = repli anglais (scan FR pas encore publié), 2 = abandon
  const [phase, setPhase] = useState(0)
  const src = phase === 0 ? card.image : card.imageFallback
  const srcHigh = phase === 0 ? card.imageHigh : card.imageHighFallback
  const imgFailed = phase >= 2 || !src

  function handleError() {
    setPhase((p) => (p === 0 && card.imageFallback ? 1 : 2))
  }
  return (
    // <div> et non <button> : le bouton d'ajout en est un, et imbriquer deux
    // boutons est invalide en HTML. Le rôle et le clavier sont rétablis à la main.
    <div
      role="button"
      tabIndex={0}
      onClick={() => onZoom(card)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onZoom(card) } }}
      className="flex flex-col items-center cursor-pointer group text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-poke-dark rounded-xl"
    >
      <div className="relative w-full">
        {imgFailed
          ? <CardPlaceholder name={card.name} number={card.number} />
          : (
            <>
              <img
                key={phase}
                src={src}
                // les vignettes agrandies dépassent la résolution du scan basse
                // définition : sur écran dense, le navigateur prend la version HD
                srcSet={srcHigh ? `${src} 1x, ${srcHigh} 2x` : undefined}
                alt={card.name}
                className="w-full rounded-xl shadow-md group-hover:scale-105 group-hover:shadow-xl transition-all duration-200"
                loading="lazy"
                onError={handleError}
              />
              <span className="absolute top-2 right-2 bg-black/60 text-white text-xs font-mono rounded-full px-2 py-0.5 leading-none">
                {card.number}
              </span>
            </>
          )
        }
      </div>
      <span className="text-sm text-gray-700 mt-2 font-medium text-center leading-tight w-full px-1 line-clamp-2">
        {card.name}
      </span>

      <div className="w-full mt-1.5 px-1">
        <AddToCollectionButton
          token={token}
          onLogin={onLogin}
          owned={owned}
          payload={{
            nom: card.name,
            type: 'carte',
            image: card.image,
            set_extension: setName,
            numero_carte: card.number,
          }}
        />
      </div>
    </div>
  )
}

export default function SetPage({ setId, setName, setLogo, onBack, token, onLogin }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [zoom, setZoom] = useState(null)
  // Numéros déjà possédés dans ce set : survit à un rechargement, contrairement
  // au seul état local du bouton d'ajout.
  const [ownedNumbers, setOwnedNumbers] = useState(new Set())

  // `retryTick` : incrémenté par le bouton « Réessayer » pour redéclencher
  // ce fetch sans recharger toute la page (utile après un redémarrage du
  // serveur backend pendant que cette page était déjà ouverte).
  const [retryTick, setRetryTick] = useState(0)

  useEffect(() => {
    setLoading(true)
    setError(null)
    setData(null)
    fetch(`${API}/api/sets/${setId}/cards`)
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(setData)
      .catch(() => setError('Impossible de charger les cartes de ce set.'))
      .finally(() => setLoading(false))
  }, [setId, retryTick])

  useEffect(() => {
    if (!token) { setOwnedNumbers(new Set()); return }
    fetch(`${API}/api/items`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(items => setOwnedNumbers(new Set(
        items
          .filter(i => i.type === 'carte' && i.set_extension === (data?.name || setName))
          .map(i => String(i.numero_carte))
      )))
      .catch(() => setOwnedNumbers(new Set()))
  }, [token, data, setName])

  const filtered = useMemo(() => {
    if (!data?.cards) return []
    const q = search.trim().toLowerCase()
    if (!q) return data.cards
    return data.cards.filter(c =>
      c.name?.toLowerCase().includes(q) || String(c.number).toLowerCase().includes(q)
    )
  }, [data, search])

  return (
    // La page déborde de <main> (max-w-5xl) pour aligner 6 cartes de front.
    // `100vw - 3rem` garde une marge suffisante pour la barre de défilement,
    // qu'un `100vw` seul ignorerait — d'où un débordement horizontal.
    // Le recentrage se fait par marge négative et surtout PAS par `transform` :
    // celui-ci ferait de ce bloc le référentiel des enfants `position: fixed`,
    // et la modale de zoom ne se positionnerait plus par rapport à la fenêtre.
    <div className="[--bleed:min(1560px,calc(100vw_-_3rem))] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)] py-4 pb-10">
      <button
        onClick={onBack}
        className="mb-5 px-4 py-2 rounded-full border-2 border-poke-dark font-semibold bg-white hover:bg-gray-50 cursor-pointer transition-colors"
      >
        ← Retour au Catalogue
      </button>

      {/* En-tête du set */}
      <div className="flex flex-col items-center mb-6 gap-2">
        {(data?.logo || setLogo) && (
          <img
            src={data?.logo || setLogo}
            alt={data?.name || setName}
            // `max-w-full` en plus de la hauteur : certains logos sont très
            // larges (bandeaux de série) et déborderaient sur petit écran.
            className="max-h-24 sm:max-h-32 max-w-full object-contain"
          />
        )}
        <h1 className="text-2xl font-bold text-center">{data?.name || setName}</h1>
        {data && (
          <p className="text-sm text-gray-400 flex gap-2 items-center">
            {data.serie && <span className="font-medium text-gray-500">{data.serie}</span>}
            {data.releaseDate && <span>· {data.releaseDate.slice(0, 4)}</span>}
            <span>· {data.total} cartes</span>
          </p>
        )}
      </div>

      {/* Barre de recherche */}
      <div className="max-w-md mx-auto mb-6">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Rechercher par nom ou numéro..."
          className="w-full px-4 py-2.5 rounded-full border-2 border-gray-300 focus:border-poke-dark outline-none text-sm"
        />
      </div>

      {error && (
        <div className="text-center my-8">
          <p className="text-red-700">{error}</p>
          <button
            type="button"
            onClick={() => setRetryTick(t => t + 1)}
            className="mt-3 px-4 py-1.5 rounded-full border-2 border-poke-dark bg-white hover:bg-poke-yellow text-sm font-bold cursor-pointer"
          >
            Réessayer
          </button>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && search && (
        <p className="text-center text-gray-400 my-10">Aucune carte pour « {search} »</p>
      )}

      {/* Grille de cartes */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-5">
        {loading
          ? Array.from({ length: 12 }).map((_, i) => <CardSkeleton key={i} />)
          : filtered.map(card => (
              <CardTile
                key={card.id}
                card={card}
                onZoom={setZoom}
                setName={data?.name || setName}
                token={token}
                onLogin={onLogin}
                owned={ownedNumbers.has(String(card.number))}
              />
            ))
        }
      </div>

      {/* Modal zoom */}
      {zoom && (
        <div
          className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
          onClick={() => setZoom(null)}
        >
          <div className="flex flex-col items-center max-w-xs w-full" onClick={e => e.stopPropagation()}>
            {zoom.image
              ? <img
                  src={zoom.imageHigh || zoom.image}
                  alt={zoom.name}
                  className="w-full max-h-[70vh] object-contain rounded-2xl shadow-2xl"
                  // même repli que la vignette : scan anglais si le français manque
                  onError={(e) => {
                    const repli = zoom.imageHighFallback || zoom.imageFallback
                    if (repli && e.currentTarget.src !== repli) e.currentTarget.src = repli
                  }}
                />
              : <div className="w-48 aspect-[2/3] rounded-2xl bg-gradient-to-br from-amber-100 to-yellow-200 border-2 border-amber-300 flex flex-col items-center justify-center gap-2 shadow-2xl">
                  <span className="text-4xl">🃏</span>
                  <span className="text-sm text-amber-700 font-semibold text-center px-4 leading-tight">{zoom.name}</span>
                  <span className="text-xs text-amber-500 font-mono">{zoom.number}</span>
                </div>
            }
            <div className="mt-3 text-center">
              <p className="text-white font-bold text-lg leading-tight">{zoom.name}</p>
              <p className="text-white/50 text-xs mt-0.5 font-mono">
                #{zoom.number}{zoom.setName ? ` · ${zoom.setName}` : ''}
              </p>
            </div>
            <button
              onClick={() => setZoom(null)}
              className="mt-4 px-6 py-2 rounded-full bg-white font-bold text-sm hover:bg-gray-100 cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
