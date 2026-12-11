import { useEffect, useState } from 'react'
import { Holo, CatChip, Modal, euro, api, useToast, confettisSur, useHolo } from './ui.jsx'
import { photoProduit } from './CataloguePage.jsx'
import { urlPhoto } from './PhotosAnnonce.jsx'
import { EngagementVideo } from './SecuritePage.jsx'
import { naviguer } from './route.js'

// Paiement Stripe : chargé à la demande pour éviter un import circulaire avec Confiance.jsx.
const payer = (id, token) => import('./Confiance.jsx').then((m) => m.allerPayer(id, token))

// Même normalisation que server/marketplace.js : sert à afficher la cote d'un
// produit pendant la saisie d'une annonce.
function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim()
}
export function produitKey({ nom, categorie, set_extension, numero_carte }) {
  return [norm(categorie), norm(nom), norm(set_extension), norm(numero_carte)].join('|')
}

export const STATUT_ANNONCE = {
  active: { label: 'En vente', cls: 'bg-[#e1f5ea] text-[#0f6b41]' },
  reservee: { label: 'Réservée', cls: 'bg-[#fff4cc] text-[#7a5b00]' },
  vendue: { label: 'Vendue', cls: 'bg-ink text-surface' },
  retiree: { label: 'Retirée', cls: 'bg-surface-2 text-ink-soft' },
}

function PokeballVide() {
  return (
    <svg viewBox="0 0 32 32" className="relative z-[1] w-[38%] max-w-16 aspect-square text-[#14213d]/20" aria-hidden>
      <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <line x1="2" y1="16" x2="30" y2="16" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="16" cy="16" r="4.5" fill="#eef2f8" stroke="currentColor" strokeWidth="2.5" />
    </svg>
  )
}

// Miniature d'article : posée sur la scène claire (voir .scene), le fond blanc
// des photos de produits disparaît, en thème clair comme en thème sombre.
export function ArticleImage({ src, alt, categorie, nom, className = '' }) {
  const [broken, setBroken] = useState(false)
  // Sans image propre, la photo du produit dans le catalogue, retrouvée par son nom.
  src = urlPhoto(src) || photoProduit(nom)
  return (
    <div className={`scene ${categorie === 'Carte' ? 'scene-carte' : ''} flex items-center justify-center ${className}`} title={!src || broken ? categorie || undefined : undefined}>
      {!src || broken
        ? <PokeballVide />
        : <img src={src} alt={alt} onError={() => setBroken(true)} loading="lazy"
            className="objet relative z-[1] max-w-full max-h-full w-auto h-auto object-contain" />}
    </div>
  )
}

// Vitrine 3D : l'objet tourné en perspective, qui flotte au-dessus de son
// ombre et se redresse en suivant le pointeur.
// `remplir` : la photo s'étire jusqu'à la largeur du cadre, même si elle est plus petite que lui.
export function Vitrine({ src, alt, categorie, className = '', padding = 'p-[9%]', imgStyle, onError, remplir = false, children }) {
  const ref = useHolo(14)
  const [broken, setBroken] = useState(false)
  return (
    <div className={`scene ${categorie === 'Carte' ? 'scene-carte' : ''} ${className}`} style={{ perspective: '1100px' }}>
      <span className="ombre-sol" aria-hidden />
      <div ref={ref} className={`holo objet-3d w-full h-full flex items-center justify-center ${padding}`}>
        {!src || broken
          ? <PokeballVide />
          : <img src={src} alt={alt} onError={() => (onError ? onError() : setBroken(true))} loading="lazy" title={categorie || undefined}
              style={imgStyle} className={`objet ${remplir ? 'w-full h-auto' : 'max-w-full'} max-h-full object-contain`} />}
        {children}
      </div>
    </div>
  )
}

// Écart entre le prix demandé et la dernière vente conclue du même produit.
function EcartCours({ prix, cours }) {
  if (!cours) return null
  const e = (prix - cours) / cours
  if (Math.abs(e) < 0.02) return <span className="text-xs text-ink-soft">au cours</span>
  return (
    <span className={`text-xs font-semibold ${e < 0 ? 'text-up' : 'text-ink-soft'}`}>
      {e < 0 ? `${Math.round(-e * 100)} % sous le cours` : `${Math.round(e * 100)} % au-dessus du cours`}
    </span>
  )
}

// ── Frais : barème servi par /api/frais (le serveur recalcule toujours) ────────
let fraisPromesse = null
export function useFrais() {
  const [frais, setFrais] = useState(null)
  useEffect(() => {
    fraisPromesse ||= api('/api/frais').catch(() => { fraisPromesse = null; return null })
    fraisPromesse.then(setFrais)
  }, [])
  return frais
}

const arrondi = (n) => Math.round(n * 100) / 100
export function commissionDe(prix, frais) {
  return frais ? arrondi(frais.commission.fixe + Number(prix) * frais.commission.taux) : 0
}
export function detailPrix(prix, mode, frais) {
  const l = frais?.livraisons.find((x) => x.id === mode)
  const commission = commissionDe(prix, frais)
  const port = l ? l.prix : 0
  return { article: Number(prix), port, commission, total: arrondi(Number(prix) + port + commission), livraison: l }
}

// Lots : mêmes règles que server/frais.js (paliers 2, 3 et 5 articles).
export const PALIERS_LOT = [2, 3, 5]
export function reductionPour(reductions, nb) {
  let pct = 0
  for (const n of PALIERS_LOT) if (nb >= n) pct = Math.max(pct, Number(reductions?.[n] ?? 0))
  return pct
}
// Meilleure réduction proposée par un vendeur (pour l'annoncer), 0 sinon.
export const reductionMax = (reductions) => Math.max(0, ...PALIERS_LOT.map((n) => Number(reductions?.[n] ?? 0)))
export function detailLot(prixArticles, mode, frais, pct = 0) {
  const l = frais?.livraisons.find((x) => x.id === mode)
  const sousTotal = arrondi(prixArticles.reduce((s, p) => s + Number(p), 0))
  const article = arrondi(prixArticles.reduce((s, p) => s + Math.max(0.01, arrondi(Number(p) * (1 - pct / 100))), 0))
  const commission = commissionDe(article, frais)
  const port = l ? l.prix : 0
  return { sousTotal, reduction: arrondi(sousTotal - article), article, port, commission, total: arrondi(article + port + commission), livraison: l, pct }
}

export const lienAnnonce = (id) => `/annonce/${id}`

// Vignette d'annonce, cliquable en entier vers la page de détail (lien étiré
// sur toute la carte ; le pied de carte reste cliquable au-dessus).
// État affiché : « PSA 10 » plutôt que « Gradée » quand la note est connue.
export function etatAffiche(a) {
  if (a?.etat === 'Gradée' && a.gradation_societe && a.gradation_note != null) {
    return `Gradée ${a.gradation_societe} ${String(Number(a.gradation_note)).replace('.', ',')}`
  }
  return a?.etat || ''
}

export function AnnonceCard({ a, index = 0, footer, showStatut = false, favori = false }) {
  const st = STATUT_ANNONCE[a.statut]
  const frais = useFrais()
  return (
    <Holo className="rise relative bg-surface rounded-[18px] border border-line overflow-hidden flex flex-col hover:border-ink transition-colors" style={{ '--i': Math.min(index, 20) }} max={7}>
      <div className="relative h-48 min-[480px]:h-60 sm:h-72">
        {a.photos?.length ? (
          // Photo du vendeur : plein cadre, avec le nombre de photos.
          <>
            <img src={urlPhoto(a.photos[0])} alt="" loading="lazy" className="w-full h-full object-cover" />
            {a.photos.length > 1 && (
              <span className="absolute bottom-2 left-2 sm:bottom-3 sm:left-3 text-xs font-bold px-2 py-0.5 rounded-full bg-black/60 text-white tabular">{a.photos.length} photos</span>
            )}
          </>
        ) : (
          <Vitrine src={a.image_url || photoProduit(a.nom)} alt="" categorie={a.categorie} className="w-full h-full" padding="p-2" />
        )}
        {showStatut && st && (
          <span className={`absolute top-2 left-2 sm:top-3 sm:left-3 text-xs font-bold px-2.5 py-1 rounded-full ${st.cls}`}>{st.label}</span>
        )}
        {/* Annonce boostée (payante) : la mention est obligatoire pour un classement payé. */}
        {!showStatut && a.sponsorise && (
          <span className="absolute top-2 left-2 sm:top-3 sm:left-3 text-xs font-bold px-2.5 py-1 rounded-full bg-black/60 text-white" title="Le vendeur a payé pour mettre cette annonce en avant">Sponsorisée</span>
        )}
        {/* Comme sur Vinted : cœur et nombre de likes en bas à droite de la photo. */}
        <LikeCompteur id={a.id} nb={Number(a.nb_favoris) || 0} className="absolute bottom-2 right-2 sm:bottom-3 sm:right-3" />
      </div>
      <div className="p-3 sm:p-4 flex flex-col gap-1.5 sm:gap-2 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <CatChip categorie={a.categorie} />
          {a.etat && <span className="text-xs font-semibold text-ink-soft">{etatAffiche(a)}</span>}
          {a.langue && a.langue !== 'Français' && (
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#fde8e8] text-[#9b1c1c]">{a.langue}</span>
          )}
        </div>
        <div>
          <h3 className="font-display font-bold text-[.95rem] sm:text-base leading-snug line-clamp-2">
            <a href={lienAnnonce(a.id)} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{a.nom}</a>
          </h3>
          {a.set_extension && (
            <p className="text-xs sm:text-sm text-ink-soft truncate">{a.set_extension}{a.numero_carte ? `, n° ${a.numero_carte}` : ''}</p>
          )}
        </div>
        <div className="pt-1">
          {/* Comme sur Vinted : le prix du vendeur d'abord, discret, puis juste
              dessous le prix protection comprise, plus visible, en jaune. */}
          <p className={`tabular leading-none ${frais ? 'text-sm text-ink-soft' : 'font-display font-extrabold text-xl sm:text-2xl'}`}>{euro(a.prix)}</p>
          {frais && (
            <p className="font-display font-extrabold text-lg sm:text-xl text-frais mt-1 tabular leading-tight flex items-center gap-1.5" title="Prix avec la protection acheteur">
              {euro(Number(a.prix) + commissionDe(a.prix, frais))}
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-label="avec protection acheteur" className="shrink-0"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /><path d="m8.8 12.2 2.2 2.2 4.3-4.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <span className="text-xs font-sans font-semibold">avec protection</span>
            </p>
          )}
          <EcartCours prix={Number(a.prix)} cours={a.cours_dernier && Number(a.cours_dernier)} />
        </div>
        {a.pseudo && (
          <p className="text-xs text-ink-soft border-t border-line pt-2 sm:pt-2.5 mt-1 line-clamp-2">
            Vendu par <strong className="text-ink">{a.pseudo}</strong>
            {a.vendeur_nb_avis > 0 && (
              <span className="tabular" title={`${a.vendeur_nb_avis} avis`}> <span className="text-[#d99a00]" aria-hidden>★</span> {Number(a.vendeur_note).toLocaleString('fr-FR', { minimumFractionDigits: 1 })}<span className="sr-only"> sur 5</span></span>
            )}
            {a.vendeur_nb_ventes > 0 && <>, {a.vendeur_nb_ventes} vente{a.vendeur_nb_ventes > 1 ? 's' : ''} conclue{a.vendeur_nb_ventes > 1 ? 's' : ''}</>}
            {a.vendeur_ville && <>, {a.vendeur_ville}</>}
          </p>
        )}
        {footer && <div className="relative z-10">{footer}</div>}
      </div>
    </Holo>
  )
}

// Choix du mode de livraison parmi ceux que le vendeur accepte.
export function ChoixLivraison({ annonce, frais, value, onChange }) {
  const modes = (frais?.livraisons || []).filter((l) => (annonce.livraisons || []).includes(l.id))
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-semibold mb-2">Livraison</legend>
      {modes.map((l) => (
        <label key={l.id} className={`flex items-center gap-3 px-4 py-3 rounded-2xl border-2 cursor-pointer transition-colors ${
          value === l.id ? 'border-ink bg-screen' : 'border-line hover:border-ink-soft'}`}>
          <input type="radio" name="livraison" value={l.id} checked={value === l.id} onChange={() => onChange(l.id)} className="accent-ink w-4 h-4" />
          <span className="flex-1 min-w-0">
            <span className="block font-semibold">{l.label}</span>
            <span className="block text-xs text-ink-soft">{l.detail}{l.delai ? `, ${l.delai}` : ''}</span>
          </span>
          <span className="font-bold tabular">{l.prix ? euro(l.prix) : 'Gratuit'}</span>
        </label>
      ))}
    </fieldset>
  )
}

// Adresse où le centre PokeStars expédie l'article vérifié. Le vendeur ne la
// voit jamais : il envoie au centre. Mêmes règles que adresseValide (serveur).
export const ADRESSE_VIDE = { nom: '', ligne1: '', ligne2: '', code_postal: '', ville: '', telephone: '', relais: '' }
export function adresseComplete(a) {
  return a.nom.trim().length >= 3 && a.ligne1.trim().length >= 5 && /^\d{5}$/.test(a.code_postal.replace(/\s/g, ''))
    && a.ville.trim().length >= 2 && /^(\+33|0)[1-9](\d{2}){4}$/.test(a.telephone.replace(/[\s.-]/g, ''))
}
export function AdresseLivraison({ value, onChange, relais = false }) {
  const maj = (k) => (e) => onChange({ ...value, [k]: e.target.value })
  const champ = (k, label, props = {}) => (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-ink-soft">{label}</span>
      <input {...props} className="field" value={value[k]} onChange={maj(k)} />
    </label>
  )
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="text-sm font-semibold mb-1">Adresse de livraison</legend>
      <p className="text-xs text-ink-soft -mt-1 mb-1">Le centre PokeStars t'expédie l'article après l'avoir vérifié. Le vendeur ne voit pas ton adresse.</p>
      {champ('nom', 'Nom et prénom', { autoComplete: 'name', required: true })}
      {champ('ligne1', 'Adresse', { autoComplete: 'address-line1', placeholder: 'Numéro et rue', required: true })}
      {champ('ligne2', 'Complément (facultatif)', { autoComplete: 'address-line2', placeholder: 'Bâtiment, étage, digicode…' })}
      <div className="grid grid-cols-[7rem_1fr] gap-2.5">
        {champ('code_postal', 'Code postal', { autoComplete: 'postal-code', inputMode: 'numeric', maxLength: 5, required: true })}
        {champ('ville', 'Ville', { autoComplete: 'address-level2', required: true })}
      </div>
      {champ('telephone', 'Téléphone (pour le transporteur)', { autoComplete: 'tel', type: 'tel', inputMode: 'tel', required: true })}
      {relais && champ('relais', 'Point relais souhaité (facultatif)', { placeholder: 'Nom ou adresse du point relais' })}
    </fieldset>
  )
}

export function Recapitulatif({ d, promo = null, className = '' }) {
  return (
    <dl className={`grid grid-cols-[1fr_auto] gap-y-1.5 text-sm tabular ${className}`}>
      <dt className="text-ink-soft">Article</dt><dd className="text-right">{euro(d.article)}</dd>
      <dt className="text-ink-soft">Livraison{d.livraison ? `, ${d.livraison.label.toLowerCase()}` : ''}</dt><dd className="text-right">{d.port ? euro(d.port) : 'Gratuit'}</dd>
      <dt className="text-ink-soft" title="Couvre le remboursement si l'article n'arrive pas ou ne correspond pas à l'annonce">Protection acheteur</dt><dd className="text-right">{euro(d.commission)}</dd>
      {promo && <><dt className="text-up font-semibold">Code {promo.code}</dt><dd className="text-right text-up font-semibold">-{euro(promo.remise)}</dd></>}
      <dt className="font-bold pt-2 border-t border-line">Total</dt><dd className="text-right font-display font-extrabold text-lg pt-1.5 border-t border-line">{euro(totalApresPromo(d, promo))}</dd>
    </dl>
  )
}

const totalApresPromo = (d, promo) => arrondi(d.total - (promo?.remise || 0))

// Code promo, comme les bons de réduction Vinted : vérifié par le serveur
// pour la commande en cours, et revérifié si la livraison change.
function CodePromo({ token, montants, valeur, onChange }) {
  const [ouvert, setOuvert] = useState(false)
  const [saisie, setSaisie] = useState('')
  const [busy, setBusy] = useState(false)
  const [erreur, setErreur] = useState(null)
  const cle = `${montants.articles}|${montants.port}|${montants.commission}`

  async function verifier(code) {
    setBusy(true); setErreur(null)
    try {
      onChange(await api('/api/codes-promo/verifier', { token, method: 'POST', body: { code, ...montants } }))
      setOuvert(false)
    } catch (e) { setErreur(e.message); onChange(null) } finally { setBusy(false) }
  }
  // La livraison change : la remise peut changer (livraison offerte, plafond).
  useEffect(() => { if (valeur) verifier(valeur.code) }, [cle]) // eslint-disable-line react-hooks/exhaustive-deps

  if (valeur) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-screen px-4 py-3 text-sm">
        <span>🎟️ <strong>{valeur.code}</strong> : {valeur.libelle}, soit <strong className="text-up">-{euro(valeur.remise)}</strong>
          {valeur.plafonnee && <span className="block text-xs text-ink-soft">Remise limitée au montant de la livraison et de la protection acheteur.</span>}
        </span>
        <button type="button" onClick={() => { onChange(null); setSaisie('') }} className="text-sm font-semibold underline underline-offset-2 cursor-pointer shrink-0">Retirer</button>
      </div>
    )
  }
  if (!ouvert) {
    return <button type="button" onClick={() => setOuvert(true)} className="text-sm font-semibold underline underline-offset-2 self-start cursor-pointer">🎟️ J'ai un code promo</button>
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (saisie.trim()) verifier(saisie) }}>
      <label htmlFor="code-promo" className="block text-sm font-semibold mb-1.5">Code promo</label>
      <div className="flex gap-2">
        <input id="code-promo" autoFocus value={saisie} onChange={(e) => setSaisie(e.target.value.toUpperCase())} maxLength={30}
          autoComplete="off" spellCheck={false} placeholder="BIENVENUE" className="field flex-1 uppercase tracking-wide" />
        <button disabled={busy || !saisie.trim()} className="btn shrink-0">{busy ? '…' : 'Appliquer'}</button>
      </div>
      {erreur && <p className="text-down text-sm font-semibold mt-1.5">{erreur}</p>}
    </form>
  )
}

export function BuyModal({ annonce, token, user, onClose, onDone, onLogin, offre = null }) {
  const toast = useToast()
  const frais = useFrais()
  const [mode, setMode] = useState(annonce?.livraisons?.[0] || null)
  const [message, setMessage] = useState('')
  const [engagement, setEngagement] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const [redirection, setRedirection] = useState(false)
  const [adresse, setAdresse] = useState(ADRESSE_VIDE)
  const [promo, setPromo] = useState(null)
  // Dernière adresse utilisée : préremplie pour ne pas la ressaisir à chaque achat.
  useEffect(() => {
    if (!token) return
    api('/api/adresse-livraison', { token }).then((a) => { if (a) setAdresse({ ...ADRESSE_VIDE, ...a }) }).catch(() => {})
  }, [token])
  if (!annonce) return null
  const aExpedier = mode && mode !== 'main_propre'
  // Une offre acceptée remplace le prix affiché.
  const prixUnitaire = offre ? Number(offre.montant) : Number(annonce.prix)
  const d = detailPrix(prixUnitaire, mode, frais)

  async function commander(e) {
    const bouton = e?.currentTarget
    setBusy(true); setError(null)
    try {
      const vente = await api(`/api/annonces/${annonce.id}/acheter`, { token, method: 'POST', body: { message, livraison: mode, offre_id: offre?.id, engagement_video: engagement, adresse: aExpedier ? adresse : undefined, code_promo: promo?.code } })
      onDone?.(annonce)
      // Paiement en ligne actif : direction la page de paiement Stripe.
      if (vente.paiement === 'a_payer') {
        setRedirection(true)
        try { await payer(vente.id, token) } catch (e) { setError(`${e.message} Tu peux payer depuis ton espace, onglet Mes achats.`); setRedirection(false) }
        return
      }
      confettisSur(bouton)
      setDone(vente)
      toast('Commande envoyée au vendeur')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={done ? 'Commande envoyée' : 'Acheter cet article'}>
      <div className="flex gap-4 items-center p-3 rounded-2xl bg-screen mb-4">
        <ArticleImage src={annonce.photos?.[0] || annonce.image_url} nom={annonce.nom} alt="" categorie={annonce.categorie} className="w-16 h-20 rounded-lg bg-surface" />
        <div className="min-w-0">
          <p className="font-bold leading-snug">{annonce.nom}</p>
          <p className="text-sm text-ink-soft">{[annonce.set_extension, etatAffiche(annonce), annonce.langue].filter(Boolean).join(', ')}</p>
          <p className="font-display font-extrabold text-xl tabular mt-1">
            {euro(prixUnitaire)}
            {offre && <span className="ml-2 text-sm font-semibold text-ink-soft line-through">{euro(annonce.prix)}</span>}
          </p>
          {offre && <p className="text-xs font-semibold text-up">Prix négocié avec le vendeur</p>}
        </div>
      </div>

      {!user ? (
        <>
          <p className="text-ink-soft mb-4">Connecte-toi pour commander cet article.</p>
          <button onClick={onLogin} className="btn btn-primary w-full">Se connecter</button>
        </>
      ) : user.id === annonce.user_id ? (
        <p className="text-ink-soft">C'est ton annonce : tu la gères depuis ton espace vendeur.</p>
      ) : done ? (
        <div className="text-center">
          <div className="pop w-14 h-14 rounded-full bg-up text-white mx-auto flex items-center justify-center text-2xl mb-3">✓</div>
          <p className="text-ink-soft">
            L'article est réservé pour toi, pour un total de <strong className="text-ink">{euro(done.total ?? d.total)}</strong>.
            {' '}<strong className="text-ink">{annonce.pseudo}</strong> va confirmer la vente et envoyer l'article au centre PokeStars, où un expert le vérifie avant de te l'expédier.
            Tu suis ta commande dans ton espace, onglet Mes achats.
            {' '}À la réception, <strong className="text-ink">filme l'ouverture du colis</strong> en une seule prise.
          </p>
          <button onClick={onClose} className="btn btn-ink w-full mt-5">Fermer</button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ChoixLivraison annonce={annonce} frais={frais} value={mode} onChange={setMode} />
          {aExpedier && <AdresseLivraison value={adresse} onChange={setAdresse} relais={mode === 'point_relais'} />}
          {frais && <CodePromo token={token} montants={{ articles: d.article, port: d.port, commission: d.commission }} valeur={promo} onChange={setPromo} />}
          {frais && <Recapitulatif d={d} promo={promo} className="rounded-2xl border border-line p-4" />}
          <div>
            <label className="block text-sm font-semibold mb-1.5" htmlFor="buy-msg">Message au vendeur <span className="font-normal text-ink-soft">(facultatif)</span></label>
            <textarea id="buy-msg" className="field resize-none" rows={2} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder="Une question sur l'état, un créneau pour la remise en main propre…" />
          </div>
          {error && <p className="text-down text-sm font-semibold">{error}</p>}
          <EngagementVideo action="acheter" checked={engagement} onChange={setEngagement} />
          <button onClick={commander} disabled={busy || !mode || !frais || !engagement || (aExpedier && !adresseComplete(adresse))} className="btn btn-primary w-full">
            {redirection ? 'Redirection vers le paiement sécurisé…' : busy ? 'Réservation…' : `Commander pour ${euro(totalApresPromo(d, promo))}`}
          </button>
          <p className="text-xs text-ink-soft text-center">L'article est réservé à ton nom jusqu'à la réponse du vendeur. Ton paiement reste bloqué chez PokeStars et n'est versé au vendeur qu'après ta confirmation de réception.</p>
        </div>
      )}
    </Modal>
  )
}

// ── Favoris ──────────────────────────────────────────────────────────────────
// Un seul magasin pour toute la page : le cœur d'une vignette et celui de la
// page d'annonce restent synchronisés. Les ids viennent du serveur au premier
// usage ; un clic met à jour tout de suite, puis le serveur confirme.
const favoris = { ids: null, abonnes: new Set(), chargement: null }
const tokenCourant = () => { try { return localStorage.getItem('token') } catch { return null } }
function prevenir() { favoris.abonnes.forEach((f) => f()) }
function chargerFavoris() {
  const token = tokenCourant()
  if (!token) { favoris.ids = new Set(); return Promise.resolve() }
  favoris.chargement ||= api('/api/favoris', { token })
    .then((ids) => { favoris.ids = new Set(ids) })
    .catch(() => { favoris.ids = new Set() })
    .finally(() => { favoris.chargement = null; prevenir() })
  return favoris.chargement
}
// À la connexion ou à la déconnexion : on relit les likes du nouveau membre.
export function rechargerFavoris() {
  favoris.ids = null
  favoris.chargement = null
  chargerFavoris()
}
export function useFavoris() {
  const [, maj] = useState(0)
  useEffect(() => {
    const f = () => maj((n) => n + 1)
    favoris.abonnes.add(f)
    if (!favoris.ids) chargerFavoris()
    return () => favoris.abonnes.delete(f)
  }, [])
  return favoris.ids || new Set()
}
async function basculerFavori(id) {
  const token = tokenCourant()
  if (!token) return false
  const avant = favoris.ids?.has(id)
  favoris.ids = new Set(favoris.ids || [])
  avant ? favoris.ids.delete(id) : favoris.ids.add(id)
  prevenir()
  try { await api(`/api/annonces/${id}/favori`, { token, method: avant ? 'DELETE' : 'POST' }) }
  catch { avant ? favoris.ids.add(id) : favoris.ids.delete(id); prevenir() }
  return true
}

// Cœur cliquable, posé au-dessus du lien étiré des vignettes.
// Pastille « ♡ 12 » posée sur la photo d'une annonce : un clic like ou retire
// le like, et le nombre suit tout de suite.
export function LikeCompteur({ id, nb, className = '' }) {
  const ids = useFavoris()
  const actif = ids.has(id)
  const [depart] = useState(() => ids.has(id))
  const [bat, setBat] = useState(0)
  const total = Math.max(0, nb + (actif ? 1 : 0) - (depart ? 1 : 0))
  return (
    <button type="button" aria-pressed={actif} aria-label={actif ? 'Retirer de mes likes' : 'Liker'}
      title={actif ? 'Retirer de mes likes' : 'Liker'}
      onClick={async (e) => {
        e.preventDefault(); e.stopPropagation()
        if (!(await basculerFavori(id))) { naviguer('/auth'); return }
        setBat((n) => n + 1)
      }}
      className={`coeur z-10 inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-xs font-semibold tabular cursor-pointer transition-colors bg-surface/90 border border-line ${
        actif ? 'text-poke-red' : 'text-ink hover:text-poke-red'} ${className}`}>
      <svg key={bat} width="15" height="15" viewBox="0 0 24 24" aria-hidden className={bat ? 'coeur-bat' : ''}>
        <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z"
          fill={actif ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
      </svg>
      {total > 0 && <span>{total}</span>}
    </button>
  )
}

export function CoeurFavori({ id, onLogin, className = '', taille = 'sm' }) {
  const ids = useFavoris()
  const actif = ids.has(id)
  const [bat, setBat] = useState(0)
  return (
    <button type="button" aria-pressed={actif} aria-label={actif ? 'Retirer de mes likes' : 'Liker'}
      title={actif ? 'Retirer de mes likes' : 'Liker'}
      onClick={async (e) => {
        e.preventDefault(); e.stopPropagation()
        if (!(await basculerFavori(id))) return onLogin?.()
        setBat((n) => n + 1)
      }}
      className={`coeur z-10 inline-flex items-center justify-center rounded-full cursor-pointer transition-colors duration-150 ${
        taille === 'lg' ? 'w-12 h-12' : 'w-10 h-10'} ${actif ? 'bg-poke-red/15 text-poke-red' : 'bg-surface/90 text-ink-soft hover:text-poke-red border border-line'} ${className}`}>
      <svg key={bat} width={taille === 'lg' ? 22 : 18} height={taille === 'lg' ? 22 : 18} viewBox="0 0 24 24" aria-hidden className={bat ? 'coeur-bat' : ''}>
        <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z"
          fill={actif ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

// ── Lots ─────────────────────────────────────────────────────────────────────
// Comme sur Vinted : l'acheteur coche plusieurs articles du même vendeur, paie
// une seule fois et un seul port, avec la réduction de lot du vendeur.
export function LotModal({ vendeurId, depart, token, user, onClose, onLogin, onDone }) {
  const toast = useToast()
  const frais = useFrais()
  const [vendeur, setVendeur] = useState(null)
  const [erreurChargement, setErreurChargement] = useState(null)
  const [choisis, setChoisis] = useState(() => new Set(depart ? [depart] : []))
  const [etape, setEtape] = useState('choix')
  const [mode, setMode] = useState(null)
  const [message, setMessage] = useState('')
  const [engagement, setEngagement] = useState(false)
  const [adresse, setAdresse] = useState(ADRESSE_VIDE)
  const [busy, setBusy] = useState(false)
  const [redirection, setRedirection] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const [promo, setPromo] = useState(null)

  useEffect(() => {
    api(`/api/vendeurs/${vendeurId}`).then(setVendeur).catch((e) => setErreurChargement(e.message))
  }, [vendeurId])
  useEffect(() => {
    if (!token) return
    api('/api/adresse-livraison', { token }).then((a) => { if (a) setAdresse({ ...ADRESSE_VIDE, ...a }) }).catch(() => {})
  }, [token])

  // L'article d'où l'acheteur vient, en tête de liste.
  const annonces = [...(vendeur?.annonces || [])].sort((x, y) => (y.id === depart) - (x.id === depart))
  const selection = annonces.filter((a) => choisis.has(a.id))
  const reductions = vendeur?.reductions_lot
  const pct = reductionPour(reductions, selection.length)
  // Modes de livraison acceptés pour tous les articles choisis.
  const modesCommuns = (frais?.livraisons || []).filter((l) => selection.every((a) => (a.livraisons || []).includes(l.id)))
  const modeValide = modesCommuns.some((l) => l.id === mode) ? mode : modesCommuns[0]?.id || null
  const d = detailLot(selection.map((a) => a.prix), modeValide, frais, pct)
  const aExpedier = modeValide && modeValide !== 'main_propre'
  const prochainPalier = PALIERS_LOT.find((n) => n > selection.length && Number(reductions?.[n]) > pct)

  function basculer(id) {
    setChoisis((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  async function commander(e) {
    const bouton = e?.currentTarget
    setBusy(true); setError(null)
    try {
      const r = await api('/api/lots', { token, method: 'POST', body: {
        annonces: selection.map((a) => a.id), livraison: modeValide, message, engagement_video: engagement,
        adresse: aExpedier ? adresse : undefined, code_promo: promo?.code } })
      onDone?.(selection.map((a) => a.id))
      if (r.paiement === 'a_payer') {
        setRedirection(true)
        try { await payer(r.vente_id, token) } catch (e) { setError(`${e.message} Tu peux payer depuis ton espace, onglet Mes achats.`); setRedirection(false) }
        return
      }
      confettisSur(bouton)
      setDone(r.lot)
      toast('Lot commandé')
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const titre = done ? 'Lot commandé' : etape === 'choix' ? `Acheter un lot${vendeur ? ` chez ${vendeur.pseudo}` : ''}` : 'Commander le lot'
  return (
    <Modal open onClose={onClose} title={titre} width="max-w-xl">
      {erreurChargement ? <p className="text-down font-semibold">{erreurChargement}</p>
      : !vendeur || !frais ? <div className="skeleton h-64" />
      : !user ? (
        <>
          <p className="text-ink-soft mb-4">Connecte-toi pour réunir plusieurs articles dans un seul colis.</p>
          <button onClick={onLogin} className="btn btn-primary w-full">Se connecter</button>
        </>
      ) : user.id === vendeur.id ? (
        <p className="text-ink-soft">Ce sont tes annonces : tu ne peux pas les acheter.</p>
      ) : done ? (
        <div className="text-center">
          <div className="pop w-14 h-14 rounded-full bg-up text-white mx-auto flex items-center justify-center text-2xl mb-3">✓</div>
          <p className="text-ink-soft">
            Tes {done.nb} articles sont réservés pour toi, pour un total de <strong className="text-ink">{euro(done.total)}</strong>.
            {' '}<strong className="text-ink">{vendeur.pseudo}</strong> confirme chaque article puis les envoie dans un seul colis au centre PokeStars, qui les vérifie avant de te les expédier.
            Tu suis ta commande dans ton espace, onglet Mes achats.
          </p>
          <button onClick={onClose} className="btn btn-ink w-full mt-5">Fermer</button>
        </div>
      ) : etape === 'choix' ? (
        <div className="flex flex-col gap-4">
          {reductionMax(reductions) > 0 ? (
            <div className="rounded-2xl bg-screen px-4 py-3 text-sm">
              <p className="font-bold">Réductions sur les lots</p>
              <p className="text-ink-soft mt-0.5">
                {PALIERS_LOT.filter((n) => Number(reductions?.[n]) > 0).map((n) => `${n} articles : -${reductions[n]} %`).join(' · ')}
              </p>
            </div>
          ) : (
            <p className="text-sm text-ink-soft">Un seul paiement et un seul port pour tous les articles choisis.</p>
          )}
          <ul className="flex flex-col gap-2 max-h-[45vh] overflow-y-auto -mx-1 px-1">
            {annonces.map((a) => {
              const coche = choisis.has(a.id)
              return (
                <li key={a.id}>
                  <label className={`flex items-center gap-3 p-2.5 rounded-2xl border-2 cursor-pointer transition-colors ${coche ? 'border-ink bg-screen' : 'border-line hover:border-ink-soft'}`}>
                    <input type="checkbox" checked={coche} onChange={() => basculer(a.id)} className="accent-ink w-4 h-4 shrink-0" />
                    <ArticleImage src={a.photos?.[0] || a.image_url} nom={a.nom} alt="" categorie={a.categorie} className="w-11 h-14 rounded-lg bg-surface shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold leading-snug truncate">{a.nom}</span>
                      <span className="block text-xs text-ink-soft truncate">{[a.set_extension, etatAffiche(a), a.langue !== 'Français' && a.langue].filter(Boolean).join(', ')}</span>
                    </span>
                    <span className="font-bold tabular shrink-0">{euro(a.prix)}</span>
                  </label>
                </li>
              )
            })}
          </ul>
          {selection.length >= 2 && (
            <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm tabular rounded-2xl border border-line p-4">
              <dt className="text-ink-soft">{selection.length} articles</dt><dd className="text-right">{euro(d.sousTotal)}</dd>
              {d.reduction > 0 && <><dt className="text-up font-semibold">Réduction lot (-{pct} %)</dt><dd className="text-right text-up font-semibold">-{euro(d.reduction)}</dd></>}
              <dt className="text-ink-soft">Livraison (un seul colis)</dt><dd className="text-right">{modesCommuns.length ? `dès ${euro(Math.min(...modesCommuns.map((l) => l.prix)))}` : '—'}</dd>
            </dl>
          )}
          {prochainPalier && selection.length >= 1 && (
            <p className="text-sm font-semibold text-up">Ajoute {prochainPalier - selection.length} article{prochainPalier - selection.length > 1 ? 's' : ''} pour profiter de -{reductions[prochainPalier]} %.</p>
          )}
          {selection.length >= 2 && !modesCommuns.length && (
            <p className="text-sm text-down font-semibold">Ces articles n'ont aucun mode de livraison en commun : retires-en un.</p>
          )}
          <button onClick={() => setEtape('commande')} disabled={selection.length < 2 || !modesCommuns.length} className="btn btn-primary w-full">
            {selection.length < 2 ? 'Choisis au moins 2 articles' : `Continuer avec ${selection.length} articles`}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <button type="button" onClick={() => setEtape('choix')} className="text-sm font-semibold underline underline-offset-2 self-start cursor-pointer">
            ‹ Modifier le lot ({selection.length} articles)
          </button>
          <ChoixLivraison annonce={{ livraisons: modesCommuns.map((l) => l.id) }} frais={frais} value={modeValide} onChange={setMode} />
          {aExpedier && <AdresseLivraison value={adresse} onChange={setAdresse} relais={modeValide === 'point_relais'} />}
          <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm tabular rounded-2xl border border-line p-4">
            <dt className="text-ink-soft">{selection.length} articles</dt><dd className="text-right">{euro(d.sousTotal)}</dd>
            {d.reduction > 0 && <><dt className="text-up font-semibold">Réduction lot (-{pct} %)</dt><dd className="text-right text-up font-semibold">-{euro(d.reduction)}</dd></>}
            <dt className="text-ink-soft">Livraison{d.livraison ? `, ${d.livraison.label.toLowerCase()}` : ''}</dt><dd className="text-right">{d.port ? euro(d.port) : 'Gratuit'}</dd>
            <dt className="text-ink-soft">Protection acheteur</dt><dd className="text-right">{euro(d.commission)}</dd>
            {promo && <><dt className="text-up font-semibold">Code {promo.code}</dt><dd className="text-right text-up font-semibold">-{euro(promo.remise)}</dd></>}
            <dt className="font-bold pt-2 border-t border-line">Total</dt><dd className="text-right font-display font-extrabold text-lg pt-1.5 border-t border-line">{euro(totalApresPromo(d, promo))}</dd>
          </dl>
          <CodePromo token={token} montants={{ articles: d.article, port: d.port, commission: d.commission }} valeur={promo} onChange={setPromo} />
          <div>
            <label className="block text-sm font-semibold mb-1.5" htmlFor="lot-msg">Message au vendeur <span className="font-normal text-ink-soft">(facultatif)</span></label>
            <textarea id="lot-msg" className="field resize-none" rows={2} value={message} onChange={(e) => setMessage(e.target.value)} />
          </div>
          {error && <p className="text-down text-sm font-semibold">{error}</p>}
          <EngagementVideo action="acheter" checked={engagement} onChange={setEngagement} />
          <button onClick={commander} disabled={busy || !modeValide || !engagement || (aExpedier && !adresseComplete(adresse))} className="btn btn-primary w-full">
            {redirection ? 'Redirection vers le paiement sécurisé…' : busy ? 'Réservation…' : `Commander le lot pour ${euro(totalApresPromo(d, promo))}`}
          </button>
          <p className="text-xs text-ink-soft text-center">Un seul paiement, bloqué chez PokeStars jusqu'à la réception. Si un article n'est pas conforme, tu es remboursé de sa part.</p>
        </div>
      )}
    </Modal>
  )
}
