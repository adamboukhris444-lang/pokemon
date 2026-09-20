import { useEffect, useRef, useState } from 'react'
import { API } from './api.js'

// Bouton d'ajout en un clic, partagé par le catalogue (ETB / Display) et la
// page d'un set (cartes). Le produit part avec un prix d'achat à 0, que
// l'utilisateur corrige ensuite depuis sa collection.
//
// `owned` : déjà présent dans la collection (connu du parent, survit donc à
// un rechargement de page). Une fois ajouté ici même, le bouton reste sur
// « Possédé » sans revenir à « + Ajouter » — seul un échec est transitoire.
export default function AddToCollectionButton({ payload, token, onLogin, owned = false, className = '' }) {
  // 'idle' | 'pending' | 'owned' | 'error'
  const [state, setState] = useState(owned ? 'owned' : 'idle')
  const timer = useRef(null)

  // Le parent peut apprendre l'appartenance après montage (sa propre requête
  // de collection arrive après le premier rendu) : on s'aligne dessus tant
  // que l'utilisateur n'a pas lui-même cliqué pendant cette session.
  useEffect(() => {
    if (owned) setState('owned')
  }, [owned])

  // Sans ce nettoyage, le retour à 'idle' s'exécuterait après démontage
  // (changement d'onglet du catalogue, fermeture du set) → avertissement React.
  useEffect(() => () => clearTimeout(timer.current), [])

  async function handleClick(e) {
    // Les deux conteneurs sont cliquables : la carte du catalogue ouvre le set,
    // la vignette d'une carte ouvre le zoom. Sans cela, un ajout déclencherait
    // aussi la navigation.
    e.stopPropagation()
    e.preventDefault()

    if (!token) { onLogin?.(); return }
    if (state === 'pending') return

    setState('pending')
    try {
      const res = await fetch(`${API}/api/items/from-catalogue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Échec de l\'ajout.')
      // Contrairement à l'échec, cet état est définitif pour la session : pas
      // de minuteur de retour à 'idle'.
      setState('owned')
    } catch {
      setState('error')
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setState(owned ? 'owned' : 'idle'), 2000)
    }
  }

  const label = {
    idle:    '+ Ajouter',
    pending: '…',
    owned:   '✓ Possédé',
    error:   '✗ Échec',
  }[state]

  const tone = {
    idle:    'bg-white hover:bg-poke-yellow border-poke-dark',
    pending: 'bg-gray-100 border-gray-300 text-gray-400',
    owned:   'bg-green-600 border-green-600 text-white',
    error:   'bg-red-100 border-red-600 text-red-800',
  }[state]

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={state === 'pending' || state === 'owned'}
      title={token ? (state === 'owned' ? 'Déjà dans ta collection' : 'Ajouter à ma collection') : 'Connecte-toi pour ajouter'}
      className={`w-full py-1.5 rounded-full border-2 text-xs font-bold transition-colors ${tone} ${state === 'owned' ? 'cursor-default' : 'cursor-pointer'} ${className}`}
    >
      {label}
    </button>
  )
}
