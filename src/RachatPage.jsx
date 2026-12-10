import { useEffect, useRef, useState } from 'react'
import { api, euro, Empty, useToast } from './ui.jsx'
import { API } from './api.js'
import PhotosAnnonce, { urlPhoto, MAX_PHOTOS } from './PhotosAnnonce.jsx'
import { naviguer } from './route.js'

// ── Rachat de collection ─────────────────────────────────────────────────────
// Un membre propose sa collection à PokeStars : il décrit ce qu'il a, envoie des
// photos et, s'il veut, son prix. Le fil qui suit se joue entre lui et l'équipe
// (les comptes admin) : messages, photos et offres de prix, acceptées, refusées
// ou contrées par l'autre partie. Le fil se rafraîchit seul.

const RAFRAICHISSEMENT = 4000
const heure = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const STATUT = {
  ouverte: { label: 'En discussion', cls: 'bg-poke-yellow/20 text-ink' },
  acceptee: { label: 'Prix convenu', cls: 'bg-up/15 text-up' },
  refusee: { label: 'Déclinée', cls: 'bg-surface-2 text-ink-soft' },
  annulee: { label: 'Retirée', cls: 'bg-surface-2 text-ink-soft' },
}
const OFFRE = {
  en_attente: { label: 'En attente de réponse', cls: 'bg-poke-yellow/20 text-ink' },
  acceptee: { label: 'Acceptée', cls: 'bg-up/15 text-up' },
  refusee: { label: 'Refusée', cls: 'bg-down/15 text-down' },
  remplacee: { label: 'Remplacée par une nouvelle offre', cls: 'bg-surface-2 text-ink-soft' },
}

// Envoi d'une photo (même circuit que les photos d'annonce : redressée, réduite, sans EXIF).
async function envoyerPhoto(fichier, token) {
  const source = await createImageBitmap(fichier, { imageOrientation: 'from-image' })
  const k = Math.min(1, 1600 / Math.max(source.width, source.height))
  const c = document.createElement('canvas'); c.width = Math.round(source.width * k); c.height = Math.round(source.height * k)
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height); source.close?.()
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86))
  const res = await fetch(`${API}/api/annonces/photos`, {
    method: 'POST', credentials: 'include', body: blob,
    headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${token}` },
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d.error || 'Photo refusée.')
  return d.url
}

// ── Nouvelle demande ─────────────────────────────────────────────────────────
function NouvelleDemande({ token, onCree, onAnnuler }) {
  const [titre, setTitre] = useState('')
  const [description, setDescription] = useState('')
  const [prix, setPrix] = useState('')
  const [photos, setPhotos] = useState([])
  const [busy, setBusy] = useState(false)
  const [erreur, setErreur] = useState(null)
  async function envoyer(e) {
    e.preventDefault(); setBusy(true); setErreur(null)
    try {
      const r = await api('/api/rachats', { token, method: 'POST', body: {
        titre, description, photos, prix: prix ? Number(String(prix).replace(',', '.')) : null } })
      onCree(r)
    } catch (err) { setErreur(err.message) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={envoyer} className="panel p-6 flex flex-col gap-4 page-in">
      <h2 className="text-2xl">Proposer ma collection</h2>
      <div>
        <label className="block text-sm font-semibold mb-1.5" htmlFor="r-titre">Titre</label>
        <input id="r-titre" className="field" value={titre} onChange={(e) => setTitre(e.target.value)} required maxLength={150}
          placeholder="Collection Écarlate et Violet, environ 400 cartes" />
      </div>
      <div>
        <label className="block text-sm font-semibold mb-1.5" htmlFor="r-desc">Ce que contient ta collection</label>
        <textarea id="r-desc" className="field resize-none" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} required
          placeholder="Séries, nombre de cartes, état général, cartes phares, produits scellés, langue…" />
      </div>
      <PhotosAnnonce token={token} photos={photos} onChange={setPhotos} />
      <div>
        <label className="block text-sm font-semibold mb-1.5" htmlFor="r-prix">Prix souhaité <span className="font-normal text-ink-soft">(facultatif)</span></label>
        <div className="relative max-w-xs">
          <input id="r-prix" className="field pr-10 tabular" inputMode="decimal" value={prix} onChange={(e) => setPrix(e.target.value)} placeholder="Laisse vide pour recevoir une offre" />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-ink-soft">€</span>
        </div>
      </div>
      {erreur && <p className="text-down text-sm font-semibold" role="alert">{erreur}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !photos.length} className="btn btn-primary">{busy ? 'Envoi…' : 'Envoyer ma demande'}</button>
        <button type="button" onClick={onAnnuler} className="btn">Annuler</button>
      </div>
      {!photos.length && <p className="text-xs text-ink-soft">Ajoute au moins une photo de ta collection.</p>}
    </form>
  )
}

// ── Une offre dans le fil ────────────────────────────────────────────────────
function BulleOffre({ m, cote, ouverte, busy, onRepondre, onContre }) {
  const mienne = m.cote === cote
  const st = OFFRE[m.offre_statut] || OFFRE.en_attente
  const peutRepondre = ouverte && !mienne && m.offre_statut === 'en_attente'
  return (
    <div className={`w-[min(100%,20rem)] rounded-2xl border p-4 ${mienne ? 'self-end border-poke-yellow/60 bg-poke-yellow/10' : 'self-start border-line bg-surface'}`}>
      <p className="text-xs text-ink-soft">{mienne ? 'Ton offre' : m.cote === 'equipe' ? 'Offre de PokeStars' : 'Prix demandé par le membre'}</p>
      <p className="font-display font-extrabold text-3xl tabular leading-tight mt-0.5">{euro(m.montant)}</p>
      <span className={`inline-block text-xs font-bold px-2 py-0.5 rounded-full mt-2 ${st.cls}`}>{st.label}</span>
      {peutRepondre && (
        <div className="grid grid-cols-3 gap-1.5 mt-3">
          <button onClick={() => onRepondre(m, true)} disabled={busy} className="btn btn-primary btn-sm">Accepter</button>
          <button onClick={() => onRepondre(m, false)} disabled={busy} className="btn btn-sm">Refuser</button>
          <button onClick={onContre} disabled={busy} className="btn btn-sm">Contrer</button>
        </div>
      )}
    </div>
  )
}

// ── Le fil d'une demande ─────────────────────────────────────────────────────
function Fil({ id, token, onRetour, onMaj }) {
  const toast = useToast()
  const [d, setD] = useState(null)
  const [texte, setTexte] = useState('')
  const [montant, setMontant] = useState('')
  const [composeurPrix, setComposeurPrix] = useState(false)
  const [busy, setBusy] = useState(false)
  const [envois, setEnvois] = useState(0)
  const fil = useRef(null), champPhotos = useRef(null), nb = useRef(0)

  const charger = () => api(`/api/rachats/${id}`, { token }).then(setD).catch((e) => toast(e.message, 'error'))
  useEffect(() => {
    charger()
    const t = setInterval(() => { if (document.visibilityState === 'visible') charger() }, RAFRAICHISSEMENT)
    return () => clearInterval(t)
  }, [id])
  // Défile vers le bas quand un message arrive.
  useEffect(() => {
    if (d && d.messages.length !== nb.current) { nb.current = d.messages.length; fil.current?.scrollTo({ top: fil.current.scrollHeight, behavior: 'smooth' }) }
  }, [d])

  const action = async (f, ok) => {
    setBusy(true)
    try { await f(); if (ok) toast(ok); await charger(); onMaj?.() } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const envoyerTexte = (e) => {
    e?.preventDefault()
    if (!texte.trim()) return
    const t = texte; setTexte('')
    action(() => api(`/api/rachats/${id}/messages`, { token, method: 'POST', body: { texte: t } }))
  }
  const envoyerPhotos = async (fichiers) => {
    const liste = [...fichiers].filter((f) => f.type.startsWith('image/')).slice(0, MAX_PHOTOS)
    if (!liste.length) return
    setEnvois(liste.length)
    try {
      const urls = await Promise.all(liste.map((f) => envoyerPhoto(f, token)))
      await action(() => api(`/api/rachats/${id}/messages`, { token, method: 'POST', body: { photos: urls } }))
    } catch (e) { toast(e.message, 'error') } finally { setEnvois(0) }
  }
  const proposer = (e) => {
    e.preventDefault()
    const n = Number(String(montant).replace(',', '.'))
    if (!(n > 0)) return
    action(() => api(`/api/rachats/${id}/offres`, { token, method: 'POST', body: { montant: n } }), 'Offre envoyée')
      .then(() => { setMontant(''); setComposeurPrix(false) })
  }
  const repondre = (m, accepter) => action(
    () => api(`/api/rachats/${id}/offres/${m.id}/repondre`, { token, method: 'POST', body: { accepter } }),
    accepter ? 'Offre acceptée' : 'Offre refusée')
  const clore = () => {
    const equipe = d.cote === 'equipe'
    if (!window.confirm(equipe ? 'Décliner cette demande ? La discussion sera close.' : 'Retirer ta demande ? La discussion sera close.')) return
    action(() => api(`/api/rachats/${id}/clore`, { token, method: 'POST' }), equipe ? 'Demande déclinée' : 'Demande retirée')
  }

  if (!d) return <div className="panel p-6 grid gap-3"><div className="skeleton h-16" /><div className="skeleton h-24 w-2/3" /></div>
  const ouverte = d.statut === 'ouverte'
  const st = STATUT[d.statut]
  const interlocuteur = d.cote === 'equipe' ? d.membre?.pseudo : 'l\'équipe PokeStars'

  return (
    <section className="panel flex flex-col h-[min(78vh,760px)] overflow-hidden page-in">
      <header className="flex items-start gap-3 p-4 border-b border-line">
        <button onClick={onRetour} className="btn btn-ghost btn-sm -ml-2" aria-label="Retour à la liste">←</button>
        <div className="flex-1 min-w-0">
          <p className="font-bold truncate">{d.titre}</p>
          <p className="text-sm text-ink-soft">
            <span className={`text-xs font-bold px-2 py-0.5 rounded-full mr-1.5 ${st.cls}`}>{st.label}</span>
            {d.prix_convenu && <strong className="text-ink tabular">{euro(d.prix_convenu)}</strong>}
            {d.cote === 'equipe' && d.membre && <> Membre : <strong className="text-ink">{d.membre.pseudo}</strong>{d.membre.email ? `, ${d.membre.email}` : ''}</>}
          </p>
        </div>
        {ouverte && <button onClick={clore} disabled={busy} className="btn btn-sm">{d.cote === 'equipe' ? 'Décliner' : 'Retirer'}</button>}
      </header>

      <div ref={fil} className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-3" aria-live="polite">
        {d.messages.map((m) => {
          const mien = m.cote === d.cote
          if (m.type === 'systeme') return <p key={m.id} className="message-entree self-center text-center text-xs font-semibold text-ink-soft bg-surface-2 rounded-2xl px-3 py-1.5 max-w-[90%]">{m.contenu}</p>
          if (m.type === 'offre') return <div key={m.id} className="message-entree flex flex-col"><BulleOffre m={m} cote={d.cote} ouverte={ouverte} busy={busy} onRepondre={repondre} onContre={() => setComposeurPrix(true)} /></div>
          return (
            <div key={m.id} className={`message-entree max-w-[80%] ${mien ? 'self-end' : 'self-start'}`}>
              {!mien && <p className="text-[11px] text-ink-soft mb-1">{m.cote === 'equipe' ? 'PokeStars' : m.auteur_pseudo}</p>}
              {m.photos?.length > 0 && (
                <div className={`grid gap-1.5 ${m.photos.length > 1 ? 'grid-cols-2' : ''}`}>
                  {m.photos.map((p) => (
                    <a key={p} href={urlPhoto(p)} target="_blank" rel="noreferrer" className="block rounded-xl overflow-hidden border border-line">
                      <img src={urlPhoto(p)} alt="Photo de la collection" loading="lazy" className="w-full max-h-64 object-cover" />
                    </a>
                  ))}
                </div>
              )}
              {m.contenu && (
                <p className={`whitespace-pre-line break-words px-4 py-2.5 rounded-2xl ${m.photos?.length ? 'mt-1.5' : ''} ${
                  mien ? 'bg-poke-yellow text-on-accent rounded-br-md' : 'bg-surface-2 rounded-bl-md'}`}>{m.contenu}</p>
              )}
              <p className={`text-[11px] text-ink-soft mt-1 ${mien ? 'text-right' : ''}`}>{heure(m.created_at)}</p>
            </div>
          )
        })}
        {envois > 0 && <div className="self-end skeleton w-40 h-28 rounded-xl grid place-items-center text-xs text-ink-soft">Envoi de {envois} photo{envois > 1 ? 's' : ''}…</div>}
      </div>

      {!ouverte ? (
        <p className="border-t border-line p-4 text-sm text-ink-soft text-center">
          {d.statut === 'acceptee'
            ? <>Prix convenu : <strong className="text-ink tabular">{euro(d.prix_convenu)}</strong>. La suite se passe ici : envoi de la collection au centre de vérification, contrôle filmé, puis paiement.</>
            : 'Cette demande est close.'}
        </p>
      ) : composeurPrix ? (
        <form onSubmit={proposer} className="border-t border-line p-3 flex items-center gap-2">
          <label className="sr-only" htmlFor={`prix-${id}`}>Prix proposé</label>
          <div className="relative flex-1">
            <input id={`prix-${id}`} autoFocus className="field pr-10 tabular font-display font-bold text-lg" inputMode="decimal"
              value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="Ton prix" />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-ink-soft">€</span>
          </div>
          <button disabled={busy || !(Number(String(montant).replace(',', '.')) > 0)} className="btn btn-primary">Proposer</button>
          <button type="button" onClick={() => setComposeurPrix(false)} className="btn">Annuler</button>
        </form>
      ) : (
        <form onSubmit={envoyerTexte} className="border-t border-line p-3 flex items-end gap-2">
          <button type="button" onClick={() => setComposeurPrix(true)} className="btn btn-sm shrink-0 self-center">Proposer un prix</button>
          <button type="button" onClick={() => champPhotos.current?.click()} disabled={envois > 0} className="btn btn-sm shrink-0 self-center" aria-label="Envoyer des photos">Photos</button>
          <input ref={champPhotos} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden
            onChange={(e) => { envoyerPhotos(e.target.files); e.target.value = '' }} />
          <label htmlFor={`msg-r-${id}`} className="sr-only">Message</label>
          <textarea id={`msg-r-${id}`} rows={1} value={texte} onChange={(e) => setTexte(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) envoyerTexte(e) }}
            placeholder={`Écris à ${interlocuteur}…`} className="field flex-1 resize-none max-h-32 py-2.5" />
          <button disabled={!texte.trim() || busy} className="btn btn-primary shrink-0">Envoyer</button>
        </form>
      )}
    </section>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────
// Équipe : chaque message d'un vendeur part en alerte WhatsApp sur le téléphone
// (server/whatsapp.js). Ce bouton envoie un message d'essai.
function TestWhatsApp({ token }) {
  const [etat, setEtat] = useState(null)
  const tester = async () => {
    setEtat({ enCours: true })
    try {
      await api('/api/admin/whatsapp/test', { token, method: 'POST' })
      setEtat({ ok: 'Message d\'essai envoyé sur WhatsApp.' })
    } catch (e) {
      setEtat({ erreur: e.message })
    }
  }
  return (
    <div className="flex items-center gap-3 text-sm">
      <button type="button" onClick={tester} disabled={etat?.enCours} className="btn btn-ghost cursor-pointer disabled:opacity-60">
        {etat?.enCours ? 'Envoi…' : 'Tester l\'alerte WhatsApp'}
      </button>
      {etat?.ok && <span className="text-up font-semibold">{etat.ok}</span>}
      {etat?.erreur && <span className="text-down font-semibold max-w-md">{etat.erreur}</span>}
    </div>
  )
}

export default function RachatPage({ token, user, admin, param, onLogin }) {
  const [vue, setVue] = useState(admin ? 'equipe' : 'mes')
  const [liste, setListe] = useState(null)
  const [nouvelle, setNouvelle] = useState(false)
  const ouverte = param && /^\d+$/.test(param) ? Number(param) : null
  const ouvrir = (id) => { naviguer(id ? `/rachat/${id}` : '/rachat') }

  const charger = () => {
    if (!token) return
    api(vue === 'equipe' ? '/api/admin/rachats' : '/api/rachats/mes', { token }).then(setListe).catch(() => setListe([]))
  }
  useEffect(() => { setListe(null); charger() }, [token, vue])

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto py-10">
        <Empty title="Fais racheter ta collection" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>
          Connecte-toi pour proposer ta collection à PokeStars et discuter du prix avec l'équipe.
        </Empty>
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto py-8 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-4xl sm:text-5xl">Rachat de collection</h1>
          <p className="text-ink-soft mt-2 max-w-2xl">
            Envoie des photos de ta collection, discute avec l'équipe PokeStars et négocie le prix. Une fois le prix convenu,
            la collection part au centre de vérification, où elle est contrôlée sous caméra avant le paiement.
          </p>
        </div>
        {!nouvelle && !ouverte && vue === 'mes' && <button onClick={() => setNouvelle(true)} className="btn btn-primary shrink-0">Proposer ma collection</button>}
      </div>

      {admin && !ouverte && (
        <div className="flex flex-wrap items-center gap-3 mb-5">
          <div className="inline-flex bg-surface border border-line rounded-full p-1" role="tablist">
            {[['equipe', 'Demandes reçues'], ['mes', 'Mes demandes']].map(([k, l]) => (
              <button key={k} role="tab" aria-selected={vue === k} onClick={() => { setVue(k); setNouvelle(false) }}
                className={`px-4 py-2 rounded-full text-sm font-semibold cursor-pointer transition-colors ${vue === k ? 'bg-ink text-surface' : 'text-ink-soft hover:text-ink'}`}>{l}</button>
            ))}
          </div>
          <TestWhatsApp token={token} />
        </div>
      )}

      {ouverte ? (
        <Fil id={ouverte} token={token} onRetour={() => ouvrir(null)} onMaj={charger} />
      ) : nouvelle ? (
        <NouvelleDemande token={token} onAnnuler={() => setNouvelle(false)} onCree={(r) => { setNouvelle(false); ouvrir(r.id) }} />
      ) : liste === null ? (
        <div className="grid gap-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-20" />)}</div>
      ) : liste.length === 0 ? (
        vue === 'equipe'
          ? <Empty title="Aucune demande de rachat">Les collections proposées par les membres arrivent ici.</Empty>
          : <Empty title="Tu n'as encore rien proposé" action={<button onClick={() => setNouvelle(true)} className="btn btn-primary">Proposer ma collection</button>}>
              Décris ta collection, ajoute des photos et indique ton prix, ou laisse l'équipe te faire une offre.
            </Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {liste.map((r, i) => {
            const st = STATUT[r.statut]
            const nonLus = vue === 'equipe' ? r.non_lus_equipe : r.non_lus_membre
            const dernier = r.dernier
            return (
              <li key={r.id} className="rise" style={{ '--i': Math.min(i, 20) }}>
                <button onClick={() => ouvrir(r.id)} className="w-full text-left panel p-4 flex items-center gap-4 cursor-pointer hover:border-ink transition-colors">
                  {r.couverture
                    ? <img src={urlPhoto(r.couverture)} alt="" className="w-16 h-16 rounded-xl object-cover shrink-0" />
                    : <span className="w-16 h-16 rounded-xl bg-screen shrink-0" />}
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold truncate">{r.titre}</span>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                    </span>
                    <span className="block text-sm text-ink-soft truncate">
                      {vue === 'equipe' && <>{r.pseudo}, </>}
                      {dernier?.type === 'offre' ? `Offre : ${euro(dernier.montant)}` : dernier?.contenu || 'Photos'}
                    </span>
                  </span>
                  {r.prix_convenu && <span className="font-display font-extrabold tabular">{euro(r.prix_convenu)}</span>}
                  {nonLus > 0 && <span className="shrink-0 min-w-6 h-6 px-1.5 rounded-full bg-poke-yellow text-on-accent text-xs font-bold grid place-items-center tabular" aria-label={`${nonLus} nouveaux messages`}>{nonLus}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
