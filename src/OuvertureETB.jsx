import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { api } from './ui.jsx'
import { formeCarte, geometrieFace, textureDos, studioNeons, creerCarte, viaProxy, lisse, mix } from './Scene3D.jsx'

// ── Unboxing d'un ETB, filmé comme en vrai ───────────────────────────────────
// Joué quand on ajoute un produit scellé à sa collection (grand écran). Un vrai
// coffret en 3D, habillé avec la photo du produit (face avant et côté découpés
// dans la photo), posé sur un tapis de jeu :
//   la boîte tombe et se stabilise ; le couvercle se soulève lentement (la base
//   colle un instant puis retombe, la lumière filtre par l'interstice) ; on le
//   pose à côté ; la caméra plonge dans la boîte, on sort un booster, on le
//   déchire, on tire le paquet de cartes, le sachet vide tombe sur la table, et
//   les cartes rares sont révélées une à une.
// Échap, « Passer » ou un clic sur le fond referment.

const T = { decolle: 1.9, souleve: 2.9, pose: 4.6, booster: 4.6, dechire: 6.3, extrait: 6.7, lache: 7.4, revele: 8.1, fin: 10.4 }
const ECART_REVELE = 0.38                          // délai entre deux cartes révélées
const NOMS_CATEGORIES = /^(ETB|Display|Coffret|Bundle|UPC|Pokébox|Tripack|Mini Tin|Kit AP|Duo Pack) — /

const chargerImage = (url) => new Promise((ok, ko) => {
  const img = new Image(); img.crossOrigin = 'anonymous'
  img.onload = () => ok(img); img.onerror = ko
  img.src = viaProxy(url)
})

// ── Photo du produit ─────────────────────────────────────────────────────────
// Détourage : le fond clair qui touche les bords devient transparent, puis on
// ne garde que le plus grand bloc d'un seul tenant (exit les filigranes).
async function photoDetouree(url) {
  const img = await chargerImage(url)
  const k = Math.min(1, 1100 / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const x = c.getContext('2d', { willReadFrequently: true })
  x.drawImage(img, 0, 0, w, h)
  const d = x.getImageData(0, 0, w, h), px = d.data, n = w * h
  const fond = (p) => {
    const i = p * 4, r = px[i], g = px[i + 1], b = px[i + 2]
    return px[i + 3] < 20 || (Math.min(r, g, b) > 218 && Math.max(r, g, b) - Math.min(r, g, b) < 26)
  }
  const etat = new Uint8Array(n)                 // 1 = fond, 2+ = bloc
  const pile = []
  const semer = (p) => { if (!etat[p] && fond(p)) { etat[p] = 1; pile.push(p) } }
  for (let i = 0; i < w; i++) { semer(i); semer((h - 1) * w + i) }
  for (let j = 0; j < h; j++) { semer(j * w); semer(j * w + w - 1) }
  const voisins = (p, f) => { const a = p % w; if (a > 0) f(p - 1); if (a < w - 1) f(p + 1); if (p >= w) f(p - w); if (p < n - w) f(p + w) }
  while (pile.length) voisins(pile.pop(), semer)
  // Blocs restants : on garde le plus grand.
  let meilleur = 0, tailleMax = 0, id = 2
  for (let p = 0; p < n; p++) {
    if (etat[p]) continue
    let t = 0; etat[p] = id; pile.push(p)
    while (pile.length) { t++; voisins(pile.pop(), (q) => { if (!etat[q]) { etat[q] = id; pile.push(q) } }) }
    if (t > tailleMax) { tailleMax = t; meilleur = id }
    id = id === 255 ? 2 : id + 1
  }
  let x0 = w, y0 = h, x1 = 0, y1 = 0
  for (let p = 0; p < n; p++) {
    if (etat[p] !== meilleur) { px[p * 4 + 3] = 0; continue }
    const a = p % w, b = (p / w) | 0
    if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b
  }
  if (x1 - x0 < 60 || y1 - y0 < 60) throw new Error('détourage vide')
  x.putImageData(d, 0, 0)
  const s = document.createElement('canvas'); s.width = x1 - x0 + 1; s.height = y1 - y0 + 1
  s.getContext('2d').drawImage(c, x0, y0, s.width, s.height, 0, 0, s.width, s.height)
  return s
}

// La photo montre le coffret de trois quarts : un côté étroit à gauche, la
// face avant ensuite. On cherche l'arête verticale (rupture de couleur la plus
// nette dans le premier tiers) et on découpe les deux faces.
function decouperFaces(photo) {
  const w = photo.width, h = photo.height
  const x = photo.getContext('2d', { willReadFrequently: true })
  const d = x.getImageData(0, 0, w, h).data
  const colonne = (cx) => {
    let r = 0, g = 0, b = 0, k = 0
    for (let y = Math.round(h * 0.25); y < h * 0.75; y += 2) {
      const i = (y * w + cx) * 4
      if (d[i + 3] > 128) { r += d[i]; g += d[i + 1]; b += d[i + 2]; k++ }
    }
    return k ? [r / k, g / k, b / k] : null
  }
  let arete = Math.round(w * 0.16), ecartMax = 0
  for (let cx = Math.round(w * 0.06); cx < w * 0.38; cx++) {
    const a = colonne(Math.max(0, cx - 4)), b = colonne(Math.min(w - 1, cx + 4))
    if (!a || !b) continue
    const e = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    if (e > ecartMax) { ecartMax = e; arete = cx }
  }
  const morceau = (sx, sw) => {
    const c = document.createElement('canvas'); c.width = sw; c.height = h
    const cx = c.getContext('2d')
    cx.fillStyle = '#15111f'; cx.fillRect(0, 0, sw, h)          // coins détourés : fond sombre plutôt que trou
    cx.drawImage(photo, sx, 0, sw, h, 0, 0, sw, h)
    return c
  }
  const face = morceau(arete, w - arete), cote = morceau(0, Math.max(8, arete))
  return { face, cote, ratioFace: (w - arete) / h, ratioCote: arete / (w - arete) }
}

// Couleur moyenne d'une toile (pour le dessus, l'arrière et la base).
function couleurMoyenne(c) {
  const p = document.createElement('canvas'); p.width = p.height = 8
  const x = p.getContext('2d'); x.drawImage(c, 0, 0, 8, 8)
  const d = x.getImageData(0, 0, 8, 8).data
  let r = 0, g = 0, b = 0
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2] }
  return new THREE.Color(r / 16 / 255, g / 16 / 255, b / 16 / 255)
}

// Face avant de secours (aucune photo exploitable) : nom du produit sur velours.
function faceDeSecours(nom) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 820
  const x = c.getContext('2d')
  const g = x.createLinearGradient(0, 0, 1024, 820)
  g.addColorStop(0, '#2a1d5c'); g.addColorStop(1, '#0d0a17'); x.fillStyle = g; x.fillRect(0, 0, 1024, 820)
  x.strokeStyle = '#f6c344'; x.lineWidth = 16; x.strokeRect(36, 36, 952, 748)
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '800 96px "Bricolage Grotesque", sans-serif'
  x.fillText(nom, 512, 440, 900)
  x.fillStyle = '#f6c344'; x.font = '700 40px "Figtree", sans-serif'; x.fillText('COFFRET DRESSEUR D\'ÉLITE', 512, 560)
  return c
}

// Base du coffret : couleur dominante, foncée et saturée (carton imprimé).
function teinteBase(couleur) {
  const hsl = {}; couleur.getHSL(hsl)
  return new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.6 + 0.2), 0.16)
}

// Dessus du couvercle : couleur du coffret, logo de l'extension.
function dessusCouvercle(couleur, logo) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 640
  const x = c.getContext('2d')
  const base = `#${couleur.clone().multiplyScalar(0.75).getHexString()}`, clair = `#${couleur.getHexString()}`
  const g = x.createRadialGradient(512, 320, 40, 512, 320, 620); g.addColorStop(0, clair); g.addColorStop(1, base)
  x.fillStyle = g; x.fillRect(0, 0, 1024, 640)
  if (logo) { const k = Math.min(620 / logo.width, 300 / logo.height); x.drawImage(logo, 512 - logo.width * k / 2, 320 - logo.height * k / 2, logo.width * k, logo.height * k) }
  return c
}

// Booster, face avant : l'illustration d'une carte de l'extension imprimée
// pleine page, logo en haut, bandeau « 10 cartes » en bas, soudures argent.
const CRAN = 0.075                                // part de la hauteur occupée par chaque soudure
function faceBooster(couleur, art, logo) {
  const W = 600, H = 1000, c = document.createElement('canvas'); c.width = W; c.height = H
  const x = c.getContext('2d')
  const fonce = `#${couleur.clone().multiplyScalar(0.35).getHexString()}`
  x.fillStyle = fonce; x.fillRect(0, 0, W, H)
  if (art) {
    const sx = art.width * 0.09, sy = art.height * 0.11, sw = art.width * 0.82, sh = art.height * 0.39
    const k = Math.max(W / sw, (H * 0.8) / sh)
    x.drawImage(art, sx, sy, sw, sh, W / 2 - sw * k / 2, H * 0.52 - sh * k / 2, sw * k, sh * k)
  }
  // Fondu vers la couleur du coffret en haut (sous le logo) et en bas.
  const g = x.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, fonce); g.addColorStop(0.25, 'rgba(0,0,0,0)'); g.addColorStop(0.7, 'rgba(0,0,0,0)'); g.addColorStop(0.86, fonce)
  x.fillStyle = g; x.fillRect(0, 0, W, H)
  if (logo) { const k = Math.min(500 / logo.width, 190 / logo.height); x.drawImage(logo, W / 2 - logo.width * k / 2, H * 0.1, logo.width * k, logo.height * k) }
  x.fillStyle = '#f6c344'; x.beginPath(); x.roundRect(110, H * 0.83, W - 220, 62, 31); x.fill()
  x.fillStyle = '#1a1028'; x.font = '800 30px "Figtree", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'
  x.fillText('10 CARTES SUPPLÉMENTAIRES', W / 2, H * 0.83 + 32, W - 260)
  soudures(x, W, H)
  return c
}

// Dos du booster : aplat de couleur, mentions, code-barres, et la soudure
// verticale au centre qu'ont les vrais sachets.
function dosBooster(couleur) {
  const W = 600, H = 1000, c = document.createElement('canvas'); c.width = W; c.height = H
  const x = c.getContext('2d')
  const g = x.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, `#${couleur.clone().multiplyScalar(0.55).getHexString()}`); g.addColorStop(1, `#${couleur.clone().multiplyScalar(0.25).getHexString()}`)
  x.fillStyle = g; x.fillRect(0, 0, W, H)
  x.fillStyle = 'rgba(255,255,255,.55)'
  for (let l = 0; l < 9; l++) x.fillRect(60, 260 + l * 26, 150 + ((l * 53) % 90), 9)
  x.fillStyle = '#fff'; x.fillRect(380, 640, 160, 110)
  x.fillStyle = '#111'
  for (let b = 0, px = 390; px < 528; b++) { const w = 1 + ((b * 7) % 4); x.fillRect(px, 650, w, 78); px += w + 1 + ((b * 3) % 3) }
  const s = x.createLinearGradient(W / 2 - 34, 0, W / 2 + 34, 0)
  s.addColorStop(0, 'rgba(0,0,0,.35)'); s.addColorStop(0.15, '#cfcfdc'); s.addColorStop(0.5, '#f4f4fb'); s.addColorStop(0.85, '#b9b9c8'); s.addColorStop(1, 'rgba(0,0,0,.35)')
  x.fillStyle = s; x.fillRect(W / 2 - 34, 0, 68, H)
  x.fillStyle = 'rgba(0,0,0,.12)'; for (let y = 0; y < H; y += 7) x.fillRect(W / 2 - 30, y, 60, 2)
  soudures(x, W, H)
  return c
}

// Soudures du haut et du bas : alu brossé à stries verticales.
function soudures(x, W, H) {
  const h = H * CRAN
  for (const y0 of [0, H - h]) {
    const g = x.createLinearGradient(0, y0, 0, y0 + h)
    g.addColorStop(0, '#8d8d9c'); g.addColorStop(0.5, '#ececf6'); g.addColorStop(1, '#9a9aaa')
    x.fillStyle = g; x.fillRect(0, y0, W, h)
    x.fillStyle = 'rgba(40,40,60,.28)'; for (let i = 0; i < W; i += 6) x.fillRect(i, y0, 2, h)
  }
}

// Relief de la feuille : plis de manutention et grain, pour le bump.
function reliefFroisse() {
  const c = document.createElement('canvas'); c.width = c.height = 512
  const x = c.getContext('2d')
  x.fillStyle = '#808080'; x.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * Math.PI, l = 30 + Math.random() * 160, cx = Math.random() * 512, cy = Math.random() * 512
    x.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.22)'; x.lineWidth = 1 + Math.random() * 2.5
    x.beginPath(); x.moveTo(cx - Math.cos(a) * l, cy - Math.sin(a) * l)
    x.quadraticCurveTo(cx + (Math.random() - 0.5) * 40, cy + (Math.random() - 0.5) * 40, cx + Math.cos(a) * l, cy + Math.sin(a) * l); x.stroke()
  }
  const d = x.getImageData(0, 0, 512, 512)
  for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - 0.5) * 18; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n }
  x.putImageData(d, 0, 0)
  return c
}

// Demi-sachet entre v0 et v1 (0 = bas, 1 = haut) : gonflé au centre, plat et
// strié dans les soudures, bords pincés là où il gonfle. dentHaut / dentBas :
// bord déchiré en dents de scie.
function demiSachet(W, H, ep, v0, v1, { dentHaut = false, dentBas = false, graine = 1 } = {}) {
  const nu = 56, nv = Math.max(4, Math.round((v1 - v0) * 90))
  const pos = [], uv = [], idx = []
  const alea = (k) => { const v = Math.sin(k * 127.1 + graine * 311.7) * 43758.5453; return v - Math.floor(v) }
  for (let j = 0; j <= nv; j++) {
    const v = v0 + (v1 - v0) * (j / nv)
    for (let i = 0; i <= nu; i++) {
      const u = i / nu
      const vc = (v - CRAN) / (1 - 2 * CRAN)
      const dans = vc > 0 && vc < 1
      const gonfle = dans ? Math.pow(Math.sin(Math.PI * u), 0.55) * Math.pow(Math.sin(Math.PI * vc), 0.4) : 0
      let z = 0.004 + ep * gonfle
      if (!dans) z += Math.abs(Math.sin(u * nu * Math.PI / 2)) * 0.005          // stries de la soudure
      else z += (alea(i * 0.37 + j * 1.3) - 0.5) * 0.01 * gonfle                 // froissures
      let y = (v - 0.5) * H
      if ((dentHaut && j === nv) || (dentBas && j === 0)) y += (i % 2 ? 0.018 : -0.01) + (alea(i) - 0.5) * 0.02
      pos.push((u - 0.5) * W * (1 - 0.035 * gonfle), y, z)
      uv.push(u, v)
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1
    idx.push(a, b, c, b, d, c)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx); g.computeVertexNormals()
  return g
}

// Sachet complet : corps + bande du haut (celle qu'on déchire), face et dos.
// La ligne de déchirure passe juste sous la soudure, comme en vrai.
const DECHIRURE = 1 - CRAN - 0.035
function creerBooster(W, H, mFace, mDos, graine) {
  const g = new THREE.Group()
  const moitie = (v0, v1, opts, parent, separees) => {
    const geo = demiSachet(W, H, 0.055, v0, v1, { ...opts, graine })
    const avant = new THREE.Mesh(geo, mFace), arriere = new THREE.Mesh(separees ? geo.clone() : geo, mDos)
    arriere.scale.z = -1                                                       // dos bombé vers l'arrière
    avant.castShadow = arriere.castShadow = true
    parent.add(avant, arriere)
    return [avant, arriere]
  }
  moitie(0, DECHIRURE, { dentHaut: true }, g)
  const bande = new THREE.Group(); g.add(bande)
  const [bAvant, bArriere] = moitie(DECHIRURE, 1, { dentBas: true }, bande, true)
  const origine = bAvant.geometry.attributes.position.array.slice()
  g.userData = { bande, W, H, origine, geos: [bAvant.geometry, bArriere.geometry] }
  return g
}

// Déchirure : le front avance de droite à gauche ; la partie déjà arrachée
// s'enroule vers l'avant (rayon R) et remonte, comme une bande d'alu qu'on tire.
function enroulerBande(booster, avance) {
  const { W, origine, geos } = booster.userData
  const x0 = W / 2 - avance * W * 1.04, R = 0.16, tm = 2.3
  geos.forEach((geo, k) => {
    const signe = k === 0 ? 1 : -1                                            // le dos est en miroir (scale.z = -1)
    const a = geo.attributes.position.array
    for (let i = 0; i < a.length; i += 3) {
      const x = origine[i], y = origine[i + 1], z = origine[i + 2] * signe
      const s = x - x0
      let nx = x, ny = y, nz = z
      if (s > 0) {
        const th = Math.min(s / R, tm), reste = Math.max(0, s - R * tm)
        nx = x0 + R * Math.sin(th) + reste * Math.cos(tm)
        nz = z + R * (1 - Math.cos(th)) + reste * Math.sin(tm)
        ny = y + s * 0.3
      }
      a[i] = nx; a[i + 1] = ny; a[i + 2] = nz * signe
    }
    geo.attributes.position.needsUpdate = true
    geo.computeVertexNormals()
  })
}

// Tapis de jeu : velours violet avec un grain léger.
function textureTapis() {
  const c = document.createElement('canvas'); c.width = c.height = 512
  const x = c.getContext('2d')
  x.fillStyle = '#1b1430'; x.fillRect(0, 0, 512, 512)
  const img = x.getImageData(0, 0, 512, 512)
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 14; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n * 1.3 }
  x.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10); t.colorSpace = THREE.SRGBColorSpace
  return t
}

// Cartes à faire sortir (raretés de l'extension), une illustration pour les
// boosters et le logo de l'extension.
async function contenuDuProduit(setId) {
  const out = { cartes: [], art: null, logo: null }
  if (setId) {
    try {
      const d = await api(`/api/sets/${encodeURIComponent(setId)}/cards`)
      out.logo = d.logo || null
      const liste = (d.cards || []).filter((c) => c.imageHigh && !/énergie/i.test(c.name))
      const fin = liste.slice(-Math.max(10, Math.round(liste.length * 0.2)))
      if (fin.length >= 5) out.cartes = Array.from({ length: 5 }, (_, i) => fin[Math.floor((i + 0.5) * fin.length / 5)].imageHigh)
      out.art = fin.at(-1)?.imageHigh || liste[0]?.imageHigh || null
    } catch {}
  }
  if (out.cartes.length < 5) {
    const t = await api('/api/tendances/cartes').catch(() => [])
    out.cartes = t.slice(0, 5).map((c) => c.image)
    out.art ||= out.cartes[0]
  }
  return out
}

// Boîte creuse (fond ou dessus + 4 parois) : `faces` donne le matériau extérieur
// de chaque paroi, `interieur` celui de l'intérieur. ouverte = 'haut' ou 'bas'.
function boiteCreuse(L, H, P, e, faces, interieur, ouverte) {
  const g = new THREE.Group()
  const paroi = (w, h, d, ext, cote, pos) => {
    // Ordre des faces d'une BoxGeometry : +x, -x, +y, -y, +z, -z.
    const mats = [interieur, interieur, interieur, interieur, interieur, interieur]
    mats[cote] = ext
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.45), mats)
    m.position.copy(pos); m.castShadow = true; m.receiveShadow = true; g.add(m)
  }
  paroi(L, H, e, faces.avant, 4, new THREE.Vector3(0, 0, P / 2 - e / 2))
  paroi(L, H, e, faces.arriere, 5, new THREE.Vector3(0, 0, -P / 2 + e / 2))
  paroi(e, H, P - 2 * e, faces.gauche, 1, new THREE.Vector3(-L / 2 + e / 2, 0, 0))
  paroi(e, H, P - 2 * e, faces.droite, 0, new THREE.Vector3(L / 2 - e / 2, 0, 0))
  if (ouverte === 'bas') paroi(L, e, P, faces.dessus, 2, new THREE.Vector3(0, H / 2 - e / 2, 0))
  else paroi(L, e, P, faces.dessous, 3, new THREE.Vector3(0, -H / 2 + e / 2, 0))
  return g
}

export default function OuvertureETB({ produit, onFermer, onCollection }) {
  const toile = useRef(null)
  const [fini, setFini] = useState(false)
  const [sortie, setSortie] = useState(false)
  const fermer = () => { setSortie(true); setTimeout(onFermer, 200) }
  const nomCourt = produit.nom.replace(NOMS_CATEGORIES, '')

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') fermer() }
    window.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = '' }
  }, [])

  useEffect(() => {
    let annule = false
    const canvas = toile.current
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    const aniso = renderer.capabilities.getMaxAnisotropy()
    const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t }

    const monde = new THREE.Scene()
    monde.background = new THREE.Color(0x0b0814)
    monde.fog = new THREE.Fog(0x0b0814, 14, 30)
    const pmrem = new THREE.PMREMGenerator(renderer)
    monde.environment = pmrem.fromScene(studioNeons(), 0.03).texture
    monde.environmentIntensity = 0.35
    const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 100)

    // Éclairage de studio : une lampe principale chaude qui porte les ombres,
    // un contre-jour froid, et une lueur dorée à l'intérieur de la boîte.
    monde.add(new THREE.HemisphereLight(0xc9c0ff, 0x1a1028, 0.45))
    const cle = new THREE.DirectionalLight(0xfff0dc, 2.4)
    cle.position.set(-4, 9, 6); cle.castShadow = true
    cle.shadow.mapSize.set(2048, 2048); cle.shadow.camera.left = -7; cle.shadow.camera.right = 7
    cle.shadow.camera.top = 7; cle.shadow.camera.bottom = -7; cle.shadow.bias = -0.0004; cle.shadow.radius = 5
    monde.add(cle)
    const contre = new THREE.DirectionalLight(0x8f7bff, 1.2); contre.position.set(5, 4, -6); monde.add(contre)
    const lueur = new THREE.PointLight(0xffc860, 0, 7, 1.6); monde.add(lueur)

    const tapis = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ map: textureTapis(), roughness: 0.95 }))
    tapis.rotation.x = -Math.PI / 2; tapis.receiveShadow = true; monde.add(tapis)

    // Matériaux communs
    const carton = new THREE.MeshStandardMaterial({ color: 0xe9e4f2, roughness: 0.85 })
    const forme = formeCarte(), geoCarte = geometrieFace(forme, false)
    const texDos = textureDos()
    const matDos = new THREE.MeshPhysicalMaterial({ map: texDos, roughness: 0.4, clearcoat: 0.8 })
    const matTranche = new THREE.MeshStandardMaterial({ color: 0xe9e6f2, roughness: 0.6 })

    // Objets construits une fois les images prêtes.
    const coffret = new THREE.Group(); coffret.visible = false; monde.add(coffret)
    let couvercle, base, booster, cran, face
    const dims = { L: 3.4, H: 2.6, P: 1.9 }
    const cartes = []

    const construire = ({ photo, logo, art, urls }) => {
      // Faces du couvercle : découpées dans la photo, ou boîte de secours.
      let face, cote, couleur
      if (photo) {
        const f = decouperFaces(photo)
        face = f.face; cote = f.cote; couleur = couleurMoyenne(f.face)
        dims.H = Math.min(3.2, Math.max(2.1, dims.L / f.ratioFace))
        dims.P = Math.min(2.4, Math.max(1.4, dims.L * f.ratioCote * 2.2))
      } else {
        face = faceDeSecours(nomCourt); couleur = new THREE.Color(0x2a1d5c)
        const c = document.createElement('canvas'); c.width = 64; c.height = 64
        const x = c.getContext('2d'); x.fillStyle = '#2a1d5c'; x.fillRect(0, 0, 64, 64); cote = c
      }
      const { L, H, P } = dims
      const vernis = (map, teinte = 0xffffff) => new THREE.MeshPhysicalMaterial({ map: tex(map), color: teinte, roughness: 0.38, clearcoat: 0.9, clearcoatRoughness: 0.18 })
      const mCote = vernis(cote)
      couvercle = boiteCreuse(L, H, P, 0.035, {
        avant: vernis(face), arriere: vernis(face, 0x8a8a8a), gauche: mCote, droite: mCote,
        dessus: vernis(dessusCouvercle(couleur, logo)),
      }, carton, 'bas')
      // Base : légèrement plus petite, couleur du coffret, intérieur carton.
      const mBase = new THREE.MeshPhysicalMaterial({ color: teinteBase(couleur), roughness: 0.45, clearcoat: 0.6 })
      base = boiteCreuse(L - 0.09, H - 0.1, P - 0.09, 0.03, { avant: mBase, arriere: mBase, gauche: mBase, droite: mBase, dessous: mBase }, carton, 'haut')
      base.position.y = (H - 0.1) / 2
      coffret.add(base, couvercle)

      // Boosters debout dans la base, faces vers l'avant.
      // Feuille alu imprimée : métallisée, vernie, légèrement froissée.
      const froisse = new THREE.CanvasTexture(reliefFroisse()); froisse.wrapS = froisse.wrapT = THREE.RepeatWrapping; froisse.repeat.set(1.5, 2.5)
      const feuille = (map) => new THREE.MeshPhysicalMaterial({
        map: tex(map), metalness: 0.62, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.12,
        bumpMap: froisse, bumpScale: 1.2, iridescence: 0.15, iridescenceIOR: 1.4, side: THREE.DoubleSide,
      })
      const mBooster = feuille(faceBooster(couleur, art, logo)), mBoosterDos = feuille(dosBooster(couleur))
      const bw = Math.min(1.25, L * 0.4), bh = (H - 0.25) * 0.95
      for (let i = 0; i < 8; i++) {
        const b = creerBooster(bw, bh, mBooster, mBoosterDos, i + 1)
        b.position.set(-L * 0.22, 0.05 + bh / 2, P / 2 - 0.22 - i * 0.12)
        b.rotation.set(-0.04 - i * 0.008, 0, (Math.random() - 0.5) * 0.03)
        coffret.add(b)
        if (i === 0) booster = b
      }
      cran = booster.userData.bande
      // Séparateur et paquet de cartes dans le compartiment de droite.
      const sep = new THREE.Mesh(new THREE.BoxGeometry(0.03, H * 0.75, P - 0.2), carton)
      sep.position.set(L * 0.05, H * 0.375, 0); coffret.add(sep)
      const paquet = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.05, 0.5), new THREE.MeshStandardMaterial({ map: texDos, roughness: 0.5 }))
      paquet.rotation.x = -Math.PI / 2; paquet.position.set(L * 0.27, 0.3, 0.1); coffret.add(paquet)

      // Les cinq cartes, en paquet dans le booster. « face » est un repère
      // tourné vers la caméra (le coffret, lui, est de trois quarts).
      face = new THREE.Group(); face.rotation.y = 0.42; coffret.add(face)
      const chargeur = new THREE.TextureLoader(); chargeur.setCrossOrigin('anonymous')
      for (let i = 0; i < 5; i++) {
        const g = creerCarte(forme, matTranche, matDos, geoCarte, geoCarte)
        g.visible = false; face.add(g); cartes.push(g)
        const u = urls[i]
        if (u) chargeur.load(viaProxy(u), (t) => { t.colorSpace = THREE.SRGBColorSpace; g.userData.face.map = t; g.userData.face.color.set(0xffffff); g.userData.face.needsUpdate = true },
          undefined, () => { g.userData.face.map = texDos; g.userData.face.color.set(0xffffff); g.userData.face.needsUpdate = true })
      }
    }

    // Chargement : photo détourée, contenu de l'extension et logo, puis départ.
    let t0 = null
    ;(async () => {
      const [photo, contenu] = await Promise.all([
        produit.image ? photoDetouree(produit.image).catch(() => null) : null,
        contenuDuProduit(produit.setId),
      ])
      const [logo, art] = await Promise.all([
        contenu.logo ? chargerImage(contenu.logo).catch(() => null) : null,
        contenu.art ? chargerImage(contenu.art).catch(() => null) : null,
      ])
      if (annule) return
      construire({ photo, logo, art, urls: contenu.cartes })
      coffret.visible = true; t0 = performance.now()
    })()

    const composer = new EffectComposer(renderer)
    composer.addPass(new RenderPass(monde, camera))
    const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.25, 0.5, 0.9)
    composer.addPass(bloom); composer.addPass(new OutputPass())
    const taille = () => { renderer.setSize(innerWidth, innerHeight, false); composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix() }
    taille(); window.addEventListener('resize', taille)
    const souris = { x: 0, y: 0 }
    const bouger = (e) => { souris.x = e.clientX / innerWidth - 0.5; souris.y = e.clientY / innerHeight - 0.5 }
    window.addEventListener('pointermove', bouger, { passive: true })

    const vMain = new THREE.Vector3(), vPose = new THREE.Vector3(), vFace = new THREE.Vector3()
    const Y = new THREE.Vector3(0, 1, 0), eul = new THREE.Euler()
    const depart = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), bPos: new THREE.Vector3(), bQuat: new THREE.Quaternion() }
    const qSachet = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0.7))   // à plat, face visible
    const qBande = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, -0.5))
    const pivot = new THREE.Vector3(), posCam = new THREE.Vector3(), cibleCam = new THREE.Vector3(), tmp = new THREE.Vector3(), aux = new THREE.Vector3()
    let raf = 0, finSignalee = false
    const boucle = () => {
      raf = requestAnimationFrame(boucle)
      if (t0 === null || !couvercle) {
        camera.position.set(0, 3.4, 11); camera.lookAt(0, 1, 0); composer.render(); return
      }
      // Tests : window.__ouvertureTemps fige l'animation à un instant donné.
      const t = window.__ouvertureTemps ?? (performance.now() - t0) / 1000
      const { L, H, P } = dims
      const phase = (a, b) => lisse((t - a) / (b - a))

      // 1. Chute : la boîte tombe en tournant puis se stabilise (ressort amorti).
      const c = Math.min(1, t / 0.75)
      const atterri = t > 0.75 ? t - 0.75 : 0
      const rebond = atterri ? Math.abs(Math.sin(atterri * 14)) * Math.exp(-atterri * 7) * 0.35 : 0
      coffret.position.y = mix(6.5, 0, c * c) + rebond
      coffret.rotation.set(mix(0.5, 0, c) + (atterri ? Math.sin(atterri * 16) * Math.exp(-atterri * 6) * 0.06 : 0),
        mix(-1.1, -0.42, lisse(t / 1.2)), mix(0.35, 0, c) + (atterri ? Math.sin(atterri * 13 + 1) * Math.exp(-atterri * 6) * 0.05 : 0))

      // 2. Le couvercle se décolle : la base suit un instant, puis retombe.
      const decolle = phase(T.decolle, T.souleve)
      const souleve = phase(T.souleve, T.souleve + 0.9)
      const glisse = phase(T.souleve + 0.75, T.pose - 0.4), descend = phase(T.pose - 0.45, T.pose + 0.35)
      const colle = t > T.decolle && t < T.decolle + 0.55 ? Math.sin(((t - T.decolle) / 0.55) * Math.PI) * 0.12 : 0
      const retombe = t > T.decolle + 0.55 ? Math.abs(Math.sin((t - T.decolle - 0.55) * 18)) * Math.exp(-(t - T.decolle - 0.55) * 10) * 0.04 : 0
      base.position.y = (H - 0.1) / 2 + colle + retombe
      // Couvercle : décollage lent, montée, puis posé debout à gauche de la boîte.
      const leve = decolle * 0.4 + souleve * 2.9                               // hauteur du bas du couvercle
      const libre = lisse((leve - H) / 0.5) * (1 - descend)                    // penche seulement une fois sorti
      couvercle.position.set(mix(0, -L - 1.3, glisse), H / 2 + leve * (1 - descend), mix(0, -0.6, glisse))
      couvercle.rotation.set(-libre * 0.22, libre * 0.35 + glisse * 0.55 * (1 - libre * 0.4), -libre * 0.1)
      // La lumière s'échappe par l'interstice puis inonde l'intérieur.
      coffret.updateMatrixWorld()
      lueur.position.copy(aux.set(0, H * 0.6, 0).applyMatrix4(coffret.matrixWorld))
      lueur.intensity = decolle * 4 + souleve * 3 * (1 - phase(T.pose + 0.3, T.dechire))

      // 3. On sort le booster de devant et on le tient face à soi.
      const bh = booster.userData.H, bw = booster.userData.W
      const monte = phase(T.booster, T.booster + 0.6), avance = phase(T.booster + 0.5, T.booster + 1.2)
      // Position « en main » : devant la boîte, face caméra (repère face → coffret).
      const main = vMain.set(0, H + 1.55, 1.9).applyAxisAngle(Y, 0.42)
      const respire = Math.sin(t * 1.3) * 0.02
      const tire = phase(T.extrait, T.lache)                                    // on tire le paquet : le sachet descend un peu
      if (t < T.lache) {
        booster.position.set(mix(-L * 0.22, main.x, avance), mix(0.05 + bh / 2, main.y, monte) + respire * avance - tire * 0.35, mix(P / 2 - 0.22, main.z, avance))
        booster.quaternion.setFromEuler(eul.set(-0.05 * avance, 0.42 * avance, 0))
        depart.pos.copy(booster.position); depart.quat.copy(booster.quaternion)
      } else {
        // Le sachet vide est lâché : il tombe et se pose à plat sur la table.
        const chute = Math.min(1, (t - T.lache) / 0.55)
        const pose = vPose.set(L / 2 + 1.5, 0.07, -0.55)
        booster.position.set(mix(depart.pos.x, pose.x, lisse(chute)), mix(depart.pos.y, pose.y, chute * chute), mix(depart.pos.z, pose.z, lisse(chute)))
        const rebond = t - T.lache - 0.55
        if (rebond > 0) booster.position.y += Math.abs(Math.sin(rebond * 16)) * Math.exp(-rebond * 9) * 0.08
        booster.quaternion.slerpQuaternions(depart.quat, qSachet, lisse(chute))
      }
      // Petites secousses pendant qu'on déchire.
      const front = phase(T.dechire - 0.5, T.dechire + 0.1)
      if (front > 0 && front < 1) booster.position.x += Math.sin(t * 47) * 0.005
      booster.updateMatrixWorld()
      if (Math.abs(front - (booster.userData.dernier ?? -1)) > 0.004) { enroulerBande(booster, front); booster.userData.dernier = front }

      // La bande arrachée tombe elle aussi sur la table.
      if (t > T.dechire + 0.15) {
        if (cran.parent !== coffret) { coffret.attach(cran); depart.bPos.copy(cran.position); depart.bQuat.copy(cran.quaternion) }
        const c2 = Math.min(1, (t - T.dechire - 0.15) / 0.6)
        // Origine de la bande telle que la bande elle-même se pose au bon endroit.
        const yBande = (DECHIRURE + 1) / 2 * bh - bh / 2
        const cible = vPose.set(L / 2 + 3.1, 0.06, -0.2).sub(tmp.set(0, yBande, 0).applyQuaternion(qBande))
        cran.position.set(mix(depart.bPos.x, cible.x, lisse(c2)), mix(depart.bPos.y, cible.y, c2 * c2), mix(depart.bPos.z, cible.z, lisse(c2)))
        cran.quaternion.slerpQuaternions(depart.bQuat, qBande, lisse(c2))
      }
      bloom.strength = 0.25

      // 4. Le paquet de cartes sort du sachet, vient devant la caméra, puis
      //    chaque carte quitte le paquet pour rejoindre sa place.
      const sort = phase(T.extrait, T.lache), present = phase(T.lache - 0.1, T.revele)
      const kPaquet = (bw * 0.8) / 2.5
      const mainFace = vFace.set(0, H + 1.55 + respire - 0.35 * sort, 1.9)
      cartes.forEach((g, i) => {
        g.visible = t > T.extrait - 0.2
        // Dans le paquet : la carte 0 devant.
        const px = 0, py = mainFace.y + mix(-0.12, bh * 0.62, sort) + present * 0.25, pz = mainFace.z + 0.03 - i * 0.012 + present * 0.6
        const r = phase(T.revele + i * ECART_REVELE, T.revele + i * ECART_REVELE + 0.55)
        const k = i - 2
        const sx = k * 1.62, sy = H + 1.8 - k * k * 0.07, sz = 2.3 - Math.abs(k) * 0.06
        g.position.set(mix(px, sx, r), mix(py, sy, r) + Math.sin(r * Math.PI) * 0.35, mix(pz, sz, r) + Math.sin(r * Math.PI) * 0.4)
        g.rotation.set(Math.sin(r * Math.PI) * -0.12, Math.sin(r * Math.PI) * 0.25 * Math.sign(k || 1) + souris.x * 0.15 * r, -k * 0.05 * r)
        g.scale.setScalar(mix(kPaquet, 0.6, Math.max(present * 0.35, r)))
      })

      // Caméra : plan large, plongée dans la boîte, gros plan sur les mains, recul final.
      const plonge = phase(T.souleve + 0.4, T.pose + 0.2)
      const recul = phase(T.lache, T.revele + 0.4)
      posCam.set(0.4, 3.9, 13.5)
        .lerp(tmp.set(0.3, H + 5.2, 7.4), plonge)
        .lerp(tmp.set(0, H + 2.6, 15.5), recul)
      posCam.x += Math.sin(t * 0.7) * 0.05 + souris.x * 0.5; posCam.y += Math.sin(t * 1.1) * 0.03 - souris.y * 0.3
      cibleCam.set(0, H * 0.45, 0).lerp(tmp.set(0, H * 0.35, 0.2), plonge).lerp(tmp.set(0, H + 1.5, 1), recul)
      // Gros plan stable (il ne suit pas les secousses) sur le haut du booster.
      const gros = phase(T.booster + 0.7, T.booster + 1.4) * (1 - recul)
      if (gros > 0) {
        coffret.updateMatrixWorld()
        tmp.copy(main).setY(H + 1.55 + bh * 0.22); coffret.localToWorld(tmp)
        cibleCam.lerp(tmp, gros)
        posCam.lerp(tmp.add(pivot.set(0.25, 0.3, 4.3)), gros)
      }
      camera.position.copy(posCam); camera.lookAt(cibleCam)
      composer.render()

      if (!finSignalee && t > T.fin) { finSignalee = true; setFini(true) }
    }
    boucle()

    return () => {
      annule = true; cancelAnimationFrame(raf)
      window.removeEventListener('resize', taille); window.removeEventListener('pointermove', bouger)
      monde.traverse((ob) => {
        ob.geometry?.dispose()
        const m = ob.material
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map?.dispose(); x.dispose() })
      })
      composer.dispose(); pmrem.dispose(); renderer.dispose()
    }
  }, [])

  return createPortal(
    <div className={`ouverture-etb fixed inset-0 z-[90] ${sortie ? 'en-sortie' : ''}`} role="dialog" aria-modal="true" aria-label={`Ouverture : ${produit.nom}`}>
      <div className="absolute inset-0 bg-nuit" onClick={fermer} />
      <canvas ref={toile} className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden />
      {/* Vignettage, comme un objectif photo */}
      <div aria-hidden className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(0,0,0,.55) 100%)' }} />
      <button onClick={fermer} className="btn btn-sm absolute top-5 right-5 z-10">{fini ? 'Fermer' : 'Passer'}</button>
      {fini && (
        <div className="absolute bottom-10 inset-x-0 z-10 text-center px-4 pop" style={{ textShadow: '0 2px 18px rgba(0,0,0,.85)' }}>
          <p className="text-up font-bold">Ajouté à ta collection</p>
          <p className="font-display font-extrabold text-4xl sm:text-5xl mt-1">{nomCourt}</p>
          <div className="flex justify-center gap-3 mt-5">
            <button onClick={() => { fermer(); onCollection?.() }} className="btn btn-primary">Voir ma collection</button>
            <button onClick={fermer} className="btn">Continuer</button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  )
}
