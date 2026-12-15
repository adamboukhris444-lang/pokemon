import { useEffect, useState } from 'react'
import { api, Empty } from './ui.jsx'

// Toutes les extensions du JCC Pokémon en français, par série : chacune mène à
// sa page (/extension/…) avec la liste de ses cartes et leur prix.
export default function ExtensionsPage() {
  const [series, setSeries] = useState(null)
  const [erreur, setErreur] = useState(null)
  const [recherche, setRecherche] = useState('')
  useEffect(() => { api('/api/extensions-series').then(setSeries).catch((e) => setErreur(e.message)) }, [])

  if (erreur) return <Empty title="Extensions indisponibles">{erreur}</Empty>
  const q = recherche.trim().toLowerCase()
  const filtrees = (series || []).map((x) => ({ ...x, sets: x.sets.filter((e) => !q || e.nom.toLowerCase().includes(q)) })).filter((x) => x.sets.length)
  const nb = (series || []).reduce((n, x) => n + x.sets.length, 0)

  return (
    <div className="pb-16">
      <h1 className="pt-6 mb-2 text-4xl sm:text-5xl">Extensions Pokémon</h1>
      <p className="text-ink-soft mb-5">
        {series ? `Les ${nb} extensions du jeu de cartes en français, avec la liste de leurs cartes et le prix de chacune.` : 'Chargement des extensions…'}
      </p>
      <label className="sr-only" htmlFor="ext-recherche">Rechercher une extension</label>
      <input id="ext-recherche" type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)}
        placeholder="Rechercher une extension" className="field max-w-md mb-8" />
      {filtrees.map((x) => (
        <section key={x.id} className="mb-10">
          <h2 className="text-2xl mb-4">{x.nom}</h2>
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {x.sets.map((e) => (
              <li key={e.id}>
                <a href={`/extension/${encodeURIComponent(e.id)}`}
                  className="flex flex-col items-center justify-center gap-2 h-full rounded-2xl border border-line bg-surface p-4 text-center hover:bg-surface-2 transition-colors">
                  {e.logo
                    ? <img src={e.logo} alt="" loading="lazy" className="h-14 max-w-full object-contain" />
                    : <span className="h-14" aria-hidden="true" />}
                  <span className="font-semibold leading-tight">{e.nom}</span>
                  <span className="text-sm text-ink-soft tabular">{e.cartes} cartes</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {series && !filtrees.length && <p className="text-ink-soft">Aucune extension ne correspond à « {recherche} ».</p>}
    </div>
  )
}
