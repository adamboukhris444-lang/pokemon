import { useEffect, useState } from 'react'
import { API } from './api.js'

const euro = (n) => Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const today = () => new Date().toISOString().slice(0, 10)

// Journal des opérations d'un item : achats et ventes. C'est lui qui détermine
// le stock, le coût moyen pondéré et la plus-value réalisée affichés ailleurs.
export default function TransactionsPanel({ itemId, token, onItemChange }) {
  const [ops, setOps] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState({ date_operation: today(), quantite: '1', prix_unitaire: '' })
  const [editingId, setEditingId] = useState(null)
  const [editDraft, setEditDraft] = useState(null)

  const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }

  useEffect(() => {
    let annule = false
    fetch(`${API}/api/items/${itemId}/transactions`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => { if (!r.ok) throw new Error(); return r.json() })
      .then((d) => { if (!annule) setOps(d) })
      .catch(() => { if (!annule) setError('Chargement impossible.') })
    return () => { annule = true }
  }, [itemId, token])

  async function mutate(url, options) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(url, options)
      const data = await res.json().catch(() => ({}))
      // Le serveur refuse une vente qui dépasse le stock détenu à sa date.
      if (!res.ok) throw new Error(data.error || 'Opération impossible.')
      setOps(data.transactions)
      onItemChange?.(data.item)
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function ajouter(sens) {
    const ok = await mutate(`${API}/api/items/${itemId}/transactions`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        sens,
        date_operation: draft.date_operation || null,
        quantite: Number(draft.quantite) || 1,
        prix_unitaire: Number(draft.prix_unitaire) || 0,
      }),
    })
    if (ok) setDraft({ date_operation: today(), quantite: '1', prix_unitaire: '' })
  }

  async function enregistrer(id) {
    const ok = await mutate(`${API}/api/transactions/${id}`, {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({
        date_operation: editDraft.date_operation,
        quantite: Number(editDraft.quantite),
        prix_unitaire: Number(editDraft.prix_unitaire),
      }),
    })
    if (ok) setEditingId(null)
  }

  const supprimer = (id) => mutate(`${API}/api/transactions/${id}`, { method: 'DELETE', headers: auth })

  if (error && !ops) return <p className="text-sm font-semibold text-red-700 py-2">{error}</p>
  if (!ops) return <p className="text-sm text-gray-500 py-2">Chargement…</p>

  // Mêmes règles que le serveur, pour un récapitulatif cohérent sans aller-retour.
  let stock = 0, cout = 0, realise = 0
  for (const o of ops) {
    const q = Number(o.quantite), pu = Number(o.prix_unitaire)
    if (o.sens === 'vente') {
      const u = stock > 0 ? cout / stock : 0
      realise += q * (pu - u); cout -= q * u; stock -= q
    } else { stock += q; cout += q * pu }
  }
  const moyenne = stock > 0 ? cout / stock : 0

  const cellInput = 'border-2 border-gray-300 focus:border-poke-dark outline-none rounded px-2 py-1 text-sm font-medium'

  return (
    <div className="bg-gray-50 border-2 border-gray-200 rounded-lg p-3">
      <p className="text-xs font-bold text-gray-600 uppercase tracking-wide mb-2">Mes opérations</p>

      {ops.length === 0 ? (
        <p className="text-sm text-gray-500 mb-2">Aucune opération enregistrée.</p>
      ) : (
        <table className="w-full text-sm mb-2">
          <thead>
            <tr className="text-gray-500 text-left">
              <th className="font-bold pb-1.5 text-xs uppercase tracking-wide">Date</th>
              <th className="font-bold pb-1.5 text-xs uppercase tracking-wide">Sens</th>
              <th className="font-bold pb-1.5 text-xs uppercase tracking-wide">Qté</th>
              <th className="font-bold pb-1.5 text-xs uppercase tracking-wide">Prix unitaire</th>
              <th className="font-bold pb-1.5 text-xs uppercase tracking-wide text-right">Total</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ops.map((o) => {
              const edite = editingId === o.id
              const vente = o.sens === 'vente'
              return (
                <tr key={o.id} className="border-t border-gray-200">
                  <td className="py-1.5 pr-2">
                    {edite ? (
                      <input type="date" value={editDraft.date_operation} className={`${cellInput} w-36`}
                        onChange={(e) => setEditDraft({ ...editDraft, date_operation: e.target.value })} />
                    ) : (
                      <span className="font-semibold text-gray-900 tabular-nums">
                        {new Date(o.date_operation).toLocaleDateString('fr-FR')}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${vente ? 'bg-blue-100 text-blue-800' : 'bg-gray-200 text-gray-700'}`}>
                      {vente ? 'Vente' : 'Achat'}
                    </span>
                  </td>
                  <td className="py-1.5 pr-2">
                    {edite ? (
                      <input type="number" min="1" step="1" value={editDraft.quantite} className={`${cellInput} w-16`}
                        onChange={(e) => setEditDraft({ ...editDraft, quantite: e.target.value })} />
                    ) : (
                      <span className="font-semibold text-gray-900 tabular-nums">
                        {vente ? '−' : '+'}{o.quantite}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2">
                    {edite ? (
                      <input type="number" min="0" step="0.01" value={editDraft.prix_unitaire} className={`${cellInput} w-24`}
                        onChange={(e) => setEditDraft({ ...editDraft, prix_unitaire: e.target.value })} />
                    ) : (
                      <span className={`font-semibold tabular-nums ${Number(o.prix_unitaire) === 0 ? 'text-amber-600' : 'text-gray-900'}`}>
                        {euro(o.prix_unitaire)} €
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 text-right whitespace-nowrap font-bold text-gray-900 tabular-nums">
                    {euro(Number(o.quantite) * Number(o.prix_unitaire))} €
                  </td>
                  <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                    {edite ? (
                      <>
                        <button onClick={() => enregistrer(o.id)} disabled={busy} className="text-green-700 font-bold px-1">✓</button>
                        <button onClick={() => setEditingId(null)} className="text-gray-400 font-bold px-1">✕</button>
                      </>
                    ) : (
                      <>
                        <button
                          className="text-gray-300 hover:text-poke-dark px-1" title="Modifier"
                          onClick={() => {
                            setEditingId(o.id)
                            setEditDraft({
                              date_operation: String(o.date_operation).slice(0, 10),
                              quantite: String(o.quantite),
                              prix_unitaire: Number(o.prix_unitaire).toFixed(2),
                            })
                          }}
                        >✏️</button>
                        <button onClick={() => supprimer(o.id)} disabled={busy}
                          className="text-gray-300 hover:text-red-500 px-1" title="Supprimer">✕</button>
                      </>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      {/* Un seul formulaire, deux boutons : c'est le bouton cliqué qui fixe le sens. */}
      <div className="flex flex-wrap items-end gap-2 border-t border-gray-200 pt-2">
        <label className="flex flex-col gap-1 text-xs text-gray-600 font-bold uppercase tracking-wide">
          Date
          <input type="date" value={draft.date_operation} className={`${cellInput} w-36`}
            onChange={(e) => setDraft({ ...draft, date_operation: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-gray-600 font-bold uppercase tracking-wide">
          Qté
          <input type="number" min="1" step="1" value={draft.quantite} className={`${cellInput} w-16`}
            onChange={(e) => setDraft({ ...draft, quantite: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-gray-600 font-bold uppercase tracking-wide">
          Prix unitaire
          <input type="number" min="0" step="0.01" placeholder="0,00" value={draft.prix_unitaire} className={`${cellInput} w-24`}
            onChange={(e) => setDraft({ ...draft, prix_unitaire: e.target.value })} />
        </label>
        <button type="button" onClick={() => ajouter('achat')} disabled={busy}
          className="px-4 py-1.5 rounded-full border-2 border-poke-dark bg-white hover:bg-poke-yellow text-sm font-bold cursor-pointer disabled:opacity-50">
          + Achat
        </button>
        <button type="button" onClick={() => ajouter('vente')} disabled={busy || stock === 0}
          title={stock === 0 ? 'Aucun exemplaire à vendre' : 'Enregistrer une vente'}
          className="px-4 py-1.5 rounded-full border-2 border-blue-700 text-blue-800 bg-white hover:bg-blue-50 text-sm font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
          − Vente
        </button>
      </div>

      <div className="mt-2 pt-2 border-t border-gray-200 text-sm flex flex-wrap justify-between gap-x-4 gap-y-1">
        <span className="text-gray-600 font-medium tabular-nums">
          Stock <strong className="text-gray-900">{stock}</strong> ex. · coût moyen{' '}
          <strong className="text-gray-900">{euro(moyenne)} €</strong>
        </span>
        <span className="font-bold text-gray-900">
          Plus-value réalisée :{' '}
          <span className={`tabular-nums ${realise > 0 ? 'text-green-700' : realise < 0 ? 'text-red-600' : ''}`}>
            {realise > 0 ? '+' : ''}{euro(realise)} €
          </span>
        </span>
      </div>

      {error && <p className="text-sm font-semibold text-red-700 mt-1">{error}</p>}
    </div>
  )
}
