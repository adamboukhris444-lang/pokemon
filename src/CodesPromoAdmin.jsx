// Codes promo (admin) : créer un code, suivre ses utilisations, le couper.
// La remise est payée par PokeStars : elle porte sur la livraison et la
// protection acheteur, le vendeur reçoit toujours son prix.
import { useEffect, useState } from 'react'
import { api, euro, Empty, useToast, Choix } from './ui.jsx'

const VIDE = { code: '', type: 'montant', valeur: '', min_commande: '', fin: '', max_utilisations: '', premiere_commande: false, description: '' }

function resume(c) {
  const r = c.type === 'livraison' ? 'Livraison offerte'
    : c.type === 'pourcent' ? `-${Number(c.valeur)} % des articles` : `-${euro(c.valeur)}`
  const conditions = [
    Number(c.min_commande) > 0 && `dès ${euro(c.min_commande)}`,
    c.premiere_commande && '1re commande',
    c.max_utilisations && `${c.max_utilisations} utilisations max.`,
    c.fin_jour && `jusqu'au ${new Date(`${c.fin_jour}T12:00:00`).toLocaleDateString('fr-FR')}`,
  ].filter(Boolean)
  return [r, ...conditions].join(' · ')
}

export default function CodesPromoAdmin({ token }) {
  const toast = useToast()
  const [data, setData] = useState(null)
  const [form, setForm] = useState(VIDE)
  const [busy, setBusy] = useState(false)
  const charger = () => api('/api/admin/codes-promo', { token }).then(setData).catch((e) => toast(e.message, 'error'))
  useEffect(() => { charger() }, [token]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  async function creer(e) {
    e.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/codes-promo', { token, method: 'POST', body: form })
      toast(`Code ${form.code.toUpperCase()} créé`)
      setForm(VIDE); charger()
    } catch (err) { toast(err.message, 'error') } finally { setBusy(false) }
  }
  async function basculer(c) {
    try {
      await api(`/api/admin/codes-promo/${encodeURIComponent(c.code)}`, { token, method: 'PATCH', body: { actif: !c.actif } })
      toast(c.actif ? `Code ${c.code} désactivé` : `Code ${c.code} réactivé`); charger()
    } catch (err) { toast(err.message, 'error') }
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-ink-soft max-w-2xl">
        Comme les bons Vinted : une remise payée par PokeStars. Elle porte sur la livraison et la protection acheteur
        (jamais plus que leur montant) : le vendeur reçoit toujours son prix. Chaque membre utilise un code une seule fois.
      </p>

      <form onSubmit={creer} className="panel p-5 grid sm:grid-cols-2 gap-4">
        <p className="sm:col-span-2 font-bold">Nouveau code</p>
        <label className="flex flex-col gap-1"><span className="text-sm font-semibold">Code</span>
          <input name="code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} required
            maxLength={30} placeholder="BIENVENUE" className="field uppercase tracking-wide" /></label>
        <div className="flex flex-col gap-1"><span className="text-sm font-semibold">Type</span>
          <Choix name="type" value={form.type} onChange={set} className="field">
            {Object.entries(data?.types || { montant: 'Remise en euros', pourcent: 'Pourcentage des articles', livraison: 'Livraison offerte' })
              .map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Choix></div>
        {form.type !== 'livraison' && (
          <label className="flex flex-col gap-1"><span className="text-sm font-semibold">{form.type === 'pourcent' ? 'Pourcentage' : 'Montant (€)'}</span>
            <input name="valeur" value={form.valeur} onChange={set} required inputMode="decimal" placeholder={form.type === 'pourcent' ? '10' : '5'} className="field tabular" /></label>
        )}
        <label className="flex flex-col gap-1"><span className="text-sm font-semibold">Minimum d'articles (€, facultatif)</span>
          <input name="min_commande" value={form.min_commande} onChange={set} inputMode="decimal" placeholder="0" className="field tabular" /></label>
        <label className="flex flex-col gap-1"><span className="text-sm font-semibold">Fin (facultatif)</span>
          <input type="date" name="fin" value={form.fin} onChange={set} className="field" /></label>
        <label className="flex flex-col gap-1"><span className="text-sm font-semibold">Utilisations au total (facultatif)</span>
          <input name="max_utilisations" value={form.max_utilisations} onChange={set} inputMode="numeric" placeholder="Illimité" className="field tabular" /></label>
        <label className="flex flex-col gap-1 sm:col-span-2"><span className="text-sm font-semibold">Note interne (facultatif)</span>
          <input name="description" value={form.description} onChange={set} maxLength={200} placeholder="Lancement, partenariat…" className="field" /></label>
        <label className="flex items-center gap-2 sm:col-span-2 cursor-pointer">
          <input type="checkbox" name="premiere_commande" checked={form.premiere_commande} onChange={set} className="accent-ink w-4 h-4" />
          <span className="text-sm">Réservé à la première commande du membre</span></label>
        <button disabled={busy} className="btn btn-primary sm:col-span-2 justify-self-start">Créer le code</button>
      </form>

      {!data ? <div className="skeleton h-32" />
        : data.codes.length === 0 ? <Empty title="Aucun code promo">Crée ton premier code ci-dessus, par exemple BIENVENUE pour la livraison offerte à la première commande.</Empty>
          : (
            <ul className="flex flex-col gap-3">
              {data.codes.map((c) => (
                <li key={c.code} className={`panel p-4 flex flex-wrap items-center gap-3 ${c.actif ? '' : 'opacity-60'}`}>
                  <span className="flex-1 min-w-0">
                    <span className="block font-display font-extrabold text-lg tracking-wide">{c.code}
                      {!c.actif && <span className="ml-2 text-xs font-semibold text-ink-soft">désactivé</span>}</span>
                    <span className="block text-sm text-ink-soft">{resume(c)}</span>
                    {c.description && <span className="block text-xs text-ink-soft mt-0.5">{c.description}</span>}
                  </span>
                  <span className="text-sm text-right tabular">
                    <strong>{c.nb_utilisations}</strong> utilisation{c.nb_utilisations > 1 ? 's' : ''}
                    <span className="block text-xs text-ink-soft">{euro(c.total_remises)} de remises</span>
                  </span>
                  <button onClick={() => basculer(c)} className={`btn btn-sm ${c.actif ? 'btn-danger' : ''}`}>{c.actif ? 'Désactiver' : 'Réactiver'}</button>
                </li>
              ))}
            </ul>
          )}
    </div>
  )
}
