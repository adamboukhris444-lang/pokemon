import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, euro, Empty, useToast } from './ui.jsx'
import { ArticleImage, BuyModal } from './market.jsx'

// Messagerie entre acheteur et vendeur, comme sur Vinted : un fil par annonce
// et par acheteur, des messages et des offres de prix que l'autre accepte,
// refuse ou contre. Le fil se rafraîchit seul toutes les quelques secondes.

const RAFRAICHISSEMENT = 4000

const heure = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
function quand(d) {
  const t = new Date(d), maintenant = new Date()
  if (t.toDateString() === maintenant.toDateString()) return heure(d)
  const hier = new Date(maintenant); hier.setDate(hier.getDate() - 1)
  if (t.toDateString() === hier.toDateString()) return 'Hier'
  return t.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}
const pourcent = (montant, prix) => Math.round((1 - Number(montant) / Number(prix)) * 100)

// ── Pastille de l'en-tête ────────────────────────────────────────────────────
// Recompte les messages non lus régulièrement, et tout de suite après la
// lecture d'un fil (événement « messages-lus »).
export function useNonLus(token) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!token) { setN(0); return }
    let actif = true
    const compter = () => api('/api/conversations/non-lus', { token }).then((d) => actif && setN(d.n)).catch(() => {})
    compter()
    const t = setInterval(compter, 15000)
    window.addEventListener('messages-lus', compter)
    window.addEventListener('focus', compter)
    return () => { actif = false; clearInterval(t); window.removeEventListener('messages-lus', compter); window.removeEventListener('focus', compter) }
  }, [token])
  return n
}

// ── Une offre dans le fil ────────────────────────────────────────────────────
const STATUT_OFFRE = {
  en_attente: { label: 'En attente de réponse', cls: 'bg-poke-yellow/20 text-ink' },
  acceptee: { label: 'Acceptée', cls: 'bg-up/15 text-up' },
  refusee: { label: 'Refusée', cls: 'bg-down/15 text-down' },
  annulee: { label: 'Retirée', cls: 'bg-surface-2 text-ink-soft' },
  utilisee: { label: 'Achetée à ce prix', cls: 'bg-up/15 text-up' },
}

function BulleOffre({ offre, conv, moi, onRepondre, onAnnuler, onContre, onAcheter, occupe }) {
  const mienne = offre.auteur_id === moi
  // Une offre « annulée » suivie d'une autre a été remplacée, pas retirée par son auteur.
  const remplacee = offre.statut === 'annulee' && conv.offres.some((o) => o.id > offre.id)
  const st = remplacee ? { label: 'Remplacée par une nouvelle offre', cls: STATUT_OFFRE.annulee.cls } : (STATUT_OFFRE[offre.statut] || STATUT_OFFRE.en_attente)
  const jeSuisAcheteur = conv.acheteur_id === moi
  const remise = pourcent(offre.montant, conv.annonce_prix)
  return (
    <div className={`bulle-offre w-[min(100%,20rem)] rounded-2xl border p-4 ${mienne ? 'ml-auto border-poke-yellow/60 bg-poke-yellow/10' : 'border-line bg-surface'}`}>
      <p className="text-xs text-ink-soft">{mienne ? 'Ton offre' : conv.acheteur_id === offre.auteur_id ? 'Offre de l\'acheteur' : 'Contre-offre du vendeur'}</p>
      <p className="font-display font-extrabold text-3xl tabular leading-tight mt-0.5">{euro(offre.montant)}</p>
      <p className="text-xs text-ink-soft tabular">
        au lieu de <span className="line-through">{euro(conv.annonce_prix)}</span>{remise > 0 ? `, soit −${remise} %` : ''}
      </p>
      <span className={`inline-block mt-2 text-xs font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>

      {offre.statut === 'en_attente' && !mienne && (
        <div className="flex flex-wrap gap-2 mt-3">
          <button disabled={occupe} onClick={() => onRepondre(offre, 'accepter')} className="btn btn-primary btn-sm">Accepter</button>
          <button disabled={occupe} onClick={() => onRepondre(offre, 'refuser')} className="btn btn-sm">Refuser</button>
          <button disabled={occupe} onClick={onContre} className="btn btn-ghost btn-sm">Contre-offre</button>
        </div>
      )}
      {offre.statut === 'en_attente' && mienne && (
        <button disabled={occupe} onClick={() => onAnnuler(offre)} className="btn btn-ghost btn-sm mt-3 -ml-2">Retirer l'offre</button>
      )}
      {offre.statut === 'acceptee' && jeSuisAcheteur && offre.utilisable && conv.annonce_statut === 'active' && (
        <button onClick={() => onAcheter(offre)} className="btn btn-primary btn-sm mt-3 w-full">Acheter à {euro(offre.montant)}</button>
      )}
      {offre.statut === 'acceptee' && jeSuisAcheteur && !offre.utilisable && (
        <p className="text-xs text-ink-soft mt-2">Délai de 48 h dépassé : fais une nouvelle offre.</p>
      )}
    </div>
  )
}

// ── Composeur d'offre ────────────────────────────────────────────────────────
function ComposeurOffre({ conv, onEnvoyer, onFermer, occupe, contre }) {
  const prix = Number(conv.annonce_prix)
  const min = Math.ceil(prix * (conv.offre_min || 0.4) * 100) / 100
  const [valeur, setValeur] = useState(() => (Math.round(prix * 0.9 * 100) / 100).toFixed(2).replace('.', ','))
  const montant = Number(String(valeur).replace(',', '.'))
  const valide = montant >= min && montant < prix
  const champ = useRef(null)
  useEffect(() => { champ.current?.focus(); champ.current?.select() }, [])
  return (
    <form className="composeur-offre border-t border-line p-4 bg-surface-2"
      onSubmit={(e) => { e.preventDefault(); if (valide) onEnvoyer(montant) }}>
      <div className="flex items-center justify-between mb-2">
        <p className="font-bold">{contre ? 'Proposer une contre-offre' : 'Faire une offre'}</p>
        <button type="button" onClick={onFermer} className="btn btn-ghost btn-sm" aria-label="Fermer">✕</button>
      </div>
      <div className="flex gap-2 flex-wrap mb-3">
        {[5, 10, 15, 20].map((r) => {
          const v = Math.round(prix * (1 - r / 100) * 100) / 100
          return (
            <button key={r} type="button" onClick={() => setValeur(v.toFixed(2).replace('.', ','))}
              className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors cursor-pointer ${
                Math.abs(montant - v) < 0.005 ? 'bg-ink text-surface border-ink' : 'border-line hover:border-ink'}`}>
              −{r} % <span className="tabular font-normal">{euro(v)}</span>
            </button>
          )
        })}
      </div>
      <label htmlFor="offre-montant" className="text-sm font-semibold">Ton prix</label>
      <div className="flex gap-2 mt-1">
        <div className="relative flex-1">
          <input id="offre-montant" ref={champ} inputMode="decimal" value={valeur} onChange={(e) => setValeur(e.target.value)}
            className="field pr-9 font-display font-bold text-lg tabular" aria-describedby="offre-aide" />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-soft font-bold" aria-hidden>€</span>
        </div>
        <button disabled={!valide || occupe} className="btn btn-primary">{occupe ? 'Envoi…' : 'Envoyer l\'offre'}</button>
      </div>
      <p id="offre-aide" className={`text-xs mt-2 ${valeur && !valide ? 'text-down font-semibold' : 'text-ink-soft'}`}>
        Entre {euro(min)} et {euro(prix - 0.01)}. Si l'offre est acceptée, l'acheteur a 48 h pour commander à ce prix.
      </p>
    </form>
  )
}

// ── Le fil d'une conversation ────────────────────────────────────────────────
export function Conversation({ id, token, user, enTete = true, offreAuDepart = false }) {
  const toast = useToast()
  const [conv, setConv] = useState(null)
  const [erreur, setErreur] = useState(null)
  const [texte, setTexte] = useState('')
  const [occupe, setOccupe] = useState(false)
  const [composeur, setComposeur] = useState(offreAuDepart ? 'offre' : null)
  const [achat, setAchat] = useState(null)
  const [confirmerBlocage, setConfirmerBlocage] = useState(false)
  const fil = useRef(null)
  const dernierId = useRef(null)

  const charger = useCallback(() => api(`/api/conversations/${id}`, { token })
    .then((d) => { setConv(d); setErreur(null); window.dispatchEvent(new Event('messages-lus')) })
    .catch((e) => setErreur(e.message)), [id, token])

  useEffect(() => {
    setConv(null); dernierId.current = null
    charger()
    const t = setInterval(() => { if (document.visibilityState === 'visible') charger() }, RAFRAICHISSEMENT)
    return () => clearInterval(t)
  }, [charger])

  // Descend en bas du fil à chaque nouveau message.
  useEffect(() => {
    const dernier = conv?.messages?.at(-1)?.id
    if (dernier && dernier !== dernierId.current) {
      const premier = dernierId.current === null
      dernierId.current = dernier
      requestAnimationFrame(() => fil.current?.scrollTo({ top: fil.current.scrollHeight, behavior: premier ? 'auto' : 'smooth' }))
    }
  }, [conv])

  async function action(fn, succes) {
    setOccupe(true)
    try { await fn(); await charger(); if (succes) toast(succes) }
    catch (e) { toast(e.message, 'error') }
    finally { setOccupe(false) }
  }
  const envoyer = (e) => {
    e?.preventDefault()
    const c = texte.trim()
    if (!c) return
    setTexte('')
    action(() => api(`/api/conversations/${id}/messages`, { token, method: 'POST', body: { contenu: c } }))
  }
  const envoyerOffre = (montant) => action(async () => {
    await api(`/api/conversations/${id}/offres`, { token, method: 'POST', body: { montant } })
    setComposeur(null)
  }, 'Offre envoyée')
  const repondre = (o, act) => action(() => api(`/api/offres/${o.id}/repondre`, { token, method: 'POST', body: { action: act } }),
    act === 'accepter' ? 'Offre acceptée' : 'Offre refusée')
  const annulerOffre = (o) => action(() => api(`/api/offres/${o.id}/annuler`, { token, method: 'POST' }), 'Offre retirée')
  const idAutre = () => (conv.vendeur_id === user?.id ? conv.acheteur_id : conv.vendeur_id)
  const bloquer = () => action(async () => {
    await api(`/api/membres/${idAutre()}/bloquer`, { token, method: 'POST' })
    setConfirmerBlocage(false); setComposeur(null)
  }, 'Membre bloqué')
  const debloquer = () => action(() => api(`/api/membres/${idAutre()}/bloquer`, { token, method: 'DELETE' }), 'Membre débloqué')

  if (erreur && !conv) return <Empty title="Conversation indisponible">{erreur}</Empty>
  if (!conv) return <div className="p-6 grid gap-3"><div className="skeleton h-16" /><div className="skeleton h-24 w-2/3" /><div className="skeleton h-12 w-1/2 ml-auto" /></div>

  const moi = user?.id
  const jeVends = conv.vendeur_id === moi
  const autre = jeVends ? conv.acheteur_pseudo : conv.vendeur_pseudo
  const offres = Object.fromEntries(conv.offres.map((o) => [o.id, o]))
  const enAttente = conv.offres.find((o) => o.statut === 'en_attente')
  const enVente = conv.annonce_statut === 'active'
  // Une seule offre active : la dernière reçue en attente ouvre la contre-offre.
  const peutProposer = enVente && !conv.bloque && !(enAttente && enAttente.auteur_id === moi)

  return (
    <div className="flex flex-col h-full min-h-0">
      {enTete && (
        <a href={`/annonce/${conv.annonce_id}`} className="flex items-center gap-3 p-4 border-b border-line hover:bg-surface-2 transition-colors">
          <ArticleImage src={conv.annonce_image} nom={conv.annonce_nom} alt="" categorie={conv.annonce_categorie} className="w-12 h-14 rounded-lg shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="block font-bold truncate">{conv.annonce_nom}</span>
            <span className="block text-sm text-ink-soft">
              <strong className="text-ink tabular">{euro(conv.annonce_prix)}</strong>
              {!enVente && <>, {conv.annonce_statut === 'vendue' ? 'vendue' : conv.annonce_statut === 'reservee' ? 'réservée' : 'retirée'}</>}
              {', '}{jeVends ? `acheteur : ${autre}` : `vendu par ${autre}`}
            </span>
          </span>
        </a>
      )}

      <div ref={fil} className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-3" aria-live="polite">
        {conv.messages.length === 0 && (
          <div className="m-auto text-center max-w-xs text-ink-soft">
            <p className="font-bold text-ink">Démarre la conversation</p>
            <p className="text-sm mt-1">{jeVends ? 'Réponds à l\'acheteur, ou propose-lui un prix.' : 'Pose une question au vendeur, ou fais-lui une offre.'}</p>
          </div>
        )}
        {conv.messages.map((m, i) => {
          const precedent = conv.messages[i - 1]
          const nouveauJour = !precedent || new Date(precedent.created_at).toDateString() !== new Date(m.created_at).toDateString()
          return (
            <div key={m.id} className="message-entree flex flex-col">
              {nouveauJour && (
                <p className="text-center text-xs text-ink-soft my-2">
                  {new Date(m.created_at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
                </p>
              )}
              {m.type === 'systeme' ? (
                <p className="self-center text-center text-xs font-semibold text-ink-soft bg-surface-2 rounded-full px-3 py-1.5 max-w-[90%]">{m.contenu}</p>
              ) : m.type === 'offre' && offres[m.offre_id] ? (
                <BulleOffre offre={offres[m.offre_id]} conv={conv} moi={moi} occupe={occupe}
                  onRepondre={repondre} onAnnuler={annulerOffre} onContre={() => setComposeur('contre')} onAcheter={setAchat} />
              ) : m.type === 'texte' ? (
                <div className={`max-w-[80%] ${m.auteur_id === moi ? 'self-end' : 'self-start'}`}>
                  <p className={`whitespace-pre-line break-words px-4 py-2.5 rounded-2xl ${
                    m.auteur_id === moi ? 'bg-poke-yellow text-on-accent rounded-br-md' : 'bg-surface-2 rounded-bl-md'}`}>{m.contenu}</p>
                  <p className={`text-[11px] text-ink-soft mt-1 ${m.auteur_id === moi ? 'text-right' : ''}`}>
                    {heure(m.created_at)}{m.auteur_id === moi && m.lu_at ? ', lu' : ''}
                  </p>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {conv.bloque ? (
        <div className="border-t border-line p-4 flex flex-wrap items-center justify-between gap-3 bg-surface-2">
          <p className="text-sm">
            {conv.bloque_par_moi
              ? <>Tu as bloqué <strong>{autre}</strong> : vous ne pouvez plus vous écrire, ni faire d'offre ou d'achat entre vous.</>
              : 'Tu ne peux plus échanger avec ce membre.'}
          </p>
          {conv.bloque_par_moi && <button type="button" onClick={debloquer} disabled={occupe} className="btn btn-sm">Débloquer</button>}
        </div>
      ) : composeur ? (
        <ComposeurOffre conv={conv} occupe={occupe} contre={composeur === 'contre' || jeVends}
          onEnvoyer={envoyerOffre} onFermer={() => setComposeur(null)} />
      ) : (
        <form onSubmit={envoyer} className="border-t border-line p-3 flex items-end gap-2">
          {peutProposer && (
            <button type="button" onClick={() => setComposeur(jeVends ? 'contre' : 'offre')} className="btn btn-sm shrink-0 self-center"
              title={jeVends ? 'Proposer un prix à l\'acheteur' : 'Proposer un prix au vendeur'}>
              {jeVends ? 'Proposer un prix' : 'Faire une offre'}
            </button>
          )}
          <label htmlFor={`msg-${id}`} className="sr-only">Message</label>
          <textarea id={`msg-${id}`} rows={1} value={texte} onChange={(e) => setTexte(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) envoyer(e) }}
            placeholder={`Écris à ${autre}…`} className="field flex-1 resize-none max-h-32 py-2.5" />
          <button disabled={!texte.trim() || occupe} className="btn btn-primary shrink-0" aria-label="Envoyer le message">Envoyer</button>
        </form>
      )}

      {!conv.bloque && (
        <div className="px-4 pb-3 flex flex-wrap items-center justify-end gap-2 text-xs">
          {confirmerBlocage ? (
            <>
              <span className="text-ink-soft">Bloquer {autre} ? Vous ne pourrez plus vous écrire, ni faire d'offre ou d'achat entre vous.</span>
              <button type="button" onClick={() => setConfirmerBlocage(false)} className="btn btn-sm btn-ghost">Annuler</button>
              <button type="button" onClick={bloquer} disabled={occupe} className="btn btn-sm btn-danger">Bloquer</button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmerBlocage(true)} className="text-ink-soft underline underline-offset-2 hover:text-ink cursor-pointer">
              Bloquer {autre}
            </button>
          )}
        </div>
      )}

      {achat && (
        <BuyModal annonce={{ id: conv.annonce_id, nom: conv.annonce_nom, prix: conv.annonce_prix, image_url: conv.annonce_image,
          categorie: conv.annonce_categorie, livraisons: conv.annonce_livraisons, user_id: conv.vendeur_id }}
          offre={achat} token={token} user={user} onClose={() => { setAchat(null); charger() }} onDone={() => charger()} />
      )}
    </div>
  )
}

// ── Tiroir de discussion (page d'annonce) ───────────────────────────────────
// Glisse depuis la droite ; Échap ou le fond le referment.
export function TiroirConversation({ id, token, user, offreAuDepart, onFermer }) {
  const [sortie, setSortie] = useState(false)
  const fermer = useCallback(() => { setSortie(true); setTimeout(onFermer, 150) }, [onFermer])
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') fermer() }
    document.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = '' }
  }, [fermer])
  return createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Conversation avec le vendeur">
      <div className={`tiroir-fond absolute inset-0 bg-nuit/60 ${sortie ? 'en-sortie' : ''}`} onClick={fermer} />
      <aside className={`tiroir absolute inset-y-0 right-0 w-[min(460px,100vw)] bg-surface border-l border-line flex flex-col shadow-[-24px_0_60px_-30px_rgba(0,0,0,.7)] ${sortie ? 'en-sortie' : ''}`}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <p className="font-display font-bold text-lg">Messages</p>
          <div className="flex gap-1">
            <a href={`/messages/${id}`} className="btn btn-ghost btn-sm">Ouvrir en grand</a>
            <button onClick={fermer} className="btn btn-ghost btn-sm" aria-label="Fermer">✕</button>
          </div>
        </div>
        <div className="flex-1 min-h-0"><Conversation id={id} token={token} user={user} offreAuDepart={offreAuDepart} /></div>
      </aside>
    </div>,
    document.body,
  )
}

// ── Page Messages ────────────────────────────────────────────────────────────
// Liste des conversations à gauche, fil à droite. Sur téléphone, l'une ou l'autre.
export default function MessagesPage({ token, user, param, onLogin }) {
  const [liste, setListe] = useState(null)
  const [filtre, setFiltre] = useState('tout')
  const actif = param ? Number(param) : null

  useEffect(() => {
    if (!token) return
    const charger = () => api('/api/conversations', { token }).then(setListe).catch(() => setListe([]))
    charger()
    const t = setInterval(() => { if (document.visibilityState === 'visible') charger() }, RAFRAICHISSEMENT * 2)
    window.addEventListener('messages-lus', charger)
    return () => { clearInterval(t); window.removeEventListener('messages-lus', charger) }
  }, [token])

  if (!token) {
    return <Empty title="Connecte-toi pour voir tes messages" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>Tes discussions avec les acheteurs et les vendeurs apparaissent ici.</Empty>
  }

  const vues = (liste || []).filter((c) => filtre === 'tout' || (filtre === 'achats' ? c.acheteur_id === user?.id : c.vendeur_id === user?.id))

  return (
    <div className="py-6 pb-10">
      <h1 className="text-4xl sm:text-5xl mb-5">Messages</h1>
      <div className="panel overflow-hidden grid md:grid-cols-[minmax(0,22rem)_1fr] h-[calc(100vh-13rem)] min-h-[32rem]">
        <div className={`border-r border-line flex flex-col min-h-0 ${actif ? 'hidden md:flex' : 'flex'}`}>
          <div className="flex gap-1 p-3 border-b border-line" role="group" aria-label="Filtrer">
            {[['tout', 'Tout'], ['achats', 'Mes achats'], ['ventes', 'Mes ventes']].map(([k, l]) => (
              <button key={k} onClick={() => setFiltre(k)} aria-pressed={filtre === k}
                className={`px-3 py-1.5 rounded-full text-sm font-semibold transition-colors cursor-pointer ${filtre === k ? 'bg-ink text-surface' : 'text-ink-soft hover:text-ink'}`}>{l}</button>
            ))}
          </div>
          <ul className="flex-1 min-h-0 overflow-y-auto">
            {liste === null && Array.from({ length: 5 }).map((_, i) => <li key={i} className="p-3"><div className="skeleton h-14" /></li>)}
            {liste && vues.length === 0 && (
              <li className="p-6 text-center text-ink-soft text-sm">
                {filtre === 'tout' ? 'Aucune conversation. Écris à un vendeur depuis une annonce de la Marketplace.' : 'Rien ici pour l\'instant.'}
              </li>
            )}
            {vues.map((c) => {
              const jeVends = c.vendeur_id === user?.id
              const autre = jeVends ? c.acheteur_pseudo : c.vendeur_pseudo
              const d = c.dernier
              const apercu = !d ? 'Nouvelle conversation' : d.type === 'offre' ? 'Offre de prix' : d.contenu
              return (
                <li key={c.id}>
                  <a href={`/messages/${c.id}`} aria-current={actif === c.id ? 'page' : undefined}
                    className={`flex gap-3 p-3 border-b border-line transition-colors ${actif === c.id ? 'bg-surface-2' : 'hover:bg-surface-2'}`}>
                    <ArticleImage src={c.annonce_image} nom={c.annonce_nom} alt="" categorie={c.annonce_categorie} className="w-12 h-14 rounded-lg shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={`truncate ${c.non_lus ? 'font-extrabold' : 'font-semibold'}`}>{autre}</span>
                        <span className="text-xs text-ink-soft shrink-0">{quand(c.updated_at)}</span>
                      </span>
                      <span className="block text-xs text-ink-soft truncate">{c.annonce_nom}, {jeVends ? 'vente' : 'achat'}</span>
                      <span className="flex items-center gap-2">
                        <span className={`text-sm truncate flex-1 ${c.non_lus ? 'text-ink font-semibold' : 'text-ink-soft'}`}>{apercu}</span>
                        {c.non_lus > 0 && <span className="min-w-5 h-5 px-1.5 rounded-full bg-poke-red text-white text-xs font-bold flex items-center justify-center tabular">{c.non_lus}</span>}
                      </span>
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
        </div>
        <div className={`min-h-0 flex-col ${actif ? 'flex' : 'hidden md:flex'}`}>
          {actif ? (
            <>
              <a href="/messages" className="md:hidden px-4 py-2 text-sm font-semibold border-b border-line">← Toutes les conversations</a>
              <div className="flex-1 min-h-0"><Conversation key={actif} id={actif} token={token} user={user} /></div>
            </>
          ) : (
            <div className="m-auto text-center text-ink-soft max-w-xs p-6">
              <p className="font-bold text-ink">Choisis une conversation</p>
              <p className="text-sm mt-1">Tes échanges avec les acheteurs et les vendeurs s'affichent ici, avec les offres en cours.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
