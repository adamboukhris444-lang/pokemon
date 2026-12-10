import { useEffect, useState } from 'react'
import { api, confettisSur, Empty, PageHeader, Segmented, Stat, euro, useToast } from './ui.jsx'
import { ArticleImage } from './market.jsx'
import { CompteStripe } from './Confiance.jsx'
import { naviguer } from './route.js'

// Mon portefeuille : l'argent de mes ventes (versé, en séquestre, en virement),
// mes achats et remboursements, et l'historique de tous les mouvements.

// Libellé, couleur et signe d'un mouvement selon le côté (vente ou achat) et l'état du paiement.
function etatMouvement(m) {
  if (m.sens === 'vente') {
    switch (m.paiement) {
      case 'a_payer': return { label: 'Attente du paiement de l\'acheteur', ton: 'neutre', montant: m.prix, signe: '' }
      case 'bloque': return { label: 'En séquestre jusqu\'à la réception', ton: 'attente', montant: m.prix, signe: '+' }
      case 'libere': return m.par_stripe && !m.vire
        ? { label: 'Virement en cours', ton: 'attente', montant: m.prix, signe: '+' }
        : { label: 'Versé', ton: 'up', montant: m.prix, signe: '+' }
      case 'rembourse': return { label: 'Annulée, acheteur remboursé', ton: 'barre', montant: m.prix, signe: '' }
      default: return { label: 'En cours', ton: 'neutre', montant: m.prix, signe: '' }
    }
  }
  switch (m.paiement) {
    case 'a_payer': return { label: 'À payer', ton: 'neutre', montant: m.total, signe: '' }
    case 'bloque': return { label: 'Payé, protégé par le séquestre', ton: 'down', montant: m.total, signe: '−' }
    case 'libere': return { label: 'Payé', ton: 'down', montant: m.total, signe: '−' }
    case 'rembourse': return { label: 'Remboursé', ton: 'up', montant: m.total, signe: '+' }
    default: return { label: 'En cours', ton: 'neutre', montant: m.total, signe: '' }
  }
}

const TON = {
  up: 'text-up',
  down: 'text-ink',
  attente: 'text-[#b26a00]',
  neutre: 'text-ink-soft',
  barre: 'text-ink-soft line-through',
}
const PASTILLE = {
  up: 'bg-[#e1f5ea] text-[#0f6b41]',
  down: 'bg-surface text-ink-soft',
  attente: 'bg-[#fff1d6] text-[#8a5200]',
  neutre: 'bg-surface text-ink-soft',
  barre: 'bg-surface text-ink-soft',
}

const STATUT_VIREMENT = { paid: 'Arrivé', pending: 'En route', in_transit: 'En route', failed: 'Échoué', canceled: 'Annulé' }

// Carte « Retirer l'argent » : l'argent disponible sur le compte Stripe du vendeur, viré vers son IBAN en un clic.
// Sans compte de paiement, le bouton mène à l'inscription Stripe (ou à l'activation du profil vendeur).
function Encaisser({ token, user, solde, onEncaisse }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [ok, setOk] = useState(null)
  if (!solde) {
    async function configurer() {
      if (!user?.is_vendeur) { naviguer('/vendeur'); return }
      setBusy(true)
      try { const { url } = await api('/api/stripe/compte/inscription', { token, method: 'POST' }); window.location.href = url }
      catch (err) { toast(err.message, 'error'); setBusy(false) }
    }
    return (
      <section className="rise panel p-5 sm:p-6 mb-5 flex flex-col md:flex-row md:items-center gap-5">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-ink-soft">Disponible à retirer</p>
          <p className="font-display font-extrabold text-4xl sm:text-5xl tabular mt-1">{euro(0)}</p>
          <p className="text-sm text-ink-soft mt-2">
            Pour retirer l'argent de tes ventes vers ton compte bancaire, configure ton compte de paiement :
            Stripe vérifie ton identité et ton IBAN (5 minutes).
          </p>
        </div>
        <button onClick={configurer} disabled={busy}
          className="btn btn-primary text-base px-7 py-3.5 self-start md:self-center">
          {busy ? 'Ouverture…' : 'Retirer l\'argent'}
        </button>
      </section>
    )
  }
  if (solde.erreur) return <p className="panel p-4 text-down font-semibold mb-5">Solde Stripe illisible : {solde.erreur}</p>
  const dispo = Number(solde.disponible) || 0
  const arrivee = Number(solde.en_arrivee) || 0

  async function encaisser(e) {
    const bouton = e.currentTarget
    setBusy(true)
    try {
      const r = await api('/api/portefeuille/encaisser', { token, method: 'POST' })
      setOk(r)
      confettisSur(bouton)
      toast(`${euro(r.montant)} en route vers ton compte bancaire.`)
      onEncaisse()
    } catch (err) { toast(err.message, 'error') }
    finally { setBusy(false) }
  }

  return (
    <section className="rise panel p-5 sm:p-6 mb-5 flex flex-col md:flex-row md:items-center gap-5">
      <div className="flex-1 min-w-0">
        <p className="text-sm text-ink-soft">Disponible à retirer</p>
        <p className="font-display font-extrabold text-4xl sm:text-5xl tabular mt-1">{euro(dispo)}</p>
        <p className="text-sm text-ink-soft mt-2">
          {arrivee > 0 && <><strong className="text-ink">{euro(arrivee)}</strong> en cours d'arrivée (Stripe garde quelques jours l'argent d'une vente récente). </>}
          {solde.banque
            ? <>Virement vers ton compte <strong className="text-ink">{solde.banque.nom} •••• {solde.banque.fin}</strong>, reçu en 1 à 3 jours ouvrés.</>
            : 'Ajoute ton IBAN dans ton inscription Stripe pour retirer ton argent.'}
        </p>
        {ok && (
          <p className="mt-3 rounded-2xl bg-[#e1f5ea] text-[#0f6b41] px-4 py-2.5 text-sm font-semibold">
            {euro(ok.montant)} envoyés vers ta banque. Arrivée prévue le {date(ok.arrivee)}.
          </p>
        )}
      </div>
      <button onClick={encaisser} disabled={busy || dispo <= 0 || !solde.peut_encaisser || !solde.banque}
        className="btn btn-primary text-base px-7 py-3.5 self-start md:self-center disabled:opacity-50 disabled:cursor-not-allowed">
        {busy ? 'Virement…' : dispo > 0 ? `Retirer ${euro(dispo)}` : 'Retirer l\'argent'}
      </button>
      {solde.virements?.length > 0 && (
        <div className="md:w-64 md:border-l md:border-line md:pl-5">
          <p className="text-xs font-semibold text-ink-soft mb-1.5">Derniers virements vers ta banque</p>
          <ul className="text-sm space-y-1">
            {solde.virements.slice(0, 4).map((v) => (
              <li key={v.id} className="flex justify-between gap-3 tabular">
                <span className="text-ink-soft">{date(v.date)} · {STATUT_VIREMENT[v.statut] || v.statut}</span>
                <span className="font-semibold">{euro(v.montant)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

const date = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })

export default function PortefeuillePage({ token, user, vendeur, onLogin, onMarketplace }) {
  const [p, setP] = useState(null)
  const [error, setError] = useState(null)
  const [filtre, setFiltre] = useState('tout')

  const charger = () => api('/api/portefeuille', { token }).then(setP).catch((e) => setError(e.message))
  useEffect(() => { if (token) charger() }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) {
    return (
      <Empty title="Connecte-toi pour voir ton portefeuille" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>
        Retrouve ici l'argent de tes ventes, tes achats et tes remboursements.
      </Empty>
    )
  }

  const n = (k) => Number(p?.[k]) || 0
  const gagne = n('verse') + n('a_virer')
  const aVenir = n('sequestre') + n('a_virer')
  const mouvements = (p?.mouvements || []).filter((m) => filtre === 'tout' || m.sens === filtre)

  return (
    <div>
      <PageHeader title="Mon portefeuille" action={<button onClick={onMarketplace} className="btn">Marketplace</button>}>
        L'argent de tes ventes et de tes achats sur PokeStars. Le paiement de l'acheteur reste bloqué en séquestre
        jusqu'à la réception, puis il est versé au vendeur.
      </PageHeader>

      {p?.solde && <CompteStripe token={token} />}
      {error && <p className="panel p-4 text-down font-semibold mb-5">{error}</p>}
      {p?.stripe && <Encaisser token={token} user={vendeur} solde={p.solde} onEncaisse={charger} />}

      {p === null && !error ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-28" />)}
        </div>
      ) : p && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <Stat index={0} accent label="Gagné avec mes ventes" value={euro(gagne)}
              sub={n('a_virer') > 0 ? `dont ${euro(n('a_virer'))} en cours de virement` : 'versé sur ton compte'} />
            <Stat index={1} label="À venir" value={euro(aVenir)}
              sub={n('nb_sequestre') > 0 ? `${n('nb_sequestre')} vente${n('nb_sequestre') > 1 ? 's' : ''} en séquestre` : 'rien en attente'} />
            <Stat index={2} label="Dépensé en achats" value={euro(n('depense'))}
              sub={n('attente_paiement') > 0 ? `${euro(n('attente_paiement'))} de ventes pas encore payées` : 'frais de port et protection inclus'} />
            <Stat index={3} label="Remboursé" value={euro(n('rembourse'))} tone={n('rembourse') > 0 ? 'up' : undefined}
              sub="commandes annulées" />
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 mb-3">
            <h2 className="text-2xl">Historique</h2>
            <Segmented label="Afficher" value={filtre} onChange={setFiltre}
              options={[{ value: 'tout', label: 'Tout' }, { value: 'vente', label: 'Ventes' }, { value: 'achat', label: 'Achats' }]} />
          </div>

          {mouvements.length === 0 ? (
            <Empty title="Aucun mouvement pour l'instant"
              action={<button onClick={onMarketplace} className="btn btn-primary">Découvrir les annonces</button>}>
              Dès que tu vends ou achètes une carte, le paiement apparaît ici.
            </Empty>
          ) : (
            <ul className="panel divide-y divide-line overflow-hidden">
              {mouvements.map((m) => {
                const e = etatMouvement(m)
                return (
                  <li key={`${m.sens}-${m.id}`} className="flex items-center gap-3 sm:gap-4 px-3 sm:px-5 py-3">
                    <ArticleImage src={m.image_url} nom={m.nom} alt="" categorie={m.categorie} className="w-11 h-14 rounded-lg bg-surface shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">{m.nom}</p>
                      <p className="text-xs text-ink-soft truncate">
                        {m.sens === 'vente' ? `Vendu à ${m.autre}` : `Acheté à ${m.autre}`} · {date(m.date)}
                      </p>
                      <span className={`inline-block mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${PASTILLE[e.ton]}`}>{e.label}</span>
                    </div>
                    <p className={`font-display font-bold text-lg tabular whitespace-nowrap ${TON[e.ton]}`}>
                      {e.signe}{euro(e.montant)}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
