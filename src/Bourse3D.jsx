import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { euro, pct } from './ui.jsx'
import { studioNeons, creerPoussieres, viaProxy, lisse, entre, mix } from './Scene3D.jsx'

// ── La Bourse en relief ─────────────────────────────────────────────────────
// Le PokéIndex devient un tube de néon posé sur un sol miroir. En descendant,
// la courbe se dessine et la caméra la suit comme un rail ; à l'arrivée, les
// produits qui ont le plus bougé sur 7 jours flottent en jetons de verre, plus
// haut s'ils montent, plus bas s'ils baissent. Grand écran seulement.

const VERT = 0x3ddc97, ROUGE = 0xff5c7a

// Jeton de verre dont la face montre le produit, cerclé de vert ou de rouge.
function jetonProduit(image, hausse, chargeur) {
  const g = new THREE.Group()
  const verre = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.14, 64), new THREE.MeshPhysicalMaterial({
    color: 0xd9ceff, transmission: 1, roughness: 0.05, thickness: 0.5, ior: 1.5, clearcoat: 1, envMapIntensity: 1.2,
  }))
  verre.rotation.x = Math.PI / 2
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.62, 64), new THREE.MeshStandardMaterial({ color: 0x1f1935, roughness: 0.5 }))
  face.position.z = 0.075
  if (image) chargeur.load(viaProxy(image), (t) => { t.colorSpace = THREE.SRGBColorSpace; t.center.set(0.5, 0.5); t.repeat.set(0.9, 0.65); t.offset.set(0.05, 0.22); face.material.map = t; face.material.color.set(0xffffff); face.material.needsUpdate = true })
  const cercle = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 24, 96), new THREE.MeshStandardMaterial({
    color: hausse ? VERT : ROUGE, emissive: hausse ? VERT : ROUGE, emissiveIntensity: 2.2, metalness: 0.6, roughness: 0.3,
  }))
  g.add(verre, face, cercle)
  return g
}

// Une balle : moitié haute colorée, moitié basse claire, bande et bouton sombres,
// bouton tourné vers +z. Teintes non éclairées et sous le seuil du bloom (sinon
// la lumière de tête et le bloom la fondent en tache blanche) ; toneMapped: false
// garde les couleurs franches (le tone mapping ACES tire le rouge vers l'orange).
// Le brouillard de la scène s'applique : les balles lointaines s'y fondent.
const BALLES = {
  poke:   { haut: 0xc4160c },
  super:  { haut: 0x1d52c4, accent: 0xc4160c },  // deux bandes rouges sur le dessus
  hyper:  { haut: 0x17151f, accent: 0xe8b511 },  // deux bandes jaunes
  master: { haut: 0x5b23a8, bosses: 0xd6488f },  // deux bosses roses
}
function balle(r, type = 'poke') {
  const g = new THREE.Group()
  const def = BALLES[type] || BALLES.poke
  const mat = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false })
  const haut = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), mat(def.haut))
  const bas = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat(0x8f8ca3))
  const noir = mat(0x0c0a14)
  const bande = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.015, r * 1.015, r * 0.16, 40, 1, true), noir)
  const bord = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.34, r * 0.34, r * 0.12, 32), noir)
  bord.rotation.x = Math.PI / 2; bord.position.z = r * 0.97
  const bouton = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.22, r * 0.14, 32), mat(0xd8d4e8))
  bouton.rotation.x = Math.PI / 2; bouton.position.z = r * 1.0
  g.add(haut, bas, bande, bord, bouton)
  if (def.accent) {
    // Deux quartiers du dessus, de part et d'autre du bouton (le bouton est à
    // phi = π/2 dans la paramétrisation de SphereGeometry).
    for (const s of [-1, 1]) {
      const quartier = new THREE.Mesh(new THREE.SphereGeometry(r * 1.01, 8, 10, Math.PI / 2 + s * 0.95 - 0.2, 0.4, 0.12, Math.PI / 2 - 0.2), mat(def.accent))
      g.add(quartier)
    }
  }
  if (def.bosses) {
    for (const s of [-1, 1]) {
      const bosse = new THREE.Mesh(new THREE.SphereGeometry(r * 0.2, 16, 12), mat(def.bosses))
      bosse.position.set(s * r * 0.55, r * 0.7, r * 0.45)
      g.add(bosse)
    }
  }
  return g
}

// Poké Ball en tête de courbe, dans un halo additif de la couleur de la tendance
// (vert/rouge), pour garder l'effet néon de la courbe.
function pokeBall(r, couleur) {
  const g = balle(r, 'poke')
  // Halo derrière la boule seulement (BackSide) : il l'entoure sans la voiler.
  const halo = new THREE.Mesh(new THREE.SphereGeometry(r * 1.5, 24, 16), new THREE.MeshBasicMaterial({
    color: couleur, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide,
  }))
  g.add(halo)
  g.userData.halo = halo
  return g
}

export default function Bourse3D({ data }) {
  const section = useRef(null)
  const scene = useRef(null)
  const toile = useRef(null)
  const blocs = useRef([])
  const indiceRef = useRef(null)
  const etiquettes = useRef([])

  const serie = (data.pokeindex?.serie || []).slice(-60)
  const derniere = serie.at(-1)?.valeur || 1000
  const premiere = serie[0]?.valeur || 1000
  const tendance = (derniere - premiere) / premiere
  const movers = (data.produits || [])
    .map((p) => ({ ...p, v: p.variation_7j ?? p.variation }))
    .filter((p) => p.v !== null && p.v !== undefined && isFinite(p.v))
    .sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 6)

  useEffect(() => {
    const stage = scene.current, canvas = toile.current, sec = section.current
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.9
    renderer.localClippingEnabled = true

    const monde = new THREE.Scene()
    monde.background = new THREE.Color(getComputedStyle(document.body).backgroundColor)
    monde.fog = new THREE.Fog(monde.background, 12, 34)
    const pmrem = new THREE.PMREMGenerator(renderer)
    monde.environment = pmrem.fromScene(studioNeons(), 0.03).texture
    monde.environmentIntensity = 0.5
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100)

    monde.add(new THREE.HemisphereLight(0xbfb4ff, 0x120d22, 0.4))
    const couleur = tendance >= 0 ? VERT : ROUGE

    // Sol miroir sombre + quadrillage.
    const sol = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x0d0a17, metalness: 0.85, roughness: 0.32 }))
    sol.rotation.x = -Math.PI / 2; monde.add(sol)
    const grille = new THREE.GridHelper(80, 80, 0x3b2a78, 0x231a46); grille.position.y = 0.002; monde.add(grille)

    // Courbe du PokéIndex.
    const vals = serie.map((s) => s.valeur)
    const min = Math.min(...vals), max = Math.max(...vals), ecart = max - min || 1
    const L = 16
    const points = vals.map((v, i) => new THREE.Vector3(-L / 2 + (i / Math.max(1, vals.length - 1)) * L, 0.6 + ((v - min) / ecart) * 3.4, 0))
    const courbe = new THREE.CatmullRomCurve3(points, false, 'centripetal')
    const coupe = new THREE.Plane(new THREE.Vector3(-1, 0, 0), -L / 2)          // ne montre que x < coupe
    const tube = new THREE.Mesh(new THREE.TubeGeometry(courbe, 600, 0.055, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(couleur).multiplyScalar(2.2), clippingPlanes: [coupe] }))
    monde.add(tube)
    // Rideau lumineux sous la courbe.
    const forme = new THREE.Shape()
    forme.moveTo(points[0].x, 0)
    courbe.getPoints(300).forEach((p) => forme.lineTo(p.x, p.y))
    forme.lineTo(points.at(-1).x, 0); forme.closePath()
    const rideau = new THREE.Mesh(new THREE.ShapeGeometry(forme), new THREE.MeshBasicMaterial({ color: couleur, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, clippingPlanes: [coupe] }))
    monde.add(rideau)
    // Tête qui trace la courbe : une Poké Ball qui roule, dans un halo de la couleur de la tendance.
    const tete = pokeBall(0.24, couleur)
    const lumiere = new THREE.PointLight(couleur, 18, 8)
    monde.add(tete, lumiere)

    // Jetons des plus fortes variations, groupés après la fin de la courbe.
    const chargeur = new THREE.TextureLoader(); chargeur.setCrossOrigin('anonymous')
    const jetons = movers.map((m, i) => {
      const j = jetonProduit(m.image_url, m.v >= 0, chargeur)
      // Une rangée en léger arc, un jeton sur deux un peu en retrait : les étiquettes ne se chevauchent pas.
      j.userData.base = new THREE.Vector3(L / 2 + 2.4 + i * 2.25, 2.7 + Math.max(-1.5, Math.min(1.7, m.v * 8)), -1 - (i % 2) * 1.4 - Math.abs(i - (movers.length - 1) / 2) * 0.4)
      monde.add(j); return j
    })
    const poussieres = creerPoussieres(300); monde.add(poussieres)

    // Décor : des balles de toutes sortes flottent en arrière-plan, derrière la
    // courbe et les jetons (z ≤ -10, dans le brouillard), le long du trajet de la caméra. Tirage fixe
    // (pseudo-aléatoire à graine) : le décor est le même à chaque visite.
    let graine = 7
    const alea = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647 }
    const types = ['poke', 'super', 'hyper', 'master', 'poke', 'super', 'hyper', 'poke']
    const decor = Array.from({ length: 22 }, (_, i) => {
      const b = balle(0.22 + alea() * 0.38, types[i % types.length])
      b.userData.base = new THREE.Vector3(-16 + alea() * 44, 1 + alea() * 8, -10 - alea() * 14)
      b.userData.phase = alea() * Math.PI * 2
      b.userData.tourne = (alea() - 0.5) * 0.8
      b.rotation.set((alea() - 0.5) * 0.8, (alea() - 0.5) * 1.6, alea() * Math.PI * 2)
      monde.add(b); return b
    })

    // Des Pokémon flottent aussi au fond : illustrations du Pokédex (mêmes URL
    // que la page Pokédex, via le proxy d'images), en sprites toujours face à la
    // caméra. Teinte atténuée pour rester sous le seuil du bloom, brouillard actif.
    const POKEMONS = [25, 6, 133, 151, 150, 1, 7, 4, 94, 143, 149, 39]
    const pokemons = POKEMONS.map((id) => {
      const mat = new THREE.SpriteMaterial({ color: 0x9c98ad, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: true })
      chargeur.load(viaProxy(`https://assets.pokemon.com/assets/cms2/img/pokedex/full/${String(id).padStart(3, '0')}.png`), (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace; mat.map = tex; mat.opacity = 1; mat.needsUpdate = true
      })
      const s = new THREE.Sprite(mat)
      const taille = 1.5 + alea() * 1.3
      s.scale.set(taille, taille, 1)
      s.userData.base = new THREE.Vector3(-15 + alea() * 42, 1.5 + alea() * 6.5, -8 - alea() * 12)
      s.userData.phase = alea() * Math.PI * 2
      monde.add(s); return s
    })

    const composer = new EffectComposer(renderer)
    composer.addPass(new RenderPass(monde, camera))
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.55, 0.6)
    composer.addPass(bloom); composer.addPass(new OutputPass())
    const taille = () => {
      const w = stage.clientWidth, h = stage.clientHeight
      renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(taille); ro.observe(stage); taille()
    let visible = true
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting }, { rootMargin: '200px' })
    io.observe(sec)
    const souris = { x: 0, y: 0, lx: 0, ly: 0 }
    const bouger = (e) => { souris.x = e.clientX / innerWidth - 0.5; souris.y = e.clientY / innerHeight - 0.5 }
    window.addEventListener('pointermove', bouger, { passive: true })

    const tip = new THREE.Vector3(), devant = new THREE.Vector3(), cam = new THREE.Vector3(), vise = new THREE.Vector3(), proj = new THREE.Vector3()
    let pLisse = 0, raf = 0
    const t0 = performance.now()
    const boucle = () => {
      raf = requestAnimationFrame(boucle)
      if (!visible) return
      const t = (performance.now() - t0) / 1000
      const course = sec.offsetHeight - stage.offsetHeight
      const p = Math.min(1, Math.max(0, -sec.getBoundingClientRect().top / course))
      pLisse += (p - pLisse) * 0.08
      if (window.__scene3dSansInertie) pLisse = p
      souris.lx += (souris.x - souris.lx) * 0.06; souris.ly += (souris.y - souris.ly) * 0.06
      const q = pLisse
      const trace = entre(q, 0.08, 0.68)          // la courbe se dessine
      const arrivee = entre(q, 0.66, 0.9)          // vue sur les jetons

      // Courbe dessinée jusqu'à la tête.
      courbe.getPointAt(Math.max(0.0001, trace), tip)
      coupe.constant = tip.x + 0.001
      tete.position.copy(tip); lumiere.position.copy(tip).add(new THREE.Vector3(0, 0.4, -0.6))
      // Roule dans le sens de la course (rotation autour de z, le bouton reste face caméra),
      // avec un léger dandinement et le halo qui pulse.
      tete.rotation.z = -trace * L / 0.24 + Math.sin(t * 5) * 0.12
      tete.userData.halo.scale.setScalar(1 + Math.sin(t * 6) * 0.12)

      // Caméra : plan large, puis rail le long de la courbe, puis vers les jetons.
      courbe.getPointAt(Math.min(1, trace + 0.08), devant)
      const large = new THREE.Vector3(0, 4.5, 15)
      const rail = new THREE.Vector3(tip.x - 3.2, tip.y + 1.6, 5.2)
      const fin = new THREE.Vector3(L / 2 + 2.4 + (movers.length - 1) * 1.125, 3.6, 11.5)
      const r = entre(q, 0.04, 0.16)
      cam.lerpVectors(large, rail, r).lerp(fin, arrivee)
      cam.x += souris.lx * 0.8; cam.y -= souris.ly * 0.5
      camera.position.copy(cam)
      vise.lerpVectors(new THREE.Vector3(0, 2, 0), devant, r).lerp(new THREE.Vector3(L / 2 + 2.4 + (movers.length - 1) * 1.125, 2.5, -2), arrivee)
      camera.lookAt(vise)

      // Jetons : montent du sol, tournent, flottent.
      jetons.forEach((j, i) => {
        const e = entre(arrivee, i * 0.08, i * 0.08 + 0.5)
        j.position.copy(j.userData.base); j.position.y = mix(-2, j.userData.base.y, e) + Math.sin(t * 1.2 + i) * 0.12
        j.rotation.set(Math.sin(t * 0.7 + i) * 0.25 - souris.ly * 0.3, mix(Math.PI * 2, 0, e) + Math.sin(t * 0.5 + i) * 0.35 + souris.lx * 0.4, 0)
        j.scale.setScalar(Math.max(0.001, e))
        // Étiquette HTML collée au jeton.
        const el = etiquettes.current[i]
        if (el) {
          proj.copy(j.position).add(new THREE.Vector3(0, -1.05, 0)).project(camera)
          el.style.transform = `translate3d(${(proj.x * 0.5 + 0.5) * stage.clientWidth}px, ${(-proj.y * 0.5 + 0.5) * stage.clientHeight}px, 0) translate(-50%, 0)`
          el.style.opacity = (e > 0.6 ? lisse((e - 0.6) / 0.4) : 0).toFixed(3)
        }
      })
      // Balles du décor : flottent et tournent doucement sur elles-mêmes.
      decor.forEach((b) => {
        b.position.copy(b.userData.base); b.position.y += Math.sin(t * 0.6 + b.userData.phase) * 0.35
        b.rotation.z += b.userData.tourne * 0.01
      })
      // Pokémon : flottent plus lentement, avec un léger balancement.
      pokemons.forEach((s) => {
        s.position.copy(s.userData.base); s.position.y += Math.sin(t * 0.45 + s.userData.phase) * 0.45
        s.material.rotation = Math.sin(t * 0.35 + s.userData.phase) * 0.08
      })
      poussieres.rotation.y = t * 0.02; poussieres.position.y = 4 + Math.sin(t * 0.2) * 0.3
      composer.render()

      // Valeur de l'indice qui suit la tête de la courbe.
      if (indiceRef.current) {
        const i = Math.round(trace * (vals.length - 1))
        indiceRef.current.textContent = (vals[i] ?? derniere).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
      }
      const opac = [1 - entre(q, 0.05, 0.14), entre(q, 0.14, 0.2) * (1 - entre(q, 0.6, 0.68)), entre(q, 0.8, 0.9)]
      blocs.current.forEach((el, k) => { if (el) { el.style.opacity = opac[k].toFixed(3); el.style.visibility = opac[k] < 0.02 ? 'hidden' : 'visible' } })
    }
    boucle()
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); window.removeEventListener('pointermove', bouger)
      monde.traverse((o) => { o.geometry?.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map?.dispose(); x.dispose() }) })
      composer.dispose(); pmrem.dispose(); renderer.dispose()
    }
  }, [serie.length, movers.length])

  const bloc = (k) => (el) => { blocs.current[k] = el }
  const lisible = { textShadow: '0 2px 18px rgba(0,0,0,.85)' }
  return (
    <section ref={section} className="relative mb-10 [--bleed:calc(100vw_-_var(--sb,0px))] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)]"
      style={{ height: 'calc(100vh - 4rem + 260vh)' }}>
      <div ref={scene} className="sticky top-16 h-[calc(100vh-4rem)] overflow-hidden">
        <canvas ref={toile} className="absolute inset-0 w-full h-full" aria-hidden />
        <div ref={bloc(0)} className="absolute top-10 inset-x-0 text-center px-4 pointer-events-none" style={lisible}>
          <p className="text-ink-soft text-lg">La Bourse PokeStars</p>
          <h2 className="text-6xl sm:text-8xl mt-1">Le marché, en relief.</h2>
          <p className="text-ink-soft mt-3">Fais défiler : la courbe du PokéIndex se dessine sous tes yeux.</p>
        </div>
        <div ref={bloc(1)} className="absolute top-8 left-8 pointer-events-none opacity-0" style={lisible}>
          <p className="text-ink-soft">PokéIndex</p>
          <p className="font-display font-extrabold text-6xl tabular leading-none mt-1" ref={indiceRef}>{derniere.toLocaleString('fr-FR')}</p>
          <p className={`font-bold mt-2 ${tendance >= 0 ? 'text-up' : 'text-down'}`}>{pct(tendance)} sur la période</p>
        </div>
        <div ref={bloc(2)} className="absolute top-8 inset-x-0 text-center px-4 pointer-events-none opacity-0" style={lisible}>
          <h2 className="text-5xl sm:text-6xl">Ce qui bouge cette semaine.</h2>
          <p className="text-ink-soft mt-2">Plus le jeton est haut, plus le cours a monté sur 7 jours.</p>
        </div>
        {movers.map((m, i) => (
          <div key={m.produit_key} ref={(el) => { etiquettes.current[i] = el }} className="absolute left-0 top-0 pointer-events-none opacity-0 text-center whitespace-nowrap" style={lisible}>
            <p className="font-semibold text-sm max-w-[9.5rem] truncate mx-auto" title={m.nom}>{m.nom}</p>
            <p className="font-display font-bold tabular">{euro(m.dernier)} <span className={m.v >= 0 ? 'text-up' : 'text-down'}>{pct(m.v)}</span></p>
          </div>
        ))}
      </div>
    </section>
  )
}
