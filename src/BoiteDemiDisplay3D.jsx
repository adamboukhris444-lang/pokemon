import { useEffect, useState } from 'react'
import { viaProxy } from './Scene3D.jsx'

// Demi-display en volume (CSS 3D), pour les boîtes dont on n'a qu'une photo de
// face, ou aucune photo.
//
//   - `face` : photo de face. Elle est relue dans un canevas (via le proxy
//     d'images, qui autorise la lecture CORS) pour en couper les marges claires,
//     puis plaquée sur la face avant. Les côtés et le dessus reprennent les bords
//     de cette photo, étirés et assombris : la boîte garde ses vraies couleurs.
//   - sans `face` : boîte stylisée aux couleurs de la série, logo de l'extension
//     en façade. Ce n'est pas une photo du produit, le libellé le dit.
//
// Les recadrages sont gardés en mémoire pour toute la session.

const recadrages = new Map()

function recadrer(url) {
  if (recadrages.has(url)) return recadrages.get(url)
  const p = new Promise((ok, ko) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        // Analyse sur une version réduite (rapide), découpe sur l'originale.
        const e = Math.min(1, 300 / Math.max(img.width, img.height))
        const w = Math.round(img.width * e), h = Math.round(img.height * e)
        const c = document.createElement('canvas'); c.width = w; c.height = h
        const ctx = c.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(img, 0, 0, w, h)
        const d = ctx.getImageData(0, 0, w, h).data
        // Fond : pixel transparent, ou clair et peu saturé (blanc, gris clair).
        const fond = (i) => d[i + 3] < 24 || (Math.min(d[i], d[i + 1], d[i + 2]) > 228 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 18)
        // Une ligne ou colonne appartient à la boîte si plus de 12 % de ses pixels ne sont pas du fond.
        const ligne = (y) => { let n = 0; for (let x = 0; x < w; x++) if (!fond((y * w + x) * 4)) n++; return n > w * 0.12 }
        const colonne = (x) => { let n = 0; for (let y = 0; y < h; y++) if (!fond((y * w + x) * 4)) n++; return n > h * 0.12 }
        let t = 0, b = h - 1, l = 0, r = w - 1
        while (t < b && !ligne(t)) t++
        while (b > t && !ligne(b)) b--
        while (l < r && !colonne(l)) l++
        while (r > l && !colonne(r)) r--
        const sx = l / e, sy = t / e, sw = (r - l + 1) / e, sh = (b - t + 1) / e
        const out = document.createElement('canvas')
        const k = Math.min(1, 900 / Math.max(sw, sh))
        out.width = Math.round(sw * k); out.height = Math.round(sh * k)
        out.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, out.width, out.height)
        // Photo détourée (fond transparent) : PNG, sinon le JPEG noircit la transparence.
        let transparente = false
        for (let i = 3; i < d.length && !transparente; i += 4) transparente = d[i] < 250
        ok({ src: transparente ? out.toDataURL('image/png') : out.toDataURL('image/jpeg', 0.9), ratio: sw / sh })
      } catch (err) { ko(err) }
    }
    img.onerror = ko
    img.src = viaProxy(url)
  })
  recadrages.set(url, p)
  p.catch(() => recadrages.delete(url))
  return p
}

// Photo de produit débarrassée de ses marges claires, pour qu'elle remplisse
// son cadre (displays du catalogue). Renvoie null tant que le recadrage n'est
// pas prêt ou s'il échoue : l'appelant garde alors la photo d'origine.
export function usePhotoRecadree(url) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let vivant = true
    setSrc(null)
    if (url) recadrer(url).then((r) => vivant && setSrc(r.src)).catch(() => {})
    return () => { vivant = false }
  }, [url])
  return src
}

// Couleurs de boîte par série, pour les demi-displays sans photo.
const SERIES = {
  sm:   ['#f6a531', '#7b2fbf'],  // Soleil et Lune
  swsh: ['#2f6fd6', '#c4202f'],  // Épée et Bouclier
  sv:   ['#e5463a', '#6b3fc1'],  // Écarlate et Violet
  me:   ['#1f9d6b', '#2b2f86'],  // Méga-Évolution
}
const serieDe = (setId) => SERIES[String(setId || '').match(/^[a-z]+/)?.[0]] || ['#6b5bd6', '#2a2160']

export default function BoiteDemiDisplay3D({ face, logo, setId, alt, onFaceError }) {
  const [rec, setRec] = useState(null)
  const [faceKO, setFaceKO] = useState(false)
  useEffect(() => {
    let vivant = true
    setRec(null); setFaceKO(false)
    if (face) recadrer(face).then((r) => vivant && setRec(r)).catch(() => { if (vivant) { setFaceKO(true); onFaceError?.() } })
    return () => { vivant = false }
  }, [face])

  const photo = face && !faceKO
  if (photo && !rec) return <div className="w-[9rem] h-[12rem] skeleton rounded-md" aria-label={alt} />

  // Dimensions (px) : hauteur fixe, largeur selon la photo, profondeur ~60 %.
  const H = 196
  const W = Math.round(H * Math.min(1.05, Math.max(0.62, photo ? rec.ratio : 0.8)))
  const D = Math.round(W * 0.6)
  const [c1, c2] = serieDe(setId)

  const face_ = (style, extra = '') => ({ position: 'absolute', left: '50%', top: '50%', backfaceVisibility: 'hidden', ...style, transform: `translate(-50%, -50%) ${style.transform || ''} ${extra}` })
  // Côtés et dessus : la bande de bord de la photo (6 %), étirée sur toute la face.
  const bord = (pos, taille) => photo ? { backgroundImage: `url(${rec.src})`, backgroundSize: taille, backgroundPosition: pos, backgroundRepeat: 'no-repeat' } : {}

  return (
    <div className="boite3d-scene" style={{ perspective: '1100px' }} role="img" aria-label={alt}>
      <div className="boite3d" style={{ width: W, height: H, position: 'relative', transformStyle: 'preserve-3d' }}>
        {/* Face avant */}
        <div style={face_({ width: W, height: H, transform: `translateZ(${D / 2}px)` })}
          className="overflow-hidden rounded-[3px]">
          {photo ? (
            <img src={rec.src} alt="" className="w-full h-full object-fill" draggable={false} />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-between py-3 px-2"
              style={{ background: `linear-gradient(160deg, ${c1} 0%, ${c2} 100%)` }}>
              <span className="text-[10px] font-extrabold tracking-[0.18em] uppercase text-white/85">Demi-display</span>
              {logo
                ? <img src={logo} alt="" className="max-w-[92%] max-h-[55%] object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,.45)]" draggable={false} />
                : <span className="text-white font-bold text-center text-sm">{alt}</span>}
              <span className="text-[10px] font-bold uppercase text-white bg-black/35 rounded-full px-2 py-0.5">18 boosters</span>
            </div>
          )}
          {/* Reflet */}
          <span className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(115deg, rgba(255,255,255,.28) 0%, rgba(255,255,255,0) 38%)' }} />
        </div>
        {/* Côté droit */}
        <div style={face_({ width: D, height: H, transform: `rotateY(90deg) translateZ(${W / 2}px)`, background: photo ? undefined : c2, ...bord('right center', `${(D / 0.06).toFixed(0)}px ${H}px`) })}>
          <span className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(0,0,0,.30), rgba(0,0,0,.45))' }} />
        </div>
        {/* Côté gauche (visible de biais au survol) */}
        <div style={face_({ width: D, height: H, transform: `rotateY(-90deg) translateZ(${W / 2}px)`, background: photo ? undefined : c1, ...bord('left center', `${(D / 0.06).toFixed(0)}px ${H}px`) })}>
          <span className="absolute inset-0" style={{ background: 'rgba(0,0,0,.38)' }} />
        </div>
        {/* Dessus */}
        <div style={face_({ width: W, height: D, transform: `rotateX(90deg) translateZ(${H / 2}px)`, background: photo ? undefined : c1, ...bord('center top', `${W}px ${(D / 0.06).toFixed(0)}px`) })}>
          <span className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(255,255,255,.16), rgba(0,0,0,.12))' }} />
        </div>
      </div>
      <span className="boite3d-ombre" aria-hidden style={{ width: W * 1.25 }} />
    </div>
  )
}
