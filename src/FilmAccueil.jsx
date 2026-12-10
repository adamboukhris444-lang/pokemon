import { useEffect, useRef, useState } from 'react'

// ── Accueil : le film 3D ─────────────────────────────────────────────────────
// Un vrai rendu 3D photoréaliste (Blender, Cycles : film3d/rendu.py), joué au
// défilement comme un film qu'on fait avancer avec la page. Aucune 3D calculée
// dans le navigateur : des images dessinées sur un canvas, donc fluide et réel.
//
// Quatre actes, ceux du rendu :
//   1. la carte        Dracaufeu-ex en illustration spéciale, à côté du titre ;
//   2. le booster      il s'ouvre, cinq cartes sortent en éventail ;
//   3. la gradation    la carte est scellée dans un slab, filmée en macro ;
//   4. la collection   recul : l'arc de cartes, le slab, le display.
//
// Fluidité : toutes les images sont chargées et décodées avant que le film ne
// suive le défilement (sinon il sauterait entre les images déjà arrivées). Entre
// deux images voisines, un fondu suit la progression exacte, et une inertie
// mesurée en temps (pas en images) lisse le tout, quel que soit l'écran.
//
// Grand écran seulement (≥ 1024 px, sans mouvement réduit) : sur téléphone,
// l'accueil garde sa version légère (voir HeroAccueil).

export const FILM = { images: 319, version: '1', dossier: '/film3d/' }
const ACTES = { carte: 0.18, booster: 0.45, gradation: 0.72 }
const lisse = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }
const entre = (p, a, b) => lisse((p - a) / (b - a))

export default function FilmAccueil({ texte, onNavigate }) {
  const section = useRef(null)
  const scene = useRef(null)
  const toile = useRef(null)
  const voile = useRef(null)
  const blocs = useRef([])
  const [charge, setCharge] = useState(0)          // 0..1, images prêtes

  useEffect(() => {
    const sec = section.current, stage = scene.current, canvas = toile.current
    const N = FILM.images
    const ctx = canvas.getContext('2d', { alpha: false })
    const images = new Array(N), pretes = new Array(N)
    let suivante = 0, enCours = 0, finies = 0, tout = false, sale = true, arrete = false

    // Chargement : 6 à la fois, dans l'ordre, chaque image décodée hors du fil principal.
    const pad = (i) => String(i).padStart(3, '0')
    const fin = () => {
      finies++; enCours--; sale = true
      setCharge(finies / N)
      if (finies === N) tout = true
      pompe()
    }
    const pompe = () => {
      while (!arrete && enCours < 6 && suivante < N) {
        const i = suivante++
        enCours++
        const im = new Image()
        im.decoding = 'async'
        im.onload = () => {
          const garder = (bmp) => { images[i] = bmp || im; pretes[i] = true; fin() }
          if (window.createImageBitmap) createImageBitmap(im).then(garder, () => garder(null))
          else garder(null)
        }
        im.onerror = fin
        im.src = `${FILM.dossier}f_${pad(i)}.webp?v=${FILM.version}`
      }
    }
    pompe()
    const proche = (i) => {
      for (let d = 0; d < N; d++) {
        if (i - d >= 0 && pretes[i - d]) return i - d
        if (i + d < N && pretes[i + d]) return i + d
      }
      return -1
    }

    // Cadrage : léger zoom ancré d'un côté pour laisser la place au texte (acte 1 :
    // la carte part à droite du titre ; acte 4 : centré). Écrans plus étroits que
    // le 16:9 du rendu : recadrés de la même façon.
    let cw = 0, ch = 0, ancre = 0.5, zoom = 1
    const taille = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      cw = Math.round(stage.clientWidth * dpr); ch = Math.round(stage.clientHeight * dpr)
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch }
      sale = true
    }
    const couvrir = (im, alpha) => {
      const s = Math.max(cw / im.width, ch / im.height) * zoom
      const w = im.width * s, h = im.height * s
      ctx.globalAlpha = alpha
      ctx.drawImage(im, (cw - w) * ancre, (ch - h) / 2, w, h)
    }
    const peindre = (f) => {
      const q = f / (N - 1)
      ancre = 0.5 * entre(q, ACTES.carte, ACTES.booster)
      zoom = 1.06 - 0.06 * entre(q, ACTES.carte, ACTES.booster)
      const i0 = Math.floor(f), i1 = Math.min(N - 1, i0 + 1), k = f - i0
      const a = proche(i0)
      if (a < 0) return
      ctx.imageSmoothingQuality = 'high'
      couvrir(images[a], 1)
      // Fondu vers l'image suivante selon la progression exacte entre les deux.
      if (a === i0 && i1 !== i0 && pretes[i1] && k > 0.004) couvrir(images[i1], k)
      ctx.globalAlpha = 1
    }

    const opacites = (q) => [
      1 - entre(q, 0.04, 0.14),
      entre(q, 0.22, 0.27) * (1 - entre(q, 0.38, 0.43)),
      entre(q, 0.52, 0.57) * (1 - entre(q, 0.66, 0.71)),
      entre(q, 0.82, 0.92),
    ]

    let pLisse = 0, tPrec = 0, derniere = -1, raf = 0, visible = true
    const souris = { x: 0, y: 0, lx: 0, ly: 0 }
    const bouger = (e) => { souris.x = e.clientX / window.innerWidth - 0.5; souris.y = e.clientY / window.innerHeight - 0.5 }
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting }, { rootMargin: '200px' })
    io.observe(sec)

    const pas = (exact) => {
      const course = sec.offsetHeight - stage.offsetHeight
      let p = course > 0 ? Math.min(1, Math.max(0, -sec.getBoundingClientRect().top / course)) : 0
      if (!tout) p = 0                                   // le film attend que tout soit chargé
      const t = performance.now(), dt = Math.min(0.25, tPrec ? (t - tPrec) / 1000 : 0.016)
      tPrec = t
      if (exact) pLisse = p
      pLisse += (p - pLisse) * (1 - Math.exp(-dt * 10))  // inertie en temps, pas en images
      if (Math.abs(p - pLisse) < 0.0003) pLisse = p
      const km = 1 - Math.exp(-dt * 3.6)
      souris.lx += (souris.x - souris.lx) * km; souris.ly += (souris.y - souris.ly) * km
      const f = pLisse * (N - 1)
      if (sale || Math.abs(f - derniere) > 0.002) { sale = false; derniere = f; peindre(f) }
      canvas.style.transform = `translate3d(${(-souris.lx * 16).toFixed(2)}px, ${(-souris.ly * 10).toFixed(2)}px, 0) scale(1.03)`
      const o = opacites(pLisse)
      if (voile.current) voile.current.style.setProperty('--voile', o[0].toFixed(3))
      blocs.current.forEach((el, k) => {
        if (!el) return
        el.style.opacity = o[k].toFixed(3)
        el.style.transform = `translate3d(0, ${((1 - o[k]) * (k === 0 ? -40 : 24)).toFixed(1)}px, 0)`
        el.style.visibility = o[k] < 0.02 ? 'hidden' : 'visible'
        el.style.pointerEvents = o[k] > 0.6 ? 'auto' : 'none'
      })
    }
    const boucle = () => { raf = requestAnimationFrame(boucle); if (visible) pas(false) }
    // Tests : dessine tout de suite la position de défilement courante, sans inertie.
    window.__filmAccueil = () => pas(true)

    const ro = new ResizeObserver(taille); ro.observe(stage); taille()
    window.addEventListener('pointermove', bouger, { passive: true })
    boucle()
    return () => {
      arrete = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect()
      window.removeEventListener('pointermove', bouger)
      delete window.__filmAccueil
      images.forEach((im) => im && im.close && im.close())
    }
  }, [])

  const bloc = (k) => (el) => { blocs.current[k] = el }
  const lisible = { textShadow: '0 2px 22px rgba(0,0,0,.85), 0 0 2px rgba(0,0,0,.6)' }
  return (
    <section ref={section} className="relative [--bleed:calc(100vw_-_var(--sb,0px))] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)]"
      style={{ height: 'calc(100vh - 4rem + 460vh)' }}>
      <div ref={scene} className="film-scene sticky top-16 h-[calc(100vh-4rem)] overflow-hidden bg-[#0c0818]">
        <canvas ref={toile} className="absolute inset-0 w-full h-full will-change-transform" aria-hidden />
        <div ref={voile} className="film-voile absolute inset-0 pointer-events-none" aria-hidden />
        <div className="film-grain absolute inset-0 pointer-events-none" aria-hidden />

        {/* Acte 1 : le titre */}
        <div ref={bloc(0)} className="absolute inset-0 max-w-7xl mx-auto px-4 sm:px-6 flex items-center pointer-events-none text-white">
          <div className="max-w-[44%] pointer-events-auto" style={lisible}>
            {texte}
            <p className="mt-6 text-sm text-white/60 tabular" aria-live="polite">
              {charge < 1 ? `Chargement du film… ${Math.round(charge * 100)} %` : 'Fais défiler pour ouvrir un booster ↓'}
            </p>
          </div>
        </div>
        {/* Acte 2 : le booster */}
        <div ref={bloc(1)} className="absolute bottom-10 inset-x-0 text-center px-4 opacity-0 pointer-events-none text-white" style={lisible}>
          <h2 className="text-5xl sm:text-7xl">Chaque booster cache sa pépite.</h2>
          <p className="text-white/75 text-lg mt-3 max-w-xl mx-auto">PokeStars suit la cote de chaque carte, de l'ouverture à la revente.</p>
        </div>
        {/* Acte 3 : la gradation */}
        <div ref={bloc(2)} className="absolute top-8 inset-x-0 text-center px-4 opacity-0 pointer-events-none text-white" style={lisible}>
          <h2 className="text-5xl sm:text-7xl">Ta plus belle carte, sous les projecteurs.</h2>
          <p className="text-white/75 text-lg mt-3 max-w-xl mx-auto">Sa cote, ses ventes conclues, son historique : tout est sur sa fiche.</p>
        </div>
        {/* Acte 4 : la collection */}
        <div ref={bloc(3)} className="absolute top-10 inset-x-0 text-center px-4 opacity-0 pointer-events-none text-white" style={lisible}>
          <h2 className="text-5xl sm:text-7xl">Ta collection, cotée en direct.</h2>
          <div className="flex flex-wrap justify-center gap-3 mt-6 pointer-events-auto">
            <button onClick={() => onNavigate('items')} className="btn btn-primary">Ouvrir ma collection</button>
            <button onClick={() => onNavigate('bourse')} className="btn">Voir la Bourse</button>
          </div>
        </div>
        <span className="sr-only">Film : une carte Dracaufeu-ex, l'ouverture d'un booster, une carte gradée dans un slab, puis une collection.</span>
      </div>
    </section>
  )
}
