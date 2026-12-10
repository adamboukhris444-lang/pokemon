import { Children, Fragment, createContext, isValidElement, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { API } from './api.js'

export const euro = (n, digits = 2) =>
  Number(n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits })

export const pct = (n) => `${n > 0 ? '+' : ''}${(n * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`

export const pseudoOf = (u) => u?.pseudo || u?.email?.split('@')[0] || 'Membre'

// Inclinaison holographique : écrit la position du pointeur dans des variables
// CSS lues par la classe .holo. Rien ne bouge sur un appareil tactile ni quand
// l'utilisateur a demandé moins d'animations.
export function useHolo(max = 10) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    function move(e) {
      if (e.pointerType === 'touch') return
      const r = el.getBoundingClientRect()
      const x = (e.clientX - r.left) / r.width
      const y = (e.clientY - r.top) / r.height
      el.style.setProperty('--ry', `${(x - 0.5) * max}deg`)
      el.style.setProperty('--rx', `${(0.5 - y) * max}deg`)
      el.style.setProperty('--mx', `${x * 100}%`)
      el.style.setProperty('--my', `${y * 100}%`)
      el.classList.add('is-active')
    }
    function leave() {
      el.style.setProperty('--rx', '0deg')
      el.style.setProperty('--ry', '0deg')
      el.classList.remove('is-active')
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave) }
  }, [max])
  return ref
}

export function Holo({ as: Tag = 'div', className = '', max, children, ...rest }) {
  const ref = useHolo(max)
  return <Tag ref={ref} className={`holo ${className}`} {...rest}>{children}</Tag>
}

// Compteur qui monte jusqu'à sa valeur au premier affichage.
export function CountUp({ value, format = (n) => n.toLocaleString('fr-FR'), duration = 900 }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const target = Number(value) || 0
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(target); return }
    let raf
    const t0 = performance.now()
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / duration)
      setShown(target * (1 - Math.pow(1 - k, 3)))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, duration])
  return <span className="tabular">{format(shown)}</span>
}

export function Variation({ value, className = '', vide = '1re vente' }) {
  if (value === null || value === undefined || !isFinite(value)) {
    return <span className={`text-ink-soft text-sm ${className}`}>{vide}</span>
  }
  const up = value > 0.0005, down = value < -0.0005
  return (
    <span className={`tabular font-bold text-sm inline-flex items-center gap-1 whitespace-nowrap ${up ? 'text-up' : down ? 'text-down' : 'text-ink-soft'} ${className}`}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={down ? 'rotate-180' : ''}>
        {up || down ? <path d="M5 1 9 8H1z" fill="currentColor" /> : <rect x="1" y="4" width="8" height="2" fill="currentColor" />}
      </svg>
      {pct(value)}
    </span>
  )
}

export function Sparkline({ data = [], width = 120, height = 36, stroke, fill = true, animate = true, className = '' }) {
  const id = useRef(`g${Math.random().toString(36).slice(2, 8)}`).current
  if (data.length < 2) {
    return (
      <svg width={width} height={height} className={className} aria-hidden>
        <line x1="0" x2={width} y1={height / 2} y2={height / 2} stroke="var(--color-line)" strokeDasharray="3 4" strokeWidth="2" />
      </svg>
    )
  }
  const min = Math.min(...data), max = Math.max(...data)
  const span = max - min || 1
  const pts = data.map((v, i) => [
    (i / (data.length - 1)) * (width - 4) + 2,
    height - 3 - ((v - min) / span) * (height - 6),
  ])
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const color = stroke || (data[data.length - 1] >= data[0] ? 'var(--color-up)' : 'var(--color-down)')
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden>
      {fill && (
        <>
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity=".22" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${d} L${pts.at(-1)[0]},${height} L${pts[0][0]},${height} Z`} fill={`url(#${id})`} />
        </>
      )}
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
        className={animate ? 'draw' : ''} style={{ '--len': width * 2 }} />
    </svg>
  )
}

export function Modal({ open, onClose, title, children, width = 'max-w-md' }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [open, onClose])
  if (!open) return null
  // Portail : un ancêtre animé (transform) piégerait sinon le position: fixed.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-nuit/50 backdrop-blur-[2px] fade-in" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className={`modal-in bg-surface w-full ${width} rounded-t-3xl sm:rounded-3xl p-6 max-h-[92vh] overflow-y-auto shadow-2xl`}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 mb-4">
          <h2 className="text-xl font-bold">{title}</h2>
          <button onClick={onClose} className="btn btn-ghost btn-sm -mr-2 -mt-1" aria-label="Fermer">✕</button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  )
}

export function Empty({ title, children, action }) {
  return (
    <div className="text-center py-16 px-4">
      <svg width="56" height="56" viewBox="0 0 32 32" className="mx-auto mb-4 opacity-30" aria-hidden>
        <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2" />
        <line x1="2" y1="16" x2="30" y2="16" stroke="currentColor" strokeWidth="2" />
        <circle cx="16" cy="16" r="4.5" fill="var(--color-screen)" stroke="currentColor" strokeWidth="2" />
      </svg>
      <p className="font-display font-bold text-lg">{title}</p>
      {children && <p className="text-ink-soft mt-1 max-w-sm mx-auto">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

// ── Toasts ──────────────────────────────────────────────────────────────────
const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const push = useCallback((message, tone = 'ok') => {
    const id = Math.random()
    setToasts((t) => [...t, { id, message, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] flex flex-col gap-2 items-center w-[calc(100%-2rem)] max-w-sm" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast w-full px-4 py-3 rounded-2xl shadow-lg font-semibold text-sm flex items-center gap-3 ${
            t.tone === 'error' ? 'bg-down text-white' : 'bg-nuit text-white'}`}>
            <span className={`w-2 h-2 rounded-full shrink-0 ${t.tone === 'error' ? 'bg-white' : 'bg-poke-yellow'}`} />
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

export function PokeballIcon({ size = 28, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden fill="none" className={className}>
      <circle cx="16" cy="16" r="15" fill="white" />
      <path d="M1,16 A15,15 0 0,1 31,16 Z" fill="#e3350d" />
      <circle cx="16" cy="16" r="15" fill="none" stroke="#14213d" strokeWidth="2" />
      <line x1="1" y1="16" x2="31" y2="16" stroke="#14213d" strokeWidth="2" />
      <circle cx="16" cy="16" r="5" fill="#14213d" />
      <circle cx="16" cy="16" r="3" fill="white" />
    </svg>
  )
}

export const CAT_TONE = {
  Carte: 'bg-[#e6effa] text-[#1d4f8a]',
  ETB: 'bg-[#fff4cc] text-[#7a5b00]',
  Display: 'bg-[#ffe6dc] text-[#9a3510]',
  'Demi-Display': 'bg-[#ffe6dc] text-[#9a3510]',
  Booster: 'bg-[#e1f5ea] text-[#0f6b41]',
  Coffret: 'bg-[#efe6fb] text-[#5b2d9a]',
  Tin: 'bg-surface-2 text-[#3d4659]',
  Bundle: 'bg-[#e6e9fb] text-[#33408f]',
  'Display Bundle': 'bg-[#e6e9fb] text-[#33408f]',
}

export function CatChip({ categorie }) {
  if (!categorie) return null
  return <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${CAT_TONE[categorie] || 'bg-surface-2 text-ink-soft'}`}>{categorie}</span>
}

export async function api(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    credentials: 'include',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Le serveur ne répond pas. Vérifie qu\'il est démarré.')
  return data
}

// ── Briques de mise en page partagées ───────────────────────────────────────

export function PageHeader({ title, children, action }) {
  return (
    <div className="pt-8 flex flex-col md:flex-row md:items-end justify-between gap-4 mb-7">
      <div>
        <h1 className="text-4xl sm:text-5xl">{title}</h1>
        {children && <p className="text-ink-soft mt-2 max-w-2xl">{children}</p>}
      </div>
      {action && <div className="flex flex-wrap gap-2 self-start md:self-auto">{action}</div>}
    </div>
  )
}

const TON = { up: 'text-up', down: 'text-down' }
export function Stat({ label, value, sub, tone, index = 0, accent = false }) {
  return (
    <div className={`rise rounded-[20px] p-5 ${accent ? 'bg-nuit text-white' : 'panel'}`} style={{ '--i': index }}>
      <p className={`text-sm ${accent ? 'text-white/65' : 'text-ink-soft'}`}>{label}</p>
      <p className={`font-display font-extrabold text-2xl sm:text-3xl mt-1 tabular whitespace-nowrap ${TON[tone] || ''}`}>{value}</p>
      {sub && <p className={`text-xs mt-1 ${accent ? 'text-white/55' : 'text-ink-soft'}`}>{sub}</p>}
    </div>
  )
}

// Sélecteur à onglets compact (remplace les rangées de pastilles).
// Sélecteur à onglets : une pastille glisse jusqu'au choix actif.
export function Segmented({ options, value, onChange, label }) {
  const boite = useRef(null)
  const [pos, setPos] = useState(null)
  useLayoutEffect(() => {
    const placer = () => {
      const b = boite.current?.querySelector('[aria-selected="true"]')
      setPos(b ? { x: b.offsetLeft, w: b.offsetWidth } : null)
    }
    placer()
    const ro = new ResizeObserver(placer)
    if (boite.current) ro.observe(boite.current)
    document.fonts?.ready.then(placer)
    return () => ro.disconnect()
  }, [value, options.length])
  return (
    <div ref={boite} className="sans-barre relative inline-flex max-w-full overflow-x-auto bg-surface border border-line rounded-full p-1 gap-0.5" role="tablist" aria-label={label}>
      <span aria-hidden className="segment-pastille absolute top-1 bottom-1 left-0 rounded-full bg-nuit"
        style={{ transform: `translateX(${pos?.x ?? 0}px)`, width: pos?.w ?? 0, opacity: pos ? 1 : 0 }} />
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={`relative z-10 px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors duration-200 ${
            value === o.value ? 'text-white' : 'text-ink-soft hover:text-ink'}`}>
          {o.label}{o.count !== undefined && <span className={`ml-1.5 text-xs tabular transition-colors duration-200 ${value === o.value ? 'text-white/60' : 'text-ink-soft'}`}>{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

export const signe = (n) => (n > 0 ? '+' : '')
export const tonDe = (n) => (n > 0.004 ? 'up' : n < -0.004 ? 'down' : undefined)

// ── Thèmes ───────────────────────────────────────────────────────────────────
// Le choix est gardé dans le navigateur ; « auto » suit le réglage clair ou
// sombre de l'appareil. index.html applique le thème avant le premier rendu
// pour éviter un flash de la mauvaise couleur.
export const THEMES = [
  { id: 'auto', label: 'Automatique', desc: 'Suit le réglage de ton appareil', couleurs: ['#edf1f7', '#0b1120', '#ffcb05'] },
  { id: 'pokedex', label: 'Pokédex', desc: 'Clair, marine et jaune', couleurs: ['#edf1f7', '#14213d', '#ffcb05'] },
  { id: 'nuit', label: 'Nuit', desc: 'Marine, jaune et rouge du logo', couleurs: ['#0b1426', '#ff5a3c', '#ffcb05'] },
  { id: 'electrik', label: 'Électrik', desc: 'Jaune Pikachu', couleurs: ['#fbf1c4', '#2a2208', '#ffd21f'] },
  { id: 'psy', label: 'Psy', desc: 'Violet et rose Mew', couleurs: ['#f1ebfb', '#24133f', '#ff9bcf'] },
  { id: 'plante', label: 'Plante', desc: 'Vert Bulbizarre', couleurs: ['#e8f3ea', '#12301f', '#a3e36a'] },
  { id: 'feu', label: 'Dracaufeu', desc: 'Sombre, braise et orange', couleurs: ['#170d0a', '#2d1b16', '#ff9a3d'] },
]

const sombreSysteme = () => window.matchMedia('(prefers-color-scheme: dark)').matches

export function appliquerTheme(choix) {
  const t = choix === 'auto' ? (sombreSysteme() ? 'nuit' : 'pokedex') : choix
  if (t === 'pokedex') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = t
  const nuit = getComputedStyle(document.documentElement).getPropertyValue('--color-nuit').trim()
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', nuit || '#14213d')
}

function lireChoix() {
  try { return localStorage.getItem('theme') || 'auto' } catch { return 'auto' }
}

export function useTheme() {
  const [choix, setChoix] = useState(lireChoix)
  useEffect(() => {
    appliquerTheme(choix)
    if (choix !== 'auto') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const suivre = () => appliquerTheme('auto')
    mq.addEventListener('change', suivre)
    return () => mq.removeEventListener('change', suivre)
  }, [choix])

  // Le nouveau thème se répand en cercle depuis le point cliqué (View
  // Transitions). Sans ce support, ou avec moins d'animations demandées, il
  // s'applique directement.
  const changer = useCallback((id, x, y) => {
    const go = () => { appliquerTheme(id); setChoix(id); try { localStorage.setItem('theme', id) } catch {} }
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return go()
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    const vt = document.startViewTransition(go)
    vt.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'cubic-bezier(.2, .8, .2, 1)', pseudoElement: '::view-transition-new(root)' }
      )
    }).catch(() => {})
  }, [])
  return [choix, changer]
}

export function ThemeSwitcher() {
  const [choix, changer] = useTheme()
  const [ouvert, setOuvert] = useState(false)
  const boite = useRef(null)
  useEffect(() => {
    if (!ouvert) return
    const fermer = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !boite.current?.contains(e.target)) setOuvert(false) }
    document.addEventListener('pointerdown', fermer)
    document.addEventListener('keydown', fermer)
    return () => { document.removeEventListener('pointerdown', fermer); document.removeEventListener('keydown', fermer) }
  }, [ouvert])
  return (
    <div ref={boite} className="relative">
      <button onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert} aria-haspopup="true" title="Changer de thème"
        className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${ouvert ? 'bg-white/20' : 'hover:bg-white/10'}`}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden className={`transition-transform duration-500 ${ouvert ? 'rotate-180' : ''}`}>
          <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.5-.9 1.5-1.6 0-.8-.6-1.3-.6-2.1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5C21 6.5 17 3 12 3Z" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="7.5" cy="11" r="1.4" fill="#ffcb05" /><circle cx="10.5" cy="7" r="1.4" fill="#ff6b70" />
          <circle cx="15" cy="7.5" r="1.4" fill="#7ac74c" /><circle cx="17" cy="11.5" r="1.4" fill="#6390f0" />
        </svg>
        <span className="sr-only">Changer de thème</span>
      </button>
      {ouvert && (
        <div role="menu" className="modal-in absolute right-0 top-12 w-72 max-w-[calc(100vw-2rem)] bg-surface text-ink border border-line rounded-2xl shadow-2xl p-2 z-50">
          <p className="px-3 pt-2 pb-1 text-sm font-bold">Thème</p>
          {THEMES.map((t, i) => (
            <button key={t.id} role="menuitemradio" aria-checked={choix === t.id}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                changer(t.id, e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2)
                setOuvert(false)
              }}
              style={{ '--i': i }}
              className={`rise w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left cursor-pointer transition-colors ${choix === t.id ? 'bg-surface-2' : 'hover:bg-surface-2'}`}>
              <span className="w-9 h-9 rounded-full border border-line shrink-0" aria-hidden
                style={{ background: `conic-gradient(${t.couleurs[0]} 0 50%, ${t.couleurs[1]} 50% 80%, ${t.couleurs[2]} 80%)` }} />
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-sm">{t.label}</span>
                <span className="block text-xs text-ink-soft">{t.desc}</span>
              </span>
              {choix === t.id && <span className="pop text-up font-bold" aria-hidden>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Confettis ────────────────────────────────────────────────────────────────
// Petite gerbe festive à un endroit de l'écran (achat, vente confirmée…).
export function confettis(x, y, n = 28) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const css = getComputedStyle(document.documentElement)
  const teintes = ['--color-poke-yellow', '--color-poke-red', '--color-up', '--color-type-water', '--color-type-psychic']
    .map((v) => css.getPropertyValue(v).trim()).filter(Boolean)
  const zone = document.createElement('div')
  zone.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:70;overflow:hidden'
  document.body.appendChild(zone)
  for (let i = 0; i < n; i++) {
    const c = document.createElement('span')
    const taille = 6 + Math.random() * 6
    const hauteur = taille * (Math.random() > 0.5 ? 1 : 0.45)
    const rond = Math.random() > 0.6 ? '50%' : '2px'
    c.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${taille}px;height:${hauteur}px;background:${teintes[i % teintes.length]};border-radius:${rond}`
    zone.appendChild(c)
    const angle = Math.random() * Math.PI * 2
    const v = 90 + Math.random() * 160
    c.animate([
      { transform: 'translate(-50%, -50%) rotate(0deg)', opacity: 1 },
      { transform: `translate(${Math.cos(angle) * v}px, ${Math.sin(angle) * v - 60}px) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: 0.6 },
      { transform: `translate(${Math.cos(angle) * v * 1.2}px, ${Math.sin(angle) * v + 140}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
    ], { duration: 1100 + Math.random() * 500, easing: 'cubic-bezier(.2, .7, .3, 1)', fill: 'forwards' })
  }
  setTimeout(() => zone.remove(), 1800)
}

export function confettisSur(el) {
  if (!el) return
  const r = el.getBoundingClientRect()
  confettis(r.left + r.width / 2, r.top + r.height / 2)
}

// ── Logo PokeStars ───────────────────────────────────────────────────────────
// Une étoile habillée en Pokéball (moitié rouge, moitié blanche, bande et
// bouton central), avec une étincelle dorée qui scintille.
const ETOILE = '32,5 39.35,23.89 59.58,25.04 43.89,37.86 49.05,57.46 32,46.5 14.95,57.46 20.11,37.86 4.42,25.04 24.65,23.89'

export function LogoEtoile({ size = 32, className = '', anime = false }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={className}>
      <defs>
        <clipPath id={`e${id}`}><polygon points={ETOILE} /></clipPath>
        <linearGradient id={`r${id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ff5a3c" /><stop offset="1" stopColor="#d42a0a" /></linearGradient>
        <linearGradient id={`b${id}`} x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      {/* Liseré doré : l'étoile reste lisible sur fond sombre comme sur fond clair. */}
      <polygon points={ETOILE} fill="none" stroke="#ffcb05" strokeWidth="7" strokeLinejoin="round" />
      <g clipPath={`url(#e${id})`}>
        <rect width="64" height="34" fill={`url(#r${id})`} />
        <rect y="34" width="64" height="30" fill="#ffffff" />
        <rect y="31.5" width="64" height="5" fill="#14213d" />
        <rect width="64" height="64" fill={`url(#b${id})`} className={anime ? 'logo-reflet' : ''} />
      </g>
      <polygon points={ETOILE} fill="none" stroke="#14213d" strokeWidth="3.2" strokeLinejoin="round" />
      <circle cx="32" cy="34" r="7.2" fill="#14213d" />
      <circle cx="32" cy="34" r="4" fill="#ffffff" />
      <path d="M52 4 L53.6 8.4 L58 10 L53.6 11.6 L52 16 L50.4 11.6 L46 10 L50.4 8.4 Z" fill="#ffcb05" stroke="#14213d" strokeWidth="1"
        strokeLinejoin="round" className="logo-etincelle" style={{ transformOrigin: '52px 10px' }} />
    </svg>
  )
}

export function LogoPokeStars({ size = 32, className = '', texte = true }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoEtoile size={size} anime />
      {texte && (
        <span className="font-display font-extrabold tracking-tight leading-none" style={{ fontSize: size * 0.62 }}>
          Poke<span className="text-poke-yellow">Stars</span>
        </span>
      )}
    </span>
  )
}

// ── Menu déroulant ───────────────────────────────────────────────────────────
// Remplace <select> : même écriture (<option>, <optgroup>, value, onChange qui
// reçoit e.target.value / e.target.name), mais la liste ouverte est dessinée
// par le site au lieu du système. Clavier : flèches, Début/Fin, Entrée ou
// Espace pour choisir, Échap pour fermer, une lettre pour sauter au choix.
const texteDe = (n) => (n == null || n === false ? '' : Array.isArray(n) ? n.map(texteDe).join('') : typeof n === 'object' ? texteDe(n.props?.children) : String(n))

function lireOptions(children, groupe = null, out = []) {
  for (const el of Children.toArray(children)) {
    if (!isValidElement(el)) continue
    if (el.type === 'optgroup') lireOptions(el.props.children, el.props.label, out)
    else if (el.type === 'option') {
      const v = el.props.value ?? texteDe(el.props.children)
      out.push({ value: String(v), label: texteDe(el.props.children), disabled: !!el.props.disabled, groupe })
    } else if (el.props?.children) lireOptions(el.props.children, groupe, out)
  }
  return out
}

export function Choix({ id, name, value, onChange, onKeyDown, disabled, required, className = '', children, autoFocus, 'aria-label': ariaLabel }) {
  const options = lireOptions(children)
  const choisie = options.find((o) => o.value === String(value ?? '')) || options[0]
  const [ouvert, setOuvert] = useState(false)
  const [sortie, setSortie] = useState(false)
  const [actif, setActif] = useState(0)
  const [place, setPlace] = useState(null)
  const bouton = useRef(null)
  const liste = useRef(null)
  const recherche = useRef({ texte: '', t: 0 })
  const uid = useId()
  const listId = `${uid}-liste`

  const fermer = (rendreFocus = true) => {
    setSortie(true)
    setTimeout(() => { setOuvert(false); setSortie(false) }, 100)
    if (rendreFocus) bouton.current?.focus()
  }
  const choisir = (o) => {
    if (!o || o.disabled) return
    if (o.value !== String(value ?? '')) onChange?.({ target: { name, value: o.value }, currentTarget: { name, value: o.value } })
    fermer()
  }
  const placer = useCallback(() => {
    const r = bouton.current?.getBoundingClientRect()
    if (!r) return
    const bas = window.innerHeight - r.bottom
    const haut = r.top
    const enHaut = bas < 260 && haut > bas
    setPlace({ left: r.left, width: Math.max(r.width, 176), top: enHaut ? undefined : r.bottom + 6, bottom: enHaut ? window.innerHeight - r.top + 6 : undefined, max: Math.min(320, (enHaut ? haut : bas) - 16), enHaut })
  }, [])
  const ouvrir = () => {
    if (disabled) return
    placer()
    setActif(Math.max(0, options.indexOf(choisie)))
    setSortie(false); setOuvert(true)
  }

  useEffect(() => {
    if (!ouvert) return
    const dehors = (e) => { if (!bouton.current?.contains(e.target) && !liste.current?.contains(e.target)) fermer(false) }
    document.addEventListener('pointerdown', dehors)
    window.addEventListener('resize', placer)
    window.addEventListener('scroll', placer, true)
    liste.current?.focus()
    return () => { document.removeEventListener('pointerdown', dehors); window.removeEventListener('resize', placer); window.removeEventListener('scroll', placer, true) }
  }, [ouvert, placer])
  useEffect(() => {
    if (ouvert) liste.current?.querySelector(`[data-i="${actif}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [actif, ouvert])

  const bouger = (pas) => {
    let i = actif
    for (let n = 0; n < options.length; n++) {
      i = (i + pas + options.length) % options.length
      if (!options[i].disabled) break
    }
    setActif(i)
  }
  const sauterALettre = (k) => {
    const r = recherche.current
    r.texte = (Date.now() - r.t < 700 ? r.texte : '') + k.toLowerCase(); r.t = Date.now()
    const i = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(r.texte))
    if (i >= 0) setActif(i)
    return i
  }
  const clavierBouton = (e) => {
    onKeyDown?.(e)
    // Entrée et Échap appartiennent au formulaire quand il les gère (enregistrer, annuler).
    if (e.defaultPrevented || (onKeyDown && (e.key === 'Enter' || e.key === 'Escape'))) return
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); ouvrir() }
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      const i = sauterALettre(e.key)
      if (i >= 0) choisir(options[i])
    }
  }
  const clavierListe = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); bouger(1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); bouger(-1) }
    else if (e.key === 'Home') { e.preventDefault(); setActif(options.findIndex((o) => !o.disabled)) }
    else if (e.key === 'End') { e.preventDefault(); setActif(options.length - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choisir(options[actif]) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer() }
    else if (e.key === 'Tab') fermer(false)
    else if (e.key.length === 1) sauterALettre(e.key)
  }

  let groupePrecedent = null
  return (
    <>
      <button ref={bouton} type="button" id={id} disabled={disabled} autoFocus={autoFocus}
        aria-haspopup="listbox" aria-expanded={ouvert} aria-controls={ouvert ? listId : undefined} aria-label={ariaLabel}
        onClick={() => (ouvert ? fermer() : ouvrir())} onKeyDown={clavierBouton}
        className={`${className} choix text-left flex items-center justify-between gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55`}>
        <span className="truncate">{choisie?.label || ' '}</span>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={`choix-fleche shrink-0 ${ouvert && !sortie ? 'rotate-180' : ''}`}>
          <path d="M2 4.5 6 8.5l4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {required && <input tabIndex={-1} aria-hidden required value={value ?? ''} onChange={() => {}} className="sr-only" />}
      {ouvert && place && createPortal(
        <ul ref={liste} id={listId} role="listbox" tabIndex={-1} aria-activedescendant={`${uid}-o${actif}`}
          onKeyDown={clavierListe}
          className={`choix-liste ${place.enHaut ? 'vers-haut' : ''} ${sortie ? 'en-sortie' : ''}`}
          style={{ left: place.left, width: place.width, top: place.top, bottom: place.bottom, maxHeight: place.max }}>
          {options.map((o, i) => {
            const titre = o.groupe && o.groupe !== groupePrecedent
            groupePrecedent = o.groupe
            const sel = o === choisie
            return (
              <Fragment key={`${o.groupe}-${o.value}-${i}`}>
                {titre && <li role="presentation" className="choix-groupe">{o.groupe}</li>}
                <li id={`${uid}-o${i}`} data-i={i} role="option" aria-selected={sel} aria-disabled={o.disabled || undefined}
                  onPointerEnter={() => !o.disabled && setActif(i)} onClick={() => choisir(o)}
                  className={`choix-option ${i === actif ? 'est-actif' : ''} ${sel ? 'est-choisi' : ''} ${o.disabled ? 'est-off' : ''}`}>
                  <span className="truncate">{o.label}</span>
                  {sel && <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="shrink-0"><path d="m3 7.5 2.5 2.5L11 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                </li>
              </Fragment>
            )
          })}
        </ul>,
        document.body,
      )}
    </>
  )
}
