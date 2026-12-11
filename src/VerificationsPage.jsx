import { useEffect, useState } from 'react'
import { api, euro, Empty, useToast } from './ui.jsx'
import { ArticleImage } from './market.jsx'
import { Frise, LIBELLE_ETAPE } from './SuiviColis.jsx'
import { VideosVente } from './VideoColis.jsx'
import { urlPhoto } from './PhotosAnnonce.jsx'
import { LitigesAdmin, Dac7Admin } from './Confiance.jsx'
import CodesPromoAdmin from './CodesPromoAdmin.jsx'

// ── Centre de vérification (admin) ───────────────────────────────────────────
// La file de travail des experts : colis attendus, à ouvrir et contrôler sous
// caméra, à réexpédier. Chaque action fait avancer la vente d'une étape et
// prévient l'acheteur dans la messagerie.

const ONGLETS = [
  ['attente', 'À recevoir', ['envoi_vendeur', 'vers_centre']],
  ['controle', 'À contrôler', ['recu']],
  ['envoi', 'À expédier', ['verifie']],
  ['fini', 'Terminées', ['expedie', 'livre', 'refuse']],
]

// Adresse de l'acheteur, à recopier sur l'étiquette de réexpédition.
function texteAdresse(a) {
  return [a.nom, a.ligne1, a.ligne2, `${a.code_postal} ${a.ville}`, a.pays, a.telephone && `Tél. ${a.telephone}`]
    .filter(Boolean).join('\n')
}
function AdresseAcheteur({ a }) {
  const toast = useToast()
  if (!a) return <p className="text-xs text-down font-semibold mt-2">Pas d'adresse de livraison : commande passée avant l'ajout de l'adresse, demande-la à l'acheteur par la messagerie.</p>
  return (
    <div className="mt-3 rounded-xl border border-line bg-screen p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-ink-soft mb-1">Livrer à</p>
          <p className="whitespace-pre-line leading-snug">{texteAdresse(a)}</p>
          {a.relais && <p className="mt-1"><span className="text-ink-soft">Point relais souhaité :</span> {a.relais}</p>}
        </div>
        <button type="button" className="btn btn-sm shrink-0"
          onClick={() => navigator.clipboard.writeText(texteAdresse(a)).then(() => toast('Adresse copiée')).catch(() => toast('Copie impossible', 'error'))}>
          Copier
        </button>
      </div>
    </div>
  )
}

function Fiche({ v, busy, onEtape }) {
  const [note, setNote] = useState('')
  const [suivi, setSuivi] = useState('')
  return (
    <li className="rise panel p-5">
      <div className="flex gap-4">
        <ArticleImage src={v.photos?.[0] || v.image_url} nom={v.nom} alt="" categorie={v.categorie} className="w-16 h-20 rounded-lg bg-screen shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="font-bold">{v.nom}</p>
          <p className="text-sm text-ink-soft">
            {[v.set_extension, v.numero_carte && `n° ${v.numero_carte}`, v.etat, v.langue].filter(Boolean).join(', ')}
          </p>
          <p className="text-sm text-ink-soft mt-0.5">
            Vente n° {v.id}, {euro(v.prix)}. Vendeur <strong className="text-ink">{v.vendeur_pseudo}</strong>, acheteur <strong className="text-ink">{v.acheteur_pseudo}</strong>
          </p>
          <p className="text-sm font-semibold mt-2">{LIBELLE_ETAPE[v.etape]}</p>
          {v.etape !== 'refuse' && <Frise etape={v.etape} />}
          {v.suivi_vendeur && <p className="text-xs text-ink-soft mt-2 tabular">Suivi vendeur → centre : {v.suivi_vendeur}</p>}
          <VideosVente v={v} />
          {v.suivi_acheteur && <p className="text-xs text-ink-soft tabular">Suivi centre → acheteur : {v.suivi_acheteur}</p>}
          {v.verification_note && <p className="text-sm mt-1">Note : {v.verification_note}{v.verificateur ? ` (${v.verificateur})` : ''}</p>}
          {v.etape !== 'refuse' && v.mode_livraison !== 'main_propre' && <AdresseAcheteur a={v.adresse_livraison} />}
        </div>
      </div>

      {v.photos?.length > 0 && (
        <div className="flex gap-2 mt-3 overflow-x-auto">
          {v.photos.map((p) => (
            <a key={p} href={urlPhoto(p)} target="_blank" rel="noreferrer" className="shrink-0">
              <img src={urlPhoto(p)} alt="Photo de l'annonce" className="w-16 h-16 rounded-lg object-cover border border-line" />
            </a>
          ))}
        </div>
      )}

      {v.etape === 'vers_centre' && (
        <div className="mt-4">
          <p className="text-sm text-ink-soft mb-2">Lance la caméra avant d'ouvrir le colis, puis enregistre la réception.</p>
          <button onClick={() => onEtape(v, 'recu')} disabled={busy} className="btn btn-primary btn-sm">Colis reçu</button>
        </div>
      )}
      {v.etape === 'recu' && (
        <div className="mt-4 flex flex-col gap-2">
          <p className="text-sm text-ink-soft">Contrôle filmé : authenticité (impression, texture, holo, police), état et conformité avec l'annonce et ses photos.</p>
          <label className="sr-only" htmlFor={`note-${v.id}`}>Note de l'expert</label>
          <textarea id={`note-${v.id}`} className="field resize-none" rows={2} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="Note de l'expert : état constaté, ou raison du refus" />
          <div className="flex gap-2">
            <button onClick={() => onEtape(v, 'verifie', { note })} disabled={busy} className="btn btn-primary btn-sm">Authentique et conforme</button>
            <button onClick={() => onEtape(v, 'refuse', { note })} disabled={busy || !note.trim()} className="btn btn-sm">Refuser</button>
          </div>
          {!note.trim() && <p className="text-xs text-ink-soft">Une note est obligatoire pour refuser.</p>}
        </div>
      )}
      {v.etape === 'verifie' && (
        <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); onEtape(v, 'expedie', { suivi }) }}>
          <label className="sr-only" htmlFor={`suivi-a-${v.id}`}>Numéro de suivi vers l'acheteur</label>
          <input id={`suivi-a-${v.id}`} className="field flex-1" value={suivi} onChange={(e) => setSuivi(e.target.value)}
            placeholder="Numéro de suivi vers l'acheteur" autoComplete="off" />
          <button type="submit" disabled={busy || suivi.trim().length < 8} className="btn btn-primary btn-sm">Expédié</button>
        </form>
      )}
    </li>
  )
}

// Annonces signalées par les membres : retirer l'annonce ou rejeter le signalement.
function SignalementsAdmin({ token }) {
  const toast = useToast()
  const [liste, setListe] = useState(null)
  const [busy, setBusy] = useState(false)
  const charger = () => api('/api/admin/signalements', { token }).then(setListe).catch((e) => { setListe([]); toast(e.message, 'error') })
  useEffect(() => { charger() }, [token]) // eslint-disable-line react-hooks/exhaustive-deps
  async function decider(s, decision) {
    setBusy(true)
    try {
      await api(`/api/admin/signalements/${s.id}`, { token, method: 'POST', body: { decision } })
      toast(decision === 'retiree' ? 'Annonce retirée' : 'Signalement rejeté')
      await charger()
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  if (!liste) return <p className="text-ink-soft">Chargement…</p>
  if (!liste.length) return <Empty title="Aucun signalement">Les annonces signalées par les membres apparaîtront ici.</Empty>
  return (
    <ul className="flex flex-col gap-3">
      {liste.map((s) => (
        <li key={s.id} className={`panel p-4 flex flex-col sm:flex-row gap-4 ${s.statut !== 'ouvert' ? 'opacity-60' : ''}`}>
          <ArticleImage src={s.image_url} nom={s.nom} alt="" className="w-14 h-16 rounded-lg bg-screen shrink-0" />
          <div className="flex-1 min-w-0 text-sm">
            <a href={`/annonce/${s.annonce_id}`} className="font-bold underline">{s.nom}</a>
            <span className="text-ink-soft"> · {euro(s.prix)} · vendeur {s.vendeur} · annonce {s.annonce_statut}</span>
            <p className="mt-1"><strong>{s.motif_label}</strong>{s.nb_signalements > 1 && <span className="text-down font-semibold"> ({s.nb_signalements} signalements)</span>}</p>
            {s.details && <p className="mt-1 bg-screen rounded-xl px-3 py-2">« {s.details} »</p>}
            <p className="text-xs text-ink-soft mt-1">Par {s.auteur || 'membre supprimé'}, le {new Date(s.created_at).toLocaleDateString('fr-FR')}
              {s.statut !== 'ouvert' && ` · ${s.statut === 'retiree' ? 'annonce retirée' : 'rejeté'}`}</p>
          </div>
          {s.statut === 'ouvert' && (
            <div className="flex sm:flex-col gap-2 shrink-0">
              <button disabled={busy} onClick={() => decider(s, 'retiree')} className="btn btn-primary btn-sm">Retirer l'annonce</button>
              <button disabled={busy} onClick={() => decider(s, 'rejete')} className="btn btn-sm">Rejeter</button>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

export default function VerificationsPage({ token }) {
  const toast = useToast()
  const [liste, setListe] = useState(null)
  const [onglet, setOnglet] = useState('attente')
  const [section, setSection] = useState('colis')
  const [busy, setBusy] = useState(false)
  const charger = () => api('/api/admin/verifications', { token }).then(setListe).catch((e) => { setListe([]); toast(e.message, 'error') })
  useEffect(() => { charger() }, [token])

  async function onEtape(v, etape, extra = {}) {
    setBusy(true)
    try {
      await api(`/api/admin/ventes/${v.id}/etape`, { token, method: 'POST', body: { etape, ...extra } })
      toast(LIBELLE_ETAPE[etape])
      await charger()
    } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }

  const etapes = ONGLETS.find(([k]) => k === onglet)[2]
  const visibles = (liste || []).filter((v) => etapes.includes(v.etape))
  return (
    <div className="max-w-4xl mx-auto py-8 pb-16 page-in">
      <h1 className="text-4xl sm:text-5xl">Vérifications</h1>
      <div className="flex gap-1 border-b border-line mt-5 mb-5" role="tablist" aria-label="Section">
        {[['colis', 'Colis'], ['litiges', 'Litiges'], ['signalements', 'Signalements'], ['dac7', 'DAC7'], ['promo', 'Codes promo']].map(([k, label]) => (
          <button key={k} role="tab" aria-selected={section === k} onClick={() => setSection(k)}
            className={`relative px-4 py-3 font-semibold cursor-pointer ${section === k ? 'text-ink' : 'text-ink-soft hover:text-ink'}`}>
            {label}{section === k && <span className="absolute left-2 right-2 -bottom-px h-[3px] rounded-full bg-ink" />}
          </button>
        ))}
      </div>
      {section === 'litiges' && <LitigesAdmin token={token} />}
      {section === 'dac7' && <Dac7Admin token={token} />}
      {section === 'promo' && <CodesPromoAdmin token={token} />}
      {section === 'signalements' && <SignalementsAdmin token={token} />}
      {section === 'colis' && <>
      <p className="text-ink-soft max-w-2xl">Chaque colis est ouvert, contrôlé et remballé sous caméra. Garde chaque vidéo 30 jours après la livraison.</p>
      <div className="flex flex-wrap gap-2 mt-6 mb-5" role="tablist">
        {ONGLETS.map(([k, label, ets]) => {
          const n = (liste || []).filter((v) => ets.includes(v.etape)).length
          return (
            <button key={k} role="tab" aria-selected={onglet === k} onClick={() => setOnglet(k)}
              className={`px-4 py-2 rounded-full text-sm font-semibold cursor-pointer transition-colors ${onglet === k ? 'bg-ink text-surface' : 'bg-surface border border-line text-ink-soft hover:text-ink'}`}>
              {label} <span className="tabular opacity-70">{n}</span>
            </button>
          )
        })}
      </div>
      {liste === null ? (
        <div className="grid gap-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-28" />)}</div>
      ) : visibles.length === 0 ? (
        <Empty title="Rien ici pour l'instant">Les ventes confirmées par expédition arrivent dans cette file.</Empty>
      ) : (
        <ul className="flex flex-col gap-3">{visibles.map((v) => <Fiche key={v.id} v={v} busy={busy} onEtape={onEtape} />)}</ul>
      )}
      </>}
    </div>
  )
}
