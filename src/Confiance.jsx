import { useEffect, useState } from 'react'
import { api, euro, Empty, Modal, useToast } from './ui.jsx'
import { AnnonceCard, ArticleImage } from './market.jsx'
import VideoColis, { VideosVente } from './VideoColis.jsx'

// ── Confiance : séquestre, litiges, avis, alertes de recherche ───────────────
// Même logique que server/confiance.js, qui reste seul juge de ce qui est permis.

export const MOTIFS_LITIGE = {
  non_recu: 'Colis non reçu',
  endommage: 'Article abîmé pendant le transport',
  non_conforme: 'Article différent de l\'annonce',
  autre: 'Autre problème',
}
// Doivent suivre JOURS_LIBERATION, JOURS_AVIS et DEBUT_AVIS_AUTO côté serveur.
const JOURS_LIBERATION = 7
const JOURS_AVIS = 7
const DEBUT_AVIS_AUTO = new Date('2026-12-11T00:00:00')
// Date à laquelle la commande recevra 5 étoiles si l'acheteur ne note pas.
function echeanceAvis(v) {
  if (!v.paiement_at || v.litige || new Date(v.paiement_at) < DEBUT_AVIS_AUTO) return null
  return new Date(new Date(v.paiement_at).getTime() + JOURS_AVIS * 86400000)
}
const LIBELLE_AUTO = 'Avis automatique : commande terminée sans problème'

const dateCourte = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })

// ── Note d'un vendeur ────────────────────────────────────────────────────────

export function NoteVendeur({ note, nb, className = '' }) {
  if (!nb) return null
  return (
    <span className={`inline-flex items-center gap-1 tabular ${className}`} title={`${Number(note).toLocaleString('fr-FR')} sur 5, ${nb} avis`}>
      <span className="text-[#d99a00]" aria-hidden>★</span>
      <strong className="text-ink">{Number(note).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</strong>
      <span>({nb} avis)</span>
    </span>
  )
}

function Etoiles({ value, onChange, taille = 'text-2xl' }) {
  const [survol, setSurvol] = useState(0)
  const affiche = survol || value
  return (
    <div className="flex gap-0.5" role={onChange ? 'radiogroup' : undefined} aria-label="Note sur 5" onMouseLeave={() => setSurvol(0)}>
      {[1, 2, 3, 4, 5].map((n) => onChange ? (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} étoile${n > 1 ? 's' : ''}`}
          onMouseEnter={() => setSurvol(n)} onClick={() => onChange(n)}
          className={`${taille} leading-none cursor-pointer transition-transform hover:scale-110 ${n <= affiche ? 'text-[#d99a00]' : 'text-line'}`}>★</button>
      ) : (
        <span key={n} aria-hidden className={`${taille} leading-none ${n <= affiche ? 'text-[#d99a00]' : 'text-line'}`}>★</span>
      ))}
    </div>
  )
}

// ── Séquestre ────────────────────────────────────────────────────────────────

export function BadgePaiement({ v, role }) {
  if (!v.paiement || (v.statut === 'en_attente' && role === 'vendeur' && v.paiement !== 'a_payer')) return null
  const styles = {
    a_payer: ['bg-[#fde8e8] text-[#9b1c1c]', role === 'vendeur' ? 'Paiement en attente' : 'À payer'],
    non_paye: ['bg-surface-2 text-ink-soft', 'Non payée'],
    bloque: ['bg-[#fff4cc] text-[#7a5b00]', role === 'vendeur' ? 'Paiement en séquestre' : 'Paiement bloqué chez PokeStars'],
    libere: ['bg-[#e1f5ea] text-[#0f6b41]', role === 'vendeur' ? 'Paiement reçu' : 'Paiement versé au vendeur'],
    rembourse: ['bg-surface-2 text-ink-soft', role === 'vendeur' ? 'Acheteur remboursé' : 'Remboursé'],
  }
  const [cls, label] = styles[v.paiement] || []
  if (!label) return null
  return <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${cls}`}>{label}</span>
}

const contestable = (v) => v.statut === 'conclue' && v.paiement === 'bloque'
  && (v.etape === 'expedie' || (!v.etape && v.mode_livraison === 'main_propre'))

function EtatLitige({ l, role }) {
  const statut = {
    ouvert: ['bg-[#fde8e8] text-[#9b1c1c]', 'Signalement en cours d\'examen'],
    rembourse: ['bg-surface-2 text-ink', 'Tranché : acheteur remboursé'],
    rejete: ['bg-surface-2 text-ink', 'Tranché : paiement versé au vendeur'],
  }[l.statut]
  return (
    <div className="mt-3 rounded-xl border border-line px-3 py-3 text-sm">
      <div className="flex items-center gap-2 flex-wrap">
        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${statut[0]}`}>{statut[1]}</span>
        <span className="font-semibold">{MOTIFS_LITIGE[l.motif]}</span>
      </div>
      <p className="mt-1.5 text-ink-soft">{role === 'acheteur' ? 'Toi' : 'L\'acheteur'} : « {l.description} »</p>
      {l.reponse_vendeur && <p className="mt-1 text-ink-soft">{role === 'vendeur' ? 'Toi' : 'Le vendeur'} : « {l.reponse_vendeur} »</p>}
      {l.decision_note && <p className="mt-1.5"><strong>Décision de PokeStars :</strong> {l.decision_note}</p>}
      {l.statut === 'ouvert' && role === 'acheteur' && (
        <p className="mt-1.5 text-xs text-ink-soft">Le paiement reste bloqué. Un membre de l'équipe examine le dossier et te répond dans la messagerie.</p>
      )}
    </div>
  )
}

// Ce que l'acheteur peut faire une fois l'article parti : confirmer, signaler, noter.
export function SuiteAchat({ v, busy, onAction }) {
  const [signaler, setSignaler] = useState(false)
  const [motif, setMotif] = useState('')
  const [description, setDescription] = useState('')
  const [note, setNote] = useState(0)
  const [commentaire, setCommentaire] = useState('')
  const [videoOk, setVideoOk] = useState(Boolean(v.video_ouverture_at))
  // Colis expédié : la vidéo de l'ouverture est obligatoire pour confirmer ou signaler.
  const videoRequise = v.etape === 'expedie' && !videoOk

  const echeance = v.etape === 'expedie' && v.etape_at
    ? new Date(new Date(v.etape_at).getTime() + JOURS_LIBERATION * 86400000) : null

  return (
    <>
      {contestable(v) && !v.litige && (
        <div className="mt-3 rounded-xl bg-screen px-3 py-3 text-sm">
          <p className="font-semibold">Ton argent est bloqué chez PokeStars jusqu'à ta confirmation.</p>
          <p className="text-ink-soft mt-0.5">
            {v.etape === 'expedie' ? 'Filme l\'ouverture du colis et envoie la vidéo, vérifie l\'article, puis confirme.' : 'Vérifie l\'article avec le vendeur, puis confirme.'}
            {echeance && <> Sans action de ta part, le paiement sera versé au vendeur le {dateCourte(echeance)}.</>}
          </p>
          {v.etape === 'expedie' && <VideoColis v={v} role="ouverture" peutEnvoyer onEnvoye={() => setVideoOk(true)} />}
          <div className="flex gap-2 flex-wrap mt-2.5">
            <button onClick={() => onAction(`/api/ventes/${v.id}/recu`, 'Réception confirmée : le vendeur est payé')} disabled={busy || videoRequise} className="btn btn-primary btn-sm">Tout est conforme</button>
            <button onClick={() => setSignaler(true)} disabled={busy || videoRequise} className="btn btn-sm">Signaler un problème</button>
          </div>
          {videoRequise && <p className="text-xs text-ink-soft mt-1.5">Les boutons s'activent une fois la vidéo de l'ouverture envoyée.</p>}
        </div>
      )}

      {v.litige && <EtatLitige l={v.litige} role="acheteur" />}

      {v.paiement === 'libere' && !v.avis_note && (
        <form className="mt-3 rounded-xl border border-line px-3 py-3 text-sm"
          onSubmit={(e) => { e.preventDefault(); onAction(`/api/ventes/${v.id}/avis`, 'Merci pour ton avis', { note, commentaire }) }}>
          <p className="font-semibold mb-1.5">Note le vendeur</p>
          <Etoiles value={note} onChange={setNote} />
          {echeanceAvis(v) && note === 0 && (
            <p className="text-xs text-ink-soft mt-1.5">Sans note de ta part d'ici le {dateCourte(echeanceAvis(v))}, le vendeur recevra automatiquement 5 étoiles.</p>
          )}
          {note > 0 && (
            <div className="flex gap-2 mt-2">
              <label className="sr-only" htmlFor={`avis-${v.id}`}>Commentaire</label>
              <input id={`avis-${v.id}`} className="field flex-1" maxLength={600} value={commentaire} onChange={(e) => setCommentaire(e.target.value)}
                placeholder="Emballage, rapidité, état conforme… (facultatif)" />
              <button type="submit" disabled={busy} className="btn btn-primary btn-sm">Publier</button>
            </div>
          )}
        </form>
      )}
      {v.avis_note && (
        <div className="mt-3 flex items-center gap-2 text-sm text-ink-soft">
          Ta note : <Etoiles value={v.avis_note} taille="text-base" />{v.avis_commentaire && <span className="truncate">« {v.avis_commentaire} »</span>}
          {v.avis_automatique && <span className="text-xs">(automatique, tu n'avais pas noté)</span>}
        </div>
      )}

      <Modal open={signaler} onClose={() => setSignaler(false)} title="Signaler un problème">
        <form onSubmit={async (e) => {
          e.preventDefault()
          const reussi = await onAction(`/api/ventes/${v.id}/litige`, 'Signalement envoyé : le paiement reste bloqué', { motif, description })
          if (reussi) setSignaler(false)
        }}>
          <p className="text-ink-soft text-sm mb-4">Le paiement reste bloqué pendant que PokeStars examine le dossier. Ta vidéo de l'ouverture du colis est jointe au dossier comme preuve.</p>
          <fieldset className="flex flex-col gap-2 mb-4">
            <legend className="text-sm font-semibold mb-2">Que s'est-il passé ?</legend>
            {Object.entries(MOTIFS_LITIGE).map(([k, label]) => (
              <label key={k} className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border-2 cursor-pointer transition-colors ${motif === k ? 'border-ink bg-screen' : 'border-line hover:border-ink-soft'}`}>
                <input type="radio" name="motif" checked={motif === k} onChange={() => setMotif(k)} className="accent-ink" />
                <span className="text-sm font-semibold">{label}</span>
              </label>
            ))}
          </fieldset>
          <label htmlFor={`litige-${v.id}`} className="block text-sm font-semibold mb-1.5">Décris le problème</label>
          <textarea id={`litige-${v.id}`} className="field resize-none" rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)}
            placeholder="Ce que tu as constaté à l'ouverture, ce qui diffère de l'annonce…" />
          <p className="text-xs text-ink-soft mt-1">{description.trim().length < 20 ? `Encore ${20 - description.trim().length} caractères au moins.` : ' '}</p>
          <div className="flex gap-3 justify-end mt-4">
            <button type="button" onClick={() => setSignaler(false)} className="btn">Annuler</button>
            <button type="submit" disabled={busy || !motif || description.trim().length < 20} className="btn btn-primary">Envoyer le signalement</button>
          </div>
        </form>
      </Modal>
    </>
  )
}

// Côté vendeur : répondre à un signalement, voir la note reçue.
export function SuiteVente({ v, busy, onAction }) {
  const [reponse, setReponse] = useState('')
  return (
    <>
      {v.litige && <EtatLitige l={v.litige} role="vendeur" />}
      {v.litige?.statut === 'ouvert' && !v.litige.reponse_vendeur && (
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); onAction(`/api/ventes/${v.id}/litige/reponse`, 'Réponse transmise à PokeStars', { reponse }) }}>
          <label className="sr-only" htmlFor={`rep-${v.id}`}>Ta version</label>
          <input id={`rep-${v.id}`} className="field flex-1" maxLength={2000} value={reponse} onChange={(e) => setReponse(e.target.value)}
            placeholder="Ta version : état à l'envoi, vidéo de l'emballage…" />
          <button type="submit" disabled={busy || reponse.trim().length < 10} className="btn btn-primary btn-sm">Répondre</button>
        </form>
      )}
      {v.avis_note && (
        <div className="mt-3 flex items-center gap-2 text-sm text-ink-soft">
          Note de l'acheteur : <Etoiles value={v.avis_note} taille="text-base" />{v.avis_commentaire && <span className="truncate">« {v.avis_commentaire} »</span>}
          {v.avis_automatique && <span className="text-xs">(automatique)</span>}
        </div>
      )}
    </>
  )
}

// ── Alertes de recherche ─────────────────────────────────────────────────────

export function AlertesPanel({ token, onVu, initial = '' }) {
  const toast = useToast()
  const [liste, setListe] = useState(null)
  const [form, setForm] = useState({ terme: initial, set_extension: '', prix_max: '' })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function charger() {
    try {
      const l = await api('/api/recherches', { token })
      setListe(l)
      // Les nouveautés restent signalées sur cet affichage ; le badge, lui, se remet à zéro.
      if (l.some((r) => r.nouvelles > 0)) { await api('/api/recherches/vues', { token, method: 'POST' }); onVu?.() }
    } catch (e) { setListe([]); toast(e.message, 'error') }
  }
  useEffect(() => { charger() }, [token])

  async function creer(e) {
    e.preventDefault()
    setBusy(true)
    try {
      await api('/api/recherches', { token, method: 'POST', body: { ...form, prix_max: String(form.prix_max).replace(',', '.') } })
      toast('Alerte créée')
      setForm({ terme: '', set_extension: '', prix_max: '' })
      await charger()
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  async function supprimer(r) {
    try {
      await api(`/api/recherches/${r.id}`, { token, method: 'DELETE' })
      setListe((l) => l.filter((x) => x.id !== r.id))
      onVu?.()
    } catch (e) { toast(e.message, 'error') }
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={creer} className="panel p-5">
        <h2 className="text-lg font-bold">Je cherche…</h2>
        <p className="text-sm text-ink-soft mt-0.5 mb-4">Dès qu'un membre met en vente ce que tu cherches, l'annonce apparaît ici. Les vendeurs voient aussi combien de membres cherchent leur article.</p>
        <div className="grid sm:grid-cols-[1fr_1fr_160px_auto] gap-3 items-end">
          <div>
            <label className="block text-sm font-semibold mb-1.5" htmlFor="al-terme">Nom</label>
            <input id="al-terme" className="field" value={form.terme} onChange={set('terme')} placeholder="Dracaufeu ex, ETB 151…" required minLength={3} />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5" htmlFor="al-set">Extension <span className="font-normal text-ink-soft">(facultatif)</span></label>
            <input id="al-set" className="field" value={form.set_extension} onChange={set('set_extension')} placeholder="Évolutions Prismatiques" />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1.5" htmlFor="al-prix">Prix max <span className="font-normal text-ink-soft">(€)</span></label>
            <input id="al-prix" className="field tabular" inputMode="decimal" value={form.prix_max} onChange={set('prix_max')} placeholder="Sans limite" />
          </div>
          <button type="submit" disabled={busy || form.terme.trim().length < 3} className="btn btn-primary">Créer l'alerte</button>
        </div>
      </form>

      {liste === null ? (
        <div className="grid gap-3">{[0, 1].map((i) => <div key={i} className="skeleton h-40" />)}</div>
      ) : liste.length === 0 ? (
        <Empty title="Aucune alerte">Crée une alerte pour être prévenu dès qu'un article que tu cherches est mis en vente.</Empty>
      ) : liste.map((r) => (
        <section key={r.id} className="rise">
          <div className="flex items-center gap-3 flex-wrap mb-3">
            <h3 className="font-display font-bold text-lg">« {r.terme} »</h3>
            <span className="text-sm text-ink-soft">
              {[r.set_extension, r.prix_max && `jusqu'à ${euro(r.prix_max)}`].filter(Boolean).join(', ')}
              {(r.set_extension || r.prix_max) ? ' · ' : ''}{r.nb} annonce{r.nb > 1 ? 's' : ''}
            </span>
            {r.nouvelles > 0 && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-poke-red text-white">{r.nouvelles} nouvelle{r.nouvelles > 1 ? 's' : ''}</span>}
            <button onClick={() => supprimer(r)} className="btn btn-sm btn-ghost ml-auto">Supprimer</button>
          </div>
          {r.annonces.length ? (
            <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3 sm:gap-4">
              {r.annonces.map((a, i) => <AnnonceCard key={a.id} a={a} index={i} />)}
            </div>
          ) : (
            <p className="text-sm text-ink-soft panel px-4 py-3">Rien en vente pour l'instant. Tu verras ici les annonces dès leur publication.</p>
          )}
        </section>
      ))}
    </div>
  )
}

// Raccourci depuis la recherche de la marketplace.
// `criteres` (facultatif) : extension, prix maximum et langue repris des filtres.
export function BoutonAlerte({ token, terme, onLogin, criteres = {} }) {
  const toast = useToast()
  const [fait, setFait] = useState(null)
  if (terme.trim().length < 3) return null
  if (fait === terme) return <a href="/vendeur/alertes" className="btn btn-sm">Alerte créée : voir mes alertes</a>
  return (
    <button className="btn btn-sm" onClick={async () => {
      if (!token) return onLogin?.()
      try { await api('/api/recherches', { token, method: 'POST', body: { terme, ...criteres } }); setFait(terme); toast(`Alerte créée pour « ${terme} »`) }
      catch (e) { toast(e.message, 'error') }
    }}>🔔 M'alerter des nouvelles annonces « {terme.trim()} »</button>
  )
}

// Pour le vendeur qui publie : la demande existante sur ce produit.
export function DemandeProduit({ nom, set_extension, langue }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    if (!nom || nom.trim().length < 3) { setD(null); return }
    const t = setTimeout(() => {
      const q = new URLSearchParams({ nom, set_extension: set_extension || '', langue: langue || 'Français' })
      api(`/api/recherches/demande?${q}`).then(setD).catch(() => setD(null))
    }, 400)
    return () => clearTimeout(t)
  }, [nom, set_extension, langue])
  if (!d?.nb) return null
  return (
    <p className="rounded-2xl bg-[#e1f5ea] text-[#0f6b41] px-4 py-3 text-sm font-semibold">
      🔔 {d.nb} membre{d.nb > 1 ? 's cherchent' : ' cherche'} cet article{d.prix_max ? `, jusqu'à ${euro(d.prix_max)}` : ''} : il{d.nb > 1 ? 's seront prévenus' : ' sera prévenu'} dès la publication.
    </p>
  )
}

// ── Administration : litiges et DAC7 ─────────────────────────────────────────

export function LitigesAdmin({ token }) {
  const toast = useToast()
  const [liste, setListe] = useState(null)
  const [notes, setNotes] = useState({})
  const [busy, setBusy] = useState(false)
  const charger = () => api('/api/admin/litiges', { token }).then(setListe).catch((e) => { setListe([]); toast(e.message, 'error') })
  useEffect(() => { charger() }, [token])

  async function decider(l, decision) {
    setBusy(true)
    try {
      await api(`/api/admin/litiges/${l.id}/decider`, { token, method: 'POST', body: { decision, note: notes[l.id] || '' } })
      toast(decision === 'rembourser' ? 'Acheteur remboursé' : 'Paiement versé au vendeur')
      await charger()
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }

  if (liste === null) return <div className="grid gap-3">{[0, 1].map((i) => <div key={i} className="skeleton h-28" />)}</div>
  if (!liste.length) return <Empty title="Aucun litige">Les problèmes signalés par les acheteurs arrivent ici, paiement bloqué.</Empty>
  return (
    <ul className="flex flex-col gap-3">
      {liste.map((l) => (
        <li key={l.id} className="rise panel p-5">
          <div className="flex gap-4">
            <ArticleImage src={l.image_url} nom={l.nom} alt="" categorie={l.categorie} className="w-14 h-16 rounded-lg bg-screen shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="font-bold">{l.nom} <span className="font-normal text-ink-soft">· vente n° {l.vente_id}, {euro(l.prix)}</span></p>
              <p className="text-sm text-ink-soft">Vendeur <strong className="text-ink">{l.vendeur_pseudo}</strong>, acheteur <strong className="text-ink">{l.acheteur_pseudo}</strong>, signalé le {dateCourte(l.created_at)}</p>
              <EtatLitige l={l} role="admin" />
              {l.verification_note && <p className="text-xs text-ink-soft mt-2">Note du centre de vérification : {l.verification_note}</p>}
              <VideosVente v={{ ...l, id: l.vente_id }} />
              {l.suivi_acheteur && <p className="text-xs text-ink-soft tabular">Suivi vers l'acheteur : {l.suivi_acheteur}</p>}
            </div>
          </div>
          {l.statut === 'ouvert' && (
            <div className="mt-4 flex flex-col gap-2">
              <label className="sr-only" htmlFor={`dec-${l.id}`}>Motif de la décision</label>
              <textarea id={`dec-${l.id}`} className="field resize-none" rows={2} value={notes[l.id] || ''} onChange={(e) => setNotes({ ...notes, [l.id]: e.target.value })}
                placeholder="Motif de la décision, envoyé aux deux membres" />
              <div className="flex gap-2 flex-wrap">
                <button onClick={() => decider(l, 'rembourser')} disabled={busy || !notes[l.id]?.trim()} className="btn btn-primary btn-sm">Rembourser l'acheteur</button>
                <button onClick={() => decider(l, 'rejeter')} disabled={busy || !notes[l.id]?.trim()} className="btn btn-sm">Donner raison au vendeur</button>
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

export function Dac7Admin({ token }) {
  const toast = useToast()
  const [annee, setAnnee] = useState(new Date().getFullYear())
  const [d, setD] = useState(null)
  useEffect(() => { setD(null); api(`/api/admin/dac7?annee=${annee}`, { token }).then(setD).catch((e) => toast(e.message, 'error')) }, [token, annee])
  return (
    <div>
      <div className="flex items-center gap-3 flex-wrap mb-4">
        <p className="text-sm text-ink-soft flex-1 min-w-60">
          La directive DAC7 impose de déclarer chaque année à l'administration fiscale les vendeurs qui dépassent
          {d ? ` ${d.seuils.ventes} ventes ou ${euro(d.seuils.montant, 0)}` : ' les seuils'} de ventes encaissées.
        </p>
        <div className="flex gap-1">
          {[annee - 1, annee, annee + 1].filter((x) => x <= new Date().getFullYear()).map((x) => (
            <button key={x} onClick={() => setAnnee(x)} aria-pressed={x === annee}
              className={`px-3 py-1.5 rounded-full text-sm font-semibold cursor-pointer ${x === annee ? 'bg-ink text-surface' : 'bg-surface border border-line'}`}>{x}</button>
          ))}
        </div>
      </div>
      {!d ? <div className="skeleton h-40" /> : !d.vendeurs.length ? (
        <Empty title={`Aucune vente encaissée en ${d.annee}`}>Seules les ventes dont le paiement a été versé au vendeur comptent.</Empty>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-ink-soft border-b border-line">
              <th className="px-4 py-3 font-semibold">Vendeur</th><th className="px-4 py-3 font-semibold text-right">Ventes</th>
              <th className="px-4 py-3 font-semibold text-right">Montant</th><th className="px-4 py-3 font-semibold">Statut</th>
            </tr></thead>
            <tbody>
              {d.vendeurs.map((v) => (
                <tr key={v.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3"><strong>{v.pseudo || '—'}</strong><span className="block text-xs text-ink-soft">{v.email}</span></td>
                  <td className="px-4 py-3 text-right tabular">{v.nb_ventes}</td>
                  <td className="px-4 py-3 text-right tabular">{euro(v.montant)}</td>
                  <td className="px-4 py-3">
                    {v.a_declarer ? <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#fde8e8] text-[#9b1c1c]">À déclarer</span>
                      : v.proche ? <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#fff4cc] text-[#7a5b00]">Proche du seuil</span>
                      : <span className="text-xs text-ink-soft">Sous les seuils</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// Avis reçus par un vendeur, sur la page d'annonce : les 4 derniers, puis tous
// dans la fenêtre des avis.
export function AvisVendeur({ vendeurId, pseudo }) {
  const [avis, setAvis] = useState(null)
  const [tous, setTous] = useState(false)
  useEffect(() => { api(`/api/vendeurs/${vendeurId}/avis`).then(setAvis).catch(() => setAvis([])) }, [vendeurId])
  if (!avis?.length) return null
  const commentes = avis.filter((a) => a.commentaire).length
  return (
    <div>
      <h2 className="text-lg font-bold mb-2">Avis des acheteurs <span className="text-sm font-semibold text-ink-soft tabular">({avis.length}{commentes ? `, dont ${commentes} commenté${commentes > 1 ? 's' : ''}` : ''})</span></h2>
      <ul className="flex flex-col gap-2">
        {avis.slice(0, 4).map((a, i) => (
          <li key={i} className="panel px-4 py-3 text-sm">
            <div className="flex items-center gap-2">
              <Etoiles value={a.note} taille="text-sm" />
              <strong>{a.auteur || 'Membre'}</strong>
              <span className="text-ink-soft text-xs ml-auto">{dateCourte(a.created_at)}</span>
            </div>
            {a.commentaire ? <p className="text-ink-soft mt-1">« {a.commentaire} »</p>
              : a.automatique && <p className="text-ink-soft mt-1 italic">{LIBELLE_AUTO}</p>}
            <p className="text-xs text-ink-soft mt-0.5">{a.nom}</p>
          </li>
        ))}
      </ul>
      {avis.length > 4 && (
        <button type="button" onClick={() => setTous(true)} className="mt-2 text-sm font-semibold underline underline-offset-2 cursor-pointer">
          Lire les {avis.length} avis
        </button>
      )}
      {tous && <FenetreAvis vendeurId={vendeurId} pseudo={pseudo} onClose={() => setTous(false)} />}
    </div>
  )
}

// Photo de profil par défaut, comme sur Vinted tant que le membre n'en a pas
// mis : un rond sombre avec une silhouette grise.
export function AvatarDefaut({ taille = 'w-12 h-12', className = '' }) {
  return (
    <span className={`${taille} rounded-full bg-[#1b1f27] ring-1 ring-white/10 overflow-hidden flex items-end justify-center shrink-0 ${className}`} aria-hidden>
      <svg viewBox="0 0 48 48" className="w-full h-full">
        <circle cx="24" cy="19" r="8.5" fill="#8b93a1" />
        <path d="M7 48c1.5-10 8.5-15.5 17-15.5S39.5 38 41 48Z" fill="#8b93a1" />
      </svg>
    </span>
  )
}

// Ligne d'étoiles façon Vinted : 5 étoiles grises, remplies en or selon la
// note moyenne (au dixième près), puis le nombre d'avis. « 0 avis » sinon.
export function EtoilesAvis({ note, nb, taille = 'text-base', className = '' }) {
  const pct = nb > 0 ? Math.max(0, Math.min(100, (Number(note) / 5) * 100)) : 0
  const libelle = nb > 0 ? `${Number(note).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} sur 5, ${nb} avis` : 'Aucun avis'
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} title={libelle}>
      <span className={`relative inline-block leading-none tracking-[0.05em] ${taille}`} aria-label={libelle} role="img">
        <span className="text-ink-soft/55" aria-hidden>★★★★★</span>
        <span className="absolute inset-0 overflow-hidden whitespace-nowrap text-[#d99a00]" style={{ width: `${pct}%` }} aria-hidden>★★★★★</span>
      </span>
      <span className="text-sm text-ink-soft tabular">{nb || 0} avis</span>
    </span>
  )
}

// En-tête du vendeur sur une annonce, comme sur Vinted : photo, pseudo et
// étoiles ; un clic ouvre tous ses avis.
export function EnTeteVendeur({ vendeurId, pseudo, note, nb }) {
  const [ouvert, setOuvert] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOuvert(true)} aria-label={`Voir les avis sur ${pseudo}`}
        className="w-full flex items-center gap-3 text-left cursor-pointer group">
        <AvatarDefaut />
        <span className="flex-1 min-w-0">
          <span className="block font-bold truncate group-hover:underline underline-offset-2">{pseudo}</span>
          <EtoilesAvis note={note} nb={nb} />
        </span>
        <span className="text-2xl text-ink-soft group-hover:text-ink transition-colors" aria-hidden>›</span>
      </button>
      {ouvert && <FenetreAvis vendeurId={vendeurId} pseudo={pseudo} onClose={() => setOuvert(false)} />}
    </>
  )
}

// Bouton « Avis » : ouvre tous les avis d'un membre, avec la répartition des
// notes et un filtre (par nombre d'étoiles, ou seulement les commentés).
export function BoutonAvis({ vendeurId, pseudo, note, nb, className = '' }) {
  const [ouvert, setOuvert] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOuvert(true)} className={`btn btn-sm ${className}`}
        aria-label={nb ? `Voir les ${nb} avis` : 'Voir les avis'}>
        <span className="text-[#d99a00]" aria-hidden>★</span>
        {nb > 0 ? <span className="tabular">{Number(note).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} · {nb} avis</span> : 'Avis'}
      </button>
      {ouvert && <FenetreAvis vendeurId={vendeurId} pseudo={pseudo} onClose={() => setOuvert(false)} />}
    </>
  )
}

function FenetreAvis({ vendeurId, pseudo, onClose }) {
  const [avis, setAvis] = useState(null)
  const [filtre, setFiltre] = useState('tous')
  useEffect(() => { api(`/api/vendeurs/${vendeurId}/avis`).then(setAvis).catch(() => setAvis([])) }, [vendeurId])
  const liste = avis || []
  const moyenne = liste.length ? liste.reduce((s, a) => s + a.note, 0) / liste.length : 0
  const parNote = [5, 4, 3, 2, 1].map((n) => [n, liste.filter((a) => a.note === n).length])
  const visibles = liste.filter((a) => filtre === 'tous' ? true : filtre === 'commentes' ? a.commentaire : a.note === filtre)
  const puce = (k, label) => (
    <button key={k} type="button" onClick={() => setFiltre(k)} aria-pressed={filtre === k}
      className={`px-3 py-1.5 rounded-full text-sm font-semibold cursor-pointer transition-colors ${filtre === k ? 'bg-ink text-surface' : 'bg-surface border border-line text-ink-soft hover:text-ink'}`}>{label}</button>
  )
  return (
    <Modal open onClose={onClose} title={`Avis sur ${pseudo || 'ce membre'}`}>
      {!avis ? <div className="skeleton h-40" />
        : !liste.length ? <p className="text-ink-soft">Pas encore d'avis. Ils arrivent après chaque commande terminée : l'acheteur note de 1 à 5 étoiles, ou 5 étoiles sont données automatiquement s'il ne note pas.</p>
          : (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-5">
                <div className="text-center shrink-0">
                  <p className="font-display font-extrabold text-4xl tabular">{moyenne.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</p>
                  <Etoiles value={Math.round(moyenne)} taille="text-base" />
                  <p className="text-xs text-ink-soft mt-0.5">{liste.length} avis</p>
                </div>
                <ul className="flex-1 flex flex-col gap-1 text-xs tabular">
                  {parNote.map(([n, c]) => (
                    <li key={n} className="flex items-center gap-2">
                      <span className="w-3 text-right">{n}</span><span className="text-[#d99a00]" aria-hidden>★</span>
                      <span className="flex-1 h-2 rounded-full bg-screen overflow-hidden"><span className="block h-full bg-[#d99a00] rounded-full" style={{ width: `${(c / liste.length) * 100}%` }} /></span>
                      <span className="w-6 text-right text-ink-soft">{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer les avis">
                {puce('tous', `Tous (${liste.length})`)}
                {puce('commentes', `Avec commentaire (${liste.filter((a) => a.commentaire).length})`)}
                {parNote.filter(([, c]) => c > 0).map(([n, c]) => puce(n, `${n} ★ (${c})`))}
              </div>
              <ul className="flex flex-col gap-2 max-h-[45vh] overflow-y-auto -mx-1 px-1">
                {visibles.map((a, i) => (
                  <li key={i} className="rounded-2xl border border-line px-4 py-3 text-sm">
                    <div className="flex items-center gap-2">
                      <Etoiles value={a.note} taille="text-sm" />
                      <strong>{a.auteur || 'Membre'}</strong>
                      <span className="text-ink-soft text-xs ml-auto">{dateCourte(a.created_at)}</span>
                    </div>
                    {a.commentaire ? <p className="mt-1">« {a.commentaire} »</p>
                      : a.automatique && <p className="text-ink-soft mt-1 italic">{LIBELLE_AUTO}</p>}
                    <p className="text-xs text-ink-soft mt-0.5">{a.nom}</p>
                  </li>
                ))}
                {!visibles.length && <li className="text-sm text-ink-soft">Aucun avis pour ce filtre.</li>}
              </ul>
            </div>
          )}
    </Modal>
  )
}

// ── Paiement en ligne (Stripe) ───────────────────────────────────────────────

// Envoie l'acheteur sur la page de paiement Stripe de sa commande.
export async function allerPayer(venteId, token) {
  const { url } = await api(`/api/ventes/${venteId}/payer`, { token, method: 'POST' })
  window.location.href = url
}

// Compte de paiement du vendeur : inscription chez Stripe, état, tableau de bord.
export function CompteStripe({ token }) {
  const toast = useToast()
  const [c, setC] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api('/api/stripe/compte', { token }).then(setC).catch(() => setC(null)) }, [token])
  if (!c?.actif) return null

  async function ouvrir(chemin) {
    setBusy(true)
    try { const { url } = await api(chemin, { token, method: 'POST' }); window.location.href = url }
    catch (e) { toast(e.message, 'error'); setBusy(false) }
  }
  const attente = Number(c.en_attente?.montant) || 0
  return c.pret ? (
    <div className="rounded-2xl bg-[#e1f5ea] text-[#0f6b41] px-4 py-3 text-sm mb-5 flex flex-wrap items-center gap-3">
      <p className="flex-1 min-w-60"><strong>Compte de paiement actif.</strong> L'argent de chaque vente arrive sur ton solde dès que l'acheteur confirme la réception : encaisse-le depuis ton portefeuille.
        {attente > 0 && <> {euro(attente)} en cours de virement.</>}</p>
      <button onClick={() => ouvrir('/api/stripe/compte/tableau')} disabled={busy} className="btn btn-sm">Mon tableau Stripe</button>
    </div>
  ) : (
    <div className="rounded-2xl bg-poke-yellow text-on-accent px-4 py-3 text-sm mb-5 flex flex-wrap items-center gap-3">
      <p className="flex-1 min-w-60">
        <strong>{c.configure ? 'Termine ton inscription de paiement.' : 'Configure ton compte de paiement.'}</strong>
        {' '}Stripe, notre prestataire, vérifie ton identité et ton IBAN pour te verser l'argent de tes ventes.
        {attente > 0 && <> <strong>{euro(attente)}</strong> t'attendent déjà.</>}
      </p>
      <button onClick={() => ouvrir('/api/stripe/compte/inscription')} disabled={busy} className="btn btn-ink btn-sm">
        {busy ? 'Ouverture…' : c.configure ? 'Reprendre l\'inscription' : 'Configurer avec Stripe'}
      </button>
    </div>
  )
}

// Retour de Stripe (paiement ou inscription) : lit l'adresse, agit, puis la nettoie.
export function useRetourStripe(token, { onPaye, onCompte }) {
  const toast = useToast()
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const paiement = q.get('paiement'), vente = q.get('vente'), compte = q.get('stripe')
    if (!paiement && !compte) return
    window.history.replaceState(null, '', window.location.pathname + window.location.hash)
    if (paiement === 'ok' && vente) {
      api(`/api/ventes/${vente}/verifier-paiement`, { token, method: 'POST' })
        .then((r) => { toast(r.paiement === 'bloque' ? 'Paiement reçu : il reste bloqué jusqu\'à la réception' : 'Paiement en cours de validation'); onPaye?.() })
        .catch((e) => toast(e.message, 'error'))
    }
    if (paiement === 'annule') toast('Paiement annulé : ta commande reste réservée une trentaine de minutes, tu peux encore la payer.', 'error')
    if (compte === 'retour') { toast('Retour de Stripe : ton compte de paiement est à jour'); onCompte?.() }
    if (compte === 'reprendre') {
      api('/api/stripe/compte/inscription', { token, method: 'POST' }).then(({ url }) => { window.location.href = url }).catch((e) => toast(e.message, 'error'))
    }
  }, [])
}
