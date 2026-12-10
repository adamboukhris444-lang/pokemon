import { useCallback, useEffect, useRef, useState } from 'react'
import { API } from './api.js'
import { Modal, useToast } from './ui.jsx'

// Vidéo obligatoire d'un colis : l'emballage (vendeur) ou l'ouverture (acheteur).
// Sur téléphone, « Filmer maintenant » ouvre directement la caméra ; « Choisir
// une vidéo » prend une vidéo déjà tournée. La vidéo est privée : seuls le
// vendeur, l'acheteur et l'équipe PokeStars peuvent la regarder.

export const TEXTES_VIDEO = {
  emballage: {
    titre: 'Vidéo de l\'emballage',
    consigne: 'Obligatoire avant l\'envoi : filme en une seule prise l\'article recto verso, sa mise en protection, puis le colis que tu fermes jusqu\'à l\'étiquette.',
    envoyee: 'Vidéo de l\'emballage envoyée',
    attente: 'Le vendeur n\'a pas encore filmé l\'emballage.',
  },
  ouverture: {
    titre: 'Vidéo de l\'ouverture',
    consigne: 'Obligatoire : avant d\'ouvrir, lance la vidéo et filme en une seule prise le colis fermé, son ouverture, puis l\'article recto verso.',
    envoyee: 'Vidéo de l\'ouverture envoyée',
    attente: 'L\'acheteur n\'a pas encore filmé l\'ouverture.',
  },
}

const TAILLE_MAX = 500 * 1024 * 1024
const dateHeure = (d) => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// Envoi avec progression (fetch ne donne pas l'avancement d'un envoi).
function envoyer(url, fichier, token, onProgres) {
  return new Promise((ok, ko) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.setRequestHeader('Content-Type', fichier.type || 'video/mp4')
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgres(e.loaded / e.total)
    xhr.onload = () => {
      let data = {}
      try { data = JSON.parse(xhr.responseText) } catch { /* réponse vide */ }
      if (xhr.status >= 200 && xhr.status < 300) ok(data)
      else ko(new Error(data.error || `Envoi refusé (${xhr.status}).`))
    }
    xhr.onerror = () => ko(new Error('Connexion perdue pendant l\'envoi. Réessaie avec une meilleure connexion.'))
    xhr.send(fichier)
  })
}

export function LecteurVideo({ venteId, role, open, onClose }) {
  const [src, setSrc] = useState(null)
  const [erreur, setErreur] = useState(null)
  useEffect(() => {
    if (!open) return
    let url = null, annule = false
    setSrc(null); setErreur(null)
    fetch(`${API}/api/ventes/${venteId}/video/${role}`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
      .then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Vidéo illisible.'); return r.blob() })
      .then((b) => { if (!annule) { url = URL.createObjectURL(b); setSrc(url) } })
      .catch((e) => !annule && setErreur(e.message))
    return () => { annule = true; if (url) URL.revokeObjectURL(url) }
  }, [open, venteId, role])
  return (
    <Modal open={open} onClose={onClose} title={TEXTES_VIDEO[role].titre} width="max-w-2xl">
      {erreur ? <p className="text-down font-semibold">{erreur}</p>
        : src ? <video src={src} controls autoPlay playsInline className="w-full max-h-[70vh] rounded-2xl bg-black" />
        : <div className="skeleton h-64 rounded-2xl" />}
    </Modal>
  )
}

export default function VideoColis({ v, role, peutEnvoyer, onEnvoye }) {
  const toast = useToast()
  const textes = TEXTES_VIDEO[role]
  const [at, setAt] = useState(v[`video_${role}_at`] || null)
  const [progres, setProgres] = useState(null)
  const [voir, setVoir] = useState(false)
  const camera = useRef(null)
  const galerie = useRef(null)
  const fermer = useCallback(() => setVoir(false), [])

  useEffect(() => { setAt(v[`video_${role}_at`] || null) }, [v, role])

  async function choisir(e) {
    const fichier = e.target.files?.[0]
    e.target.value = ''
    if (!fichier) return
    if (!fichier.type.startsWith('video/') && !/\.(mp4|mov|webm)$/i.test(fichier.name)) return toast('Choisis une vidéo (MP4, MOV ou WebM).', 'error')
    if (fichier.size > TAILLE_MAX) return toast('Vidéo trop lourde (500 Mo au plus). Filme plus court ou en qualité 1080p.', 'error')
    setProgres(0)
    try {
      const r = await envoyer(`${API}/api/ventes/${v.id}/video/${role}`, fichier, localStorage.getItem('token'), setProgres)
      setAt(r.at)
      toast(`${textes.envoyee} ✓`)
      onEnvoye?.(r.at)
    } catch (err) { toast(err.message, 'error') }
    finally { setProgres(null) }
  }

  if (at) {
    return (
      <div className="mt-3 rounded-xl bg-[#e1f5ea] text-[#0f6b41] px-3 py-2.5 text-sm flex flex-wrap items-center gap-2">
        <span aria-hidden>🎥</span>
        <p className="flex-1 min-w-40"><strong>{textes.envoyee}</strong> le {dateHeure(at)}.</p>
        <button type="button" onClick={() => setVoir(true)} className="btn btn-sm">Voir la vidéo</button>
        {peutEnvoyer && role === 'emballage' && (
          <button type="button" onClick={() => galerie.current?.click()} disabled={progres !== null} className="btn btn-sm bg-transparent border-[#0f6b41]/40 text-[#0f6b41] hover:bg-[#0f6b41]/10">Remplacer</button>
        )}
        <input ref={galerie} type="file" accept="video/*" className="hidden" onChange={choisir} />
        {progres !== null && <Barre progres={progres} />}
        <LecteurVideo venteId={v.id} role={role} open={voir} onClose={fermer} />
      </div>
    )
  }

  if (!peutEnvoyer) return <p className="mt-2 text-xs text-ink-soft">🎥 {textes.attente}</p>

  return (
    <div className="mt-3 rounded-xl border-2 border-dashed border-poke-yellow px-3 py-3 text-sm">
      <p className="font-semibold flex items-center gap-2"><span aria-hidden>🎥</span> {textes.titre} <span className="text-[11px] font-bold uppercase tracking-wide bg-poke-yellow text-on-accent rounded-full px-2 py-0.5">obligatoire</span></p>
      <p className="text-ink-soft mt-1">{textes.consigne}</p>
      {progres !== null ? <Barre progres={progres} /> : (
        <div className="flex gap-2 flex-wrap mt-2.5">
          <button type="button" onClick={() => camera.current?.click()} className="btn btn-primary btn-sm">Filmer maintenant</button>
          <button type="button" onClick={() => galerie.current?.click()} className="btn btn-sm">Choisir une vidéo</button>
        </div>
      )}
      <input ref={camera} type="file" accept="video/*" capture="environment" className="hidden" onChange={choisir} />
      <input ref={galerie} type="file" accept="video/*" className="hidden" onChange={choisir} />
    </div>
  )
}

function Barre({ progres }) {
  const p = Math.round(progres * 100)
  return (
    <div className="w-full mt-2.5" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label="Envoi de la vidéo">
      <div className="h-2 rounded-full bg-line overflow-hidden"><div className="h-full bg-poke-yellow transition-[width]" style={{ width: `${p}%` }} /></div>
      <p className="text-xs mt-1 tabular">Envoi de la vidéo… {p} %</p>
    </div>
  )
}

// Pour l'équipe PokeStars : les deux vidéos d'une vente, côte à côte.
export function VideosVente({ v }) {
  const [voir, setVoir] = useState(null)
  const fermer = useCallback(() => setVoir(null), [])
  const bouton = (role) => v[`video_${role}_at`]
    ? <button type="button" onClick={() => setVoir(role)} className="btn btn-sm">🎥 {TEXTES_VIDEO[role].titre}</button>
    : <span className="text-xs text-ink-soft">{role === 'emballage' ? 'Pas de vidéo d\'emballage' : 'Pas de vidéo d\'ouverture'}</span>
  return (
    <div className="flex flex-wrap items-center gap-2 mt-2">
      {bouton('emballage')}
      {bouton('ouverture')}
      {voir && <LecteurVideo venteId={v.id} role={voir} open onClose={fermer} />}
    </div>
  )
}
