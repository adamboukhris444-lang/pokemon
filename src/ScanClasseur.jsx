import { useRef, useState } from 'react'
import { Modal, api } from './ui.jsx'

// Scan de cartes, deux modes :
//   - carte par carte (par défaut) : une photo = une carte. Chaque photo est
//     analysée dès qu'elle est prise (/api/scan-classeur, mode « carte ») pendant
//     qu'on photographie la suivante ; les cartes s'ajoutent à la liste au fil de l'eau ;
//   - page de classeur : photo(s) d'une page entière, toutes les cartes lues d'un coup.
// Dans les deux cas, l'utilisateur vérifie la liste, choisit l'état et la langue,
// et ajoute les cartes cochées à sa collection.
const ETATS = ['Near Mint', 'Excellent', 'Bon état', 'Joué', 'Abîmé']
const LANGUE_LUE = { fr: 'Français', en: 'Anglais', jp: 'Japonais', ja: 'Japonais', de: 'Allemand', it: 'Italien', es: 'Espagnol' }
// Analyses carte par carte menées en même temps, au plus.
const EN_PARALLELE = 2

// Photo réduite côté navigateur (JPEG) : envoi plus rapide et assez nette pour
// lire les numéros. Une carte seule n'a pas besoin d'autant de pixels qu'une page.
function reduire(fichier, cote = 2000) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(fichier)
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, cote / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      ok({ apercu: c.toDataURL('image/jpeg', 0.6), data: c.toDataURL('image/jpeg', 0.88).split(',')[1], media_type: 'image/jpeg' })
    }
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Photo illisible.')) }
    img.src = url
  })
}

function IconePhoto() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
    </svg>
  )
}

// Résultat du serveur → ligne de la liste. Version proposée par la comparaison
// du dessin, même peu sûre : présélectionnée, mais pas cochée.
const versLigne = (c) => ({ ...c, statut: 'ok', choisie: c.carte || c.alternatives.find((a) => a.id === c.parDessin?.id) || null, coche: !!c.carte })

function Ligne({ r, maj, retirer }) {
  if (r.statut === 'analyse' || r.statut === 'attente' || r.statut === 'vide' || r.statut === 'erreur') {
    return (
      <li className="flex items-center gap-3 rounded-xl border border-line p-2">
        <img src={r.apercu} alt="" className="w-12 h-16 rounded object-cover shrink-0" />
        <p className={`flex-1 text-sm ${r.statut === 'vide' || r.statut === 'erreur' ? 'text-down' : 'text-ink-soft'}`}>
          {r.statut === 'analyse' ? 'Lecture de la carte…' : r.statut === 'attente' ? 'En attente…' : r.message}
        </p>
        {retirer && r.statut !== 'analyse' && (
          <button onClick={() => retirer(r.cle)} aria-label="Retirer cette carte" className="w-7 h-7 rounded-full text-ink-soft hover:bg-surface-2 cursor-pointer shrink-0">✕</button>
        )}
      </li>
    )
  }
  return (
    <li className={`flex items-center gap-3 rounded-xl border p-2 ${r.coche && r.choisie ? 'border-ink' : 'border-line opacity-80'}`}>
      <input type="checkbox" checked={r.coche && !!r.choisie} disabled={!r.choisie} onChange={(e) => maj(r.cle, { coche: e.target.checked })}
        aria-label={`Ajouter ${r.choisie?.nom || r.lue.nom}`} className="w-5 h-5 shrink-0" />
      {r.choisie?.image
        ? <img src={r.choisie.image} alt="" className="w-12 rounded shrink-0" loading="lazy" />
        : <div className="w-12 h-16 rounded bg-surface-2 shrink-0" />}
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold truncate">{r.choisie?.nom || r.lue.nom}</p>
        <p className="text-ink-soft truncate">
          {r.choisie ? `${r.choisie.extension}, n° ${r.choisie.numeroComplet}` : (r.lue.numero ? `Lu : n° ${r.lue.numero}${r.lue.total ? `/${r.lue.total}` : ''}` : 'Numéro illisible')}
        </p>
        {(!r.carte || r.parDessin) && r.alternatives.length > 1 && (
          <select className="field mt-1 py-1 text-sm" value={r.choisie?.id || ''}
            onChange={(e) => { const c = r.alternatives.find((a) => a.id === e.target.value) || null; maj(r.cle, { choisie: c, coche: !!c }) }}>
            <option value="">Quelle extension ?</option>
            {r.alternatives.map((a) => <option key={a.id} value={a.id}>{a.extension}, n° {a.numeroComplet}</option>)}
          </select>
        )}
        {!r.carte && r.alternatives.length === 0 && <p className="text-down text-xs">Carte non retrouvée dans le catalogue.</p>}
      </div>
      {r.parDessin && r.carte && (
        <span title={r.parDessin.raison} className="text-xs font-bold px-1.5 py-0.5 rounded bg-[#e3f5ea] text-[#17643a] shrink-0">reconnue au dessin</span>
      )}
      {(r.parDessin ? r.parDessin.certitude !== 'haute' : r.lue.certitude !== 'haute') && <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-[#fdf3e3] text-[#8a5a12] shrink-0">à vérifier</span>}
      {retirer && (
        <button onClick={() => retirer(r.cle)} aria-label="Retirer cette carte" className="w-7 h-7 rounded-full text-ink-soft hover:bg-surface-2 cursor-pointer shrink-0">✕</button>
      )}
    </li>
  )
}

export default function ScanClasseur({ token, onAjoute }) {
  const [ouvert, setOuvert] = useState(false)
  const [mode, setMode] = useState('carte') // carte | page
  const [photos, setPhotos] = useState([])
  const [etape, setEtape] = useState('choix') // choix | analyse | resultat | ajout | fini
  const [resultats, setResultats] = useState([])
  const [etat, setEtat] = useState('Near Mint')
  const [langue, setLangue] = useState('Français')
  const [erreur, setErreur] = useState(null)
  const [bilan, setBilan] = useState(null)
  // Carte par carte : file d'attente des photos à analyser.
  const file = useRef([])
  const actives = useRef(0)
  const prochaineCle = useRef(0)

  const vider = () => { file.current = []; setPhotos([]); setResultats([]); setErreur(null); setBilan(null) }
  const fermer = () => { setOuvert(false); vider(); setEtape('choix') }
  const changerMode = (m) => { vider(); setEtape('choix'); setMode(m) }

  const maj = (cle, champs) => setResultats((l) => l.map((r) => (r.cle === cle ? { ...r, ...champs } : r)))
  const retirer = (cle) => { file.current = file.current.filter((p) => p.cle !== cle); setResultats((l) => l.filter((r) => r.cle !== cle)) }

  // ── Carte par carte ──
  function suivante() {
    while (actives.current < EN_PARALLELE && file.current.length) {
      const p = file.current.shift()
      actives.current++
      maj(p.cle, { statut: 'analyse' })
      api('/api/scan-classeur', { token, method: 'POST', body: { mode: 'carte', images: [{ data: p.data, media_type: p.media_type }] } })
        .then((r) => {
          const c = r.cartes?.[0]
          setResultats((l) => l.map((x) => (x.cle !== p.cle ? x
            : c ? { ...versLigne(c), cle: p.cle, apercu: p.apercu }
              : { ...x, statut: 'vide', message: 'Aucune carte lisible sur cette photo : reprends-la de plus près, sans reflet.' })))
        })
        .catch((err) => maj(p.cle, { statut: 'erreur', message: err.message || 'Analyse impossible.' }))
        .finally(() => { actives.current--; suivante() })
    }
  }

  async function photographier(e) {
    setErreur(null)
    const fichiers = [...e.target.files].slice(0, 20)
    e.target.value = ''
    try {
      const nouvelles = await Promise.all(fichiers.map((f) => reduire(f, 1600)))
      const lignes = nouvelles.map((p) => ({ ...p, cle: prochaineCle.current++, statut: 'attente' }))
      setResultats((l) => [...lignes.map(({ cle, apercu, statut }) => ({ cle, apercu, statut })), ...l])
      file.current.push(...lignes)
      suivante()
    } catch (err) { setErreur(err.message) }
  }

  // ── Page de classeur ──
  async function choisir(e) {
    setErreur(null)
    try {
      const nouvelles = await Promise.all([...e.target.files].slice(0, 6).map((f) => reduire(f)))
      setPhotos((p) => [...p, ...nouvelles].slice(0, 6))
    } catch (err) { setErreur(err.message) }
    e.target.value = ''
  }

  async function analyser() {
    setEtape('analyse'); setErreur(null)
    try {
      const r = await api('/api/scan-classeur', { token, method: 'POST', body: { images: photos.map(({ data, media_type }) => ({ data, media_type })) } })
      setResultats(r.cartes.map((c, i) => ({ ...versLigne(c), cle: i })))
      setEtape('resultat')
    } catch (err) { setErreur(err.message); setEtape('choix') }
  }

  const reconnues = resultats.filter((r) => r.statut === 'ok')
  const enCours = resultats.filter((r) => r.statut === 'analyse' || r.statut === 'attente').length
  const cochees = reconnues.filter((r) => r.coche && r.choisie)

  async function ajouter() {
    setEtape('ajout'); setErreur(null)
    let ok = 0
    const echecs = []
    for (const r of cochees) {
      const c = r.choisie
      try {
        await api('/api/items/from-catalogue', {
          token, method: 'POST',
          body: {
            nom: c.nom, type: 'carte', image: c.image?.replace('/low.png', '/high.png'), set_extension: c.extension,
            numero_carte: c.numeroComplet, carte_id: c.id, etat,
            langue: langue === 'lue' ? (LANGUE_LUE[String(r.lue.langue).toLowerCase()] || 'Français') : langue,
          },
        })
        ok++
      } catch { echecs.push(c.nom) }
    }
    // Cotes calculées pour l'état choisi, puis la collection est relue.
    await api('/api/items/cotes-auto', { token, method: 'POST' }).catch(() => {})
    setBilan({ ok, echecs }); setEtape('fini')
    onAjoute?.()
  }

  // État, langue et bouton d'ajout, communs aux deux modes.
  const validation = (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">État moyen des cartes
          <select className="field block mt-1" value={etat} onChange={(e) => setEtat(e.target.value)}>
            {ETATS.map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label className="text-sm">Langue
          <select className="field block mt-1" value={langue} onChange={(e) => setLangue(e.target.value)}>
            <option>Français</option><option>Anglais</option><option>Japonais</option>
            <option value="lue">Celle lue sur chaque carte</option>
          </select>
        </label>
        <button onClick={ajouter} disabled={!cochees.length || etape === 'ajout' || enCours > 0} className="btn btn-primary ml-auto">
          {etape === 'ajout' ? 'Ajout en cours…' : enCours > 0 ? `Lecture de ${enCours} carte${enCours > 1 ? 's' : ''}…` : `Ajouter ${cochees.length} carte${cochees.length > 1 ? 's' : ''} à ma collection`}
        </button>
      </div>
      <p className="text-xs text-ink-soft">Achat à 0 € (cartes packées) ; tu pourras changer l'état ou la langue d'une carte ensuite dans ta collection.</p>
    </>
  )

  const occupe = etape === 'analyse' || etape === 'ajout'

  return (
    <>
      <button onClick={() => setOuvert(true)} className="btn cursor-pointer inline-flex items-center gap-2" title="Prends tes cartes en photo, une par une : elles sont reconnues et ajoutées à ta collection">
        <IconePhoto /> Scanner des cartes
      </button>

      <Modal open={ouvert} onClose={occupe ? () => {} : fermer} title="Scanner des cartes" width="max-w-3xl">
        {erreur && <p className="text-down font-semibold mb-3">{erreur}</p>}

        {etape !== 'fini' && (
          <div role="tablist" aria-label="Mode de scan" className="inline-flex rounded-full border border-line p-1 mb-4">
            {[['carte', 'Carte par carte'], ['page', 'Page de classeur']].map(([m, label]) => (
              <button key={m} role="tab" aria-selected={mode === m} disabled={occupe || enCours > 0} onClick={() => changerMode(m)}
                className={`px-4 py-1.5 rounded-full text-sm font-semibold cursor-pointer ${mode === m ? 'bg-ink text-surface' : 'text-ink-soft'}`}>
                {label}
              </button>
            ))}
          </div>
        )}

        {mode === 'carte' && etape !== 'fini' && (
          <div className="grid gap-4">
            <p className="text-ink-soft text-sm">
              Photographie tes cartes une par une, bien cadrées, à plat et sans reflet. Chaque carte est reconnue pendant que tu prends
              la suivante ; vérifie la liste, puis ajoute-les à ta collection.
            </p>
            <div className="flex flex-wrap gap-2">
              <label className="btn btn-primary cursor-pointer inline-flex items-center gap-2">
                <IconePhoto /> {resultats.length ? 'Carte suivante' : 'Photographier une carte'}
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={photographier} disabled={etape === 'ajout'} />
              </label>
              <label className="btn cursor-pointer">
                Choisir des photos
                <input type="file" accept="image/*" multiple className="sr-only" onChange={photographier} disabled={etape === 'ajout'} />
              </label>
            </div>
            {resultats.length > 0 && (
              <>
                <p className="text-sm text-ink-soft">
                  {resultats.length} photo{resultats.length > 1 ? 's' : ''}, {reconnues.filter((r) => r.carte).length} carte{reconnues.filter((r) => r.carte).length > 1 ? 's' : ''} reconnue{reconnues.filter((r) => r.carte).length > 1 ? 's' : ''} avec certitude
                  {enCours > 0 ? `, ${enCours} en cours de lecture` : ''}.
                </p>
                <ul className="grid gap-2 max-h-[45vh] overflow-y-auto pr-1">
                  {resultats.map((r) => <Ligne key={r.cle} r={r} maj={maj} retirer={etape === 'ajout' ? null : retirer} />)}
                </ul>
                {validation}
              </>
            )}
          </div>
        )}

        {mode === 'page' && (etape === 'choix' || etape === 'analyse') && (
          <div className="grid gap-4">
            <p className="text-ink-soft text-sm">
              Prends en photo une page de ton classeur (jusqu'à 6 photos à la fois), bien à plat et sans reflet : les cartes sont lues
              une par une, puis tu vérifies la liste avant de l'ajouter à ta collection.
            </p>
            <div className="flex flex-wrap gap-2">
              <label className="btn btn-primary cursor-pointer inline-flex items-center gap-2">
                <IconePhoto /> Prendre une photo
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={choisir} disabled={etape === 'analyse'} />
              </label>
              <label className="btn cursor-pointer">
                Choisir des photos
                <input type="file" accept="image/*" multiple className="sr-only" onChange={choisir} disabled={etape === 'analyse'} />
              </label>
            </div>
            {photos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {photos.map((p, i) => (
                  <div key={i} className="relative">
                    <img src={p.apercu} alt={`Photo ${i + 1}`} className="h-28 rounded-lg border border-line object-cover" />
                    {etape === 'choix' && (
                      <button onClick={() => setPhotos((l) => l.filter((_, k) => k !== i))} aria-label="Retirer cette photo"
                        className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-nuit text-white text-xs cursor-pointer">✕</button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div>
              <button onClick={analyser} disabled={!photos.length || etape === 'analyse'} className="btn btn-primary">
                {etape === 'analyse' ? 'Lecture des cartes… (jusqu\'à une minute)' : `Analyser ${photos.length > 1 ? `les ${photos.length} photos` : 'la photo'}`}
              </button>
            </div>
          </div>
        )}

        {mode === 'page' && (etape === 'resultat' || etape === 'ajout') && (
          <div className="grid gap-4">
            <p className="text-sm text-ink-soft">
              {resultats.length} carte{resultats.length > 1 ? 's' : ''} lue{resultats.length > 1 ? 's' : ''}, {resultats.filter((r) => r.carte).length} reconnue{resultats.filter((r) => r.carte).length > 1 ? 's' : ''} avec certitude.
              Vérifie, décoche celles qui ne vont pas, puis choisis l'état et la langue.
            </p>
            <ul className="grid gap-2 max-h-[50vh] overflow-y-auto pr-1">
              {resultats.map((r) => <Ligne key={r.cle} r={r} maj={maj} />)}
            </ul>
            {validation}
          </div>
        )}

        {etape === 'fini' && bilan && (
          <div className="grid gap-3">
            <p className="font-display font-bold text-xl">{bilan.ok} carte{bilan.ok > 1 ? 's' : ''} ajoutée{bilan.ok > 1 ? 's' : ''} à ta collection.</p>
            {bilan.echecs.length > 0 && <p className="text-down text-sm">Non ajoutées : {bilan.echecs.join(', ')}.</p>}
            <div className="flex gap-2">
              <button onClick={() => { vider(); setEtape('choix') }} className="btn btn-primary">{mode === 'carte' ? 'Scanner d\'autres cartes' : 'Scanner une autre page'}</button>
              <button onClick={fermer} className="btn">Fermer</button>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
