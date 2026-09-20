import { useEffect, useState } from 'react'
import { API } from './api.js'

const euro = (n) => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const signe = (n) => (n > 0 ? '+' : '')
const teinte = (n) => (n > 0 ? 'text-green-700' : n < 0 ? 'text-red-600' : 'text-gray-500')

function Stat({ label, value, sub, tone }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-col gap-0.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">{label}</p>
      <p className={`text-xl font-bold tabular-nums ${tone || 'text-poke-dark'}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400">{sub}</p>}
    </div>
  )
}

export default function PlusValuePage({ token, user, onLogin }) {
  const [lignes, setLignes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!token) { setLoading(false); return }
    fetch(`${API}/api/plus-value`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => { if (!r.ok) throw new Error(); return r.json() })
      .then(setLignes)
      .catch(() => setError('Impossible de charger la plus-value.'))
      .finally(() => setLoading(false))
  }, [token])

  if (!user && !loading) {
    return (
      <div className="text-center my-16">
        <div className="text-5xl mb-4">🔒</div>
        <p className="font-bold text-gray-700 text-lg mb-5">Connectez-vous pour voir votre plus-value</p>
        <button onClick={onLogin} className="px-6 py-2.5 rounded-full border-2 border-poke-dark bg-poke-yellow font-bold cursor-pointer hover:bg-yellow-300 transition-colors">
          Se connecter
        </button>
      </div>
    )
  }

  const realisee = lignes.reduce((s, l) => s + Number(l.plus_value_realisee || 0), 0)
  const latente = lignes.reduce((s, l) => s + Number(l.plus_value_latente || 0), 0)
  const vendus = lignes.filter((l) => Number(l.quantite) === 0).length

  return (
    <div className="py-4 pb-10">
      <h1 className="text-center text-3xl font-bold mb-1">📈 Plus-value</h1>
      <p className="text-center text-sm text-gray-400 mb-6">
        Le gain encaissé sur tes ventes, et le gain potentiel sur ce que tu détiens
      </p>

      {loading && <p className="text-center text-gray-400 my-10">Chargement…</p>}
      {error && <p className="text-center text-red-700 my-8">{error}</p>}

      {!loading && !error && lignes.length === 0 && (
        <p className="text-center text-gray-400 my-10">Aucune opération pour l'instant.</p>
      )}

      {!loading && !error && lignes.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <Stat
              label="Réalisée"
              value={`${signe(realisee)}${euro(realisee)} €`}
              sub="encaissé sur tes ventes"
              tone={teinte(realisee)}
            />
            <Stat
              label="Latente"
              value={`${signe(latente)}${euro(latente)} €`}
              sub="sur ce que tu détiens encore"
              tone={teinte(latente)}
            />
            <Stat
              label="Cumul"
              value={`${signe(realisee + latente)}${euro(realisee + latente)} €`}
              sub={vendus > 0 ? `${vendus} item(s) entièrement vendu(s)` : 'réalisée + latente'}
              tone={teinte(realisee + latente)}
            />
          </div>

          <div className="overflow-x-auto rounded-xl shadow-sm border border-gray-200">
            <table className="w-full border-collapse bg-white min-w-[720px]">
              <thead>
                <tr>
                  <th className="px-4 py-3 text-left bg-poke-dark text-white text-sm">Item</th>
                  <th className="px-4 py-3 text-left bg-poke-dark text-white text-sm">Stock</th>
                  <th className="px-4 py-3 text-left bg-poke-dark text-white text-sm whitespace-nowrap">Coût moyen</th>
                  <th className="px-4 py-3 text-left bg-poke-dark text-white text-sm">Cote</th>
                  <th className="px-4 py-3 text-left bg-poke-dark text-white text-sm">Réalisée</th>
                  <th className="px-4 py-3 text-left bg-poke-dark text-white text-sm">Latente</th>
                </tr>
              </thead>
              <tbody>
                {lignes.map((l) => {
                  const r = Number(l.plus_value_realisee || 0)
                  const lat = Number(l.plus_value_latente || 0)
                  const epuise = Number(l.quantite) === 0
                  return (
                    <tr key={l.id} className={`border-b border-gray-100 ${epuise ? 'bg-gray-50' : 'hover:bg-gray-50'}`}>
                      <td className="px-4 py-3">
                        <p className="capitalize font-medium text-sm">{l.nom}</p>
                        {epuise && <p className="text-xs text-gray-400 mt-0.5">entièrement vendu</p>}
                      </td>
                      <td className="px-4 py-3 text-sm tabular-nums">{l.quantite}</td>
                      <td className="px-4 py-3 text-sm tabular-nums whitespace-nowrap">{euro(l.prix_achat)} €</td>
                      <td className="px-4 py-3 text-sm tabular-nums whitespace-nowrap">{euro(l.cote_actuelle)} €</td>
                      <td className={`px-4 py-3 text-sm font-semibold tabular-nums whitespace-nowrap ${teinte(r)}`}>
                        {r === 0 ? '—' : `${signe(r)}${euro(r)} €`}
                      </td>
                      <td className={`px-4 py-3 text-sm font-semibold tabular-nums whitespace-nowrap ${teinte(lat)}`}>
                        {epuise ? '—' : `${signe(lat)}${euro(lat)} €`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
