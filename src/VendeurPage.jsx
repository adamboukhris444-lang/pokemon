import { useEffect, useState } from 'react'
import { api, euro, CountUp, Empty, useToast, pseudoOf, confettis, Modal } from './ui.jsx'
import { AnnonceCard, ArticleImage, PALIERS_LOT, useFrais } from './market.jsx'
import { EngagementVideo } from './SecuritePage.jsx'
import SuiviColis from './SuiviColis.jsx'
import ModifierAnnonce from './ModifierAnnonce.jsx'
import { BadgePaiement, SuiteAchat, SuiteVente, AlertesPanel, BoutonAvis, CompteStripe, useRetourStripe, allerPayer } from './Confiance.jsx'

const STATUT_VENTE = {
  en_attente: { label: 'À confirmer', cls: 'bg-[#fff4cc] text-[#7a5b00]' },
  conclue: { label: 'Conclue', cls: 'bg-[#e1f5ea] text-[#0f6b41]' },
  annulee: { label: 'Annulée', cls: 'bg-surface-2 text-ink-soft' },
}

function Onboarding({ user, token, onActivated }) {
  const toast = useToast()
  const [form, setForm] = useState({ pseudo: user?.pseudo || '', ville: '', bio: '', charte: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      await api('/api/vendeur/activer', { token, method: 'POST', body: form })
      toast('Profil vendeur activé')
      onActivated()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <section className="grid lg:grid-cols-[1fr_420px] gap-8 items-start">
      <div className="pt-2">
        <h1 className="text-4xl sm:text-5xl">Vends ta collection</h1>
        <p className="text-ink-soft mt-3 max-w-lg text-lg">
          Active ton profil vendeur pour mettre en vente tes cartes et tes produits scellés auprès des autres membres.
        </p>
        <ol className="mt-8 space-y-5 max-w-lg">
          {[
            ['Publie depuis ta collection', 'Choisis un article que tu possèdes : nom, extension et image sont repris automatiquement, avec la cote actuelle de la Bourse pour fixer ton prix.'],
            ['Reçois des commandes', 'Un membre réserve ton article. Tu t\'organises avec lui pour le paiement et l\'envoi, puis tu confirmes la vente.'],
            ['Fais vivre la Bourse', 'Chaque vente confirmée devient une cote publique, et elle est retirée de ta collection avec sa plus-value réalisée.'],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-4">
              <span className="w-9 h-9 shrink-0 rounded-full bg-nuit text-poke-yellow font-display font-extrabold flex items-center justify-center">{i + 1}</span>
              <div><p className="font-bold">{t}</p><p className="text-ink-soft text-sm mt-0.5">{d}</p></div>
            </li>
          ))}
        </ol>
      </div>

      <form onSubmit={submit} className="panel p-6 flex flex-col gap-4 shadow-[0_20px_50px_-30px_rgba(20,33,61,.5)]">
        <h2 className="text-xl font-bold">Ton profil vendeur</h2>
        <div>
          <label className="block text-sm font-semibold mb-1.5" htmlFor="v-pseudo">Pseudo affiché sur tes annonces</label>
          <input id="v-pseudo" className="field" value={form.pseudo} onChange={set('pseudo')} required minLength={3} maxLength={50} />
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1.5" htmlFor="v-ville">Ville <span className="font-normal text-ink-soft">(facultatif)</span></label>
          <input id="v-ville" className="field" value={form.ville} onChange={set('ville')} placeholder="Utile pour une remise en main propre" />
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1.5" htmlFor="v-bio">Présentation <span className="font-normal text-ink-soft">(facultatif)</span></label>
          <textarea id="v-bio" className="field resize-none" rows={3} value={form.bio} onChange={set('bio')} placeholder="Collectionneur depuis 1999, envois en sleeve et toploader." />
        </div>
        <label className="flex gap-3 items-start text-sm cursor-pointer">
          <input type="checkbox" checked={form.charte} onChange={set('charte')} className="mt-1 w-4 h-4 accent-ink" />
          <span>Je m'engage à décrire honnêtement l'état de mes articles, à honorer les commandes que je confirme et à n'en confirmer une qu'après accord avec l'acheteur.</span>
        </label>
        {error && <p className="text-down text-sm font-semibold">{error}</p>}
        <button type="submit" disabled={busy || !form.charte} className="btn btn-primary">{busy ? 'Activation…' : 'Activer mon profil vendeur'}</button>
      </form>
    </section>
  )
}

const LIBELLES = { lettre_suivie: 'lettre suivie', point_relais: 'point relais', colissimo: 'Colissimo suivi', main_propre: 'remise en main propre' }
const libelleLivraison = (id) => LIBELLES[id] || id

// Échéance du vendeur (calculée par le serveur) : passé ce moment, la commande
// est annulée et l'acheteur remboursé automatiquement.
function DateLimite({ v, role }) {
  const l = v.date_limite
  if (!l) return null
  const quand = new Date(l.le)
  const reste = quand - Date.now()
  const urgent = reste < 86400000
  const date = quand.toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  const texte = role === 'vendeur'
    ? `${l.action === 'confirmer' ? 'Confirme cette vente' : 'Envoie l\'article au centre'} avant le ${date}, sinon elle sera annulée et l'acheteur remboursé.`
    : `Le vendeur a jusqu'au ${date} pour ${l.action === 'confirmer' ? 'confirmer la vente' : 'envoyer l\'article'}. Sinon, tu es remboursé automatiquement.`
  return <p className={`text-sm mt-2 ${urgent && role === 'vendeur' ? 'text-down font-semibold' : 'text-ink-soft'}`}>{texte}</p>
}

// Réductions accordées sur les lots (comme sur Vinted) : plus l'acheteur prend
// d'articles, plus il économise. Elles s'appliquent au prix de chaque article.
function ReductionsLot({ token, valeur, onChange }) {
  const toast = useToast()
  const initial = () => Object.fromEntries(PALIERS_LOT.map((n) => [n, valeur?.[n] ? String(valeur[n]) : '']))
  const [r, setR] = useState(initial)
  const [busy, setBusy] = useState(false)
  useEffect(() => setR(initial()), [JSON.stringify(valeur)]) // eslint-disable-line react-hooks/exhaustive-deps
  const modifie = PALIERS_LOT.some((n) => Number(r[n] || 0) !== Number(valeur?.[n] || 0))
  async function enregistrer(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const reductions = Object.fromEntries(PALIERS_LOT.map((n) => [n, Number(r[n] || 0)]))
      await api('/api/vendeur/reductions-lot', { token, method: 'PATCH', body: { reductions } })
      toast('Réductions sur les lots enregistrées'); onChange()
    } catch (err) { toast(err.message, 'error') } finally { setBusy(false) }
  }
  return (
    <form onSubmit={enregistrer} className="panel p-5">
      <div className="flex flex-col sm:flex-row sm:items-end gap-4">
        <div className="flex-1">
          <p className="font-bold">📦 Réductions sur les lots</p>
          <p className="text-sm text-ink-soft mt-0.5">Les acheteurs réunissent plusieurs de tes articles dans un seul colis. Une réduction les pousse à en prendre plus. Laisse vide pour ne rien accorder.</p>
        </div>
        <div className="flex gap-2 items-end">
          {PALIERS_LOT.map((n) => (
            <label key={n} className="flex flex-col gap-1 w-20">
              <span className="text-xs font-semibold text-ink-soft">{n} articles{n === PALIERS_LOT[PALIERS_LOT.length - 1] ? ' et +' : ''}</span>
              <span className="relative">
                <input type="number" min="0" max="50" inputMode="numeric" placeholder="0" value={r[n]}
                  onChange={(e) => setR((x) => ({ ...x, [n]: e.target.value }))} className="field w-full pr-7 tabular" />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-ink-soft">%</span>
              </span>
            </label>
          ))}
          <button type="submit" disabled={busy || !modifie} className="btn btn-primary">Enregistrer</button>
        </div>
      </div>
    </form>
  )
}

// Mode vacances : les annonces disparaissent de la marketplace et ne
// s'achètent plus, sans rien supprimer. Le mode s'arrête seul après la date de retour.
const dateLongue = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
const aujourdhuiIso = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10) }

function ModeVacances({ token, vendeur, onChange }) {
  const toast = useToast()
  const [retour, setRetour] = useState(vendeur.vacances_retour || '')
  const [busy, setBusy] = useState(false)
  useEffect(() => setRetour(vendeur.vacances_retour || ''), [vendeur.vacances_retour])
  async function enregistrer(actif) {
    setBusy(true)
    try {
      await api('/api/vendeur/vacances', { token, method: 'PATCH', body: { en_vacances: actif, retour: actif ? retour || null : null } })
      toast(actif ? 'Mode vacances activé : tes annonces sont masquées' : 'Bon retour ! Tes annonces sont de nouveau en ligne')
      onChange()
    } catch (err) { toast(err.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div className="panel p-5 mt-4">
      <div className="flex flex-col sm:flex-row sm:items-end gap-4">
        <div className="flex-1">
          <p className="font-bold">🏖️ Mode vacances</p>
          <p className="text-sm text-ink-soft mt-0.5">
            {vendeur.en_vacances
              ? <>Actif{vendeur.vacances_retour ? <> jusqu'au <strong className="text-ink">{dateLongue(vendeur.vacances_retour)}</strong> inclus</> : ''}. Tes annonces sont masquées et personne ne peut les acheter ni te faire d'offre.</>
              : 'Tu t\'absentes ? Tes annonces sont masquées le temps de ton absence, sans rien supprimer. Les commandes déjà passées restent à traiter.'}
          </p>
        </div>
        <div className="flex gap-2 items-end">
          {!vendeur.en_vacances && (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-ink-soft">Retour le (facultatif)</span>
              <input type="date" min={aujourdhuiIso()} value={retour} onChange={(e) => setRetour(e.target.value)} className="field" />
            </label>
          )}
          {vendeur.en_vacances
            ? <button type="button" disabled={busy} onClick={() => enregistrer(false)} className="btn btn-primary">Je suis de retour</button>
            : <button type="button" disabled={busy} onClick={() => enregistrer(true)} className="btn">Partir en vacances</button>}
        </div>
      </div>
    </div>
  )
}

// Boost payant, comme sur Vinted : l'annonce passe en tête de la Marketplace
// pendant la durée choisie, avec la mention « Sponsorisée ».
const dateCourte = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
const estBoostee = (a) => a.boost_jusqu_a && new Date(a.boost_jusqu_a) > new Date()

function BoostModal({ annonce, token, onClose }) {
  const toast = useToast()
  const formules = useFrais()?.boosts || []
  const [choix, setChoix] = useState(null)
  const [busy, setBusy] = useState(false)
  const choisie = choix || formules.find((f) => f.conseille)?.id || formules[0]?.id
  async function payer() {
    setBusy(true)
    try {
      const { url } = await api(`/api/annonces/${annonce.id}/booster`, { token, method: 'POST', body: { formule: choisie } })
      window.location.href = url
    } catch (e) { toast(e.message, 'error'); setBusy(false) }
  }
  return (
    <Modal open={!!annonce} onClose={onClose} title="Booster l'annonce">
      {annonce && (
        <>
          <p className="text-ink-soft mb-4">
            <strong className="text-ink">{annonce.nom}</strong> passe en tête de la Marketplace, avant les autres annonces,
            avec la mention « Sponsorisée ». Plus de monde la voit, tu vends plus vite.
          </p>
          {estBoostee(annonce) && (
            <p className="rounded-2xl bg-screen px-4 py-3 text-sm mb-4">Déjà boostée jusqu'au {dateCourte(annonce.boost_jusqu_a)} : la nouvelle durée s'ajoute à la suite.</p>
          )}
          <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Durée du boost">
            {formules.map((f) => (
              <button key={f.id} type="button" role="radio" aria-checked={choisie === f.id} onClick={() => setChoix(f.id)}
                className={`relative rounded-2xl border-2 p-4 text-left cursor-pointer transition-colors ${choisie === f.id ? 'border-ink bg-surface-2' : 'border-line hover:border-ink-soft'}`}>
                {f.conseille && <span className="absolute -top-2.5 right-3 text-[11px] font-bold px-2 py-0.5 rounded-full bg-poke-yellow text-on-accent">Conseillé</span>}
                <span className="block font-semibold">{f.label}</span>
                <span className="block font-display font-extrabold text-2xl tabular mt-1">{euro(f.prix)}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-ink-soft mt-3">Paiement unique par carte, sans abonnement. Le boost démarre dès le paiement confirmé.</p>
          <div className="flex gap-3 justify-end mt-6">
            <button type="button" onClick={onClose} className="btn">Annuler</button>
            <button type="button" onClick={payer} disabled={busy || !choisie} className="btn btn-primary">
              {busy ? 'Ouverture du paiement…' : `Payer ${euro(formules.find((f) => f.id === choisie)?.prix || 0)}`}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

function VenteRow({ v, role, onConfirm, onCancel, busy, adresse, onExpedier, onRecu, onAction, onPayer, totalLot }) {
  const st = STATUT_VENTE[v.statut]
  const [engagement, setEngagement] = useState(false)
  const autre = role === 'vendeur' ? v.acheteur_pseudo || v.acheteur_email?.split('@')[0] : v.vendeur_pseudo
  return (
    <li className="rise panel p-4 flex flex-col sm:flex-row gap-4 sm:items-center">
      <ArticleImage src={v.image_url} nom={v.nom} alt="" categorie={v.categorie} className="w-14 h-16 rounded-lg bg-screen shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-bold">{v.nom}</p>
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
          <BadgePaiement v={v} role={role} />
          {v.lot_id && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-screen border border-line" title="Commandé avec d'autres articles du même vendeur">📦 Lot n° {v.lot_id}</span>}
        </div>
        <p className="text-sm text-ink-soft">
          {role === 'vendeur' ? 'Acheteur' : 'Vendeur'} : <strong className="text-ink">{autre}</strong>
          {role === 'vendeur' && v.statut === 'en_attente' && v.acheteur_email && <>, <a className="underline" href={`mailto:${v.acheteur_email}`}>{v.acheteur_email}</a></>}
          , le {new Date(v.created_at).toLocaleDateString('fr-FR')}
        </p>
        {v.message && <p className="text-sm mt-1.5 bg-screen rounded-xl px-3 py-2">« {v.message} »</p>}
        {v.lot_id && role === 'vendeur' && v.statut !== 'annulee' && (
          <p className="text-xs mt-1.5 text-ink-soft">Envoie tous les articles du lot n° {v.lot_id} dans le même colis, avec le même numéro de suivi.</p>
        )}
        <SuiviColis v={v} role={role} adresse={adresse} busy={busy} onExpedier={onExpedier} onRecu={onRecu} />
        {role === 'acheteur' ? <SuiteAchat v={v} busy={busy} onAction={onAction} /> : <SuiteVente v={v} busy={busy} onAction={onAction} />}
        {v.statut === 'conclue' && !v.etape && (
          <p className="text-xs mt-1.5 text-ink-soft">
            {role === 'vendeur'
              ? <>Remise en main propre : vérifiez l'article ensemble sur place.</>
              : <>Remise en main propre : vérifiez l'article ensemble sur place, avant de vous séparer.</>}
            {' '}<a href="/securite" className="underline hover:text-ink">Règles de sécurité</a>
          </p>
        )}
        {v.paiement === 'a_payer' && (
          <p className="text-sm mt-2 text-ink-soft">{role === 'vendeur'
            ? 'L\'acheteur n\'a pas encore payé. Sans paiement d\'ici une trentaine de minutes, la commande est annulée et l\'annonce remise en vente.'
            : 'Paye ta commande pour que le vendeur puisse la confirmer. Sans paiement d\'ici une trentaine de minutes, elle est annulée.'}</p>
        )}
        <DateLimite v={v} role={role} />
        {role === 'vendeur' && v.statut === 'en_attente' && v.paiement !== 'a_payer' && (
          <div className="mt-3"><EngagementVideo action="confirmer" id={`engagement-vente-${v.id}`} checked={engagement} onChange={setEngagement} /></div>
        )}
      </div>
      <div className="sm:text-right shrink-0">
        {role === 'vendeur' ? (
          <>
            <p className="text-xs text-ink-soft">Tu reçois</p>
            <p className="font-display font-extrabold text-xl tabular leading-tight">{euro(v.prix)}</p>
            {v.prix_annonce && Number(v.prix_annonce) !== Number(v.prix) && <p className="text-xs text-ink-soft tabular"><span className="line-through">{euro(v.prix_annonce)}</span>, réduction de lot</p>}
            {v.mode_livraison && <p className="text-xs text-ink-soft">Envoi : {libelleLivraison(v.mode_livraison)}</p>}
          </>
        ) : (
          <>
            <p className="text-xs text-ink-soft">Total payé</p>
            <p className="font-display font-extrabold text-xl tabular leading-tight">{euro(v.total ?? v.prix)}</p>
            {v.total && <p className="text-xs text-ink-soft tabular">dont {euro(v.frais_port)} de port et {euro(v.commission)} de protection</p>}
          </>
        )}
      </div>
      {v.statut === 'en_attente' && (
        <div className="flex gap-2">
          {role === 'acheteur' && v.paiement === 'a_payer' && (
            <button onClick={() => onPayer(v)} disabled={busy} className="btn btn-primary btn-sm">{totalLot ? `Payer le lot (${euro(totalLot)})` : `Payer ${euro(v.total ?? v.prix)}`}</button>
          )}
          {role === 'vendeur' && v.paiement !== 'a_payer' && (
            <button onClick={() => onConfirm(v)} disabled={busy || !engagement} className="btn btn-primary btn-sm">Confirmer la vente</button>
          )}
          <button onClick={() => onCancel(v)} disabled={busy} className="btn btn-sm">
            {role === 'vendeur' ? 'Refuser' : v.lot_id && v.paiement === 'a_payer' ? 'Annuler le lot' : 'Annuler'}
          </button>
        </div>
      )}
    </li>
  )
}

export default function VendeurPage({ user, token, vendeur, onVendeurChange, onPublish, onMarketplace }) {
  const toast = useToast()
  const isVendeur = vendeur?.is_vendeur
  const [tab, setTab] = useState(() => {
    const chemin = window.location.pathname
    if (chemin.includes('alertes')) return 'alertes'
    if (chemin.includes('achats')) return 'achats'
    if (chemin.includes('annonces') && isVendeur) return 'annonces'
    return isVendeur ? 'commandes' : 'achats'
  })
  const [cleCompte, setCleCompte] = useState(0)
  const [ventes, setVentes] = useState({ ventes: [], achats: [] })
  const [annonces, setAnnonces] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  // Le squelette ne s'affiche qu'au premier chargement : après une action, la liste se met à jour sur place.
  function load() {
    Promise.all([
      api('/api/ventes/mes', { token }),
      isVendeur ? api('/api/annonces/mes', { token }) : Promise.resolve([]),
    ])
      .then(([v, a]) => { setVentes(v); setAnnonces(a) })
      .catch((e) => toast(e.message, 'error'))
      .finally(() => setLoading(false))
  }
  useEffect(load, [isVendeur])

  // Retour du paiement d'un boost : on vérifie auprès du serveur, puis on recharge.
  const [aBooster, setABooster] = useState(null)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const boost = q.get('boost'), id = q.get('boost_id')
    if (!boost) return
    window.history.replaceState(null, '', window.location.pathname)
    if (boost === 'annule') return toast('Paiement du boost annulé : rien n\'a été débité.', 'error')
    if (/^\d+$/.test(id || '')) {
      api(`/api/boosts/${id}/verifier`, { token, method: 'POST' })
        .then((r) => { toast(r.statut === 'paye' ? `Annonce boostée jusqu'au ${dateCourte(r.fin)} 🚀` : 'Paiement du boost en cours de validation'); load() })
        .catch((e) => toast(e.message, 'error'))
    }
  }, [])
  useEffect(() => {
    if (!isVendeur) return
    setTab(window.location.pathname.includes('annonces') ? 'annonces' : /alertes|achats/.test(window.location.pathname) ? (t) => t : 'commandes')
  }, [isVendeur])
  useRetourStripe(token, { onPaye: () => { load(); onVendeurChange() }, onCompte: () => setCleCompte((n) => n + 1) })

  // Renvoie true si l'action a réussi (les fenêtres ne se ferment qu'à ce moment-là).
  async function act(path, okMsg, body) {
    setBusy(true)
    try {
      await api(path, { token, method: 'POST', body })
      if (path.endsWith('/confirmer') || path.endsWith('/recu')) confettis(window.innerWidth / 2, window.innerHeight / 3)
      toast(okMsg)
      load(); onVendeurChange()
      return true
    } catch (e) { toast(e.message, 'error'); return false } finally { setBusy(false) }
  }

  async function patchAnnonce(a, body, okMsg) {
    try {
      const upd = await api(`/api/annonces/${a.id}`, { token, method: 'PATCH', body })
      setAnnonces((list) => list.map((x) => (x.id === a.id ? { ...x, ...upd } : x)))
      toast(okMsg); onVendeurChange()
    } catch (e) { toast(e.message, 'error') }
  }

  // Fenêtres du site (et non celles du navigateur) pour supprimer et modifier une annonce.
  const [aSupprimer, setASupprimer] = useState(null)
  const [aModifier, setAModifier] = useState(null)

  async function supprimer(a) {
    setASupprimer(null)
    try {
      await api(`/api/annonces/${a.id}`, { token, method: 'DELETE' })
      setAnnonces((list) => list.filter((x) => x.id !== a.id))
      toast('Annonce supprimée'); onVendeurChange()
    } catch (e) { toast(e.message, 'error') }
  }


  if (!user) return null
  if (!vendeur) return <div className="py-10"><div className="skeleton h-72" /></div>

  const enAttente = ventes.ventes.filter((v) => v.statut === 'en_attente')
  // Un lot se paie en une fois : le bouton affiche le total de tous ses articles à payer.
  const lotAPayer = (lotId) => ventes.achats
    .filter((x) => x.lot_id === lotId && x.paiement === 'a_payer' && x.statut === 'en_attente')
    .reduce((s, x) => s + Number(x.total ?? x.prix), 0)
  const tabs = [
    ...(isVendeur ? [['commandes', 'Commandes reçues', enAttente.length], ['annonces', 'Mes annonces', annonces.filter((a) => a.statut === 'active').length]] : []),
    ['achats', 'Mes achats', ventes.achats.filter((v) => v.statut === 'en_attente').length],
    ['alertes', 'Mes alertes', vendeur.nb_alertes || 0],
  ]

  return (
    <div className="py-8 pb-16">
      {!isVendeur && <Onboarding user={vendeur} token={token} onActivated={onVendeurChange} />}

      {isVendeur && (
        <>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div>
              <h1 className="text-4xl sm:text-5xl">Espace vendeur</h1>
              <p className="text-ink-soft mt-2">
                {pseudoOf(vendeur)}{vendeur.vendeur_ville ? `, ${vendeur.vendeur_ville}` : ''}, vendeur depuis le {new Date(vendeur.vendeur_depuis).toLocaleDateString('fr-FR')}
              </p>
            </div>
            <div className="flex gap-2 flex-wrap self-start md:self-auto">
              <BoutonAvis vendeurId={vendeur.id} pseudo={pseudoOf(vendeur)} note={vendeur.note_moyenne} nb={vendeur.nb_avis} />
              <button onClick={onPublish} className="btn btn-primary">Publier une annonce</button>
            </div>
          </div>
          {vendeur.en_vacances && (
            <p className="rounded-2xl bg-poke-yellow text-on-accent px-4 py-3 text-sm font-semibold mb-6">
              🏖️ Mode vacances actif{vendeur.vacances_retour ? ` jusqu'au ${dateLongue(vendeur.vacances_retour)}` : ''} : tes annonces sont masquées de la marketplace. Tu peux le couper en bas de cette page.
            </p>
          )}
        </>
      )}

      <div className={`flex gap-1 border-b border-line mb-6 overflow-x-auto overflow-y-hidden ${!isVendeur ? 'mt-14' : ''}`} role="tablist">
        {tabs.map(([id, label, n]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`relative px-4 py-3 font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              tab === id ? 'text-ink' : 'text-ink-soft hover:text-ink'}`}>
            {label}
            {n > 0 && <span className={`ml-2 text-xs rounded-full px-1.5 py-0.5 tabular ${id === 'annonces' ? 'bg-screen text-ink-soft' : 'bg-poke-red text-white'}`}>{n}</span>}
            {tab === id && <span className="absolute left-2 right-2 -bottom-px h-[3px] rounded-full bg-ink pop" />}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid gap-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-24" />)}</div>
      ) : tab === 'commandes' ? (
        ventes.ventes.length === 0 ? (
          <Empty title="Aucune commande pour l'instant">Quand un membre achète l'un de tes articles, sa commande apparaît ici pour que tu la confirmes.</Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {ventes.ventes.map((v, i) => (
              <VenteRow key={v.id} v={v} role="vendeur" busy={busy} adresse={ventes.adresse_verification} onAction={act}
                onExpedier={(x, suivi) => act(`/api/ventes/${x.id}/expedier`, 'Envoi enregistré : PokeStars attend ton colis', { suivi })}
                onConfirm={(x) => act(`/api/ventes/${x.id}/confirmer`, `Vente confirmée : ${euro(x.prix)} inscrits à la Bourse`, { engagement_video: true })}
                onCancel={(x) => act(`/api/ventes/${x.id}/annuler`, 'Commande refusée, l\'annonce est de nouveau en ligne')} />
            ))}
          </ul>
        )
      ) : tab === 'annonces' ? (
        annonces.length === 0 ? (
          <Empty title="Tu n'as encore rien mis en vente" action={<button onClick={onPublish} className="btn btn-primary">Publier une annonce</button>}>
            Choisis un article de ta collection : la Bourse t'indique son cours actuel.
          </Empty>
        ) : (
          <div className="grid sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-5">
            {annonces.map((a, i) => (
              <AnnonceCard key={a.id} a={{ ...a, pseudo: null }} index={i} showStatut footer={
                <div className="flex gap-2 flex-wrap pt-2 border-t border-line mt-1">
                  <p className="w-full text-xs text-ink-soft tabular" title="Vues de membres et visiteurs (une par personne et par jour), et favoris">
                    👁 {a.nb_vues || 0} vue{a.nb_vues > 1 ? 's' : ''} · ♥ {a.nb_favoris || 0} favori{a.nb_favoris > 1 ? 's' : ''}
                  </p>
                  {a.statut === 'active' && <>
                    {estBoostee(a) && <p className="w-full text-xs font-semibold text-up">🚀 Boostée jusqu'au {dateCourte(a.boost_jusqu_a)}</p>}
                    <button onClick={() => setABooster(a)} className="btn btn-sm btn-primary w-full">{estBoostee(a) ? '🚀 Prolonger le boost' : '🚀 Booster'}</button>
                    <button onClick={() => setAModifier(a)} className="btn btn-sm flex-1">Modifier</button>
                    <button onClick={() => patchAnnonce(a, { statut: 'retiree' }, 'Annonce retirée de la vente')} className="btn btn-sm btn-ghost">Retirer</button>
                  </>}
                  {a.statut === 'retiree' && <>
                    <button onClick={() => patchAnnonce(a, { statut: 'active' }, 'Annonce remise en vente')} className="btn btn-sm flex-1">Remettre en vente</button>
                    <button onClick={() => setAModifier(a)} className="btn btn-sm">Modifier</button>
                  </>}
                  {a.statut === 'reservee' && <button onClick={() => setTab('commandes')} className="btn btn-sm btn-primary flex-1">Répondre à la commande</button>}
                  {a.statut !== 'reservee' && a.statut !== 'vendue' && <button onClick={() => setASupprimer(a)} className="btn btn-sm btn-danger">Supprimer</button>}
                </div>
              } />
            ))}
          </div>
        )
      ) : tab === 'alertes' ? (
        <AlertesPanel token={token} onVu={onVendeurChange} />
      ) : (
        ventes.achats.length === 0 ? (
          <Empty title="Aucun achat" action={<button onClick={onMarketplace} className="btn btn-primary">Parcourir la marketplace</button>}>
            Les articles que tu commandes sur la marketplace apparaissent ici avec leur statut.
          </Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {ventes.achats.map((v) => (
              <VenteRow key={v.id} v={v} role="acheteur" busy={busy} onAction={act}
                totalLot={v.lot_id && v.paiement === 'a_payer' ? lotAPayer(v.lot_id) : null}
                onPayer={(x) => { setBusy(true); allerPayer(x.id, token).catch((e) => { toast(e.message, 'error'); setBusy(false) }) }}
                onRecu={(x) => act(`/api/ventes/${x.id}/recu`, 'Réception confirmée')}
                onCancel={(x) => act(`/api/ventes/${x.id}/annuler`, x.lot_id && x.paiement === 'a_payer' ? 'Lot annulé' : 'Commande annulée')} />
            ))}
          </ul>
        )
      )}
      {/* Sous la liste : chiffres, paiements et réglages du vendeur. On vient d'abord ici pour ses annonces et ses commandes. */}
      {isVendeur && (
        <section className="mt-14 pt-8 border-t border-line">
          <h2 className="text-2xl mb-5">Mon activité de vendeur</h2>
            <CompteStripe key={cleCompte} token={token} />
            {vendeur.plafond && (
              <p className="rounded-2xl bg-screen px-4 py-3 text-sm mb-5">
                <strong>Nouveau vendeur :</strong> tes annonces sont limitées à {euro(vendeur.plafond, 0)} jusqu'à ta {vendeur.ventes_pour_lever_plafond}ᵉ vente finalisée
                ({vendeur.nb_finalisees || 0}/{vendeur.ventes_pour_lever_plafond}). Ce plafond protège les acheteurs et se lève tout seul.
              </p>
            )}
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
              {[
                ['Chiffre d\'affaires', <CountUp value={vendeur.chiffre} format={(n) => euro(n, 0)} />],
                ['Ventes conclues', <CountUp value={vendeur.nb_ventes} />],
                ['Annonces en ligne', <CountUp value={vendeur.nb_actives} />],
                ['Commandes à confirmer', <CountUp value={vendeur.nb_en_attente} />],
                ['Paiements reçus', <CountUp value={vendeur.solde_verse} format={(n) => euro(n, 0)} />, 'Versés après confirmation de réception'],
                ['En séquestre', <CountUp value={vendeur.solde_bloque} format={(n) => euro(n, 0)} />, 'Bloqués jusqu\'à la réception par l\'acheteur'],
              ].map(([label, val, aide], i) => (
                <div key={label} className={`rounded-[20px] p-5 ${i === 3 && vendeur.nb_en_attente > 0 ? 'bg-poke-yellow text-on-accent' : 'panel'}`}>
                  <p className="text-sm text-ink-soft">{label}</p>
                  <p className="font-display font-extrabold text-3xl mt-1">{val}</p>
                  {aide && <p className="text-xs text-ink-soft mt-1">{aide}</p>}
                </div>
              ))}
            </div>
            <ReductionsLot token={token} valeur={vendeur.reductions_lot} onChange={onVendeurChange} />
            <ModeVacances token={token} vendeur={vendeur} onChange={onVendeurChange} />
        </section>
      )}

      <Modal open={!!aSupprimer} onClose={() => setASupprimer(null)} title="Supprimer l'annonce ?">
        {aSupprimer && (
          <>
            <p className="text-ink-soft">
              « <strong className="text-ink">{aSupprimer.nom}</strong> » disparaîtra de la marketplace. L'article reste dans ta collection.
            </p>
            <div className="flex gap-3 justify-end mt-6">
              <button onClick={() => setASupprimer(null)} className="btn">Garder l'annonce</button>
              <button onClick={() => supprimer(aSupprimer)} className="btn bg-down text-white border-down hover:bg-down hover:opacity-90">Supprimer l'annonce</button>
            </div>
          </>
        )}
      </Modal>

      <BoostModal annonce={aBooster} token={token} onClose={() => setABooster(null)} />

      <ModifierAnnonce annonce={aModifier} token={token} onClose={() => setAModifier(null)}
        onSaved={(upd) => { setAnnonces((list) => list.map((x) => (x.id === upd.id ? { ...x, ...upd } : x))); setAModifier(null); onVendeurChange() }} />
    </div>
  )
}
