// « Mon compte » : mot de passe, e-mails de suivi, adresse enregistrée,
// téléchargement des données et suppression du compte. Et la page où l'on
// choisit un nouveau mot de passe depuis le lien reçu par e-mail.
import { useEffect, useState } from 'react'
import { api, useToast, PageHeader } from './ui.jsx'
import { API } from './api.js'

function Bloc({ titre, children }) {
  return (
    <section className="panel p-5 sm:p-6">
      <h2 className="text-lg font-display font-extrabold mb-3">{titre}</h2>
      {children}
    </section>
  )
}

// Membres bloqués depuis la messagerie, avec de quoi les débloquer.
function MembresBloques({ token }) {
  const toast = useToast()
  const [liste, setListe] = useState(null)
  useEffect(() => { api('/api/blocages', { token }).then(setListe).catch(() => setListe([])) }, [token])
  async function debloquer(m) {
    try {
      await api(`/api/membres/${m.id}/bloquer`, { token, method: 'DELETE' })
      setListe((l) => l.filter((x) => x.id !== m.id))
      toast(`${m.pseudo || 'Membre'} débloqué`)
    } catch (e) { toast(e.message, 'error') }
  }
  return (
    <Bloc titre="Membres bloqués">
      {!liste ? <p className="text-sm text-ink-soft">Chargement…</p>
        : liste.length === 0 ? <p className="text-sm text-ink-soft">Personne. Tu peux bloquer un membre depuis une conversation : vous ne pourrez plus vous écrire, ni faire d'offre ou d'achat entre vous.</p>
          : (
            <ul className="flex flex-col divide-y divide-line">
              {liste.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-sm"><strong>{m.pseudo || 'Membre'}</strong>
                    <span className="text-ink-soft">, bloqué le {new Date(m.created_at).toLocaleDateString('fr-FR')}</span></span>
                  <button className="btn btn-sm" onClick={() => debloquer(m)}>Débloquer</button>
                </li>
              ))}
            </ul>
          )}
    </Bloc>
  )
}

export default function ComptePage({ token, onLogin, onLogout }) {
  const toast = useToast()
  const [c, setC] = useState(null)
  const [erreur, setErreur] = useState(null)
  const [mdp, setMdp] = useState({ actuel: '', nouveau: '' })
  const [busy, setBusy] = useState(false)
  const [suppr, setSuppr] = useState({ ouvert: false, password: '', confirmation: '' })

  const charger = () => api('/api/compte', { token }).then(setC).catch((e) => setErreur(e.message))
  useEffect(() => { if (token) charger() }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!token) {
    return (
      <div className="max-w-md mx-auto py-16 text-center">
        <h1 className="text-3xl">Mon compte</h1>
        <p className="text-ink-soft mt-2 mb-5">Connecte-toi pour gérer ton compte.</p>
        <button onClick={onLogin} className="btn btn-primary">Connexion</button>
      </div>
    )
  }
  if (erreur) return <p className="py-16 text-center text-down font-semibold">{erreur}</p>
  if (!c) return <p className="py-16 text-center text-ink-soft">Chargement…</p>

  async function action(fn, ok) {
    setBusy(true)
    try { await fn(); if (ok) toast(ok) } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }

  async function telecharger() {
    await action(async () => {
      const res = await fetch(`${API}/api/compte/export`, { headers: { Authorization: `Bearer ${token}` }, credentials: 'include' })
      if (!res.ok) throw new Error('Téléchargement impossible pour le moment.')
      const url = URL.createObjectURL(await res.blob())
      const a = Object.assign(document.createElement('a'), { href: url, download: `pokestars-mes-donnees-${new Date().toISOString().slice(0, 10)}.json` })
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, 'Données téléchargées')
  }

  const a = c.adresse_livraison
  return (
    <div className="max-w-2xl mx-auto pb-10">
      <PageHeader title="Mon compte">{c.email}{c.pseudo ? `, ${c.pseudo}` : ''}. Membre depuis le {new Date(c.created_at).toLocaleDateString('fr-FR')}.</PageHeader>
      <div className="flex flex-col gap-5">
        <Bloc titre={c.a_mot_de_passe ? 'Changer de mot de passe' : 'Choisir un mot de passe'}>
          {!c.a_mot_de_passe && <p className="text-sm text-ink-soft mb-3">Tu te connectes avec Google. Un mot de passe te permet aussi de te connecter avec ton e-mail.</p>}
          <form className="flex flex-col gap-3" onSubmit={(e) => {
            e.preventDefault()
            action(async () => { await api('/api/compte/mot-de-passe', { token, method: 'POST', body: mdp }); setMdp({ actuel: '', nouveau: '' }); charger() }, 'Mot de passe changé')
          }}>
            {c.a_mot_de_passe && (
              <label className="flex flex-col gap-1"><span className="text-sm font-semibold">Mot de passe actuel</span>
                <input className="field" type="password" autoComplete="current-password" value={mdp.actuel} onChange={(e) => setMdp({ ...mdp, actuel: e.target.value })} required /></label>
            )}
            <label className="flex flex-col gap-1"><span className="text-sm font-semibold">Nouveau mot de passe</span>
              <input className="field" type="password" autoComplete="new-password" minLength={8} value={mdp.nouveau} onChange={(e) => setMdp({ ...mdp, nouveau: e.target.value })} required />
              <span className="text-xs text-ink-soft">8 caractères minimum.</span></label>
            <button disabled={busy || mdp.nouveau.length < 8} className="btn btn-primary self-start">Enregistrer</button>
          </form>
        </Bloc>

        <Bloc titre="E-mails">
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" className="accent-ink w-4 h-4 mt-1" checked={c.notif_email} disabled={busy}
              onChange={(e) => { const v = e.target.checked; action(async () => { await api('/api/compte', { token, method: 'PATCH', body: { notif_email: v } }); setC({ ...c, notif_email: v }) }, 'Préférence enregistrée') }} />
            <span><span className="font-semibold">Suivi de mes achats et ventes par e-mail</span>
              <span className="block text-sm text-ink-soft">Messages et offres reçus, paiement reçu, vente confirmée, colis expédié, rappels de délai, nouvelles annonces pour tes alertes… Les mêmes informations restent sur le site.</span></span>
          </label>
        </Bloc>

        <Bloc titre="Adresse de livraison enregistrée">
          {a ? (
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm whitespace-pre-line">{[a.nom, a.ligne1, a.ligne2, `${a.code_postal} ${a.ville}`, a.telephone].filter(Boolean).join('\n')}</p>
              <button className="btn btn-sm" disabled={busy}
                onClick={() => action(async () => { await api('/api/compte', { token, method: 'PATCH', body: { adresse_livraison: null } }); setC({ ...c, adresse_livraison: null }) }, 'Adresse effacée')}>Effacer</button>
            </div>
          ) : <p className="text-sm text-ink-soft">Aucune. Elle est enregistrée à ton premier achat pour ne pas la ressaisir.</p>}
        </Bloc>

        <MembresBloques token={token} />

        <Bloc titre="Mes données">
          <p className="text-sm text-ink-soft mb-3">Télécharge en un fichier tout ce que PokeStars conserve sur toi : compte, collection, annonces, achats, ventes, messages, avis. <a className="underline" href="/legal/confidentialite">Politique de confidentialité</a></p>
          <button className="btn" disabled={busy} onClick={telecharger}>Télécharger mes données</button>
        </Bloc>

        <Bloc titre="Supprimer mon compte">
          <p className="text-sm text-ink-soft mb-3">Ta collection, tes favoris et tes alertes sont effacés, tes annonces retirées. Tes ventes et achats passés restent pour la comptabilité, mais sans lien avec toi. Impossible tant qu'une commande est en cours. Cette action est définitive.</p>
          {!suppr.ouvert ? (
            <button className="btn text-down border-down" onClick={() => setSuppr({ ...suppr, ouvert: true })}>Supprimer mon compte…</button>
          ) : (
            <form className="flex flex-col gap-3" onSubmit={(e) => {
              e.preventDefault()
              action(async () => {
                await api('/api/compte/supprimer', { token, method: 'POST', body: { password: suppr.password, confirmation: suppr.confirmation } })
                onLogout()
              }, 'Compte supprimé')
            }}>
              {c.a_mot_de_passe ? (
                <label className="flex flex-col gap-1"><span className="text-sm font-semibold">Confirme avec ton mot de passe</span>
                  <input className="field" type="password" autoComplete="current-password" value={suppr.password} onChange={(e) => setSuppr({ ...suppr, password: e.target.value })} required /></label>
              ) : (
                <label className="flex flex-col gap-1"><span className="text-sm font-semibold">Écris SUPPRIMER pour confirmer</span>
                  <input className="field" value={suppr.confirmation} onChange={(e) => setSuppr({ ...suppr, confirmation: e.target.value })} required /></label>
              )}
              <div className="flex gap-2">
                <button disabled={busy} className="btn bg-down text-white border-down">Supprimer définitivement</button>
                <button type="button" className="btn" onClick={() => setSuppr({ ouvert: false, password: '', confirmation: '' })}>Annuler</button>
              </div>
            </form>
          )}
        </Bloc>
      </div>
    </div>
  )
}

// Lien reçu par e-mail : /reinitialiser/<jeton>.
export function ReinitialiserPage({ jeton, onDone }) {
  const [mdp, setMdp] = useState('')
  const [etat, setEtat] = useState({ busy: false, erreur: null, ok: false })
  async function envoyer(e) {
    e.preventDefault()
    setEtat({ busy: true, erreur: null, ok: false })
    try {
      await api('/api/auth/reinitialiser', { method: 'POST', body: { jeton, password: mdp } })
      setEtat({ busy: false, erreur: null, ok: true })
    } catch (err) { setEtat({ busy: false, erreur: err.message, ok: false }) }
  }
  return (
    <div className="max-w-md mx-auto py-12">
      <h1 className="text-4xl text-center">Nouveau mot de passe</h1>
      {etat.ok ? (
        <div className="panel p-6 mt-7 text-center">
          <p>Ton mot de passe est changé.</p>
          <button className="btn btn-primary mt-4" onClick={onDone}>Se connecter</button>
        </div>
      ) : (
        <form onSubmit={envoyer} className="panel p-6 mt-7 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5"><span className="text-sm font-semibold">Nouveau mot de passe</span>
            <input className="field" type="password" autoComplete="new-password" minLength={8} value={mdp} onChange={(e) => setMdp(e.target.value)} required autoFocus />
            <span className="text-xs text-ink-soft">8 caractères minimum.</span></label>
          {etat.erreur && <p className="text-down text-sm font-semibold">{etat.erreur}</p>}
          <button disabled={etat.busy || !jeton} className="btn btn-primary">{etat.busy ? 'Un instant…' : 'Enregistrer'}</button>
        </form>
      )}
    </div>
  )
}
