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

  if (error && !ops) return <p className="text-sm font-semibold text-down py-2">{error}</p>
  if (!ops) return <div className="grid gap-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-12" />)}</div>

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

  const cellInput = 'field py-1.5 px-2.5 text-sm'
  const Icone = ({ d }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-3 gap-2">
        {[
          ['En stock', `${stock} ex.`, ''],
          ['Coût moyen', `${euro(moyenne)} €`, ''],
          ['Plus-value réalisée', `${realise > 0 ? '+' : ''}${euro(realise)} €`, realise > 0 ? 'text-up' : realise < 0 ? 'text-down' : ''],
        ].map(([l, v, ton], i) => (
          <div key={l} className="rise rounded-xl bg-surface-2 px-3 py-2.5" style={{ '--i': i }}>
            <dt className="text-xs text-ink-soft">{l}</dt>
            <dd className={`font-display font-bold tabular mt-0.5 ${ton}`}>{v}</dd>
          </div>
        ))}
      </dl>

      <div>
        <h3 className="font-bold mb-2">Historique des opérations</h3>
        {ops.length === 0 ? (
          <p className="text-sm text-ink-soft">Aucune opération enregistrée.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {ops.map((o, i) => {
              const edite = editingId === o.id
              const vente = o.sens === 'vente'
              return (
                <li key={o.id} className={`rise rounded-xl border px-3 py-2.5 transition-colors ${edite ? 'border-ink bg-surface-2' : 'border-line'}`} style={{ '--i': i }}>
                  {edite ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="flex flex-col text-xs text-ink-soft">Date
                        <input type="date" value={editDraft.date_operation} className={`${cellInput} w-40 mt-1`}
                          onChange={(e) => setEditDraft({ ...editDraft, date_operation: e.target.value })} />
                      </label>
                      <label className="flex flex-col text-xs text-ink-soft">Quantité
                        <input type="number" min="1" step="1" value={editDraft.quantite} className={`${cellInput} w-20 mt-1`}
                          onChange={(e) => setEditDraft({ ...editDraft, quantite: e.target.value })} />
                      </label>
                      <label className="flex flex-col text-xs text-ink-soft">Prix unitaire
                        <input type="number" min="0" step="0.01" value={editDraft.prix_unitaire} className={`${cellInput} w-28 mt-1`}
                          onChange={(e) => setEditDraft({ ...editDraft, prix_unitaire: e.target.value })} />
                      </label>
                      <div className="flex gap-2 ml-auto">
                        <button onClick={() => setEditingId(null)} className="btn btn-sm">Annuler</button>
                        <button onClick={() => enregistrer(o.id)} disabled={busy} className="btn btn-primary btn-sm">Enregistrer</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <span className={`w-9 h-9 rounded-full flex items-center justify-center font-bold shrink-0 ${vente ? 'bg-up/15 text-up' : 'bg-surface-2 text-ink'}`} aria-hidden>
                        {vente ? '↗' : '↙'}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm">{vente ? 'Vente' : 'Achat'} de {o.quantite} ex. à{' '}
                          <span className={`tabular ${Number(o.prix_unitaire) === 0 ? 'text-[#b45309]' : ''}`}>{euro(o.prix_unitaire)} €</span>
                        </p>
                        <p className="text-xs text-ink-soft tabular">{new Date(o.date_operation).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
                          {Number(o.prix_unitaire) === 0 && ' · prix à compléter'}</p>
                      </div>
                      <p className={`font-display font-bold tabular ${vente ? 'text-up' : ''}`}>{vente ? '+' : '−'}{euro(Number(o.quantite) * Number(o.prix_unitaire))} €</p>
                      <div className="flex">
                        <button className="w-8 h-8 rounded-full flex items-center justify-center text-ink-soft hover:text-ink hover:bg-surface-2 cursor-pointer transition-colors"
                          title="Modifier" aria-label="Modifier l'opération"
                          onClick={() => {
                            setEditingId(o.id)
                            setEditDraft({
                              date_operation: String(o.date_operation).slice(0, 10),
                              quantite: String(o.quantite),
                              prix_unitaire: Number(o.prix_unitaire).toFixed(2),
                            })
                          }}><Icone d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" /></button>
                        <button onClick={() => supprimer(o.id)} disabled={busy} title="Supprimer" aria-label="Supprimer l'opération"
                          className="w-8 h-8 rounded-full flex items-center justify-center text-ink-soft hover:text-down hover:bg-down/10 cursor-pointer transition-colors">
                          <Icone d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {/* Un seul formulaire, deux boutons : c'est le bouton cliqué qui fixe le sens. */}
      <div className="rounded-2xl bg-surface-2 p-4">
        <h3 className="font-bold mb-3">Nouvelle opération</h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-xs text-ink-soft font-semibold">Date
            <input type="date" value={draft.date_operation} className={`${cellInput} w-40 mt-1`}
              onChange={(e) => setDraft({ ...draft, date_operation: e.target.value })} />
          </label>
          <label className="flex flex-col text-xs text-ink-soft font-semibold">Quantité
            <input type="number" min="1" step="1" value={draft.quantite} className={`${cellInput} w-20 mt-1`}
              onChange={(e) => setDraft({ ...draft, quantite: e.target.value })} />
          </label>
          <label className="flex flex-col text-xs text-ink-soft font-semibold">Prix unitaire (€)
            <input type="number" min="0" step="0.01" placeholder="0,00" value={draft.prix_unitaire} className={`${cellInput} w-28 mt-1`}
              onChange={(e) => setDraft({ ...draft, prix_unitaire: e.target.value })} />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={() => ajouter('achat')} disabled={busy} className="btn btn-primary btn-sm">Ajouter un achat</button>
            <button type="button" onClick={() => ajouter('vente')} disabled={busy || stock === 0}
              title={stock === 0 ? 'Aucun exemplaire à vendre' : 'Enregistrer une vente'} className="btn btn-sm">
              Ajouter une vente
            </button>
          </div>
        </div>
      </div>

      {error && <p className="text-sm font-semibold text-down">{error}</p>}
    </div>
  )
}
