import { useEffect, useState, useMemo } from 'react'
import { API } from './api.js'
import AddToCollectionButton from './AddToCollectionButton.jsx'
import { api, euro, Holo, Variation, Segmented } from './ui.jsx'
import { CarteDetail, ReleveCartes, SOURCES } from './CartePokemon.jsx'
import { Vitrine } from './market.jsx'
import { naviguer } from './route.js'

function CardSkeleton() {
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="skeleton w-full aspect-[63/88]" />
      <div className="skeleton w-20 h-3" />
    </div>
  )
}

function CardPlaceholder({ name, number }) {
  return (
    <div className="w-full aspect-[63/88] rounded-[10px] bg-gradient-to-br from-surface-2 to-screen border border-line flex flex-col items-center justify-center gap-1.5 p-3 text-center">
      <svg viewBox="0 0 32 32" className="w-10 opacity-30" aria-hidden><circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2.5" /><line x1="2" y1="16" x2="30" y2="16" stroke="currentColor" strokeWidth="2.5" /><circle cx="16" cy="16" r="4.5" fill="none" stroke="currentColor" strokeWidth="2.5" /></svg>
      <span className="text-xs font-semibold leading-tight line-clamp-3">{name}</span>
      <span className="text-xs text-ink-soft tabular">n° {number}</span>
    </div>
  )
}

function CardTile({ card, onZoom, setName, token, onLogin, owned, prix, index }) {
  // 0 = scan français, 1 = repli anglais (scan FR pas encore publié), 2 = abandon
  const [phase, setPhase] = useState(0)
  // Nouvel essai après un échec : une image ratée pendant un redémarrage du
  // serveur (ou une coupure réseau) ne reste pas remplacée par la Pokéball.
  const [essai, setEssai] = useState(0)
  const src = phase === 0 ? card.image : card.imageFallback
  const srcHigh = phase === 0 ? card.imageHigh : card.imageHighFallback
  const imgFailed = phase >= 2 || !src

  function handleError() {
    setPhase((p) => (p === 0 && card.imageFallback ? 1 : 2))
  }
  useEffect(() => {
    if (phase < 2 || essai >= 3) return
    const t = setTimeout(() => { setEssai((n) => n + 1); setPhase(0) }, 4000 * (essai + 1))
    return () => clearTimeout(t)
  }, [phase, essai])
  return (
    // <div> et non <button> : le bouton d'ajout en est un, et imbriquer deux
    // boutons est invalide en HTML. Le rôle et le clavier sont rétablis à la main.
    <div
      role="button"
      tabIndex={0}
      onClick={() => onZoom(card)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onZoom(card) } }}
      style={{ '--i': index % 30 }}
      className="rise flex flex-col items-center cursor-pointer group text-left rounded-xl"
    >
      <Holo className="carte-3d relative w-full overflow-hidden" max={16}>
        {imgFailed
          ? <CardPlaceholder name={card.name} number={card.number} />
          : (
            <>
              <img
                key={`${phase}-${essai}`}
                src={src}
                // les vignettes agrandies dépassent la résolution du scan basse
                // définition : sur écran dense, le navigateur prend la version HD
                srcSet={srcHigh ? `${src} 1x, ${srcHigh} 2x` : undefined}
                alt={card.name}
                className="w-full block bg-surface-2 text-transparent"
                loading="lazy"
                onError={handleError}
              />
              <span className="absolute top-2 right-2 bg-nuit/70 text-white text-xs font-semibold tabular rounded-full px-2 py-0.5 leading-none">
                {card.number}
              </span>
            </>
          )
        }
      </Holo>
      <span className="text-sm mt-2 font-semibold text-center leading-tight w-full px-1 line-clamp-2 group-hover:underline">
        {card.name}
      </span>
      <span className="h-6 mt-0.5 flex items-center gap-2">
        {prix === undefined ? <span className="skeleton h-4 w-16" />
          : prix?.prix ? <>
              <span className="font-display font-bold tabular pop" title={SOURCES[prix.source]?.titre}>{euro(prix.prix)}</span>
              {SOURCES[prix.source] && <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${SOURCES[prix.source].cls}`} title={SOURCES[prix.source].titre}>{SOURCES[prix.source].court}</span>}
              {prix.variation !== null && <Variation value={prix.variation} className="text-xs pop" />}
            </>
          : <span className="text-xs text-ink-soft">Pas encore relevé</span>}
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
            carte_id: card.id,
            prix: prix?.prix || null,
          }}
        />
      </div>
    </div>
  )
}

// Séries de l'onglet « Cartes promo » du Catalogue (SETS_PROMO).
const PROMOS_RECENTES_EN_HAUT = new Set(['mep', 'svp', 'swshp', 'smp', 'xyp', 'bwp', 'hgssp', 'dpp', 'np', 'basep'])
const numeroPromo = (n) => Number(String(n).match(/\d+/)?.[0] ?? 0)

// Boutons « Communes » / « Rares » de la page d'une extension, pour trouver les
// cartes rares sans faire défiler tout le set. Raretés « communes » : comme les
// boutons de la collection (ItemsPage, Communes).
const RARETES_COMMUNES = new Set(['Commune', 'Peu Commune', 'Rare', 'Holo Rare', 'Rare Holo', 'Promo', 'Sans Rareté',
  'Un Diamant', 'Deux Diamants', 'Trois Diamants', 'Quatre Diamants'])
// Nom court des raretés les plus cherchées (bouton sous « Rares »).
const NOMS_RARETES = {
  'Double rare': 'ex', 'Illustration rare': 'AR', 'Illustration spéciale rare': 'Alternatives (SAR)',
  'Ultra Rare': 'Full art', 'Hyper rare': 'Gold', 'Méga Hyper Rare': 'Méga Gold',
  'Holo Rare V': 'V', 'Holo Rare VMAX': 'VMAX', 'Holo Rare VSTAR': 'VSTAR',
}
const nomRarete = (r) => NOMS_RARETES[r] || r

// routee : page ouverte par son adresse (/extension/…, /carte/…, lues par Google).
// carteId : carte à ouvrir dès le chargement (/carte/30th-c-029).
export default function SetPage({ setId, setName, setLogo, produit, onBack, token, onLogin, routee = false, carteId = null, libelleRetour = 'Catalogue' }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [zoom, setZoom] = useState(null)
  // La carte demandée dans l'adresse s'ouvre une fois le set chargé.
  useEffect(() => {
    if (!carteId || !data?.cards) return
    const c = data.cards.find((x) => x.id === carteId)
    if (c) setZoom(c)
  }, [carteId, data])
  // L'adresse suit la carte ouverte, pour la partager ou la mettre en favori.
  useEffect(() => {
    if (!routee || (carteId && !data)) return
    const url = zoom ? `/carte/${encodeURIComponent(zoom.id)}` : `/extension/${encodeURIComponent(setId)}`
    if (window.location.pathname !== url) window.history.replaceState(null, '', url)
  }, [routee, carteId, data, zoom, setId])
  useEffect(() => {
    if (!routee || !data?.name) return
    document.title = zoom ? `${zoom.name} ${zoom.number} : prix | PokeStars` : `${data.name} : liste des cartes et prix | PokeStars`
  }, [routee, data, zoom])
  const [prix, setPrix] = useState({})
  // Rareté de chaque carte (id TCGdex → « Double rare »…) et filtres choisis.
  const [raretes, setRaretes] = useState({})
  const [groupe, setGroupe] = useState('toutes')
  const [rareteChoisie, setRareteChoisie] = useState('toutes')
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
    const charger = () => fetch(`${API}/api/sets/${setId}/cards`).then(r => { if (!r.ok) throw new Error(); return r.json() })
    charger()
      .catch(() => new Promise((ok) => setTimeout(ok, 1500)).then(charger))
      .then(setData)
      .catch(() => setError('Les cartes de ce set n\'ont pas pu être chargées : le serveur ou TCGdex ne répond pas. Réessaie dans un instant.'))
      .finally(() => setLoading(false))
  }, [setId, retryTick])

  useEffect(() => {
    if (!token) { setOwnedNumbers(new Set()); return }
    fetch(`${API}/api/items`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      // Une carte possédée est reconnue à son identifiant TCGdex (carte_id) : le
      // numéro seul ne suffit pas, un set et son set compagnon fusionnés sur
      // cette page (30e Anniversaire + Collection Classique…) ont tous deux un
      // n° 001. Repli nom + numéro pour les cartes enregistrées sans identifiant.
      .then(items => setOwnedNumbers(new Set(
        items
          .filter(i => i.type === 'carte')
          .flatMap(i => i.carte_id
            ? [`id:${i.carte_id}`]
            : i.set_extension === (data?.name || setName) ? [`nom:${i.nom}|${i.numero_carte}`] : [])
      )))
      .catch(() => setOwnedNumbers(new Set()))
  }, [token, data, setName])

  // Prix eBay français relevés, par paquets, comme sur la page d'un Pokémon.
  useEffect(() => {
    setPrix({})
    if (!data?.cards?.length) return
    let annule = false
    const ids = data.cards.map((c) => c.id)
    ;(async () => {
      for (let i = 0; i < ids.length && !annule; i += 40) {
        const lot = ids.slice(i, i + 40)
        try {
          const res = await api('/api/cartes/prix', { method: 'POST', body: { ids: lot } })
          if (!annule) setPrix((p) => ({ ...p, ...res }))
        } catch {
          if (!annule) setPrix((p) => ({ ...p, ...Object.fromEntries(lot.map((id) => [id, null])) }))
        }
      }
    })()
    return () => { annule = true }
  }, [data])

  // Raretés des cartes, extension par extension (une page peut réunir un set et
  // son set compagnon : 30e Anniversaire + Collection Classique).
  useEffect(() => {
    setRaretes({}); setGroupe('toutes'); setRareteChoisie('toutes')
    if (!data?.cards?.length) return
    let annule = false
    const sets = [...new Set(data.cards.map((c) => c.id.slice(0, c.id.lastIndexOf('-'))))]
    Promise.all(sets.map((s) => fetch(`${API}/api/sets/${encodeURIComponent(s)}/raretes`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))))
      .then((listes) => { if (!annule) setRaretes(Object.assign({}, ...listes)) })
    return () => { annule = true }
  }, [data])

  const estCommune = (c) => !raretes[c.id] || RARETES_COMMUNES.has(raretes[c.id])
  // Raretés « rares » présentes dans le set, dans l'ordre des numéros (ex,
  // full art, AR, alternatives, gold…), avec leur nombre de cartes.
  const boutonsRares = useMemo(() => {
    const vues = new Map()
    for (const c of data?.cards || []) {
      const r = raretes[c.id]
      if (r && !RARETES_COMMUNES.has(r)) vues.set(r, (vues.get(r) || 0) + 1)
    }
    return [...vues].map(([r, n]) => ({ value: r, label: nomRarete(r), count: n }))
  }, [data, raretes])
  const nbRares = boutonsRares.reduce((t, b) => t + b.count, 0)

  const filtered = useMemo(() => {
    if (!data?.cards) return []
    // Séries de promos : numérotées dans l'ordre de sortie, donc les plus
    // récentes (numéro le plus haut) en premier. Tri numérique : TCGdex range
    // « SM100 » avant « SM99 ».
    const cartes = PROMOS_RECENTES_EN_HAUT.has(setId)
      ? [...data.cards].sort((a, b) => numeroPromo(b.number) - numeroPromo(a.number))
      : data.cards
    const parRarete = groupe === 'communes' ? cartes.filter(estCommune)
      : groupe === 'rares' ? cartes.filter((c) => !estCommune(c) && (rareteChoisie === 'toutes' || raretes[c.id] === rareteChoisie))
      : cartes
    const q = search.trim().toLowerCase()
    if (!q) return parRarete
    return parRarete.filter(c =>
      c.name?.toLowerCase().includes(q) || String(c.number).toLowerCase().includes(q)
    )
  }, [data, search, setId, groupe, rareteChoisie, raretes])

  // Boutons Toutes / Communes / Rares, puis, sous « Rares », une rareté précise.
  const filtresRarete = nbRares > 0 && (
    <div className="mt-4 flex flex-col gap-2 items-center md:items-start">
      <Segmented label="Cartes à afficher" value={groupe} onChange={(v) => { setGroupe(v); setRareteChoisie('toutes') }}
        options={[
          { value: 'toutes', label: 'Toutes', count: data.cards.length },
          { value: 'communes', label: 'Cartes communes', count: data.cards.length - nbRares },
          { value: 'rares', label: 'Cartes rares', count: nbRares },
        ]} />
      {groupe === 'rares' && (
        <div className="pop max-w-full">
          <Segmented label="Rareté" value={rareteChoisie} onChange={setRareteChoisie}
            options={[{ value: 'toutes', label: 'Toutes les rares', count: nbRares }, ...boutonsRares]} />
        </div>
      )}
    </div>
  )

  return (
    // La page déborde de <main> (max-w-5xl) pour aligner 6 cartes de front.
    // `100vw - 3rem` garde une marge suffisante pour la barre de défilement,
    // qu'un `100vw` seul ignorerait — d'où un débordement horizontal.
    // Le recentrage se fait par marge négative et surtout PAS par `transform` :
    // celui-ci ferait de ce bloc le référentiel des enfants `position: fixed`,
    // et la modale de zoom ne se positionnerait plus par rapport à la fenêtre.
    <div className="[--bleed:min(1560px,calc(100vw_-_3rem))] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)] py-4 pb-10">
      <button onClick={onBack} className="btn btn-ghost btn-sm -ml-3 mb-4">← {libelleRetour}</button>

      {/* En-tête du set : photo du produit (ETB…) si on vient du catalogue */}
      {produit?.image ? (
        <section className="grid md:grid-cols-[minmax(0,340px)_1fr] gap-8 items-center mb-8 max-w-5xl mx-auto">
          <Vitrine src={produit.image} alt={produit.nom} padding="p-8"
            className="pop rounded-[28px] h-[22rem] sm:h-[26rem] border border-line shadow-[0_30px_60px_-30px_rgba(0,0,0,.5)]" />
          <div className="slide-in text-center md:text-left">
            {(data?.logo || setLogo) && (
              <img src={data?.logo || setLogo} alt="" className="max-h-20 sm:max-h-24 max-w-full object-contain mx-auto md:mx-0 mb-3" />
            )}
            <p className="text-sm text-ink-soft font-semibold">{produit.nom}</p>
            <h1 className="text-4xl sm:text-5xl leading-tight">{data?.name || setName}</h1>
            {data && (
              <p className="text-ink-soft mt-2 tabular">
                {[data.serie, data.releaseDate?.slice(0, 4), `${data.total} cartes`].filter(Boolean).join(', ')}
              </p>
            )}
            <div className="mt-5 max-w-md mx-auto md:mx-0">
              <label className="sr-only" htmlFor="set-search">Rechercher une carte</label>
              <input id="set-search" type="search" value={search} onChange={e => setSearch(e.target.value)}
                placeholder="Rechercher une carte par nom ou numéro" className="field" />
            </div>
            {filtresRarete}
          </div>
        </section>
      ) : (
      <>
      <div className="flex flex-col items-center mb-6 gap-2">
        {(data?.logo || setLogo) && (
          <img
            src={data?.logo || setLogo}
            alt={data?.name || setName}
            // `max-w-full` en plus de la hauteur : certains logos sont très
            // larges (bandeaux de série) et déborderaient sur petit écran.
            className="max-h-24 sm:max-h-32 max-w-full object-contain pop"
          />
        )}
        <h1 className="text-4xl text-center">{data?.name || setName}</h1>
        {data && (
          <p className="text-sm text-ink-soft flex gap-2 items-center">
            {data.serie && <span className="font-medium text-ink-soft">{data.serie}</span>}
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
          className="field"
        />
        <div className="flex justify-center">{filtresRarete}</div>
      </div>
      </>
      )}

      {data?.cards?.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2 mb-6">
          <ReleveCartes q={data.name || setName} nom={`de ${data.name || setName}`} cartes={data.cards} />
        </div>
      )}

      {error && (
        <div className="text-center my-8">
          <p className="text-down font-semibold">{error}</p>
          <button
            type="button"
            onClick={() => setRetryTick(t => t + 1)}
            className="btn btn-sm mt-3"
          >
            Réessayer
          </button>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (search || groupe !== 'toutes') && (
        <p className="text-center text-ink-soft my-10">{search ? `Aucune carte pour « ${search} »` : "Aucune carte de cette rareté"}</p>
      )}

      {/* Grille de cartes */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-x-5 gap-y-7">
        {loading
          ? Array.from({ length: 12 }).map((_, i) => <CardSkeleton key={i} />)
          : filtered.map((card, i) => (
              <CardTile
                key={card.id}
                index={i}
                prix={prix[card.id]}
                card={card}
                onZoom={setZoom}
                setName={data?.name || setName}
                token={token}
                onLogin={onLogin}
                owned={ownedNumbers.has(`id:${card.id}`) || ownedNumbers.has(`nom:${card.name}|${card.number}`)}
              />
            ))
        }
      </div>

      {zoom && (
        <CarteDetail carte={{ ...zoom, setName: data?.name || setName }} token={token} onLogin={onLogin}
          onClose={() => setZoom(null)} onBourse={() => { setZoom(null); naviguer('/bourse') }} />
      )}
    </div>
  )
}
