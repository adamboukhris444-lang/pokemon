import { useEffect, useMemo, useState } from 'react'
import { api, euro, signe, tonDe, PageHeader, Stat, Empty, CountUp, Segmented } from './ui.jsx'
import { ArticleImage } from './market.jsx'

const montant = (n) => `${signe(n)}${euro(n)}`

// Barre centrée sur zéro : à droite pour un gain, à gauche pour une perte,
// à l'échelle du plus grand écart de la liste.
function Barre({ valeur, max, index }) {
  const part = max ? Math.min(1, Math.abs(valeur) / max) : 0
  const gain = valeur >= 0
  return (
    <div className="relative h-2 w-28 rounded-full bg-screen" aria-hidden>
      <span className="absolute top-0 bottom-0 left-1/2 w-px bg-line" />
      <span className={`absolute top-0 bottom-0 rounded-full origin-${gain ? 'left' : 'right'} ${gain ? 'bg-up left-1/2' : 'bg-down right-1/2'}`}
        style={{ width: `${part * 50}%`, animation: `grow .7s ${200 + index * 40}ms both cubic-bezier(.2,.8,.2,1)` }} />
    </div>
  )
}

export default function PlusValuePage({ token, user, onLogin }) {
  const [lignes, setLignes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  // Scellés et cartes séparés : une carte tirée d'un booster n'a pas de vrai
  // prix d'achat, sa plus-value ne se mélange pas à celle des scellés.
  const [onglet, setOnglet] = useState('scelle')
  // Cartes achetées à l'unité ou tirées d'un booster (« packées »), séparées aussi.
  const [origine, setOrigine] = useState('pack')
  const [enCours, setEnCours] = useState(null)

  const changerOrigine = async (l) => {
    const nouvelle = l.origine === 'achat' ? 'pack' : 'achat'
    setEnCours(l.id)
    try {
      await api(`/api/items/${l.id}`, { token, method: 'PATCH', body: { origine: nouvelle } })
      setLignes((ls) => ls.map((x) => (x.id === l.id ? { ...x, origine: nouvelle } : x)))
    } catch (e) {
      setError(e.message)
    } finally {
      setEnCours(null)
    }
  }

  useEffect(() => {
    if (!token) { setLoading(false); return }
    api('/api/plus-value', { token })
      .then(setLignes)
      .catch(() => setError('La plus-value n\'a pas pu être chargée. Vérifie que le serveur est démarré.'))
      .finally(() => setLoading(false))
  }, [token])

  const typeDe = (l) => (l.type === 'carte' ? 'carte' : 'scelle')
  const nbCartes = lignes.filter((l) => typeDe(l) === 'carte').length
  const onglets = [
    { value: 'scelle', label: 'Scellés', count: lignes.length - nbCartes },
    { value: 'carte', label: 'Cartes', count: nbCartes },
  ]
  const origineDe = (l) => (l.origine === 'achat' ? 'achat' : 'pack')
  const cartes = lignes.filter((l) => typeDe(l) === 'carte')
  const nbPack = cartes.filter((l) => origineDe(l) === 'pack').length
  const ongletsOrigine = [
    { value: 'pack', label: 'Cartes packées', count: nbPack },
    { value: 'achat', label: 'Cartes achetées', count: cartes.length - nbPack },
  ]
  const visibles = useMemo(
    // Les plus chers (cote actuelle) en haut, les moins chers en bas (demande utilisateur).
    () => lignes.filter((l) => typeDe(l) === onglet && (onglet !== 'carte' || origineDe(l) === origine))
      .sort((a, b) => Number(b.cote_actuelle || 0) - Number(a.cote_actuelle || 0) || String(a.nom).localeCompare(String(b.nom), 'fr')),
    [lignes, onglet, origine])

  const totaux = useMemo(() => {
    const lignes = visibles
    const realisee = lignes.reduce((s, l) => s + Number(l.plus_value_realisee || 0), 0)
    const latente = lignes.reduce((s, l) => s + Number(l.plus_value_latente || 0), 0)
    const vendus = lignes.filter((l) => Number(l.quantite) === 0).length
    const max = Math.max(0, ...lignes.map((l) => Math.abs(Number(l.plus_value_latente || 0) + Number(l.plus_value_realisee || 0))))
    // Valeur de ce qui est détenu (cote × quantité) et ce qu'il a coûté.
    const valeur = lignes.reduce((s, l) => s + Number(l.cote_actuelle || 0) * Number(l.quantite || 0), 0)
    const cout = lignes.reduce((s, l) => s + Number(l.prix_achat || 0) * Number(l.quantite || 0), 0)
    return { realisee, latente, vendus, max, valeur, cout }
  }, [visibles])

  if (!user && !loading) {
    return (
      <Empty title="Connecte-toi pour suivre ta plus-value" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>
        Tu verras le gain encaissé sur tes ventes et le gain potentiel sur ce que tu détiens.
      </Empty>
    )
  }

  const { realisee, latente, vendus, max, valeur, cout } = totaux

  return (
    <div className="pb-16">
      <PageHeader title="Plus-value">Le gain encaissé sur tes ventes, et le gain potentiel sur ce que tu détiens encore, à la cote actuelle.</PageHeader>

      {error && <p className="panel p-5 text-down font-semibold">{error}</p>}
      {loading && <div className="grid sm:grid-cols-3 gap-4">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-28" />)}</div>}

      {!loading && !error && lignes.length === 0 && (
        <Empty title="Aucune opération pour l'instant">Ajoute des articles à ta collection : leur plus-value s'affichera ici.</Empty>
      )}

      {!loading && !error && lignes.length > 0 && (
        <div className="mb-5">
          <Segmented label="Type d'article" value={onglet} onChange={setOnglet} options={onglets} />
          {onglet === 'carte' && (
            <div className="mt-3">
              <Segmented label="Origine des cartes" value={origine} onChange={setOrigine} options={ongletsOrigine} />
            </div>
          )}
        </div>
      )}

      {!loading && !error && lignes.length > 0 && visibles.length === 0 && (
        <Empty title={onglet === 'carte' ? (origine === 'pack' ? 'Aucune carte packée' : 'Aucune carte achetée') : "Aucun scellé pour l'instant"}>
          {onglet === 'carte'
            ? `Dans l'autre onglet, le bouton sous chaque carte la passe en carte ${origine === 'pack' ? 'packée' : 'achetée'}.`
            : "Ajoute des scellés à ta collection : leur plus-value s'affichera ici."}
        </Empty>
      )}

      {!loading && !error && visibles.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            <Stat index={0} label={onglet === 'carte' ? (origine === 'pack' ? 'Valeur des cartes packées' : 'Valeur des cartes achetées') : 'Valeur de tes items'}
              value={<CountUp value={valeur} format={(n) => `${euro(n)}`} />}
              sub={`${visibles.reduce((s, l) => s + Number(l.quantite || 0), 0)} en stock, à la cote actuelle`} />
            <Stat index={1} label="Coût d'achat" value={<CountUp value={cout} format={(n) => `${euro(n)}`} />}
              sub="Ce que tu as payé pour ce stock" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <Stat index={2} accent label={onglet === 'carte' ? (origine === 'pack' ? 'Plus-value des cartes packées' : 'Plus-value des cartes achetées') : 'Plus-value des scellés'} tone={undefined}
              value={<CountUp value={realisee + latente} format={(n) => montant(n)} />}
              sub={vendus > 0 ? `Dont ${vendus} article${vendus > 1 ? 's' : ''} entièrement vendu${vendus > 1 ? 's' : ''}` : 'Réalisée et latente'} />
            <Stat index={3} label="Réalisée" tone={tonDe(realisee)} value={<CountUp value={realisee} format={(n) => montant(n)} />} sub="Encaissée sur tes ventes" />
            <Stat index={4} label="Latente" tone={tonDe(latente)} value={<CountUp value={latente} format={(n) => montant(n)} />} sub="Sur ce que tu détiens encore" />
          </div>

          {/* Téléphone : une fiche par article au lieu du tableau à 7 colonnes. */}
          <ul className="md:hidden panel overflow-hidden divide-y divide-line">
            {visibles.map((l) => {
              const r = Number(l.plus_value_realisee || 0)
              const lat = Number(l.plus_value_latente || 0)
              const epuise = Number(l.quantite) === 0
              const ton = (n) => (n > 0 ? 'text-up' : n < 0 ? 'text-down' : 'text-ink-soft')
              return (
                <li key={l.id} className={`p-4 ${epuise ? 'opacity-70' : ''}`}>
                  <div className="flex items-center gap-3">
                    <ArticleImage src={l.image} nom={l.nom} alt="" categorie={l.type === 'carte' ? 'Carte' : null} className="w-12 h-16 rounded-md bg-screen shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold leading-snug line-clamp-2">{l.nom}</p>
                      <p className="text-xs text-ink-soft">{epuise ? 'Entièrement vendu' : l.type === 'carte' ? (origineDe(l) === 'pack' ? 'Carte packée' : 'Carte achetée') : 'Scellé'}, stock {l.quantite}</p>
                      {l.type === 'carte' && (
                        <button type="button" onClick={() => changerOrigine(l)} disabled={enCours === l.id}
                          className="mt-1 text-xs font-semibold text-ink-soft underline underline-offset-2 hover:text-ink cursor-pointer disabled:opacity-50">
                          {origineDe(l) === 'pack' ? 'Passer en achetée' : 'Passer en packée'}
                        </button>
                      )}
                    </div>
                  </div>
                  <dl className="grid grid-cols-4 gap-2 mt-3 text-xs tabular">
                    <div><dt className="text-ink-soft">Coût moy.</dt><dd className="font-semibold text-sm">{euro(l.prix_achat, 0)}</dd></div>
                    <div><dt className="text-ink-soft">Cote</dt><dd className="font-semibold text-sm">{euro(l.cote_actuelle, 0)}</dd></div>
                    <div><dt className="text-ink-soft">Réalisée</dt><dd className={`font-semibold text-sm ${ton(r)}`}>{r === 0 ? '–' : montant(r)}</dd></div>
                    <div><dt className="text-ink-soft">Latente</dt><dd className={`font-semibold text-sm ${ton(epuise ? 0 : lat)}`}>{epuise ? '–' : montant(lat)}</dd></div>
                  </dl>
                </li>
              )
            })}
          </ul>

          <div className="hidden md:block panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="tableau min-w-[760px]">
                <thead>
                  <tr>
                    <th>Article</th>
                    <th className="num">Stock</th>
                    <th className="num">Coût moyen</th>
                    <th className="num">Cote</th>
                    <th className="num">Réalisée</th>
                    <th className="num">Latente</th>
                    <th>Bilan</th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((l, i) => {
                    const r = Number(l.plus_value_realisee || 0)
                    const lat = Number(l.plus_value_latente || 0)
                    const epuise = Number(l.quantite) === 0
                    return (
                      <tr key={l.id} className={`rise ${epuise ? 'opacity-70' : ''}`} style={{ '--i': Math.min(i, 15) }}>
                        <td>
                          <div className="flex items-center gap-3">
                            <ArticleImage src={l.image} nom={l.nom} alt="" categorie={l.type === 'carte' ? 'Carte' : null} className="w-14 h-[4.5rem] rounded-md bg-screen shrink-0" />
                            <div className="min-w-0">
                              <p className="font-semibold truncate max-w-[240px]">{l.nom}</p>
                              <p className="text-xs text-ink-soft">{epuise ? 'Entièrement vendu' : l.type === 'carte' ? (origineDe(l) === 'pack' ? 'Carte packée' : 'Carte achetée') : 'Scellé'}</p>
                              {l.type === 'carte' && (
                                <button type="button" onClick={() => changerOrigine(l)} disabled={enCours === l.id}
                                  className="mt-1 text-xs font-semibold text-ink-soft underline underline-offset-2 hover:text-ink cursor-pointer disabled:opacity-50">
                                  {origineDe(l) === 'pack' ? 'Passer en achetée' : 'Passer en packée'}
                                </button>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="num">{l.quantite}</td>
                        <td className="num">{euro(l.prix_achat)}</td>
                        <td className="num">{euro(l.cote_actuelle)}</td>
                        <td className={`num font-semibold ${r > 0 ? 'text-up' : r < 0 ? 'text-down' : 'text-ink-soft'}`}>{r === 0 ? '–' : montant(r)}</td>
                        <td className={`num font-semibold ${lat > 0 ? 'text-up' : lat < 0 ? 'text-down' : 'text-ink-soft'}`}>{epuise ? '–' : montant(lat)}</td>
                        <td><Barre valeur={r + (epuise ? 0 : lat)} max={max} index={i} /></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
