import { useEffect, useState } from 'react'
import { API } from './api.js'
import { PageHeader, Segmented, Empty, CatChip } from './ui.jsx'
import { ArticleImage } from './market.jsx'
import CardmarketAdmin from './CardmarketAdmin.jsx'

const QUERIES = [
  'Catalogue complet Pokemon TCG France 2025 avec EAN',
  'ETB Display Coffret Pokemon Étincelles Déferlantes EV08 EAN',
  'Boosters Tin Bundle Pokemon Couronne Stellaire Fable Nébuleuse EAN',
  'Pokemon TCG Forces Temporelles Mascarade Crépusculaire EAN référence',
]

export default function ReferentielPage({ token }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [enriching, setEnriching] = useState(false)
  const [query, setQuery] = useState('')
  const [lastResult, setLastResult] = useState(null)
  const [error, setError] = useState(null)
  const [cat, setCat] = useState('')
  const [filtre, setFiltre] = useState('')

  useEffect(() => { loadReferentiel() }, [])

  async function loadReferentiel() {
    setLoading(true)
    try {
      const res = await fetch(`${API}/api/referentiel`, { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) throw new Error()
      setItems(await res.json())
    } catch {
      setError('Impossible de charger le référentiel.')
    } finally {
      setLoading(false)
    }
  }

  async function handleEnrich(e) {
    e.preventDefault()
    setEnriching(true)
    setLastResult(null)
    setError(null)
    try {
      const q = query.trim() || 'produits Pokemon TCG disponibles en France 2024 2025'
      const res = await fetch(`${API}/api/referentiel/enrich`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query: q }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erreur inconnue')
      setLastResult(data)
      await loadReferentiel()
    } catch (err) {
      setError(err.message)
    } finally {
      setEnriching(false)
    }
  }

  const byCategorie = items.reduce((acc, item) => {
    const cat = item.categorie || 'Autre'
    if (!acc[cat]) acc[cat] = []
    acc[cat].push(item)
    return acc
  }, {})

  const categories = Object.keys(byCategorie).sort((a, b) => a.localeCompare(b))
  const q = filtre.trim().toLowerCase()
  const visibles = items.filter((i) => (!cat || (i.categorie || 'Autre') === cat) && (!q || i.nom.toLowerCase().includes(q)))

  return (
    <div className="pb-16">
      <PageHeader title="Référentiel IA">
        L'agent Hermes recherche les produits Pokémon sur internet et les ajoute au catalogue. {items.length} produit{items.length !== 1 ? 's' : ''} indexé{items.length !== 1 ? 's' : ''}.
      </PageHeader>

      <CardmarketAdmin token={token} />

      <form onSubmit={handleEnrich} className="panel p-4 sm:p-5 mb-6 rise">
        <label htmlFor="ref-query" className="block text-sm font-semibold mb-2">Demander à l'agent de chercher</label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input id="ref-query" type="text" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Coffrets Pokémon France 2025, avec leur EAN" className="field flex-1" disabled={enriching} />
          <button type="submit" disabled={enriching} className="btn btn-primary whitespace-nowrap">
            {enriching ? 'Recherche en cours…' : 'Lancer la recherche'}
          </button>
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          {QUERIES.map((s) => (
            <button key={s} type="button" onClick={() => setQuery(s)} disabled={enriching}
              className="text-xs px-3 py-1.5 rounded-full bg-screen hover:bg-line text-ink-soft hover:text-ink cursor-pointer disabled:opacity-40 transition-colors">
              {s}
            </button>
          ))}
        </div>
      </form>

      {enriching && (
        <div className="panel p-6 mb-6 flex items-center gap-4">
          <span className="w-8 h-8 rounded-full border-[3px] border-line border-t-ink animate-spin shrink-0" aria-hidden />
          <div>
            <p className="font-bold">L'agent Hermes cherche sur internet</p>
            <p className="text-sm text-ink-soft">Les produits trouvés sont ajoutés au référentiel. Compte une à trois minutes.</p>
          </div>
        </div>
      )}

      {lastResult && (
        <div className="pop mb-6 p-4 rounded-2xl bg-[#e1f5ea] text-[#0f6b41]">
          <p className="font-bold">
            {lastResult.added.length} nouveau{lastResult.added.length !== 1 ? 'x' : ''} produit{lastResult.added.length !== 1 ? 's' : ''} ajouté{lastResult.added.length !== 1 ? 's' : ''}
            {lastResult.skipped.length > 0 && `, ${lastResult.skipped.length} déjà présent${lastResult.skipped.length !== 1 ? 's' : ''}`}
          </p>
          {lastResult.added.length > 0 && (
            <ul className="mt-2 text-sm list-disc list-inside">
              {lastResult.added.slice(0, 5).map((i) => <li key={i.id}>{i.nom}</li>)}
              {lastResult.added.length > 5 && <li>et {lastResult.added.length - 5} autres</li>}
            </ul>
          )}
        </div>
      )}

      {error && <p className="panel p-4 text-down font-semibold mb-4">{error}</p>}
      {loading && <div className="grid gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-14" />)}</div>}

      {!loading && items.length === 0 && !enriching && (
        <Empty title="Le référentiel est vide">Lance une recherche : l'agent Hermes ajoutera les produits qu'il trouve.</Empty>
      )}

      {!loading && items.length > 0 && (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
            <Segmented label="Catégorie" value={cat} onChange={setCat}
              options={[{ value: '', label: 'Tout', count: items.length }, ...categories.map((c) => ({ value: c, label: c, count: byCategorie[c].length }))]} />
            <label className="sr-only" htmlFor="ref-filtre">Filtrer le référentiel</label>
            <input id="ref-filtre" type="search" value={filtre} onChange={(e) => setFiltre(e.target.value)} placeholder="Filtrer par nom" className="field sm:w-60 sm:ml-auto py-2" />
          </div>

          <div className="panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="tableau min-w-[620px]">
                <thead>
                  <tr><th>Produit</th><th>Catégorie</th><th>Référence</th><th className="num">Sortie</th></tr>
                </thead>
                <tbody>
                  {visibles.map((item, i) => (
                    <tr key={item.id} className="rise" style={{ '--i': Math.min(i, 15) }}>
                      <td>
                        <div className="flex items-center gap-3">
                          <ArticleImage src={item.image_url} alt="" categorie={item.categorie} className="w-11 h-11 rounded-lg bg-screen shrink-0" />
                          <span className="font-semibold">{item.nom}</span>
                        </div>
                      </td>
                      <td><CatChip categorie={item.categorie} /></td>
                      <td className="text-ink-soft tabular">{item.reference || '–'}</td>
                      <td className="num text-ink-soft">{item.annee || new Date(item.created_at).getFullYear()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {visibles.length === 0 && <p className="p-6 text-ink-soft">Aucun produit ne correspond à ce filtre.</p>}
          </div>
        </>
      )}
    </div>
  )
}
