import { useRef, useState } from 'react'
import { API } from './api.js'

// ── Photos d'une annonce ─────────────────────────────────────────────────────
// Le vendeur ajoute jusqu'à 8 photos de son article (clic ou glisser-déposer).
// Chaque photo est redressée, réduite à 1600 px et réencodée en JPEG dans le
// navigateur avant l'envoi : plus légère, et sans ses métadonnées (position GPS
// comprise). La première photo sert de couverture sur la marketplace.

export const MAX_PHOTOS = 8
const COTE_MAX = 1600

// Les photos envoyées sont servies par l'API ; les autres images sont des URL complètes.
export const urlPhoto = (p) => (p && p.startsWith('/uploads/') ? `${API}${p}` : p)

async function preparer(fichier) {
  let source
  try { source = await createImageBitmap(fichier, { imageOrientation: 'from-image' }) } catch {
    throw new Error(`« ${fichier.name} » n'est pas une image lisible (JPEG, PNG ou WebP).`)
  }
  const k = Math.min(1, COTE_MAX / Math.max(source.width, source.height))
  const c = document.createElement('canvas')
  c.width = Math.round(source.width * k); c.height = Math.round(source.height * k)
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height)
  source.close?.()
  return new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('Impossible de préparer la photo.'))), 'image/jpeg', 0.86))
}

async function envoyer(blob, token) {
  const res = await fetch(`${API}/api/annonces/photos`, {
    method: 'POST', credentials: 'include', body: blob,
    headers: { 'Content-Type': 'image/jpeg', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Le serveur ne répond pas. Vérifie qu\'il est démarré.')
  return data.url
}

export default function PhotosAnnonce({ token, photos, onChange }) {
  const champ = useRef(null)
  const [enCours, setEnCours] = useState(0)
  const [erreur, setErreur] = useState(null)
  const [survol, setSurvol] = useState(false)
  const place = MAX_PHOTOS - photos.length - enCours

  async function ajouter(fichiers) {
    setErreur(null)
    const liste = [...fichiers].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))
    if (!liste.length) return
    const pris = liste.slice(0, Math.max(0, place))
    if (liste.length > pris.length) setErreur(`${MAX_PHOTOS} photos au maximum par annonce.`)
    setEnCours((n) => n + pris.length)
    // Envoyées en parallèle, ajoutées dans l'ordre de sélection.
    const resultats = await Promise.allSettled(pris.map(async (f) => envoyer(await preparer(f), token)))
    setEnCours((n) => n - pris.length)
    const urls = resultats.filter((r) => r.status === 'fulfilled').map((r) => r.value)
    const rate = resultats.find((r) => r.status === 'rejected')
    if (rate) setErreur(rate.reason.message)
    if (urls.length) onChange((avant) => [...avant, ...urls].slice(0, MAX_PHOTOS))
  }

  const retirer = (i) => onChange((avant) => avant.filter((_, k) => k !== i))
  const enCouverture = (i) => onChange((avant) => [avant[i], ...avant.filter((_, k) => k !== i)])

  return (
    <div>
      <div className="flex items-baseline justify-between mb-1.5">
        <p className="text-sm font-semibold">Photos de ton article</p>
        <p className="text-xs text-ink-soft tabular">{photos.length} / {MAX_PHOTOS}</p>
      </div>
      <p className="text-xs text-ink-soft mb-3">Montre l'article réel : recto, verso, coins, défauts. La première photo sert de couverture.</p>

      <div className={`grid grid-cols-3 sm:grid-cols-4 gap-2.5 rounded-2xl transition-colors ${survol ? 'outline-2 outline-dashed outline-ink outline-offset-4' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setSurvol(true) }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => { e.preventDefault(); setSurvol(false); ajouter(e.dataTransfer.files) }}>
        {photos.map((p, i) => (
          <figure key={p} className="photo-annonce relative aspect-square rounded-xl overflow-hidden bg-screen border border-line group">
            <img src={urlPhoto(p)} alt={`Photo ${i + 1}`} className="w-full h-full object-cover" />
            {i === 0 && <span className="absolute left-1.5 top-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full bg-ink text-surface">Couverture</span>}
            <button type="button" onClick={() => retirer(i)} aria-label={`Retirer la photo ${i + 1}`}
              className="absolute right-1.5 top-1.5 w-7 h-7 rounded-full bg-black/65 text-white text-sm grid place-items-center cursor-pointer hover:bg-black/85">✕</button>
            {i > 0 && (
              <button type="button" onClick={() => enCouverture(i)}
                className="absolute inset-x-1.5 bottom-1.5 text-[11px] font-semibold py-1 rounded-full bg-black/65 text-white cursor-pointer opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity">
                Mettre en couverture
              </button>
            )}
          </figure>
        ))}
        {Array.from({ length: enCours }).map((_, i) => (
          <div key={`envoi-${i}`} className="skeleton aspect-square rounded-xl grid place-items-center text-xs text-ink-soft">Envoi…</div>
        ))}
        {place > 0 && (
          <button type="button" onClick={() => champ.current?.click()}
            className="aspect-square rounded-xl border-2 border-dashed border-line hover:border-ink text-ink-soft hover:text-ink flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors">
            <span className="text-2xl leading-none" aria-hidden>+</span>
            <span className="text-xs font-semibold">Ajouter</span>
          </button>
        )}
      </div>
      <input ref={champ} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => { ajouter(e.target.files); e.target.value = '' }} />
      <p className="text-xs text-ink-soft mt-2">Glisse tes photos ici ou clique sur Ajouter. JPEG, PNG ou WebP.</p>
      {erreur && <p className="text-xs text-down font-semibold mt-1.5" role="alert">{erreur}</p>}
    </div>
  )
}
