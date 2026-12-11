// Cloche de l'en-tête, comme sur Vinted : commandes, offres, likes reçus,
// baisses de prix des articles likés et nouvelles annonces pour les alertes.
// La pastille compte les notifications non lues ; ouvrir la cloche les marque lues.
import { useEffect, useRef, useState } from 'react'
import { api } from './ui.jsx'

const ICONES = { commande: '📦', offre: '💬', favori: '❤️', baisse_prix: '📉', alerte: '🔔' }

function ilYa(d) {
  const s = (Date.now() - new Date(d).getTime()) / 1000
  if (s < 60) return 'à l\'instant'
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`
  if (s < 7 * 86400) return `il y a ${Math.floor(s / 86400)} j`
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

export default function Cloche({ token }) {
  const [ouvert, setOuvert] = useState(false)
  const [data, setData] = useState({ notifications: [], non_lues: 0 })
  const [charge, setCharge] = useState(false)
  const zone = useRef(null)

  const charger = () => api('/api/notifications', { token }).then((d) => { setData(d); setCharge(true) }).catch(() => {})

  useEffect(() => {
    if (!token) return
    charger()
    const t = setInterval(() => { if (document.visibilityState === 'visible') charger() }, 30000)
    window.addEventListener('focus', charger)
    return () => { clearInterval(t); window.removeEventListener('focus', charger) }
  }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  // Clic ailleurs ou Échap : la liste se referme.
  useEffect(() => {
    if (!ouvert) return
    const dehors = (e) => { if (!zone.current?.contains(e.target)) setOuvert(false) }
    const echap = (e) => { if (e.key === 'Escape') setOuvert(false) }
    document.addEventListener('mousedown', dehors)
    document.addEventListener('keydown', echap)
    return () => { document.removeEventListener('mousedown', dehors); document.removeEventListener('keydown', echap) }
  }, [ouvert])

  async function basculer() {
    const va = !ouvert
    setOuvert(va)
    if (va && data.non_lues > 0) {
      // Les notifications restent en gras pendant cette ouverture, puis passent en lues.
      api('/api/notifications/lues', { token, method: 'POST' })
        .then(() => setData((d) => ({ ...d, non_lues: 0 })))
        .catch(() => {})
    }
    if (!va) setData((d) => ({ ...d, notifications: d.notifications.map((n) => ({ ...n, lu_at: n.lu_at || new Date().toISOString() })) }))
  }

  const n = data.non_lues
  return (
    <div ref={zone} className="relative">
      <button type="button" onClick={basculer} aria-expanded={ouvert} aria-haspopup="true" title="Notifications"
        className={`relative inline-flex items-center px-3 py-2 rounded-full transition-colors cursor-pointer ${
          ouvert ? 'bg-surface text-ink' : 'text-white/80 hover:text-white hover:bg-white/10'}`}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
          <path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2Z M10 20a2 2 0 0 0 4 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        <span className="sr-only">Notifications</span>
        {n > 0 && (
          <span key={n} className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-poke-red text-white text-xs font-bold flex items-center justify-center pop tabular"
            aria-label={`${n} notification${n > 1 ? 's' : ''} non lue${n > 1 ? 's' : ''}`}>{n > 99 ? '99+' : n}</span>
        )}
      </button>

      {ouvert && (
        <div role="dialog" aria-label="Notifications"
          className="fixed sm:absolute inset-x-3 sm:inset-x-auto sm:right-0 top-16 sm:top-full sm:mt-2 sm:w-96 max-h-[70vh] overflow-y-auto rounded-2xl bg-surface text-ink border border-line shadow-2xl z-50 fade-in">
          <p className="px-4 pt-4 pb-2 font-display font-extrabold text-lg">Notifications</p>
          {!charge ? (
            <p className="px-4 pb-4 text-sm text-ink-soft">Chargement…</p>
          ) : data.notifications.length === 0 ? (
            <p className="px-4 pb-5 text-sm text-ink-soft">Rien pour l'instant. Tu seras prévenu ici des commandes, des offres, des likes sur tes articles et des baisses de prix de tes favoris.</p>
          ) : (
            <ul className="pb-2">
              {data.notifications.map((x) => (
                <li key={x.id}>
                  <a href={x.lien || '#'} onClick={() => setOuvert(false)}
                    className={`flex gap-3 px-4 py-3 hover:bg-surface-2 transition-colors ${!x.lu_at ? 'bg-screen' : ''}`}>
                    <span aria-hidden className="text-xl leading-none mt-0.5">{ICONES[x.type] || '🔔'}</span>
                    <span className="flex-1 min-w-0">
                      <span className={`block text-sm ${!x.lu_at ? 'font-semibold' : ''}`}>{x.texte}</span>
                      <span className="block text-xs text-ink-soft mt-0.5">{ilYa(x.created_at)}</span>
                    </span>
                    {!x.lu_at && <span aria-label="Non lue" className="w-2 h-2 rounded-full bg-poke-red mt-1.5 shrink-0" />}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
