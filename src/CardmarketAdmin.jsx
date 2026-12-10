import { useEffect, useState } from 'react'
import { api, euro, useToast } from './ui.jsx'

// Panneau admin des cotes Cardmarket FR : état de la mise à jour automatique,
// lancement à la demande, et association à la main des produits scellés que la
// recherche automatique n'a pas trouvés (lien de la page produit Cardmarket).
export default function CardmarketAdmin({ token }) {
  const toast = useToast()
  const [etat, setEtat] = useState(null)
  const [nom, setNom] = useState('')
  const [lien, setLien] = useState('')
  const [busy, setBusy] = useState(false)
  const charger = () => api('/api/admin/cardmarket', { token }).then(setEtat).catch(() => setEtat(null))
  useEffect(() => {
    charger()
    const t = setInterval(charger, 10000)
    return () => clearInterval(t)
  }, [token])

  const lancer = async () => {
    try { await api('/api/admin/cardmarket/lancer', { token, method: 'POST' }); toast('Mise à jour Cardmarket lancée'); charger() } catch (e) { toast(e.message, 'error') }
  }
  const associer = async (e) => {
    e.preventDefault(); setBusy(true)
    try {
      const r = await api('/api/admin/cardmarket/produit', { token, method: 'POST', body: { nom, lien } })
      toast(r.cote ? `${r.nom} : ${euro(r.cote.prix)}` : `${r.nom} associé`)
      setNom(''); setLien(''); charger()
    } catch (err) { toast(err.message, 'error') } finally { setBusy(false) }
  }

  if (!etat) return null
  const dernier = etat.passages?.[0]
  return (
    <section className="panel p-4 sm:p-5 mb-6 rise">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl">Cotes Cardmarket en français</h2>
          {etat.configure ? (
            <p className="text-sm text-ink-soft mt-1">
              {etat.cotees.cartes} cartes et {etat.cotees.produits} produits scellés cotés. Requêtes aujourd'hui : {etat.requetesDuJour} sur {etat.limiteJour}.
              {dernier && <> Dernier passage le {new Date(dernier.debut).toLocaleString('fr-FR')}{dernier.fin ? `, ${dernier.cartes} cartes et ${dernier.produits} produits mis à jour` : ', en cours'}.</>}
            </p>
          ) : (
            <p className="text-sm text-ink-soft mt-1 max-w-2xl">
              Clés de l'API Cardmarket absentes. Sur cardmarket.com, ouvre Mon compte, puis les paramètres de l'API, et crée une application.
              Copie ses 4 clés dans le fichier <code>.env</code> (CM_APP_TOKEN, CM_APP_SECRET, CM_ACCESS_TOKEN, CM_ACCESS_SECRET), puis relance le serveur.
            </p>
          )}
          {dernier?.erreur && <p className="text-sm text-down font-semibold mt-1">{dernier.erreur}</p>}
        </div>
        <button onClick={lancer} disabled={!etat.configure || etat.enCours} className="btn btn-primary btn-sm">
          {etat.enCours ? 'Mise à jour en cours…' : 'Mettre à jour maintenant'}
        </button>
      </div>

      <form onSubmit={associer} className="grid sm:grid-cols-[1fr_1.4fr_auto] gap-2 mt-4">
        <label className="sr-only" htmlFor="cm-nom">Produit du catalogue</label>
        <input id="cm-nom" className="field" list="cm-introuvables" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Produit, ex. ETB — 151" />
        <datalist id="cm-introuvables">{(etat.introuvables || []).map((n) => <option key={n} value={n} />)}</datalist>
        <label className="sr-only" htmlFor="cm-lien">Lien Cardmarket</label>
        <input id="cm-lien" className="field" value={lien} onChange={(e) => setLien(e.target.value)} placeholder="https://www.cardmarket.com/fr/Pokemon/Products?idProduct=…" />
        <button disabled={busy || !nom.trim() || !/idProduct=\d+/.test(lien)} className="btn">Associer</button>
      </form>
      <p className="text-xs text-ink-soft mt-2">
        Pour un produit scellé non trouvé automatiquement{etat.introuvables?.length ? ` (${etat.introuvables.length} à associer)` : ''} : colle le lien de sa page Cardmarket.
      </p>
    </section>
  )
}
