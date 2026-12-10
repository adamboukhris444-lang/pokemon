import { useEffect, useState } from 'react'
import { api, Empty, PageHeader } from './ui.jsx'
import { AnnonceCard, useFavoris } from './market.jsx'

// Mes likes : toutes les annonces aimées avec le cœur, en vente d'abord.
// Une annonce dont on retire le like disparaît aussitôt de la liste.
export default function LikesPage({ token, user, onLogin, onMarketplace }) {
  const [annonces, setAnnonces] = useState(null)
  const [error, setError] = useState(null)
  const likes = useFavoris()

  useEffect(() => {
    if (!token) return
    api('/api/favoris/annonces', { token })
      .then(setAnnonces)
      .catch((e) => setError(e.message))
  }, [token])

  if (!user) {
    return (
      <Empty title="Connecte-toi pour retrouver tes likes" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>
        Clique sur le cœur d'une annonce pour la garder ici et la retrouver plus tard.
      </Empty>
    )
  }

  const shown = (annonces || []).filter((a) => likes.has(a.id))
  const enVente = shown.filter((a) => a.statut === 'active').length

  return (
    <div>
      <PageHeader title="Mes likes" action={<button onClick={onMarketplace} className="btn">Parcourir la marketplace</button>}>
        Les cartes et articles que tu as aimés avec le cœur ♥. Retire un like en recliquant sur le cœur.
      </PageHeader>

      {error && <p className="panel p-4 text-down font-semibold">{error}</p>}

      {annonces === null && !error ? (
        <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-3 sm:gap-5">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-72 sm:h-80" />)}
        </div>
      ) : shown.length === 0 && !error ? (
        <Empty title="Aucun like pour l'instant" action={<button onClick={onMarketplace} className="btn btn-primary">Découvrir les annonces</button>}>
          Sur la marketplace, clique sur le cœur d'une carte ou d'un article : il apparaîtra ici.
        </Empty>
      ) : (
        <>
          <p className="text-sm text-ink-soft mb-3 tabular">
            {shown.length} like{shown.length > 1 ? 's' : ''}
            {enVente < shown.length && ` · ${enVente} encore en vente`}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-3 sm:gap-5">
            {shown.map((a, i) => <AnnonceCard key={a.id} a={a} index={i} showStatut={a.statut !== 'active'} />)}
          </div>
        </>
      )}
    </div>
  )
}
