import { useEffect, useRef, useState } from 'react'
import { API } from './api.js'
import OuvertureETB from './OuvertureETB.jsx'
import { troisDActive } from './Scene3D.jsx'
import { naviguer } from './route.js'

// Bouton d'ajout en un clic, partagé par le catalogue (ETB / Display) et la
// page d'un set (cartes). Le produit part au prix du marché affiché (`payload.prix`,
// ou relu par le serveur), que l'utilisateur peut corriger depuis sa collection.
//
// `owned` : déjà présent dans la collection (connu du parent, survit donc à
// un rechargement de page). Un clic sur le bouton vert annule le dernier ajout
// (un exemplaire), pratique après un ajout par erreur ; sans plus d'exemplaire,
// le bouton redevient « Ajouter à ma collection ».
export default function AddToCollectionButton({ payload, token, onLogin, owned = false, className = '', ouverture = null }) {
  // 'idle' | 'pending' | 'retrait' | 'owned' | 'error'
  const [state, setState] = useState(owned ? 'owned' : 'idle')
  const [erreur, setErreur] = useState(null)
  const timer = useRef(null)
  // Produit scellé ajouté sur grand écran : on joue son ouverture en 3D.
  const [ouvrir, setOuvrir] = useState(false)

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
    if (state === 'pending' || state === 'retrait') return
    if (state === 'owned') return retirer()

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
      if (ouverture && troisDActive()) setOuvrir(true)
    } catch {
      echec('idle', null)
    }
  }

  // Second clic : retire l'exemplaire ajouté (le plus récent).
  async function retirer() {
    setState('retrait')
    try {
      const res = await fetch(`${API}/api/items/retirer-du-catalogue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Échec du retrait.')
      setState(Number(data.quantite) > 0 ? 'owned' : 'idle')
    } catch (err) {
      echec('owned', err.message)
    }
  }

  // Échec passager : message 2,5 s, puis retour à l'état d'avant le clic.
  function echec(retour, message) {
    setErreur(message)
    setState('error')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { setErreur(null); setState(retour) }, 2500)
  }

  const label = {
    idle:    'Ajouter à ma collection',
    pending: 'Ajout…',
    retrait: 'Retrait…',
    owned:   'Dans ta collection',
    error:   erreur || 'Échec, réessaie',
  }[state]

  const tone = {
    idle:    'bg-surface border-ink hover:bg-poke-yellow hover:text-on-accent',
    pending: 'bg-screen border-line text-ink-soft',
    retrait: 'bg-screen border-line text-ink-soft',
    owned:   'bg-up border-up text-white pop hover:bg-down hover:border-down',
    error:   'bg-down/10 border-down text-down',
  }[state]

  return (
    <>
    {ouvrir && <OuvertureETB produit={ouverture} onFermer={() => setOuvrir(false)} onCollection={() => { naviguer('/items') }} />}
    <button
      type="button"
      onClick={handleClick}
      disabled={state === 'pending' || state === 'retrait'}
      title={token ? (state === 'owned' ? 'Cliquer pour retirer cet ajout de ta collection' : 'Ajouter à ma collection') : 'Connecte-toi pour ajouter'}
      className={`group w-full py-2 rounded-full border-2 text-sm font-bold transition-colors ${tone} cursor-pointer ${className}`}
    >
      {/* Au survol, le bouton vert annonce ce que fait le clic. */}
      {state === 'owned'
        ? <><span className="group-hover:hidden">{label}</span><span className="hidden group-hover:inline">Retirer de ma collection</span></>
        : label}
    </button>
    </>
  )
}
