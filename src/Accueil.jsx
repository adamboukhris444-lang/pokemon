import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, euro, CountUp, Variation, Holo } from './ui.jsx'
import { Vitrine } from './market.jsx'
import { photoProduit } from './CataloguePage.jsx'
import Scene3D, { webglDisponible } from './Scene3D.jsx'

const reduit = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
// 1 px de défilement vertical fait avancer la rangée de 1/RAPPORT px.
const RAPPORT = 0.6

// Vrai dès que l'élément entre à l'écran (une seule fois) : les compteurs ne
// démarrent qu'au moment où on les voit.
function useVu(marge = '-10% 0px') {
  const ref = useRef(null)
  const [vu, setVu] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) { setVu(true); return }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setVu(true); io.disconnect() } }, { rootMargin: marge })
    io.observe(el)
    return () => io.disconnect()
  }, [marge])
  return [ref, vu]
}

// ── Rangée qui défile à l'horizontale pendant qu'on descend ─────────────────
// La section est aussi haute que la rangée est longue ; son contenu reste
// collé en haut de l'écran et la rangée glisse vers la gauche au rythme du
// défilement. Sur petit écran ou en mouvement réduit : simple rangée à faire
// défiler du doigt.
function RangeeDefilante({ titre, sousTitre, children }) {
  const section = useRef(null)
  const piste = useRef(null)
  const [actif, setActif] = useState(false)

  useLayoutEffect(() => {
    const s = section.current, p = piste.current
    if (!s || !p) return
    let raf = 0
    // Largeur utile sans la barre de défilement (100vw la compte, d'où --sb).
    const largeur = () => document.documentElement.clientWidth
    const mesurer = () => {
      document.documentElement.style.setProperty('--sb', `${window.innerWidth - largeur()}px`)
      const ok = !reduit() && largeur() >= 768 && p.scrollWidth > largeur()
      setActif(ok)
      s.style.height = ok ? `${(p.scrollWidth - largeur()) * RAPPORT + window.innerHeight}px` : ''
      if (!ok) p.style.transform = ''
    }
    const suivre = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        if (!s.style.height) return
        const debut = s.getBoundingClientRect().top
        const course = s.offsetHeight - window.innerHeight
        const k = Math.min(1, Math.max(0, -debut / course))
        p.style.transform = `translate3d(${-k * (p.scrollWidth - largeur())}px, 0, 0)`
        // Profondeur : chaque carte grandit un peu en passant au centre de l'écran.
        const centre = largeur() / 2
        for (const el of p.children) {
          const r = el.getBoundingClientRect()
          const d = Math.min(1, Math.abs(r.left + r.width / 2 - centre) / centre)
          el.style.setProperty('--proche', (1 - d).toFixed(3))
        }
      })
    }
    mesurer(); suivre()
    const ro = new ResizeObserver(() => { mesurer(); suivre() })
    ro.observe(p)
    window.addEventListener('scroll', suivre, { passive: true })
    window.addEventListener('resize', mesurer)
    return () => { ro.disconnect(); window.removeEventListener('scroll', suivre); window.removeEventListener('resize', mesurer); cancelAnimationFrame(raf) }
  }, [children])

  return (
    <section ref={section} className="relative [--bleed:calc(100vw_-_var(--sb,0px))] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)]">
      <div className={actif ? 'sticky top-16 h-[calc(100vh-4rem)] flex flex-col justify-center overflow-hidden' : 'py-10'}>
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 mb-6" data-reveal>
          <h2 className="text-4xl sm:text-5xl">{titre}</h2>
          {sousTitre && <p className="text-ink-soft mt-2 max-w-xl">{sousTitre}</p>}
        </div>
        <div className={actif ? '' : 'overflow-x-auto sans-barre'}>
          <div ref={piste} className="flex gap-6 w-max px-[max(1rem,calc((100vw-80rem)/2+1.5rem))] will-change-transform">
            {children}
          </div>
        </div>
      </div>
    </section>
  )
}

function CarteTendance({ c, index, onOuvrir }) {
  const [src, setSrc] = useState(c.image)
  const [cassee, setCassee] = useState(false)
  if (cassee) return null
  const repli = () => {
    const bas = src.replace('%2Fhigh.png', '%2Flow.png').replace('/high.png', '/low.png')
    if (bas !== src) setSrc(bas)
    else setCassee(true)
  }
  return (
    <button onClick={onOuvrir} className="tendance group w-56 shrink-0 text-left cursor-pointer" style={{ '--i': index }}>
      <Holo className="rounded-[4.5%/3.2%] overflow-hidden shadow-[0_24px_40px_-20px_rgba(0,0,0,.75)]" max={12}>
        <img src={src} alt={c.nom} onError={repli} className="w-full block aspect-[63/88] object-cover bg-surface-2" loading="lazy" />
      </Holo>
      <p className="mt-3 font-display font-bold leading-tight truncate">{c.nom}</p>
      <p className="text-xs text-ink-soft truncate">{c.extension}, n° {c.numero}</p>
      <p className="mt-1 flex items-center gap-2">
        <span className="font-display font-extrabold text-xl tabular">{euro(c.prix)}</span>
        <Variation value={c.variation} vide="" className="text-xs" />
      </p>
    </button>
  )
}

// ── Animations liées au défilement ──────────────────────────────────────────
// Chaque élément marqué data-scroll reçoit --v, de 0 (il entre par le bas de
// l'écran) à 1 (il est à sa place, aux deux tiers de la hauteur). Le CSS en
// tire le mouvement : tout avance quand on descend et recule quand on remonte.
// Les nombres marqués data-compte comptent en même temps jusqu'à leur valeur.
const formatEuro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
export function useAnimationsDefilement() {
  useEffect(() => {
    if (reduit()) return
    let raf = 0
    const dessiner = () => {
      raf = 0
      const H = window.innerHeight
      for (const el of document.querySelectorAll('main [data-scroll]')) {
        const r = el.getBoundingClientRect()
        const v = Math.min(1, Math.max(0, (H - r.top) / (H * 0.55)))
        const t = v.toFixed(3)
        if (el.style.getPropertyValue('--v') === t) continue
        el.style.setProperty('--v', t)
        for (const n of el.querySelectorAll('[data-compte]')) {
          n.textContent = formatEuro.format(Number(n.dataset.compte) * lisse(v / 0.85))
        }
      }
    }
    const demander = () => { if (!raf) raf = requestAnimationFrame(dessiner) }
    dessiner()
    const mo = new MutationObserver(demander)
    mo.observe(document.querySelector('main') || document.body, { childList: true, subtree: true })
    window.addEventListener('scroll', demander, { passive: true })
    window.addEventListener('resize', demander)
    return () => { mo.disconnect(); window.removeEventListener('scroll', demander); window.removeEventListener('resize', demander); cancelAnimationFrame(raf) }
  }, [])
}

// ── Chiffres du marché ──────────────────────────────────────────────────────
// Grand écran : la section se fige, chaque chiffre arrive en très grand,
// compte au rythme du défilement, puis laisse place au suivant. Une frise en
// bas montre les quatre chiffres et s'allume au fur et à mesure.
function ChiffresMarche({ bourse, nbCartes, nbProduits }) {
  const grand = useGrandEcran()
  const idx = bourse?.pokeindex?.serie?.at(-1)?.valeur
  const chiffres = [
    ['PokéIndex', 'L\'indice du marché, base 1000 à la première vente', idx, (n) => n.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })],
    ['Échangés entre membres', 'Volume total des ventes conclues sur PokeStars', Number(bourse?.stats?.volume || 0), (n) => euro(n, 0)],
    ['Cartes cotées', 'Cartes françaises avec une cote Cardmarket', nbCartes, (n) => Math.round(n).toLocaleString('fr-FR')],
    ['Scellés cotés', 'ETB, displays et coffrets avec une cote Cardmarket', nbProduits, (n) => Math.round(n).toLocaleString('fr-FR')],
  ].filter(([, , v]) => v > 0)

  const section = useRef(null)
  const grands = useRef([])
  const nombres = useRef([])
  const frise = useRef([])
  const PAR_CHIFFRE = 520
  useLayoutEffect(() => {
    if (!grand || !chiffres.length) return
    const s = section.current
    let raf = 0
    const dessiner = () => {
      raf = 0
      const n = chiffres.length
      const p = Math.min(1, Math.max(0, -s.getBoundingClientRect().top / (n * PAR_CHIFFRE)))
      chiffres.forEach(([, , v, f], k) => {
        const t = p * n - k                                // 0 → 1 pendant le tour de ce chiffre
        const entree = lisse(t / 0.25)
        const sortie = k === n - 1 ? 0 : lisse((t - 0.8) / 0.2)
        const compte = lisse((t - 0.1) / 0.6)
        const el = grands.current[k]
        if (el) {
          el.style.opacity = (entree * (1 - sortie)).toFixed(3)
          el.style.transform = `translate3d(0, ${(1 - entree) * 120 - sortie * 120}px, 0) scale(${0.85 + 0.15 * entree - 0.1 * sortie})`
          el.style.visibility = entree * (1 - sortie) < 0.01 ? 'hidden' : 'visible'
        }
        if (nombres.current[k]) nombres.current[k].textContent = f(v * compte)
        const pastille = frise.current[k]
        if (pastille) pastille.style.setProperty('--rempli', String(Math.min(1, Math.max(0, compte))))
      })
    }
    const demander = () => { if (!raf) raf = requestAnimationFrame(dessiner) }
    dessiner()
    window.addEventListener('scroll', demander, { passive: true })
    window.addEventListener('resize', demander)
    return () => { window.removeEventListener('scroll', demander); window.removeEventListener('resize', demander); cancelAnimationFrame(raf) }
  })

  if (!chiffres.length) return null
  if (!grand) {
    return (
      <section className="py-16 grid grid-cols-2 gap-x-6 gap-y-10 border-y border-line my-6">
        {chiffres.map(([label, , v, f]) => <ChiffreSimple key={label} label={label} v={v} f={f} />)}
      </section>
    )
  }
  return (
    <section ref={section} className="relative" style={{ height: `calc(100vh - 4rem + ${chiffres.length * PAR_CHIFFRE}px)` }}>
      <div className="sticky top-16 h-[calc(100vh-4rem)] flex flex-col items-center justify-center overflow-hidden">
        <div className="relative w-full flex-1 flex items-center justify-center">
          {chiffres.map(([label, detail, , f], k) => (
            <div key={label} ref={(el) => { grands.current[k] = el }} className="absolute inset-x-0 text-center will-change-transform" style={{ opacity: 0 }}>
              <p className="text-ink-soft text-lg mb-2">{label}</p>
              <p ref={(el) => { nombres.current[k] = el }} className="font-display font-extrabold leading-none tabular text-[clamp(5rem,13vw,11rem)]">{f(0)}</p>
              <p className="text-ink-soft mt-4 max-w-md mx-auto">{detail}</p>
            </div>
          ))}
        </div>
        <div className="w-full max-w-4xl grid gap-4 pb-10 px-4" style={{ gridTemplateColumns: `repeat(${chiffres.length}, 1fr)` }}>
          {chiffres.map(([label, , v, f], k) => (
            <div key={label} ref={(el) => { frise.current[k] = el }} className="frise-chiffre">
              <span className="block h-1 rounded-full bg-line overflow-hidden"><span className="frise-barre block h-full bg-poke-yellow" /></span>
              <span className="block mt-2 text-sm text-ink-soft">{label}</span>
              <span className="block font-display font-bold tabular">{f(v)}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function ChiffreSimple({ label, v, f }) {
  const [ref, vu] = useVu()
  return (
    <div ref={ref}>
      <p className="font-display font-extrabold text-5xl leading-none tabular">{vu ? <CountUp value={v} format={f} duration={1200} /> : f(0)}</p>
      <p className="text-ink-soft mt-2">{label}</p>
    </div>
  )
}

// ── Scellés les plus cotés ──────────────────────────────────────────────────
// Chaque colonne monte à sa vitesse, les boîtes se redressent en arrivant.
function ScellesCotes({ produits, onNavigate }) {
  const liste = produits.filter((p) => photoProduit(p.nom)).slice(0, 8)
  if (liste.length < 4) return null
  return (
    <section className="py-16">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8" data-scroll style={{ '--dy': '50px' }}>
        <div>
          <h2 className="text-4xl sm:text-6xl">Les scellés qui valent de l'or</h2>
          <p className="text-ink-soft mt-2">Cote Cardmarket d’abord, ventes eBay si Cardmarket n’a pas de prix fiable.</p>
        </div>
        <button onClick={() => onNavigate('catalogue')} className="btn">Voir tout le catalogue</button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
        {liste.map((p, i) => (
          <div key={p.nom} data-scroll style={{ '--dy': `${90 + (i % 4) * 45}px`, '--dr': `${i % 2 ? 5 : -5}deg`, '--ds': '.12' }}>
            <button onClick={() => onNavigate('catalogue')}
              className="survol-monte w-full bg-surface border border-line rounded-[18px] overflow-hidden text-left cursor-pointer hover:border-ink-soft">
              <Vitrine src={photoProduit(p.nom)} alt={p.nom} className="h-56" padding="p-4" />
              <div className="p-4">
                <p className="text-xs text-ink-soft">{p.nom.split(' — ')[0]}</p>
                <p className="font-display font-bold leading-tight truncate">{p.nom.split(' — ').slice(1).join(' — ') || p.nom}</p>
                <p className="mt-1 flex items-center gap-2">
                  <span className="font-display font-extrabold text-xl tabular" data-compte={p.prix}>{euro(p.prix)}</span>
                  <Variation value={p.variation} vide="" className="text-xs" />
                </p>
              </div>
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

// ── Dernières ventes entre membres ──────────────────────────────────────────
// Les lignes glissent depuis la droite, leur prix compte en arrivant.
function DernieresVentes({ ventes, onNavigate }) {
  if (!ventes?.length) return null
  return (
    <section className="py-16 grid lg:grid-cols-[1fr_1.4fr] gap-10 items-start">
      <div className="lg:sticky lg:top-24" data-scroll style={{ '--dx': '-80px', '--dy': '0px' }}>
        <h2 className="text-4xl sm:text-6xl">Ça vient de se vendre</h2>
        <p className="text-ink-soft mt-2 max-w-md">Chaque vente conclue entre membres fixe le cours du produit à la Bourse.</p>
        <button onClick={() => onNavigate('bourse')} className="btn btn-primary mt-6">Voir la Bourse</button>
      </div>
      <ul className="divide-y divide-line">
        {ventes.slice(0, 8).map((v, i) => (
          <li key={v.id} data-scroll style={{ '--dx': `${140 + (i % 3) * 30}px`, '--dy': '0px', '--ds': '0' }} className="flex items-center gap-3 sm:gap-4 py-4">
            <span className="font-display font-extrabold text-lg sm:text-2xl tabular w-20 sm:w-28 shrink-0" data-compte={v.prix}>{euro(v.prix)}</span>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold truncate">{v.nom}</span>
              <span className="block text-xs sm:text-sm text-ink-soft">
                {v.etat ? `${v.etat}, ` : ''}vendue par {v.vendeur_pseudo}, le {new Date(v.conclue_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}
              </span>
            </span>
            <Variation value={v.variation} vide="" className="text-xs sm:text-sm shrink-0" />
          </li>
        ))}
      </ul>
    </section>
  )
}

// Sections de l'accueil sous le titre : tout vient des prix réellement relevés.
export default function AccueilVitrine({ onNavigate, onOuvrirCarte }) {
  useAnimationsDefilement()
  const [bourse, setBourse] = useState(null)
  const [cartes, setCartes] = useState([])
  const [produits, setProduits] = useState([])
  useEffect(() => {
    api('/api/bourse').then(setBourse).catch(() => {})
    api('/api/tendances/cartes').then(setCartes).catch(() => {})
    api('/api/tendances/produits').then(setProduits).catch(() => {})
  }, [])

  return (
    <>
      <ChiffresMarche bourse={bourse} nbCartes={cartes.length} nbProduits={produits.length} />
      <ScellesCotes produits={produits} onNavigate={onNavigate} />
      <DernieresVentes ventes={bourse?.recentes} onNavigate={onNavigate} />
    </>
  )
}

// ── Accueil : la roue de cartes ─────────────────────────────────────────────
// Au chargement, l'éventail des trois cartes les plus chères est à droite du
// titre. En descendant, le titre s'efface, l'éventail glisse au centre et
// s'ouvre en une grande roue ; la roue tourne au fil du défilement et fait
// passer toutes les cartes cotées, chacune annoncée au centre avec son prix.
// Tout est calculé à chaque image (transform et opacity seulement), sans
// re-rendu React : seul le nom de la carte au centre passe par l'état.
const lisse = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }
const melange = (a, b, t) => a + (b - a) * t

function useGrandEcran() {
  const test = () => window.innerWidth >= 1024 && !reduit()
  const [ok, setOk] = useState(test)
  useEffect(() => {
    const maj = () => setOk(test())
    window.addEventListener('resize', maj)
    return () => window.removeEventListener('resize', maj)
  }, [])
  return ok
}

function useCartesAccueil() {
  const [cartes, setCartes] = useState(null)
  useEffect(() => {
    Promise.all([api('/api/bourse').catch(() => ({})), api('/api/tendances/cartes').catch(() => [])]).then(([b, t]) => {
      // Les trois de l'éventail d'abord (cours de la Bourse), la plus chère au centre.
      const top = (b?.produits || []).filter((p) => p.categorie === 'Carte' && p.image_url)
        .sort((x, y) => Number(y.dernier) - Number(x.dernier)).slice(0, 3)
        .map((p) => ({ cle: p.produit_key, nom: p.nom, image: p.image_url, extension: p.set_extension, numero: p.numero_carte, prix: Number(p.dernier), variation: p.variation_7j ?? p.variation, source: 'bourse' }))
      const eventail = top.length === 3 ? [top[1], top[0], top[2]] : top
      const deja = new Set(eventail.map((c) => `${c.nom}|${c.numero}`))
      const suite = (t || []).filter((c) => !deja.has(`${c.nom}|${c.numero}`))
        .map((c) => ({ cle: c.id, id: c.id, nom: c.nom, image: c.image, extension: c.extension, numero: c.numero, prix: c.prix, variation: c.variation, source: 'ebay', origine: c.source }))
      setCartes([...eventail, ...suite])
    })
  }, [])
  return cartes
}

function RoueCartes({ texte, cartes, onNavigate, onOuvrirCarte }) {
  const section = useRef(null)
  const scene = useRef(null)
  const texteRef = useRef(null)
  const titreRef = useRef(null)
  const etiquetteRef = useRef(null)
  const elements = useRef([])
  const [centre, setCentre] = useState(1)
  const centreRef = useRef(1)
  const N = cartes.length
  // Défilement total : une courte introduction, puis ~140 px par carte.
  const course = 700 + Math.max(0, N - 3) * 140

  useLayoutEffect(() => {
    const s = section.current
    if (!s) return
    let raf = 0
    const dessiner = () => {
      raf = 0
      document.documentElement.style.setProperty('--sb', `${window.innerWidth - document.documentElement.clientWidth}px`)
      const W = scene.current.clientWidth, H = scene.current.clientHeight
      const p = Math.min(1, Math.max(0, -s.getBoundingClientRect().top / course))
      const intro = lisse(p / 0.16)                       // titre qui part, éventail qui s'ouvre
      const tour = lisse((p - 0.12) / 0.86)               // rotation de la roue
      const cx = melange(W * 0.74, W * 0.5, intro)
      const cy = melange(H * 0.47, H * 0.46, intro)
      const R = melange(780, 1150, intro)
      const pas = melange(13, 15, intro)
      const echelle = melange(0.82, 1, intro)
      const rot = 1 + tour * Math.max(0, N - 2.2)
      const w = 224, h = 312

      if (texteRef.current) {
        texteRef.current.style.opacity = String(1 - intro)
        texteRef.current.style.transform = `translate3d(0, ${-60 * intro}px, 0)`
        texteRef.current.style.pointerEvents = intro > 0.5 ? 'none' : ''
      }
      if (titreRef.current) {
        titreRef.current.style.opacity = String(lisse((p - 0.1) / 0.08))
        titreRef.current.style.transform = `translate3d(0, ${20 * (1 - lisse((p - 0.1) / 0.08))}px, 0)`
      }
      if (etiquetteRef.current) etiquetteRef.current.style.opacity = String(lisse((p - 0.12) / 0.06))

      let proche = 0, ecart = Infinity
      elements.current.forEach((el, i) => {
        if (!el) return
        // Les premières cartes après l'éventail sortent du paquet ; les
        // suivantes, hors champ au départ, arrivent par la droite en tournant.
        const distribue = i < 3 || i >= 9 ? 1 : lisse((p - 0.03 - (i - 3) * 0.012) / 0.08)
        const angle = (i - rot) * pas * distribue
        const a = Math.abs(angle)
        const visible = distribue * (1 - lisse((a - 32) / 14))
        if (visible > 0.5 && a < ecart) { ecart = a; proche = i }
        const prof = 1 - Math.min(a, 45) / 160
        el.style.transform = `translate3d(${cx - w / 2}px, ${cy - h / 2 + R}px, 0) rotate(${angle}deg) translate3d(0, ${-R}px, 0) scale(${echelle * prof * melange(0.7, 1, distribue)})`
        el.style.opacity = visible.toFixed(3)
        el.style.zIndex = String(200 - Math.round(a * 2))
        el.style.visibility = visible < 0.01 ? 'hidden' : 'visible'
        el.style.pointerEvents = visible > 0.6 ? '' : 'none'
      })
      if (proche !== centreRef.current) { centreRef.current = proche; setCentre(proche) }
    }
    const demander = () => { if (!raf) raf = requestAnimationFrame(dessiner) }
    dessiner()
    window.addEventListener('scroll', demander, { passive: true })
    window.addEventListener('resize', demander)
    return () => { window.removeEventListener('scroll', demander); window.removeEventListener('resize', demander); cancelAnimationFrame(raf) }
  }, [N, course])

  const c = cartes[centre] || cartes[0]
  const ouvrir = (carte) => (carte.source === 'ebay' ? onOuvrirCarte?.(carte) : onNavigate('bourse'))
  return (
    <section ref={section} className="relative [--bleed:calc(100vw_-_var(--sb,0px))] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)]"
      style={{ height: `calc(100vh - 4rem + ${course}px)` }}>
      <div ref={scene} className="sticky top-16 h-[calc(100vh-4rem)] overflow-hidden">
        <div className="absolute inset-0 max-w-7xl mx-auto px-4 sm:px-6 flex items-center pointer-events-none">
          <div ref={texteRef} className="max-w-[46%] pointer-events-auto will-change-transform">{texte}</div>
        </div>
        <div ref={titreRef} className="absolute top-6 inset-x-0 text-center px-4 opacity-0 pointer-events-none">
          <h2 className="text-4xl sm:text-5xl">Les cartes les plus cotées</h2>
          <p className="text-ink-soft mt-1">Fais défiler : la roue tourne.</p>
        </div>
        {cartes.map((carte, i) => (
          <button key={carte.cle} ref={(el) => { elements.current[i] = el }} onClick={() => ouvrir(carte)}
            className="roue-carte absolute left-0 top-0 w-56 cursor-pointer" aria-label={`${carte.nom}, ${euro(carte.prix)}`}>
            <Holo className="rounded-[4.5%/3.2%] overflow-hidden shadow-[0_30px_50px_-20px_rgba(0,0,0,.8)]" max={10}>
              <ImageCarte carte={carte} />
            </Holo>
          </button>
        ))}
        <div ref={etiquetteRef} className="absolute bottom-6 inset-x-0 flex justify-center opacity-0 pointer-events-none">
          <div key={centre} className="pop flex items-center gap-4 rounded-full bg-surface border border-line pl-5 pr-4 py-2.5 shadow-[0_16px_40px_-20px_rgba(0,0,0,.8)]">
            <span>
              <span className="block font-display font-bold leading-tight">{c?.nom}</span>
              <span className="block text-xs text-ink-soft">{[c?.extension, c?.numero && `n° ${c.numero}`].filter(Boolean).join(', ')}</span>
            </span>
            <span className="font-display font-extrabold text-2xl tabular">{euro(c?.prix)}</span>
            <Variation value={c?.variation} vide="" className="text-sm" />
            <span className="text-xs text-ink-soft tabular">{centre + 1} / {N}</span>
          </div>
        </div>
      </div>
    </section>
  )
}

// Image d'une carte : version HD, sinon standard, sinon dos neutre.
function ImageCarte({ carte }) {
  const [src, setSrc] = useState(carte.image)
  const repli = () => {
    const bas = String(src).replace('%2Fhigh.png', '%2Flow.png').replace('/high.png', '/low.png')
    setSrc(bas !== src ? bas : null)
  }
  return src
    ? <img src={src} alt="" onError={repli} className="w-full block aspect-[63/88] object-cover bg-surface-2" />
    : <div className="w-full aspect-[63/88] bg-surface-2" />
}

// En-tête de l'accueil : la roue sur grand écran ; ailleurs (ou en mouvement
// réduit) le titre et l'éventail, suivis d'une rangée à faire défiler.
export function HeroAccueil({ texte, eventail, onNavigate, onOuvrirCarte }) {
  const grand = useGrandEcran()
  const cartes = useCartesAccueil()
  // Grand écran avec WebGL : la scène 3D en temps réel (cartes cliquables). Sans
  // WebGL : la roue de cartes en CSS.
  // Pendant le chargement des cartes : le titre seul, à sa place dans la scène
  // (pas de saut vers la version téléphone puis vers la 3D).
  if (grand && cartes === null && webglDisponible()) {
    return (
      <section className="h-[calc(100vh-4rem)] flex items-center">
        <div className="max-w-[44%]">{texte}</div>
      </section>
    )
  }
  if (grand && cartes && cartes.length >= 4) {
    return webglDisponible()
      ? <Scene3D texte={texte} cartes={cartes} onNavigate={onNavigate} onOuvrirCarte={onOuvrirCarte} />
      : <RoueCartes texte={texte} cartes={cartes} onNavigate={onNavigate} onOuvrirCarte={onOuvrirCarte} />
  }
  return (
    <>
      <section className="pt-12 pb-10 grid md:grid-cols-[1fr_auto] gap-8 items-center">
        {texte}
        {eventail}
      </section>
      {cartes && cartes.length >= 4 && (
        <RangeeDefilante titre="Les cartes les plus cotées"
          sousTitre="Cote Cardmarket, cartes françaises non gradées.">
          {cartes.filter((c) => c.source === 'ebay').map((c, i) => (
            <CarteTendance key={c.cle} c={{ ...c, id: c.id }} index={i} onOuvrir={() => onOuvrirCarte?.(c)} />
          ))}
        </RangeeDefilante>
      )}
    </>
  )
}
