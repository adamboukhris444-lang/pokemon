import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { API } from './api.js'
import { euro, Variation } from './ui.jsx'

// ── Accueil en 3D : de vraies cartes, rendues en direct ──────────────────────
// Une scène WebGL collée à l'écran pendant que la section défile. La position
// de défilement (lissée, pour l'inertie) pilote quatre actes :
//   1. apparition   la carte la mieux cotée flotte à côté du titre ;
//   2. retournement elle vient au centre et fait un tour complet ;
//   3. tourbillon   les autres cartes sortent du paquet en spirale autour de la caméra ;
//   4. la main      toutes se rangent en éventail face à l'écran.
// Les cartes ont une épaisseur, un dos PokeStars et un vernis holographique
// (iridescence) éclairé par deux lumières mobiles : le reflet glisse sur la
// carte comme sous une vraie lampe.

// La 3D n'est activée que sur grand écran, avec WebGL et sans mouvement réduit :
// sur téléphone, elle serait trop lourde (et l'accueil a déjà une version légère).
export function troisDActive() {
  return typeof window !== 'undefined' && window.innerWidth >= 1024
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches && webglDisponible()
}

export function webglDisponible() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')) } catch { return false }
}

const L = 2.5, H = 3.49, R = 0.13, EP = 0.035          // dimensions d'une carte (ratio 63×88)
const ACTES = { apparition: 0.16, retournement: 0.36, tourbillon: 0.76 }
export const lisse = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }
export const entre = (p, a, b) => lisse((p - a) / (b - a))
export const mix = (a, b, t) => a + (b - a) * t

// Images passées par le proxy de l'API : mêmes en-têtes CORS pour toutes, la
// texture WebGL l'exige.
export const viaProxy = (url) => (!url ? null : url.includes('/api/img?') ? url : `${API}/api/img?url=${encodeURIComponent(url)}`)

export function formeCarte() {
  const s = new THREE.Shape(), x = -L / 2, y = -H / 2
  s.moveTo(x + R, y); s.lineTo(x + L - R, y); s.quadraticCurveTo(x + L, y, x + L, y + R)
  s.lineTo(x + L, y + H - R); s.quadraticCurveTo(x + L, y + H, x + L - R, y + H)
  s.lineTo(x + R, y + H); s.quadraticCurveTo(x, y + H, x, y + H - R)
  s.lineTo(x, y + R); s.quadraticCurveTo(x, y, x + R, y)
  return s
}
// Face plane aux coins arrondis, UV ramenées à 0..1 (miroir pour le dos).
export function geometrieFace(forme, miroir) {
  const g = new THREE.ShapeGeometry(forme, 10)
  const uv = g.attributes.uv, pos = g.attributes.position
  for (let i = 0; i < uv.count; i++) {
    const u = (pos.getX(i) + L / 2) / L
    uv.setXY(i, miroir ? 1 - u : u, (pos.getY(i) + H / 2) / H)
  }
  return g
}

// Dos des cartes : velours violet, liseré or, étoile PokeStars.
export function textureDos() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 715
  const x = c.getContext('2d')
  const g = x.createRadialGradient(256, 330, 40, 256, 357, 420)
  g.addColorStop(0, '#3b2a78'); g.addColorStop(0.6, '#1d1540'); g.addColorStop(1, '#0d0a17')
  x.fillStyle = g; x.fillRect(0, 0, 512, 715)
  x.strokeStyle = '#f6c344'; x.lineWidth = 14; x.strokeRect(22, 22, 468, 671)
  x.strokeStyle = 'rgba(246,195,68,.35)'; x.lineWidth = 3; x.strokeRect(44, 44, 424, 627)
  const etoile = (cx, cy, re, ri) => {
    x.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? ri : re, a = -Math.PI / 2 + (i * Math.PI) / 5
      x.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a))
    }
    x.closePath()
  }
  etoile(256, 330, 150, 64); x.fillStyle = '#f6c344'; x.fill()
  etoile(256, 330, 112, 48); x.fillStyle = '#e94b4b'; x.fill()
  x.beginPath(); x.arc(256, 330, 30, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill()
  x.lineWidth = 8; x.strokeStyle = '#0d0a17'; x.stroke()
  x.fillStyle = '#f6c344'; x.font = '800 54px "Bricolage Grotesque", sans-serif'; x.textAlign = 'center'
  x.fillText('PokeStars', 256, 590)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}

// Studio de néons : ce que reflètent le chrome et le vernis des cartes. Un
// métal ne montre que son environnement ; des panneaux lumineux colorés
// donnent l'aspect « métal liquide » des rendus 3D de studio.
export function studioNeons() {
  const s = new THREE.Scene()
  s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: 0x07050f, side: THREE.BackSide })))
  const panneau = (couleur, force, x, y, z, l, h) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(l, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(couleur).multiplyScalar(force), side: THREE.DoubleSide }))
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m)
  }
  panneau(0x8f7bff, 5, -9, 4, 6, 10, 6)     // violet, haut gauche
  panneau(0xf6c344, 6, 9, 3, 5, 8, 5)       // or, droite
  panneau(0x3ddcff, 4, 0, -8, 6, 14, 3)     // cyan, bas
  panneau(0xff7eb6, 4, -6, -3, -8, 8, 6)    // rose, derrière
  panneau(0xffffff, 8, 0, 10, 0, 6, 6)      // blanc, plafond
  panneau(0x7dffb2, 2.5, 8, -4, -6, 6, 4)   // vert d'eau
  return s
}

// Étoile PokeStars en métal liquide irisé (biseau épais, reflets d'arc-en-ciel).
export function creerEtoile() {
  const f = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.5 : 1.15, a = -Math.PI / 2 + (i * Math.PI) / 5
    i ? f.lineTo(r * Math.cos(a), -r * Math.sin(a)) : f.moveTo(r * Math.cos(a), -r * Math.sin(a))
  }
  const g = new THREE.ExtrudeGeometry(f, { depth: 0.28, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.13, bevelSegments: 10, curveSegments: 24 })
  g.center()
  return new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 1, roughness: 0.1, iridescence: 1, iridescenceIOR: 2.1,
    iridescenceThicknessRange: [250, 950], clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.8,
  }))
}

// Jeton de verre cerclé d'or : le « cours » de la Bourse, en objet.
export function creerJeton() {
  const g = new THREE.Group()
  const verre = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.11, 64), new THREE.MeshPhysicalMaterial({
    color: 0xc9b8ff, transmission: 1, roughness: 0.06, thickness: 0.6, ior: 1.5, metalness: 0,
    attenuationColor: new THREE.Color(0x7b5cff), attenuationDistance: 1.4, clearcoat: 1, envMapIntensity: 1.3,
  }))
  const cercle = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.045, 24, 96), new THREE.MeshStandardMaterial({ color: 0xf6c344, metalness: 1, roughness: 0.18, emissive: 0x5a3b00, emissiveIntensity: 0.4 }))
  cercle.rotation.x = Math.PI / 2
  g.add(verre, cercle)
  return g
}

// Faisceau lumineux diagonal (dégradé additif), comme un projecteur de studio.
export function creerFaisceau() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 512
  const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 64, 0)
  gr.addColorStop(0, 'rgba(143,123,255,0)'); gr.addColorStop(0.5, 'rgba(190,170,255,0.55)'); gr.addColorStop(1, 'rgba(143,123,255,0)')
  x.fillStyle = gr; x.fillRect(0, 0, 64, 512)
  const fondu = x.createLinearGradient(0, 0, 0, 512)
  fondu.addColorStop(0, 'rgba(0,0,0,1)'); fondu.addColorStop(0.35, 'rgba(0,0,0,0)'); fondu.addColorStop(1, 'rgba(0,0,0,1)')
  x.globalCompositeOperation = 'destination-out'; x.fillStyle = fondu; x.fillRect(0, 0, 64, 512)
  const t = new THREE.CanvasTexture(c)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 26), new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 }))
  m.rotation.z = -0.62
  m.position.z = -6
  return m
}

// Poussières scintillantes qui dérivent autour des cartes.
export function creerPoussieres(n = 420) {
  const pos = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 22; pos[i * 3 + 1] = (Math.random() - 0.5) * 14; pos[i * 3 + 2] = (Math.random() - 0.5) * 12 - 2 }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const c = document.createElement('canvas'); c.width = c.height = 32
  const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16)
  gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(1, 'rgba(255,240,200,0)')
  x.fillStyle = gr; x.fillRect(0, 0, 32, 32)
  return new THREE.Points(g, new THREE.PointsMaterial({ size: 0.07, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }))
}

// Film holographique : bandes arc-en-ciel qui glissent selon l'angle de vue,
// plus fortes en incidence rasante. Additif, posé juste au-dessus de la face.
const HOLO_VERTEX = `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`
const HOLO_FRAGMENT = `
  uniform float uForce; uniform float uTemps;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  vec3 teinte(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
  void main() {
    float nv = dot(normalize(vN), normalize(vV));
    float angle = vN.x * 1.6 + vN.y * 1.1;
    float h = fract(vUv.x * 0.55 + vUv.y * 0.85 + angle + uTemps * 0.015);
    float bandes = 0.55 + 0.45 * sin((vUv.x + vUv.y) * 22.0 + angle * 9.0);
    float rasant = pow(1.0 - abs(nv), 1.4);
    float eclat = smoothstep(0.82, 1.0, sin((vUv.x - vUv.y) * 3.0 + angle * 4.0) * 0.5 + 0.5);
    vec3 c = teinte(h) * bandes * (0.3 + 0.35 * rasant) + vec3(1.0, 0.97, 0.9) * eclat * 0.4;
    gl_FragColor = vec4(c * uForce, 1.0);
  }`
function creerHolo(geoFace) {
  const m = new THREE.ShaderMaterial({
    vertexShader: HOLO_VERTEX, fragmentShader: HOLO_FRAGMENT,
    uniforms: { uForce: { value: 0 }, uTemps: { value: 0 } },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  })
  const mesh = new THREE.Mesh(geoFace, m)
  mesh.position.z = EP / 2 + 0.002
  return mesh
}

// Anneau de verre épais : réfracte et irise ce qu'il y a derrière.
export function creerAnneau(rayon = 1.4, tube = 0.16) {
  return new THREE.Mesh(new THREE.TorusGeometry(rayon, tube, 48, 160), new THREE.MeshPhysicalMaterial({
    color: 0xffffff, transmission: 1, roughness: 0.04, thickness: 0.9, ior: 1.45, metalness: 0,
    iridescence: 0.9, iridescenceIOR: 1.6, iridescenceThicknessRange: [200, 800],
    attenuationColor: new THREE.Color(0xd9ccff), attenuationDistance: 2.5, clearcoat: 1, envMapIntensity: 1.6,
  }))
}

// Une carte : tranche extrudée + deux faces légèrement décollées.
export function creerCarte(forme, matTranche, matDos, geoFace, geoDos) {
  const groupe = new THREE.Group()
  const tranche = new THREE.Mesh(new THREE.ExtrudeGeometry(forme, { depth: EP, bevelEnabled: false, curveSegments: 10 }), matTranche)
  tranche.position.z = -EP / 2
  const matFace = new THREE.MeshPhysicalMaterial({
    color: 0x1a1530, roughness: 0.34, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.12,
    iridescence: 0.35, iridescenceIOR: 1.4, iridescenceThicknessRange: [140, 520], envMapIntensity: 0.55,
  })
  const face = new THREE.Mesh(geoFace, matFace); face.position.z = EP / 2 + 0.0008
  const dos = new THREE.Mesh(geoDos, matDos); dos.rotation.y = Math.PI; dos.position.z = -EP / 2 - 0.0008
  const holo = creerHolo(geoFace)
  groupe.add(tranche, face, dos, holo)
  groupe.userData.face = matFace
  groupe.userData.holo = holo.material
  return groupe
}

export default function Scene3D({ texte, cartes, onNavigate, onOuvrirCarte }) {
  const section = useRef(null)
  const scene = useRef(null)
  const toile = useRef(null)
  const blocs = useRef([])                 // textes des actes, opacité pilotée par la boucle
  const etiquette = useRef(null)
  // La mieux cotée en vedette, puis les suivantes par prix décroissant.
  const liste = [...cartes].sort((a, b) => Number(b.prix) - Number(a.prix)).slice(0, 16)
  const vedette = liste[0]
  // Carte ouverte (mode focus) : l'état sert au panneau, la ref à la boucle 3D.
  const [ouverte, setOuverte] = useState(null)
  const ouverteRef = useRef(null)
  ouverteRef.current = ouverte
  const bulle = useRef(null)               // étiquette de survol, suivie au pointeur
  const N = liste.length
  const suivante = (pas) => setOuverte((i) => (i === null ? 0 : (i + pas + N) % N))

  // Clavier pendant qu'une carte est ouverte : flèches pour changer, Échap pour fermer.
  useEffect(() => {
    if (ouverte === null) return
    const k = (e) => {
      if (e.key === 'Escape') setOuverte(null)
      else if (e.key === 'ArrowRight') suivante(1)
      else if (e.key === 'ArrowLeft') suivante(-1)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [ouverte])

  useEffect(() => {
    const stage = scene.current, canvas = toile.current, sec = section.current
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.85

    const monde = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    monde.environment = pmrem.fromScene(studioNeons(), 0.03).texture
    monde.environmentIntensity = 0.55
    // Fond = couleur de la page, relue quand le thème change.
    const fond = () => { monde.background = new THREE.Color(getComputedStyle(document.body).backgroundColor) }
    fond()
    const moTheme = new MutationObserver(() => requestAnimationFrame(fond))
    moTheme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    monde.fog = new THREE.Fog(monde.background, 14, 30)

    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100)
    camera.position.set(0, 0, 11)

    monde.add(new THREE.HemisphereLight(0xbfb4ff, 0x120d22, 0.35))
    const cle = new THREE.DirectionalLight(0xfff1d6, 0.9); cle.position.set(3, 4, 6); monde.add(cle)
    const or = new THREE.PointLight(0xf6c344, 9, 16); monde.add(or)
    const violet = new THREE.PointLight(0x8f7bff, 11, 16); monde.add(violet)

    const etoile = creerEtoile(); monde.add(etoile)
    const jetons = Array.from({ length: 5 }, (_, i) => { const j = creerJeton(); j.userData.i = i; monde.add(j); return j })
    const faisceau = creerFaisceau(); monde.add(faisceau)
    const poussieres = creerPoussieres(); monde.add(poussieres)
    const anneaux = [creerAnneau(1.9, 0.14), creerAnneau(1.35, 0.1)]
    anneaux.forEach((a) => monde.add(a))

    // Cartes
    const forme = formeCarte()
    // Le dos est tourné d'un demi-tour : ses UV ne doivent pas être inversées en plus.
    const geoFace = geometrieFace(forme, false), geoDos = geometrieFace(forme, false)
    const matTranche = new THREE.MeshStandardMaterial({ color: 0xe9e6f2, roughness: 0.6 })
    const texDos = textureDos()
    const matDos = new THREE.MeshPhysicalMaterial({ map: texDos, roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.2 })
    const chargeur = new THREE.TextureLoader(); chargeur.setCrossOrigin('anonymous')
    const anisotropie = renderer.capabilities.getMaxAnisotropy()
    const objets = liste.map((c, index) => {
      const g = creerCarte(forme, matTranche, matDos, geoFace, geoDos)
      g.userData.index = index; g.userData.survol = 0; g.userData.focus = 0
      // Image HD, sinon la version standard (certaines cartes récentes n'ont pas de HD).
      const appliquer = (t) => {
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropie
        g.userData.face.map = t; g.userData.face.color.set(0xffffff); g.userData.face.needsUpdate = true
      }
      const src = viaProxy(c.image)
      // Aucune image : la carte montre son dos PokeStars plutôt qu'un rectangle noir.
      const sansImage = () => { g.userData.face.map = texDos; g.userData.face.color.set(0xffffff); g.userData.face.needsUpdate = true }
      if (!src) sansImage()
      else chargeur.load(src, appliquer, undefined, () => {
        const bas = src.replace('%2Fhigh.png', '%2Flow.png')
        if (bas !== src) chargeur.load(bas, appliquer, undefined, sansImage)
        else sansImage()
      })
      monde.add(g)
      return g
    })
    const N = objets.length

    // Pointeur : légère parallaxe de caméra et de la carte vedette.
    const souris = { x: 0, y: 0, lx: 0, ly: 0 }
    const pointeur = new THREE.Vector2(9, 9), rayon = new THREE.Raycaster()
    let survolee = null, pointeurX = 0, pointeurY = 0
    const bouger = (e) => {
      souris.x = e.clientX / window.innerWidth - 0.5; souris.y = e.clientY / window.innerHeight - 0.5
      const r = canvas.getBoundingClientRect()
      pointeurX = e.clientX - r.left; pointeurY = e.clientY - r.top
      const dedans = pointeurX >= 0 && pointeurY >= 0 && pointeurX <= r.width && pointeurY <= r.height
      pointeur.set(dedans ? (pointeurX / r.width) * 2 - 1 : 9, dedans ? -(pointeurY / r.height) * 2 + 1 : 9)
    }
    window.addEventListener('pointermove', bouger, { passive: true })
    // Clic : ouvre la carte visée, ou referme si on clique dans le vide.
    const cliquer = () => setOuverte(survolee !== null ? survolee : null)
    canvas.addEventListener('click', cliquer)

    // Post-traitement : les reflets les plus vifs « bavent » de lumière (bloom).
    const composer = new EffectComposer(renderer)
    composer.addPass(new RenderPass(monde, camera))
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.5, 0.92)
    composer.addPass(bloom)
    composer.addPass(new OutputPass())

    const taille = () => {
      const w = stage.clientWidth, h = stage.clientHeight
      renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h)
      camera.aspect = w / h; camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(taille); ro.observe(stage); taille()

    let visible = true
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting }, { rootMargin: '200px' })
    io.observe(sec)

    const cible = new THREE.Vector3(), regard = new THREE.Vector3()
    const devant = new THREE.Vector3(), droite = new THREE.Vector3(), haut = new THREE.Vector3(), posFocus = new THREE.Vector3()
    const quatFocus = new THREE.Quaternion(), quatTemp = new THREE.Quaternion(), inclinaison = new THREE.Euler()
    let pLisse = 0, raf = 0, t0 = performance.now(), tPrec = 0, elan = 0
    const amorti = (vitesse, dt) => 1 - Math.exp(-vitesse * dt)
    const boucle = () => {
      raf = requestAnimationFrame(boucle)
      if (!visible) { tPrec = 0; return }
      const maintenant = performance.now(), t = (maintenant - t0) / 1000
      const dt = tPrec ? Math.min(0.1, (maintenant - tPrec) / 1000) : 1 / 60
      tPrec = maintenant
      const course = sec.offsetHeight - stage.offsetHeight
      const p = Math.min(1, Math.max(0, -sec.getBoundingClientRect().top / course))
      const avant = pLisse
      pLisse += (p - pLisse) * amorti(4.2, dt)           // inertie : la scène rattrape le défilement
      if (window.__scene3dSansInertie) pLisse = p        // tests : position exacte, sans rattrapage
      // Élan : vitesse de défilement lissée, qui penche les cartes dans le mouvement.
      elan += (Math.max(-1, Math.min(1, (pLisse - avant) / dt * 2.2)) - elan) * amorti(6, dt)
      souris.lx += (souris.x - souris.lx) * amorti(3.5, dt); souris.ly += (souris.y - souris.ly) * amorti(3.5, dt)
      const q = pLisse
      const a = entre(q, 0, ACTES.apparition)
      const b = entre(q, ACTES.apparition, ACTES.retournement)
      const c = entre(q, ACTES.retournement, ACTES.tourbillon)
      const d = entre(q, ACTES.tourbillon, 0.97)
      const ecranLarge = camera.aspect > 1.2

      // Spirale : chaque carte a sa place, l'ensemble tourne avec le défilement.
      const tour = c * Math.PI * 2.4 + d * 0.6
      const placeSpirale = (i, v) => {
        const ang = i * 0.62 + tour
        v.set(Math.sin(ang) * 4.4, (i - (N - 1) / 2) * 0.52 * (1 - d * 0.4), Math.cos(ang) * 4.4 - 1.5)
        return ang
      }
      // Main : éventail centré, face à la caméra.
      const angleMain = (i) => (i - (N - 1) / 2) * Math.min(0.1, 1.15 / N)

      // Caméra : recule pour la spirale, avance un peu dans la traversée, revient pour la main.
      camera.position.set(
        souris.lx * 0.6 + Math.sin(c * Math.PI) * 1.2,
        -souris.ly * 0.4 + Math.sin(c * Math.PI) * 0.6,
        mix(mix(mix(11, 9.5, b), 12.5, entre(c, 0, 0.3)), 11, d) - Math.sin(c * Math.PI) * 3.2,
      )
      regard.set(0, mix(0, -0.6, d), 0); camera.lookAt(regard)
      camera.updateMatrixWorld()

      // Place de la carte ouverte : devant la caméra, décalée à gauche du panneau.
      const ouv = ouverteRef.current
      camera.getWorldDirection(devant)
      droite.crossVectors(devant, camera.up).normalize()
      haut.crossVectors(droite, devant).normalize()
      posFocus.copy(camera.position).addScaledVector(devant, 7).addScaledVector(droite, ecranLarge ? -1.5 : 0).addScaledVector(haut, ecranLarge ? 0 : 0.7)
      inclinaison.set(-souris.ly * 0.5 + Math.sin(t * 0.9) * 0.04, souris.lx * 0.8 + Math.sin(t * 0.6) * 0.08, 0)
      quatFocus.copy(camera.quaternion).multiply(quatTemp.setFromEuler(inclinaison))

      // Survol : rayon depuis le pointeur vers les cartes visibles.
      {
        rayon.setFromCamera(pointeur, camera)
        const touche = rayon.intersectObjects(objets.filter((g) => g.scale.x > 0.05), true)[0]
        let o = touche?.object
        while (o && o.userData.index === undefined) o = o.parent
        survolee = o ? o.userData.index : null
      }
      canvas.style.cursor = survolee !== null ? 'pointer' : ''
      const ouverteActive = ouv !== null

      objets.forEach((g, i) => {
        let x, y, z, ry, rz = 0, s = 1
        if (i === 0) {
          // Vedette : à droite du titre, puis au centre, tour complet, puis dans la spirale.
          const idleY = Math.sin(t * 0.6) * 0.32 + souris.lx * 0.9
          x = mix(ecranLarge ? 2.7 : 0, 0, b); y = mix(Math.sin(t * 0.8) * 0.08, 0, b) - souris.ly * 0.3 * (1 - b)
          z = mix(0, 2.2, b); ry = mix(idleY, Math.PI * 2, b); rz = mix(-0.06, 0, b)
          s = mix(0.86 + a * 0.06, 1, b)
        } else {
          // Les autres attendent empilées derrière la vedette.
          x = 0; y = 0; z = 2.2 - 0.25 - i * 0.02; ry = 0; s = 0.001
        }
        // Tourbillon : sortie du paquet, en décalé.
        const sortie = i === 0 ? entre(c, 0.45, 0.85) : entre(c, (i / N) * 0.35, (i / N) * 0.35 + 0.4)
        if (sortie > 0) {
          const ang = placeSpirale(i, cible)
          x = mix(x, cible.x, sortie); y = mix(y, cible.y, sortie); z = mix(z, cible.z, sortie)
          ry = mix(ry, ang + Math.PI * (i === 0 ? 2 : 0) + Math.sin(t + i) * 0.08, sortie)
          s = mix(s, 0.82, sortie)
        }
        // Main finale.
        if (d > 0) {
          const ai = angleMain(i), rayon = 9
          const mx = Math.sin(ai) * rayon, my = Math.cos(ai) * rayon - rayon - 0.4
          const k = entre(d, (i / N) * 0.25, (i / N) * 0.25 + 0.6)
          x = mix(x, mx, k); y = mix(y, my, k); z = mix(z, i * 0.012, k)
          ry = mix(ry, Math.round(ry / (Math.PI * 2)) * Math.PI * 2 + souris.lx * 0.25, k); rz = mix(rz, -ai, k)
          s = mix(s, 0.56, k)
        }
        const ud = g.userData
        ud.survol += ((survolee === i && ouv !== i ? 1 : 0) - ud.survol) * amorti(9, dt)
        ud.focus += ((ouv === i ? 1 : 0) - ud.focus) * amorti(5.5, dt)
        z += ud.survol * 0.5; s *= 1 + ud.survol * 0.08
        // Penche dans le sens du défilement, avec un léger retard selon la carte.
        g.position.set(x, y, z); g.rotation.set(Math.sin(t * 0.5 + i) * 0.03 + elan * (0.35 + (i % 4) * 0.06), ry, rz + elan * 0.06 * Math.sin(i))
        const f = lisse(ud.focus)
        if (f > 0.001) {
          g.position.lerp(posFocus, f)
          g.quaternion.slerp(quatFocus, f)
          s = mix(s, 0.9, f)
        }
        g.scale.setScalar(Math.max(0.001, s))
        // Les autres s'estompent quand une carte est ouverte.
        ud.attenue = (ud.attenue || 0) + (((ouverteActive && ouv !== i) ? 1 : 0) - (ud.attenue || 0)) * amorti(5, dt)
        if (ud.face.map) ud.face.color.setScalar(1 - ud.attenue * 0.6)
        // Holo : discret au repos, vif au survol et sur la carte ouverte.
        ud.holo.uniforms.uForce.value = ud.face.map ? (0.12 + ud.survol * 0.14 + f * 0.14) * (1 - ud.attenue * 0.8) : 0
        ud.holo.uniforms.uTemps.value = t
      })

      // Étiquette de survol, collée au pointeur.
      const bl = bulle.current
      if (bl) {
        const montre = survolee !== null && survolee !== ouv
        bl.style.opacity = montre ? '1' : '0'
        if (montre) {
          bl.style.transform = `translate3d(${pointeurX + 16}px, ${pointeurY + 16}px, 0)`
          const c = liste[survolee]
          if (bl.dataset.i !== String(survolee)) { bl.dataset.i = String(survolee); bl.firstChild.textContent = c.nom; bl.lastChild.textContent = euro(c.prix) }
        }
      }

      // Lumières qui tournent : le reflet holo balaie les cartes.
      or.position.set(Math.cos(t * 0.7 + q * 9) * 5, 2.5 + Math.sin(t * 0.5) * 1.5, 4)
      violet.position.set(Math.cos(t * 0.6 + Math.PI + q * 9) * 5, -2 + Math.cos(t * 0.4) * 1.5, 3.5)

      // Étoile : derrière la carte, puis axe du tourbillon, puis couronne de la main.
      etoile.position.set(
        mix(mix(ecranLarge ? 4.6 : 1.6, 0, b), 0, c),
        mix(mix(1.7, 2.8, b), 0, entre(c, 0, 0.5)) + mix(0, 0.9, d) + Math.sin(t * 0.9) * 0.15,
        mix(mix(-2.2, -3, b), -1.5, c),
      )
      etoile.rotation.set(Math.sin(t * 0.4) * 0.35 + q * 2, t * 0.45 + q * Math.PI * 4, Math.sin(t * 0.3) * 0.2)
      etoile.scale.setScalar(mix(0.9, 1.25, c) * mix(1, 0.75, d))
      anneaux.forEach((a, k) => {
        a.position.copy(etoile.position)
        a.rotation.set(1.1 + Math.sin(t * 0.35 + k) * 0.25 + q * (k ? -3 : 2.4), t * (k ? -0.3 : 0.22) + q * 2, k * 0.8 + elan * 0.6)
        a.scale.setScalar(Math.max(0.001, etoile.scale.x * mix(0.72, 1.5, c) * (1 - entre(d, 0, 0.6))))
      })

      // Jetons de verre : flottent autour de la vedette, suivent la spirale, s'envolent à la fin.
      jetons.forEach((j) => {
        const i = j.userData.i, ph = i * 1.37
        const ax = (ecranLarge ? 2.7 : 0) + Math.cos(ph + t * 0.25) * 2.4, ay = Math.sin(ph * 1.7) * 2 + Math.sin(t * 0.6 + i) * 0.2
        const angS = i * 1.25 + tour * 1.2
        const sx = Math.sin(angS) * 2.4, sy = (i - 2) * 0.9, sz = Math.cos(angS) * 2.4 - 1.5
        const k = entre(c, 0.1, 0.5)
        j.position.set(mix(mix(ax, sx * 0.7, b * 0.4), sx, k), mix(ay, sy, k) + d * 7, mix(-1 - (i % 3), sz, k))
        j.rotation.set(t * 0.4 + i + q * 6, t * 0.3 + i * 2, Math.sin(t + i) * 0.4)
        j.scale.setScalar(mix(0.85, 1, k) * (1 - d * 0.6))
      })

      faisceau.position.x = 2 + Math.sin(t * 0.15) * 1.5 - c * 3
      faisceau.material.opacity = 0.45 + Math.sin(t * 0.8) * 0.08
      poussieres.rotation.y = t * 0.02 + q * 1.5
      poussieres.position.y = Math.sin(t * 0.2) * 0.3 - q * 2

      composer.render()

      // Textes des actes.
      const opacites = [1 - entre(q, 0.05, ACTES.apparition), entre(q, 0.18, 0.24) * (1 - entre(q, 0.32, 0.37)),
        entre(q, 0.42, 0.5) * (1 - entre(q, 0.66, 0.72)), entre(q, 0.86, 0.94)]
      blocs.current.forEach((el, k) => {
        if (!el) return
        const o = opacites[k] * (ouv !== null ? 0.15 : 1)
        el.style.opacity = o.toFixed(3)
        el.style.transform = `translate3d(0, ${(1 - opacites[k]) * (k === 0 ? -40 : 24)}px, 0)`
        el.style.visibility = o < 0.02 ? 'hidden' : 'visible'
      })
    }
    boucle()

    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); moTheme.disconnect(); composer.dispose()
      window.removeEventListener('pointermove', bouger); canvas.removeEventListener('click', cliquer)
      monde.traverse((o) => {
        o.geometry?.dispose()
        const m = o.material
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map?.dispose(); x.dispose() })
      })
      pmrem.dispose(); renderer.dispose()
    }
  }, [liste.length])

  const bloc = (k) => (el) => { blocs.current[k] = el }
  // Les textes passent devant les cartes : une ombre douce les garde lisibles.
  const lisible = { textShadow: '0 2px 18px rgba(0,0,0,.85), 0 0 2px rgba(0,0,0,.6)' }
  return (
    <section ref={section} className="relative [--bleed:calc(100vw_-_var(--sb,0px))] w-[var(--bleed)] ml-[calc((100%_-_var(--bleed))/2)]"
      style={{ height: 'calc(100vh - 4rem + 420vh)' }}>
      <div ref={scene} className="sticky top-16 h-[calc(100vh-4rem)] overflow-hidden">
        <canvas ref={toile} className="absolute inset-0 w-full h-full" aria-hidden />

        {/* Acte 1 : le titre */}
        <div ref={bloc(0)} className="absolute inset-0 max-w-7xl mx-auto px-4 sm:px-6 flex items-center pointer-events-none">
          <div className="max-w-[44%] pointer-events-auto">{texte}</div>
        </div>
        {/* Acte 2 : la carte vedette */}
        <div ref={bloc(1)} className="absolute bottom-10 inset-x-0 text-center px-4 opacity-0 pointer-events-none" style={lisible}>
          <p className="text-ink-soft">La carte la mieux cotée sur PokeStars</p>
          <p className="font-display font-extrabold text-5xl sm:text-6xl tabular mt-1">{vedette?.nom} {vedette && <span className="text-poke-yellow">{euro(vedette.prix)}</span>}</p>
        </div>
        {/* Acte 3 : le tourbillon */}
        <div ref={bloc(2)} className="absolute top-8 inset-x-0 text-center px-4 opacity-0 pointer-events-none" style={lisible}>
          <h2 className="text-5xl sm:text-7xl">Chaque carte a son cours.</h2>
          <p className="text-ink-soft text-lg mt-3 max-w-xl mx-auto">Fixé par la cote Cardmarket et les échanges entre membres.</p>
          <p className="text-poke-yellow font-semibold mt-2">Clique sur une carte pour la voir de près.</p>
        </div>
        {/* Acte 4 : la main */}
        <div ref={bloc(3)} className="absolute top-10 inset-x-0 text-center px-4 opacity-0 pointer-events-none" style={lisible}>
          <h2 className="text-5xl sm:text-7xl">Ta collection, cotée en direct.</h2>
          <p className="text-ink-soft mt-2">Clique sur une carte pour la voir de près.</p>
          <div className="flex flex-wrap justify-center gap-3 mt-6 pointer-events-auto">
            <button onClick={() => onNavigate('items')} className="btn btn-primary">Ouvrir ma collection</button>
            <button onClick={() => onNavigate('bourse')} className="btn">Voir la Bourse</button>
          </div>
        </div>
        {/* Étiquette de survol */}
        <div ref={bulle} aria-hidden className="absolute left-0 top-0 z-20 pointer-events-none opacity-0 transition-opacity duration-150 rounded-full bg-surface/95 border border-line px-3.5 py-1.5 shadow-[0_10px_30px_-12px_rgba(0,0,0,.8)] whitespace-nowrap">
          <span className="font-semibold text-sm" />{' '}<strong className="font-display tabular text-poke-yellow" />
        </div>

        {/* Panneau de la carte ouverte */}
        {ouverte !== null && liste[ouverte] && (
          <PanneauCarte key={ouverte} carte={liste[ouverte]} rang={ouverte} total={N}
            onPrecedente={() => suivante(-1)} onSuivante={() => suivante(1)} onFermer={() => setOuverte(null)}
            onFiche={() => (liste[ouverte].source === 'ebay' && liste[ouverte].id ? onOuvrirCarte?.(liste[ouverte]) : onNavigate('bourse'))} />
        )}

        <span ref={etiquette} className="sr-only">Animation : des cartes Pokémon en 3D, dont {vedette?.nom}.</span>
      </div>
    </section>
  )
}

// Détails de la carte ouverte, à droite de la carte en 3D (en bas sur écran étroit).
function PanneauCarte({ carte, rang, total, onPrecedente, onSuivante, onFermer, onFiche }) {
  return (
    <aside className="panneau-carte absolute z-30 right-6 top-1/2 -translate-y-1/2 w-[min(380px,calc(100%-3rem))] max-lg:top-auto max-lg:translate-y-0 max-lg:bottom-6 max-lg:right-1/2 max-lg:translate-x-1/2
      rounded-[24px] border border-line bg-surface/90 backdrop-blur-md p-6 shadow-[0_30px_80px_-30px_rgba(0,0,0,.9)]"
      role="dialog" aria-label={`Détails : ${carte.nom}`}>
      <div className="flex items-start justify-between gap-3">
        <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${carte.source === 'ebay' ? 'bg-[#e8f3ec] text-[#14593a]' : 'bg-poke-yellow/20 text-ink'}`}>
          {carte.source === 'ebay' ? (carte.origine === 'ebay' ? 'Ventes eBay FR' : 'Cardmarket') : 'Bourse PokeStars'}
        </span>
        <button onClick={onFermer} className="btn btn-ghost btn-sm -mr-2 -mt-1" aria-label="Fermer">✕</button>
      </div>
      <h3 className="text-3xl leading-tight mt-3">{carte.nom}</h3>
      {(carte.extension || carte.numero) && (
        <p className="text-ink-soft">{[carte.extension, carte.numero && `n° ${carte.numero}`].filter(Boolean).join(', ')}</p>
      )}
      <div className="flex items-end gap-3 mt-5">
        <p className="font-display font-extrabold text-5xl tabular leading-none">{euro(carte.prix)}</p>
        <Variation value={carte.variation} vide="" className="pb-1" />
      </div>
      <p className="text-xs text-ink-soft mt-2">
        {carte.source === 'ebay' ? (carte.origine === 'ebay' ? 'Ventes eBay conclues, bien au-dessus du guide Cardmarket.' : 'Cote Cardmarket, carte française non gradée.') : 'Dernière vente conclue entre membres.'}
      </p>
      <button onClick={onFiche} className="btn btn-primary w-full mt-5">{carte.source === 'ebay' ? 'Fiche complète' : 'Voir à la Bourse'}</button>
      <div className="flex items-center justify-between mt-3">
        <button onClick={onPrecedente} className="btn btn-sm" aria-label="Carte précédente">← Précédente</button>
        <span className="text-xs text-ink-soft tabular">{rang + 1} / {total}</span>
        <button onClick={onSuivante} className="btn btn-sm" aria-label="Carte suivante">Suivante →</button>
      </div>
      <p className="text-xs text-ink-soft mt-3 text-center">Clique sur une autre carte, ou utilise les flèches du clavier.</p>
    </aside>
  )
}
