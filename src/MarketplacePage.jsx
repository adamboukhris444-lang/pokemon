import { useEffect, useMemo, useState } from 'react'
import { api, Empty, Choix } from './ui.jsx'
import { AnnonceCard, BuyModal, useFavoris } from './market.jsx'
import { BoutonAlerte } from './Confiance.jsx'

const TRIS = {
  recent: { label: 'Plus récentes', fn: (a, b) => new Date(b.created_at) - new Date(a.created_at) },
  prix_asc: { label: 'Prix croissant', fn: (a, b) => a.prix - b.prix },
  prix_desc: { label: 'Prix décroissant', fn: (a, b) => b.prix - a.prix },
  affaire: {
    label: 'Meilleures affaires',
    // Les articles jamais vendus n'ont pas de cours : ils passent après ceux qu'on peut comparer.
    fn: (a, b) => ecart(a) - ecart(b),
  },
}
function ecart(a) {
  return a.cours_dernier ? (a.prix - a.cours_dernier) / a.cours_dernier : Infinity
}

export default function MarketplacePage({ user, token, vendeur, onPublish, onBecomeSeller, onLogin }) {
  const [annonces, setAnnonces] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [cat, setCat] = useState('')
  const [tri, setTri] = useState('recent')
  const [langue, setLangue] = useState('')
  const [buying, setBuying] = useState(null)
  const [seulsFavoris, setSeulsFavoris] = useState(false)
  const favorisIds = useFavoris()

  function load() {
    setLoading(true)
    api('/api/annonces')
      .then(setAnnonces)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }
  useEffect(load, [])

  const langues = useMemo(() => [...new Set(annonces.map((a) => a.langue || 'Français'))].sort(), [annonces])
  const categories = useMemo(() => [...new Set(annonces.map((a) => a.categorie).filter(Boolean))].sort(), [annonces])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return annonces
      .filter((a) => !seulsFavoris || favorisIds.has(a.id))
      .filter((a) => !cat || a.categorie === cat)
      .filter((a) => !langue || (a.langue || 'Français') === langue)
      .filter((a) => !q || [a.nom, a.set_extension, a.pseudo].some((f) => (f || '').toLowerCase().includes(q)))
      .sort(TRIS[tri].fn)
  }, [annonces, search, cat, tri, langue, seulsFavoris, favorisIds])

  return (
    <div className="py-8 pb-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-7">
        <div>
          <h1 className="text-4xl sm:text-5xl">Marketplace</h1>
          <p className="text-ink-soft mt-2 max-w-xl">
            Cartes et produits scellés vendus par les membres. Chaque achat confirmé fixe la cote du produit à la Bourse.
          </p>
        </div>
        {user && vendeur?.is_vendeur && <button onClick={onPublish} className="btn btn-primary self-start md:self-auto">Publier une annonce</button>}
        {user && vendeur && !vendeur.is_vendeur && <button onClick={onBecomeSeller} className="btn btn-primary self-start md:self-auto">Devenir vendeur</button>}
        {!user && <button onClick={onLogin} className="btn btn-primary self-start md:self-auto">Se connecter pour vendre</button>}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <label className="sr-only" htmlFor="mk-search">Rechercher</label>
        <input id="mk-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Dracaufeu, Évolutions Prismatiques, un vendeur…" className="field flex-1" />
        {langues.length > 1 && (
          <>
            <label className="sr-only" htmlFor="mk-langue">Langue</label>
            <Choix id="mk-langue" value={langue} onChange={(e) => setLangue(e.target.value)} className="field sm:w-44">
              <option value="">Toutes langues</option>
              {langues.map((l) => <option key={l} value={l}>{l}</option>)}
            </Choix>
          </>
        )}
        <label className="sr-only" htmlFor="mk-tri">Trier</label>
        <Choix id="mk-tri" value={tri} onChange={(e) => setTri(e.target.value)} className="field sm:w-56">
          {Object.entries(TRIS).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
        </Choix>
      </div>

      {(categories.length > 1 || user) && (
        <div className="flex gap-2 overflow-x-auto sans-barre -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap mb-6" role="group" aria-label="Catégorie">
          {user && (
            <button onClick={() => setSeulsFavoris((v) => !v)} aria-pressed={seulsFavoris}
              className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-full text-sm font-semibold transition-colors cursor-pointer ${
                seulsFavoris ? 'bg-poke-red text-white' : 'bg-surface border border-line hover:border-ink'}`}>
              ♥ Mes likes{favorisIds.size ? ` (${favorisIds.size})` : ''}
            </button>
          )}
          {categories.length > 1 && ['', ...categories].map((c) => (
            <button key={c || 'all'} onClick={() => setCat(c)} aria-pressed={cat === c}
              className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-full text-sm font-semibold transition-colors cursor-pointer ${
                cat === c ? 'bg-ink text-surface' : 'bg-surface border border-line hover:border-ink'}`}>
              {c || 'Tout'}
            </button>
          ))}
        </div>
      )}

      {search.trim().length >= 3 && (
        <div className="mb-5"><BoutonAlerte token={token} terme={search.trim()} onLogin={onLogin} /></div>
      )}

      {error && <p className="panel p-4 text-down font-semibold">{error}</p>}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-3 sm:gap-5">
          {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton h-72 sm:h-80" />)}
        </div>
      ) : shown.length === 0 && !error ? (
        <Empty
          title={search || cat ? 'Aucune annonce ne correspond' : 'Aucune annonce en ligne'}
          action={!search && !cat && vendeur?.is_vendeur && <button onClick={onPublish} className="btn btn-primary">Publier la première annonce</button>}
        >
          {search || cat ? 'Essaie un autre nom ou retire le filtre de catégorie.' : 'Les membres vendeurs publient ici leurs cartes et produits scellés.'}
        </Empty>
      ) : (
        <>
          <p className="text-sm text-ink-soft mb-3 tabular">{shown.length} annonce{shown.length > 1 ? 's' : ''}</p>
          <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-3 sm:gap-5">
            {shown.map((a, i) => (
              <AnnonceCard key={a.id} a={a} index={i} />
            ))}
          </div>
        </>
      )}

      {buying && (
        <BuyModal annonce={buying} token={token} user={user} onLogin={onLogin}
          onClose={() => setBuying(null)}
          onDone={(a) => setAnnonces((list) => list.filter((x) => x.id !== a.id))} />
      )}
    </div>
  )
}
