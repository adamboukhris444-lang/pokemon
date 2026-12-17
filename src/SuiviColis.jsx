import { useEffect, useState } from 'react'
import VideoColis from './VideoColis.jsx'
import { api } from './ui.jsx'

// ── Suivi transporteur ──────────────────────────────────────────────────────
// État du colis lu par le serveur, avec ses dernières étapes : chez La Poste
// (Lettre suivie, Colissimo, Chronopost) ou, pour les autres transporteurs
// (Mondial Relay, Colis Privé, Relais Colis, UPS, DHL…), via Ship24.

const STATUT_COLIS = {
  attente: { label: 'Pas encore scanné', cls: 'bg-screen border border-line text-ink-soft' },
  introuvable: { label: 'Pas encore scanné', cls: 'bg-screen border border-line text-ink-soft' },
  en_route: { label: 'En route', cls: 'bg-poke-yellow/30 text-ink' },
  distribution: { label: 'En cours de livraison', cls: 'bg-poke-yellow/30 text-ink' },
  probleme: { label: 'Souci de livraison', cls: 'bg-down/15 text-down' },
  livre: { label: 'Livré', cls: 'bg-up/15 text-up' },
  retour: { label: 'Retourné à l\'expéditeur', cls: 'bg-down/15 text-down' },
  non_suivi: { label: 'Suivi automatique indisponible', cls: 'bg-screen border border-line text-ink-soft' },
  abandonne: { label: 'Suivi arrêté', cls: 'bg-screen border border-line text-ink-soft' },
}

const quand = (d) => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function ColisTransporteur({ titre, c, actif }) {
  const [ouvert, setOuvert] = useState(false)
  if (!c) return null
  const st = STATUT_COLIS[c.statut] || STATUT_COLIS.attente
  const qui = c.transporteur === 'ship24' ? (c.produit || 'le transporteur') : 'La Poste'
  const label = (c.statut === 'attente' || c.statut === 'introuvable') ? `Pas encore scanné par ${qui}` : st.label
  const evts = c.evenements || []
  return (
    <div className="mt-2 text-xs">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-ink-soft">{titre} :</span>
        <span className="tabular font-semibold">{c.numero}</span>
        {c.transporteur === 'ship24' && c.produit && <span className="text-ink-soft">({c.produit})</span>}
        {actif && <span className={`font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{label}</span>}
      </div>
      {actif && evts[0] && (
        <p className="mt-1">
          <span className="text-ink-soft">{quand(evts[0].date)} :</span> {evts[0].libelle}
          {evts.length > 1 && (
            <button type="button" className="underline text-ink-soft hover:text-ink ml-2" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert}>
              {ouvert ? 'Masquer' : `Tout l'historique (${evts.length})`}
            </button>
          )}
        </p>
      )}
      {actif && ouvert && (
        <ol className="mt-1.5 border-l-2 border-line pl-3 space-y-1">
          {evts.slice(1).map((e, i) => (
            <li key={i}><span className="text-ink-soft">{quand(e.date)} :</span> {e.libelle}</li>
          ))}
        </ol>
      )}
      {actif && c.statut === 'non_suivi' && (
        <p className="mt-1 text-ink-soft">Le suivi automatique n'a pas pu lire ce numéro : suis-le sur le site du transporteur.</p>
      )}
    </div>
  )
}

function useSuiviTransporteur(venteId, aSuivre, deps) {
  const [s, setS] = useState(null)
  useEffect(() => {
    if (!aSuivre) return
    let fini = false
    api(`/api/ventes/${venteId}/suivi-colis`, { token: localStorage.getItem('token') })
      .then((d) => { if (!fini) setS(d) })
      .catch(() => {})
    return () => { fini = true }
  }, [venteId, aSuivre, deps])
  return s
}

// ── Suivi d'une vente qui passe par le centre de vérification PokeStars ─────
// Vendeur → centre PokeStars (ouverture et contrôle filmés par un expert) →
// acheteur. Affiché sous la commande, côté vendeur comme côté acheteur, avec
// l'action attendue de la personne qui regarde.

// Page du centre de vérification : les deux trajets d'une vente, en détail.
export function ColisVente({ v }) {
  const colis = useSuiviTransporteur(v.id, Boolean(v.suivi_vendeur || v.suivi_acheteur), `${v.etape}|${v.suivi_vendeur}|${v.suivi_acheteur}`)
  if (!colis) return null
  return (
    <>
      <ColisTransporteur titre="Suivi vendeur → centre" c={colis.vendeur} actif={colis.actif} />
      <ColisTransporteur titre="Suivi centre → acheteur" c={colis.acheteur} actif={colis.actif} />
    </>
  )
}

export const ETAPES_SUIVI = [
  { cle: 'envoi', label: 'Envoi au centre', etapes: ['envoi_vendeur', 'vers_centre'] },
  { cle: 'controle', label: 'Vérification', etapes: ['recu'] },
  { cle: 'expedition', label: 'Expédition', etapes: ['verifie', 'expedie'] },
  { cle: 'livre', label: 'Livré', etapes: ['livre'] },
]

export const LIBELLE_ETAPE = {
  envoi_vendeur: 'En attente de l\'envoi par le vendeur',
  vers_centre: 'En route vers le centre de vérification',
  recu: 'Reçu au centre, contrôle en cours',
  verifie: 'Vérifié : authentique et conforme',
  refuse: 'Refusé par le centre de vérification',
  expedie: 'Expédié à l\'acheteur',
  livre: 'Livré',
}

export function Frise({ etape }) {
  const actuelle = ETAPES_SUIVI.findIndex((e) => e.etapes.includes(etape))
  return (
    <ol className="grid grid-cols-4 gap-1.5 mt-3" aria-label={`Suivi : ${LIBELLE_ETAPE[etape] || ''}`}>
      {ETAPES_SUIVI.map((e, i) => {
        const fait = i < actuelle || etape === 'livre', encours = i === actuelle && etape !== 'livre'
        return (
          <li key={e.cle} aria-current={encours ? 'step' : undefined}>
            <span className={`block h-1.5 rounded-full ${fait ? 'bg-up' : encours ? 'bg-poke-yellow' : 'bg-line'}`} />
            <span className={`block text-[11px] mt-1 ${fait || encours ? 'text-ink font-semibold' : 'text-ink-soft'}`}>{e.label}</span>
          </li>
        )
      })}
    </ol>
  )
}

export default function SuiviColis({ v, role, adresse, busy, onExpedier, onRecu }) {
  const [suivi, setSuivi] = useState('')
  const [videoOk, setVideoOk] = useState(Boolean(v.video_emballage_at))
  const colis = useSuiviTransporteur(v.id, Boolean(v.suivi_vendeur || v.suivi_acheteur), `${v.etape}|${v.suivi_vendeur}|${v.suivi_acheteur}`)
  if (!v.etape) return null
  return (
    <div className="mt-3 rounded-xl bg-screen px-3 py-3">
      <p className="text-sm font-semibold">{LIBELLE_ETAPE[v.etape]}</p>
      {v.etape !== 'refuse' && <Frise etape={v.etape} />}

      {/* Vendeur : envoyer le colis au centre */}
      {role === 'vendeur' && v.etape === 'envoi_vendeur' && (
        <div className="mt-3 text-sm">
          <p className="text-ink-soft">Envoie l'article au centre de vérification PokeStars, pas à l'acheteur.
</p>
          <VideoColis v={v} role="emballage" peutEnvoyer onEnvoye={() => setVideoOk(true)} />
          {adresse
            ? <p className="mt-2 whitespace-pre-line font-semibold">{adresse}</p>
            : <p className="mt-2 font-semibold">L'adresse du centre t'est communiquée par PokeStars dans la messagerie.</p>}
          <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); onExpedier(v, suivi) }}>
            <label className="sr-only" htmlFor={`suivi-${v.id}`}>Numéro de suivi</label>
            <input id={`suivi-${v.id}`} className="field flex-1" value={suivi} onChange={(e) => setSuivi(e.target.value)}
              placeholder="Numéro de suivi du colis" autoComplete="off" />
            <button type="submit" disabled={busy || !videoOk || suivi.trim().length < 8} className="btn btn-primary btn-sm">Colis envoyé</button>
          </form>
          {!videoOk && <p className="text-xs text-ink-soft mt-1.5">Le bouton « Colis envoyé » s'active une fois la vidéo de l'emballage envoyée.</p>}
        </div>
      )}
      {v.etape !== 'envoi_vendeur' && v.video_emballage_at && <VideoColis v={v} role="emballage" peutEnvoyer={false} />}
      {v.suivi_vendeur && (colis?.vendeur
        ? <ColisTransporteur titre="Suivi vers le centre" c={colis.vendeur} actif={colis.actif} />
        : <p className="text-xs text-ink-soft mt-2 tabular">Suivi vers le centre : {v.suivi_vendeur}</p>)}

      {/* Verdict de l'expert */}
      {v.verification_note && (
        <p className={`text-sm mt-2 ${v.etape === 'refuse' ? 'text-down font-semibold' : 'text-ink-soft'}`}>Note de l'expert : {v.verification_note}</p>
      )}
      {v.etape === 'refuse' && (
        <p className="text-sm text-ink-soft mt-1">
          {role === 'vendeur' ? 'La vente est annulée et l\'article t\'est renvoyé.' : 'La vente est annulée et tu es remboursé.'}
        </p>
      )}

      {/* Acheteur : réception */}
      {v.suivi_acheteur && (colis?.acheteur
        ? <ColisTransporteur titre="Suivi vers l'acheteur" c={colis.acheteur} actif={colis.actif} />
        : <p className="text-xs text-ink-soft mt-2 tabular">Suivi vers l'acheteur : {v.suivi_acheteur}</p>)}
      {/* Acheteur : la confirmation de réception (qui libère le paiement) est dans SuiteAchat. */}
      {/* Vendeur : la vidéo d'ouverture de l'acheteur (preuve en cas de litige). */}
      {role === 'vendeur' && (v.etape === 'expedie' || v.etape === 'livre') && <VideoColis v={v} role="ouverture" peutEnvoyer={false} />}
    </div>
  )
}
