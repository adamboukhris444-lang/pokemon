import { useState } from 'react'
import { API } from './api.js'
import { Modal } from './ui.jsx'

// Ajout d'un booster qui existe en plusieurs illustrations (Générations :
// Dracaufeu, Florizarre, Pikachu, Tortank…) : l'utilisateur coche la ou les
// illustrations qu'il possède, avec une quantité pour chacune. Chaque
// illustration devient sa propre ligne de collection (même nom de produit,
// donc même cote, mais sa propre image et sa « variante »).
export default function ChoixIllustrationsBooster({ nom, illustrations, prix, token, onLogin, owned = false }) {
  const [ouvert, setOuvert] = useState(false)
  const [quantites, setQuantites] = useState({})
  const [etat, setEtat] = useState(owned ? 'owned' : 'idle') // idle | envoi | owned | erreur
  const [erreur, setErreur] = useState(null)

  const total = Object.values(quantites).reduce((s, q) => s + q, 0)
  const changer = (n, delta) => setQuantites((q) => ({ ...q, [n]: Math.max(0, Math.min(99, (q[n] || 0) + delta)) }))

  function ouvrir(e) {
    e.stopPropagation()
    e.preventDefault()
    if (!token) { onLogin?.(); return }
    setQuantites({})
    setErreur(null)
    setOuvert(true)
  }

  async function valider() {
    setEtat('envoi')
    setErreur(null)
    try {
      for (const ill of illustrations) {
        const q = quantites[ill.nom] || 0
        if (!q) continue
        const res = await fetch(`${API}/api/items/from-catalogue`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ nom, type: 'scelle', image: ill.image, prix, variante: ill.nom, quantite: q }),
        })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Échec de l\'ajout.')
      }
      setEtat('owned')
      setOuvert(false)
    } catch (err) {
      setErreur(err.message)
      setEtat(owned ? 'owned' : 'idle')
    }
  }

  return (
    <>
      <button type="button" onClick={ouvrir}
        title={token ? 'Choisir la ou les illustrations à ajouter' : 'Connecte-toi pour ajouter'}
        className={`w-full py-2 rounded-full border-2 text-sm font-bold transition-colors cursor-pointer ${etat === 'owned'
          ? 'bg-up border-up text-white hover:bg-poke-yellow hover:text-on-accent hover:border-ink'
          : 'bg-surface border-ink hover:bg-poke-yellow hover:text-on-accent'}`}>
        {etat === 'owned' ? 'Dans ta collection · en ajouter' : 'Ajouter à ma collection'}
      </button>

      <Modal open={ouvert} onClose={() => setOuvert(false)} title={`Quelle illustration ? ${nom.replace(/^Booster — /, '')}`} width="max-w-2xl">
        <p className="text-sm text-ink-soft mb-4">Choisis la ou les illustrations de booster que tu as, et combien de chacune.</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {illustrations.map((ill) => {
            const q = quantites[ill.nom] || 0
            return (
              <div key={ill.nom}
                className={`rounded-2xl border-2 p-2 flex flex-col items-center gap-2 transition-colors ${q ? 'border-poke-yellow bg-poke-yellow/10' : 'border-line'}`}>
                <button type="button" onClick={() => changer(ill.nom, q ? -q : 1)} className="w-full cursor-pointer" aria-pressed={q > 0}>
                  <img src={ill.image} alt={`Booster ${ill.nom}`} loading="lazy" className="mx-auto h-40 object-contain" />
                  <span className="block mt-1 text-sm font-semibold leading-tight">{ill.nom}</span>
                </button>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => changer(ill.nom, -1)} disabled={!q} aria-label={`Un booster ${ill.nom} de moins`}
                    className="btn btn-ghost btn-sm w-8 disabled:opacity-30">−</button>
                  <span className="tabular w-6 text-center font-bold">{q}</span>
                  <button type="button" onClick={() => changer(ill.nom, 1)} aria-label={`Un booster ${ill.nom} de plus`}
                    className="btn btn-ghost btn-sm w-8">+</button>
                </div>
              </div>
            )
          })}
        </div>
        {erreur && <p className="mt-3 text-sm text-down">{erreur}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setOuvert(false)} className="btn btn-ghost">Annuler</button>
          <button type="button" onClick={valider} disabled={!total || etat === 'envoi'} className="btn btn-primary disabled:opacity-40">
            {etat === 'envoi' ? 'Ajout…' : total ? `Ajouter ${total} booster${total > 1 ? 's' : ''}` : 'Choisis une illustration'}
          </button>
        </div>
      </Modal>
    </>
  )
}
