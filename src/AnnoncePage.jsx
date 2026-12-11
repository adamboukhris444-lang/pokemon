import { useEffect, useState } from 'react'
import { api, euro, Holo, CatChip, Sparkline, Empty, pseudoOf, Modal, useToast } from './ui.jsx'
import { AnnonceCard, ArticleImage, BuyModal, LotModal, reductionMax, STATUT_ANNONCE, useFrais, detailPrix, Recapitulatif, Vitrine, CoeurFavori, etatAffiche } from './market.jsx'
import { TiroirConversation } from './Messagerie.jsx'
import { photoProduit } from './CataloguePage.jsx'
import { urlPhoto } from './PhotosAnnonce.jsx'
import { NoteVendeur, AvisVendeur, BoutonAvis } from './Confiance.jsx'
import ModifierAnnonce from './ModifierAnnonce.jsx'
import { naviguer } from './route.js'

// Fenêtre « Ventes conclues » : à quel prix ce produit s'est vendu entre membres.
function VentesConclues({ open, onClose, ventes, nom, langue }) {
  const langues = [...new Set(ventes.map((v) => v.langue).filter(Boolean))]
  const [filtre, setFiltre] = useState(null)
  const choix = filtre ?? (langues.includes(langue) ? langue : 'toutes')
  const liste = choix === 'toutes' ? ventes : ventes.filter((v) => v.langue === choix)
  const prix = liste.map((v) => v.prix)
  const moyenne = prix.length ? prix.reduce((x, y) => x + y, 0) / prix.length : 0
  return (
    <Modal open={open} onClose={onClose} title="Ventes conclues" width="max-w-lg">
      <p className="text-sm text-ink-soft -mt-1 mb-4">{nom} : prix payés entre membres sur PokeStars, hors livraison et protection acheteur.</p>
      {ventes.length === 0 ? (
        <p className="text-sm py-6 text-center text-ink-soft">Aucune vente conclue pour ce produit pour le moment.</p>
      ) : (
        <>
          {langues.length > 1 && (
            <div className="flex flex-wrap gap-2 mb-4">
              {['toutes', ...langues].map((l) => (
                <button key={l} type="button" onClick={() => setFiltre(l)}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-full border ${choix === l ? 'bg-ink text-surface border-ink' : 'border-line text-ink-soft hover:text-ink'}`}>
                  {l === 'toutes' ? 'Toutes les langues' : l}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-3 gap-2 mb-4">
            <div className="panel p-3"><p className="text-xs text-ink-soft">Dernière vente</p><p className="font-display font-bold text-lg tabular">{euro(prix[0])}</p></div>
            <div className="panel p-3"><p className="text-xs text-ink-soft">Moyenne</p><p className="font-display font-bold text-lg tabular">{euro(moyenne)}</p></div>
            <div className="panel p-3"><p className="text-xs text-ink-soft">De … à</p><p className="font-display font-bold text-sm tabular leading-7">{euro(Math.min(...prix))} – {euro(Math.max(...prix))}</p></div>
          </div>
          {prix.length > 1 && <Sparkline data={[...prix].reverse()} width={440} height={56} className="w-full mb-4" />}
          <ul data-lenis-prevent className="max-h-72 overflow-y-auto divide-y divide-line border-y border-line">
            {liste.map((v) => (
              <li key={v.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="w-24 shrink-0 text-ink-soft tabular">{new Date(v.conclue_at).toLocaleDateString('fr-FR')}</span>
                <span className="flex-1 min-w-0 truncate">{[v.etat, v.langue].filter(Boolean).join(', ')}</span>
                <span className="font-bold tabular">{euro(v.prix)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-soft mt-3">{liste.length} vente{liste.length > 1 ? 's' : ''}{ventes.length >= 100 ? ' (les 100 dernières)' : ''}. Acheteurs et vendeurs restent anonymes.</p>
        </>
      )}
    </Modal>
  )
}

const depuis = (d) => {
  const jours = Math.floor((Date.now() - new Date(d)) / 86400000)
  if (jours < 1) return 'aujourd\'hui'
  if (jours === 1) return 'hier'
  if (jours < 30) return `il y a ${jours} jours`
  return `le ${new Date(d).toLocaleDateString('fr-FR')}`
}

// Signalement d'une annonce contraire aux règles (contrefaçon, arnaque…),
// examiné par l'équipe depuis la page Vérifications.
function SignalerAnnonce({ annonceId, token, user, onLogin }) {
  const toast = useToast()
  const [ouvert, setOuvert] = useState(false)
  const [motifs, setMotifs] = useState(null)
  const [motif, setMotif] = useState('')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (ouvert && !motifs) api('/api/signalements/motifs').then(setMotifs).catch(() => {}) }, [ouvert, motifs])
  async function envoyer(e) {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/api/annonces/${annonceId}/signaler`, { token, method: 'POST', body: { motif, details } })
      toast("Merci, l'équipe PokeStars va examiner cette annonce.")
      setOuvert(false); setMotif(''); setDetails('')
    } catch (err) { toast(err.message, 'error') } finally { setBusy(false) }
  }
  return (
    <>
      <button type="button" onClick={() => (user ? setOuvert(true) : onLogin())} className="mt-4 text-xs text-ink-soft underline hover:text-ink cursor-pointer">
        Signaler l'annonce
      </button>
      <Modal open={ouvert} onClose={() => setOuvert(false)} title="Signaler l'annonce">
        <form onSubmit={envoyer} className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold mb-1">Quel est le problème ?</legend>
            {Object.entries(motifs || {}).map(([id, label]) => (
              <label key={id} className="flex items-center gap-2.5 text-sm cursor-pointer">
                <input type="radio" name="motif" value={id} checked={motif === id} onChange={() => setMotif(id)} className="accent-ink" />{label}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-sm"><span className="font-semibold">Précisions {motif === 'autre' ? '' : <span className="font-normal text-ink-soft">(facultatif)</span>}</span>
            <textarea className="field min-h-24" value={details} maxLength={2000} onChange={(e) => setDetails(e.target.value)} /></label>
          <p className="text-xs text-ink-soft">Le vendeur ne sait pas qui l'a signalé.</p>
          <button disabled={busy || !motif || (motif === 'autre' && details.trim().length < 10)} className="btn btn-primary">Envoyer le signalement</button>
        </form>
      </Modal>
    </>
  )
}

function Ligne({ label, children }) {
  if (!children) return null
  return (
    <div className="flex justify-between gap-4 py-2.5 border-b border-line last:border-0 text-sm">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="font-semibold text-right">{children}</dd>
    </div>
  )
}

// Page d'une annonce, façon Vinted : visuel à gauche, prix, livraison, vendeur
// et achat à droite, puis description, cours et annonces liées.
export default function AnnoncePage({ id, user, token, onLogin, onRetour }) {
  const frais = useFrais()
  const [a, setA] = useState(null)
  const [error, setError] = useState(null)
  const [ventesConclues, setVentesConclues] = useState(null)
  const [voirVentes, setVoirVentes] = useState(false)
  useEffect(() => {
    if (!a?.id) return
    setVentesConclues(null)
    api(`/api/annonces/${a.id}/ventes-conclues`).then(setVentesConclues).catch(() => setVentesConclues([]))
  }, [a?.id])
  useEffect(() => {
    if (a?.nom) document.title = `${a.nom}${a.set_extension && !a.nom.toLowerCase().includes(a.set_extension.toLowerCase()) ? ` (${a.set_extension})` : ''} | PokeStars`
  }, [a?.nom, a?.set_extension])
  const [achat, setAchat] = useState(false)
  const [lot, setLot] = useState(false)
  const [mode, setMode] = useState(null)
  const [discussion, setDiscussion] = useState(null)   // { id, offre } : tiroir ouvert
  const [ouverture, setOuverture] = useState(false)
  const [conversations, setConversations] = useState(null)
  const toast = useToast()
  const [aModifier, setAModifier] = useState(false)
  const [aSupprimer, setASupprimer] = useState(false)
  const [gestion, setGestion] = useState(false)

  // Le vendeur gère son annonce ici aussi : modifier, retirer, supprimer.
  async function changerStatut(statut) {
    setGestion(true)
    try {
      const upd = await api(`/api/annonces/${a.id}`, { token, method: 'PATCH', body: { statut } })
      setA((x) => ({ ...x, ...upd }))
      toast(statut === 'retiree' ? 'Annonce retirée de la vente' : 'Annonce remise en vente')
    } catch (e) { toast(e.message, 'error') } finally { setGestion(false) }
  }
  async function supprimer() {
    setGestion(true)
    try {
      await api(`/api/annonces/${a.id}`, { token, method: 'DELETE' })
      toast('Annonce supprimée')
      naviguer('/vendeur')
    } catch (e) { toast(e.message, 'error'); setGestion(false); setASupprimer(false) }
  }

  useEffect(() => {
    setA(null); setError(null)
    api(`/api/annonces/${id}`, { token })
      .then((d) => { setA(d); setMode(d.livraisons?.[0] || null) })
      .catch((e) => setError(e.message))
  }, [id, token])

  // Le vendeur voit combien d'acheteurs lui ont écrit sur cette annonce.
  useEffect(() => {
    if (!a || !token || user?.id !== a.user_id) return
    api(`/api/annonces/${a.id}/conversations`, { token }).then(setConversations).catch(() => {})
  }, [a, token, user])

  // Ouvre (ou retrouve) la conversation avec le vendeur, puis le tiroir.
  async function ecrire(offre) {
    if (!user) return onLogin()
    setOuverture(true)
    try {
      const c = await api(`/api/annonces/${a.id}/conversation`, { token, method: 'POST' })
      setDiscussion({ id: c.id, offre })
    } catch (e) { setError(e.message) } finally { setOuverture(false) }
  }

  if (error) {
    return <Empty title="Annonce introuvable" action={<button onClick={onRetour} className="btn btn-primary">Retour à la marketplace</button>}>{error}</Empty>
  }
  if (!a) {
    return <div className="py-10 grid md:grid-cols-2 gap-8"><div className="skeleton aspect-square" /><div className="skeleton h-96" /></div>
  }

  const st = STATUT_ANNONCE[a.statut]
  const v = a.vendeur || {}
  const moi = user?.id === a.user_id
  const absent = a.vendeur_en_vacances && !moi
  const dispo = a.statut === 'active' && !absent && !a.bloque
  const modes = (frais?.livraisons || []).filter((l) => (a.livraisons || []).includes(l.id))
  const d = detailPrix(a.prix, mode, frais)
  const ecart = a.cours ? (a.prix - a.cours.dernier) / a.cours.dernier : null

  return (
    <div className="py-6 pb-16">
      <div className="flex items-center gap-3 mb-4">
      {/* Retour à la page précédente (liste filtrée, favoris…), sinon à la marketplace. */}
      <button type="button" onClick={() => (window.history.length > 1 ? window.history.back() : onRetour())}
        className="btn btn-sm shrink-0 flex items-center gap-1.5">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden><path d="M15 18l-6-6 6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        Retour
      </button>
      <nav className="text-sm text-ink-soft flex flex-wrap gap-1.5 min-w-0" aria-label="Fil d'Ariane">
        <a href="/marketplace" className="hover:text-ink hover:underline">Marketplace</a>
        <span aria-hidden>/</span>
        {a.categorie && <><span>{a.categorie}</span><span aria-hidden>/</span></>}
        <span className="text-ink truncate max-w-[50vw]">{a.nom}</span>
      </nav>
      </div>

      <div className="grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-8 items-start">
        {/* Visuel */}
        <div className="md:sticky md:top-28">
          <div className="pop relative">
            {a.photos?.length
              ? <GaleriePhotos photos={a.photos} nom={a.nom} />
              : <Vitrine src={a.image_url || photoProduit(a.nom)} alt={a.nom} categorie={a.categorie} padding="p-10" className="rounded-[24px] border border-line aspect-square" />}
            {st && a.statut !== 'active' && (
              <span className={`absolute top-4 left-4 z-10 text-sm font-bold px-3 py-1.5 rounded-full ${st.cls}`}>{st.label}</span>
            )}
          </div>
        </div>

        {/* Infos et achat */}
        <div className="flex flex-col gap-5 slide-in">
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-2">
              <CatChip categorie={a.categorie} />
              {a.langue && a.langue !== 'Français' && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#fde8e8] text-[#9b1c1c]">{a.langue}</span>}
              <span className="text-xs text-ink-soft">Publiée {depuis(a.created_at)}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl leading-tight">{a.nom}</h1>
            {a.set_extension && <p className="text-ink-soft mt-1">{a.set_extension}{a.numero_carte ? `, n° ${a.numero_carte}` : ''}</p>}
          </div>

          <div className="panel p-5">
            <div className="flex items-start justify-between gap-3">
              <p className="font-display font-extrabold text-4xl tabular leading-none">{euro(a.prix)}</p>
              {!moi && <CoeurFavori id={a.id} onLogin={onLogin} taille="lg" />}
            </div>
            {a.nb_favoris > 0 && <p className="text-xs text-ink-soft mt-1">{a.nb_favoris} membre{a.nb_favoris > 1 ? 's ont' : ' a'} mis cette annonce en favori</p>}
            {frais && <p className="text-sm text-ink-soft mt-1.5 tabular">{euro(Number(a.prix) + d.commission)} avec la protection acheteur, hors livraison</p>}
            {ecart !== null && (
              <p className={`text-sm font-semibold mt-2 ${ecart < -0.02 ? 'text-up' : 'text-ink-soft'}`}>
                {Math.abs(ecart) < 0.02 ? 'Au prix du marché' : ecart < 0 ? `${Math.round(-ecart * 100)} % sous le dernier cours de la Bourse` : `${Math.round(ecart * 100)} % au-dessus du dernier cours de la Bourse`}
              </p>
            )}

            <button type="button" onClick={() => setVoirVentes(true)} disabled={!ventesConclues}
              className="mt-3 w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-line hover:border-ink transition-colors text-left disabled:opacity-60">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg>
              <span className="flex-1 text-sm font-semibold">Ventes conclues</span>
              <span className="text-sm text-ink-soft tabular">{ventesConclues ? `${ventesConclues.length}${ventesConclues.length >= 100 ? '+' : ''} vente${ventesConclues.length > 1 ? 's' : ''}` : '…'}</span>
              <span aria-hidden="true" className="text-ink-soft">›</span>
            </button>
            <VentesConclues open={voirVentes} onClose={() => setVoirVentes(false)} ventes={ventesConclues || []} nom={a.nom} langue={a.langue} />

            {a.bloque && !moi && a.statut === 'active' && (
              <p className="mt-5 rounded-2xl bg-screen px-4 py-3 text-sm">
                Tu ne peux pas acheter cet article ni écrire à ce vendeur : l'un de vous a bloqué l'autre.
              </p>
            )}
            {absent && !a.bloque && a.statut === 'active' && (
              <p className="mt-5 rounded-2xl bg-screen px-4 py-3 text-sm">
                🏖️ <strong>{pseudoOf(v)} est en vacances</strong>
                {a.vendeur_retour ? ` jusqu'au ${new Date(`${a.vendeur_retour}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : ''}.
                {' '}Cet article ne peut pas être acheté pour l'instant : ajoute-le à tes likes pour le retrouver à son retour.
              </p>
            )}
            {dispo && !moi && (
              <>
                <div className="mt-5">
                  <p className="text-sm font-semibold mb-2">Livraison</p>
                  <div className="flex flex-col gap-2">
                    {modes.map((l) => (
                      <label key={l.id} className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border-2 cursor-pointer transition-colors ${mode === l.id ? 'border-ink bg-screen' : 'border-line hover:border-ink-soft'}`}>
                        <input type="radio" name="mode" checked={mode === l.id} onChange={() => setMode(l.id)} className="accent-ink" />
                        <span className="flex-1 text-sm"><strong>{l.label}</strong>{l.delai && <span className="text-ink-soft">, {l.delai}</span>}</span>
                        <span className="text-sm font-bold tabular">{l.prix ? euro(l.prix) : 'Gratuit'}</span>
                      </label>
                    ))}
                  </div>
                </div>
                {frais && <Recapitulatif d={d} className="mt-4" />}
                <button onClick={() => (user ? setAchat(true) : onLogin())} className="btn btn-primary w-full mt-5 text-base py-3">
                  Acheter pour {euro(d.total)}
                </button>
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <button onClick={() => ecrire(true)} disabled={ouverture} className="btn">Faire une offre</button>
                  <button onClick={() => ecrire(false)} disabled={ouverture} className="btn">Écrire au vendeur</button>
                </div>
                {a.autres?.length > 0 && (
                  <button type="button" onClick={() => (user ? setLot(true) : onLogin())}
                    className="mt-3 w-full flex items-center gap-3 px-3.5 py-3 rounded-xl border-2 border-dashed border-line hover:border-ink transition-colors text-left cursor-pointer">
                    <span aria-hidden className="text-2xl">📦</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-bold">
                        Acheter un lot{reductionMax(v.reductions_lot) > 0 ? `, jusqu'à -${reductionMax(v.reductions_lot)} %` : ''}
                      </span>
                      <span className="block text-xs text-ink-soft">
                        Ajoute d'autres articles de {pseudoOf(v)} ({a.autres.length}{a.autres.length >= 8 ? '+' : ''} en vente) : un seul paiement, un seul port.
                      </span>
                    </span>
                    <span aria-hidden className="text-ink-soft">›</span>
                  </button>
                )}
                <p className="text-xs text-ink-soft mt-3">
                  La protection acheteur ({euro(frais?.commission.fixe ?? 0.7)} + {Math.round((frais?.commission.taux ?? 0.05) * 100)} % du prix) couvre le
                  remboursement si l'article n'arrive pas ou ne correspond pas à l'annonce.
                  {' '}Avant de t'être envoyé, l'article passe par le centre PokeStars, où un expert vérifie son authenticité et son état sous caméra.
                  {' '}<a href="/securite" className="underline hover:text-ink">Règles de sécurité</a>
                </p>
              </>
            )}
            {moi && (
              <>
                <p className="mt-4 text-sm font-semibold tabular">
                  👁 {a.nb_vues || 0} vue{a.nb_vues > 1 ? 's' : ''} · ♥ {a.nb_favoris || 0} favori{a.nb_favoris > 1 ? 's' : ''}
                </p>
                <p className="mt-1 text-sm text-ink-soft">C'est ton annonce. Retrouve toutes tes ventes dans ton <a href="/vendeur" className="underline font-semibold text-ink">espace vendeur</a>.</p>
                {(a.statut === 'active' || a.statut === 'retiree') ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => setAModifier(true)} disabled={gestion} className="btn btn-primary flex-1">Modifier</button>
                    {a.statut === 'active'
                      ? <button type="button" onClick={() => changerStatut('retiree')} disabled={gestion} className="btn">Retirer de la vente</button>
                      : <button type="button" onClick={() => changerStatut('active')} disabled={gestion} className="btn">Remettre en vente</button>}
                    <button type="button" onClick={() => setASupprimer(true)} disabled={gestion} className="btn btn-danger">Supprimer</button>
                  </div>
                ) : (
                  <p className="mt-3 text-sm font-semibold">
                    {a.statut === 'reservee'
                      ? <>Une commande est en cours sur cette annonce : réponds-y depuis ton <a href="/vendeur" className="underline">espace vendeur</a>. Elle ne peut pas être supprimée tant que la commande n'est pas terminée.</>
                      : 'Cette annonce est vendue : elle reste visible pour le suivi de la vente.'}
                  </p>
                )}
                {conversations?.length > 0 && (
                  <div className="mt-4 border-t border-line pt-4">
                    <p className="text-sm font-semibold mb-2">{conversations.length} acheteur{conversations.length > 1 ? 's t\'ont' : ' t\'a'} écrit</p>
                    <div className="flex flex-col gap-1.5">
                      {conversations.map((c) => (
                        <a key={c.id} href={`/messages/${c.id}`} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-line hover:border-ink transition-colors">
                          <span className="font-semibold">{c.acheteur_pseudo}</span>
                          {c.non_lus > 0
                            ? <span className="min-w-5 h-5 px-1.5 rounded-full bg-poke-red text-white text-xs font-bold flex items-center justify-center tabular">{c.non_lus}</span>
                            : <span className="text-xs text-ink-soft">Voir</span>}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
            {!dispo && !moi && !((absent || a.bloque) && a.statut === 'active') && <p className="mt-4 text-sm font-semibold">Cet article n'est plus disponible.</p>}
            {!moi && <SignalerAnnonce annonceId={a.id} token={token} user={user} onLogin={onLogin} />}
          </div>

          {/* Vendeur */}
          <div className="panel p-5 flex items-center gap-4">
            <span className="w-12 h-12 rounded-full bg-nuit text-poke-yellow font-display font-extrabold text-xl flex items-center justify-center shrink-0" aria-hidden>
              {pseudoOf(v).slice(0, 1).toUpperCase()}
            </span>
            <div className="flex-1 min-w-0">
              <p className="font-bold">{pseudoOf(v)}</p>
              {v.nb_avis > 0 && <p className="text-sm text-ink-soft"><NoteVendeur note={v.note_moyenne} nb={v.nb_avis} />{v.nb_litiges_perdus > 0 && `, ${v.nb_litiges_perdus} litige${v.nb_litiges_perdus > 1 ? 's' : ''} perdu${v.nb_litiges_perdus > 1 ? 's' : ''}`}</p>}
              <p className="text-sm text-ink-soft">
                {v.nb_ventes > 0 ? `${v.nb_ventes} vente${v.nb_ventes > 1 ? 's' : ''} conclue${v.nb_ventes > 1 ? 's' : ''}` : 'Nouveau vendeur'}
                {v.vendeur_ville ? `, ${v.vendeur_ville}` : ''}
                {v.vendeur_depuis ? `, vend depuis ${new Date(v.vendeur_depuis).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}` : ''}
              </p>
            </div>
            <BoutonAvis vendeurId={v.id} pseudo={pseudoOf(v)} note={v.note_moyenne} nb={v.nb_avis} className="shrink-0 self-start" />
          </div>

          {v.nb_avis > 0 && <AvisVendeur vendeurId={v.id} pseudo={pseudoOf(v)} />}

          <div className="rounded-2xl bg-screen px-5 py-4 text-sm">
            <p className="font-bold">Achat protégé</p>
            <p className="text-ink-soft mt-1">Ton paiement est bloqué chez PokeStars et n'est versé au vendeur qu'après ta confirmation de réception. En cas de problème, signale-le : l'argent reste bloqué le temps que l'équipe tranche, et tu es remboursé si l'article n'est pas conforme.</p>
          </div>

          {/* Détails */}
          <dl className="panel px-5 py-2">
            <Ligne label="État">{etatAffiche(a)}</Ligne>
            <Ligne label="Langue">{a.langue}</Ligne>
            <Ligne label="Extension">{a.set_extension}</Ligne>
            <Ligne label="Numéro">{a.numero_carte}</Ligne>
            <Ligne label="Catégorie">{a.categorie}</Ligne>
            <Ligne label="Envoi">{modes.map((l) => l.label).join(', ')}</Ligne>
          </dl>

          {a.description && (
            <div>
              <h2 className="text-lg font-bold mb-1.5">Description</h2>
              <p className="text-ink-soft whitespace-pre-line">{a.description}</p>
            </div>
          )}
          {v.vendeur_bio && (
            <div>
              <h2 className="text-lg font-bold mb-1.5">Le mot du vendeur</h2>
              <p className="text-ink-soft">{v.vendeur_bio}</p>
            </div>
          )}

          {a.cours && (
            <a href="/bourse" className="panel p-5 flex items-center gap-4 hover:border-ink transition-colors">
              <div className="flex-1">
                <p className="text-sm text-ink-soft">Cours à la Bourse PokeStars</p>
                <p className="font-display font-bold text-2xl tabular">{euro(a.cours.dernier)}</p>
                <p className="text-xs text-ink-soft">Dernière vente entre membres, moyenne {euro(a.cours.moyenne)} sur {a.cours.nb} vente{a.cours.nb > 1 ? 's' : ''}</p>
              </div>
              <Sparkline data={a.cours.historique} width={120} height={44} />
            </a>
          )}
        </div>
      </div>

      {a.autres?.length > 0 && (
        <section data-reveal className="mt-14">
          <h2 className="text-2xl mb-4">Les autres annonces de {pseudoOf(v)}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3 sm:gap-5">
            {a.autres.map((x, i) => <AnnonceCard key={x.id} a={x} index={i} />)}
          </div>
        </section>
      )}
      {a.similaires?.length > 0 && (
        <section data-reveal className="mt-14">
          <h2 className="text-2xl mb-4">Annonces similaires</h2>
          <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3 sm:gap-5">
            {a.similaires.map((x, i) => <AnnonceCard key={x.id} a={x} index={i} />)}
          </div>
        </section>
      )}

      {discussion && (
        <TiroirConversation id={discussion.id} token={token} user={user} offreAuDepart={discussion.offre}
          onFermer={() => setDiscussion(null)} />
      )}

      {lot && (
        <LotModal vendeurId={a.user_id} depart={a.id} token={token} user={user} onLogin={onLogin}
          onClose={() => setLot(false)}
          onDone={(ids) => { if (ids.includes(a.id)) setA((x) => ({ ...x, statut: 'reservee' })) }} />
      )}

      {achat && (
        <BuyModal annonce={{ ...a, livraisons: mode ? [mode, ...a.livraisons.filter((l) => l !== mode)] : a.livraisons }}
          token={token} user={user} onLogin={onLogin}
          onClose={() => setAchat(false)}
          onDone={() => setA((x) => ({ ...x, statut: 'reservee' }))} />
      )}
      {moi && (
        <>
          <ModifierAnnonce annonce={aModifier ? a : null} token={token} onClose={() => setAModifier(false)}
            onSaved={(upd) => { setA((x) => ({ ...x, ...upd })); setAModifier(false) }} />
          <Modal open={aSupprimer} onClose={() => setASupprimer(false)} title="Supprimer l'annonce ?">
            <p className="text-ink-soft">
              « <strong className="text-ink">{a.nom}</strong> » disparaîtra de la marketplace, avec ses likes et ses conversations. L'article reste dans ta collection.
            </p>
            <div className="flex gap-3 justify-end mt-6">
              <button onClick={() => setASupprimer(false)} className="btn">Garder l'annonce</button>
              <button onClick={supprimer} disabled={gestion} className="btn bg-down text-white border-down hover:bg-down hover:opacity-90">Supprimer l'annonce</button>
            </div>
          </Modal>
        </>
      )}
    </div>
  )
}

// Photos du vendeur : la photo choisie en grand, les autres en vignettes.
// Flèches du clavier (ou boutons) pour passer de l'une à l'autre.
function GaleriePhotos({ photos, nom }) {
  const [i, setI] = useState(0)
  const n = photos.length
  const aller = (pas) => setI((k) => (k + pas + n) % n)
  return (
    <div>
      <div className="relative aspect-square rounded-[24px] border border-line overflow-hidden bg-screen outline-none focus-visible:ring-2 focus-visible:ring-ink"
        tabIndex={n > 1 ? 0 : undefined} aria-label={`Photos de ${nom}`}
        onKeyDown={(e) => { if (e.key === 'ArrowRight') aller(1); else if (e.key === 'ArrowLeft') aller(-1) }}>
        <img key={photos[i]} src={urlPhoto(photos[i])} alt={`${nom}, photo ${i + 1} sur ${n}`} className="page-in w-full h-full object-contain" />
        {n > 1 && (
          <>
            <button type="button" onClick={() => aller(-1)} aria-label="Photo précédente"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 text-white text-lg grid place-items-center cursor-pointer hover:bg-black/80">‹</button>
            <button type="button" onClick={() => aller(1)} aria-label="Photo suivante"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 text-white text-lg grid place-items-center cursor-pointer hover:bg-black/80">›</button>
            <span className="absolute bottom-3 right-3 text-xs font-bold px-2 py-0.5 rounded-full bg-black/60 text-white tabular">{i + 1} / {n}</span>
          </>
        )}
      </div>
      {n > 1 && (
        <div className="flex gap-2 mt-3 overflow-x-auto pb-1">
          {photos.map((p, k) => (
            <button key={p} type="button" onClick={() => setI(k)} aria-label={`Voir la photo ${k + 1}`} aria-current={k === i}
              className={`shrink-0 w-16 h-16 rounded-xl overflow-hidden border-2 cursor-pointer transition-colors ${k === i ? 'border-ink' : 'border-transparent opacity-70 hover:opacity-100'}`}>
              <img src={urlPhoto(p)} alt="" loading="lazy" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
