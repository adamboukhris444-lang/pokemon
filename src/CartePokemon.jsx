import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, euro, CountUp, Variation, Holo, useToast, Modal, confettisSur } from './ui.jsx'
import { memoriserRecherche, memoriserCardmarket, InstallationBouton } from './ReleveEbay.jsx'

// Dos de carte : sert de face cachée pendant le retournement d'ouverture.
function DosDeCarte() {
  return (
    <div className="absolute inset-0 rounded-[4.5%/3.2%] bg-[#1d3a8a] border-[6px] border-[#f2c230] flex items-center justify-center overflow-hidden"
      style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}>
      <div className="absolute inset-0 opacity-40" style={{ background: 'radial-gradient(circle at 50% 50%, #5fa8ff 0%, transparent 60%)' }} />
      <svg viewBox="0 0 32 32" className="w-1/2 relative" aria-hidden>
        <circle cx="16" cy="16" r="15" fill="white" />
        <path d="M1,16 A15,15 0 0,1 31,16 Z" fill="#e3350d" />
        <circle cx="16" cy="16" r="15" fill="none" stroke="#14213d" strokeWidth="2" />
        <line x1="1" y1="16" x2="31" y2="16" stroke="#14213d" strokeWidth="2" />
        <circle cx="16" cy="16" r="5" fill="#14213d" /><circle cx="16" cy="16" r="3" fill="white" />
      </svg>
    </div>
  )
}

// D'où vient le prix affiché (voir prixCartes côté serveur).
export const SOURCES = {
  ebay: { court: 'eBay FR', cls: 'bg-surface-2 text-ink-soft', titre: 'Médiane des 3 dernières ventes eBay, cartes françaises non gradées' },
  cardmarket_fr: { court: 'CM FR', cls: 'bg-[#e8f3ec] text-[#14593a]', titre: 'Cardmarket, offre Near Mint en français la moins chère' },
  cardmarket_fr_etat: { court: 'CM FR', cls: 'bg-[#e8f3ec] text-[#14593a]', titre: "Offres Cardmarket en français, dans l'état de l'exemplaire" },
  mixte: { court: 'eBay + CM', cls: 'bg-[#f1ecfb] text-[#4b2f8f]', titre: 'Peu de ventes eBay : prix ramené vers la cote Cardmarket' },
  cardmarket_langue: { court: 'Cardmarket', cls: 'bg-[#e8f3ec] text-[#14593a]', titre: 'Carte non française : cote Cardmarket toutes langues (surtout anglaises)' },
  estimation_etat: { court: 'Estim. état', cls: 'bg-[#fdf3e3] text-[#8a5a12]', titre: "Estimation selon l'état : prix Near Mint avec la décote habituelle de Cardmarket (Excellent −25 %, Bon état −40 %, Joué −55 %, Abîmé −70 %)" },
  cardmarket_fr_ed1: { court: 'CM FR Éd. 1', cls: 'bg-[#e8f3ec] text-[#14593a]', titre: 'Cardmarket, offres en français Première édition' },
  cardmarket_tendance: { court: 'Cardmarket', cls: 'bg-[#e8f3ec] text-[#14593a]', titre: 'Near Mint : tendance Cardmarket (ventes récentes), en attendant les offres françaises par état' },
  cardmarket: { court: 'Cardmarket', cls: 'bg-[#e8f3ec] text-[#14593a]', titre: 'Cote Cardmarket (guide des prix)' },
}

// Vignette de la grille : la carte, puis son prix et sa tendance dès qu'ils arrivent.
export function CarteTuile({ carte, prix, index, onOpen }) {
  const charge = prix !== undefined
  return (
    <button onClick={() => onOpen(carte)} className="rise flex flex-col cursor-pointer group text-left" style={{ '--i': index % 40 }}>
      <Holo className="carte-3d w-full overflow-hidden bg-surface-2 aspect-[63/88]" max={16}>
        <img src={carte.image} alt={carte.name} className="w-full h-full object-cover block text-transparent" loading="lazy" />
      </Holo>
      <span className="text-xs text-ink-soft mt-2 leading-tight truncate w-full group-hover:text-ink">{carte.setName}, n° {carte.number}</span>
      <span className="mt-1 h-6 flex items-center justify-between gap-1 w-full">
        {!charge ? (
          <span className="skeleton h-4 w-20" />
        ) : prix?.prix ? (
          <>
            <span className="font-display font-bold tabular pop" title={SOURCES[prix.source]?.titre}>{euro(prix.prix)}</span>
            {SOURCES[prix.source] && <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${SOURCES[prix.source].cls}`} title={SOURCES[prix.source].titre}>{SOURCES[prix.source].court}</span>}
            {prix.variation !== null && <Variation value={prix.variation} className="text-xs pop" />}
          </>
        ) : (
          <span className="text-xs text-ink-soft">Pas encore relevé</span>
        )}
      </span>
    </button>
  )
}

// Relevé groupé : les ventes eBay conclues de toutes les cartes affichées,
// réparties par numéro de carte par le favori.
export function ReleveCartes({ q, cartes, nom }) {
  const [url, setUrl] = useState(null)
  const [installer, setInstaller] = useState(false)
  useEffect(() => {
    if (!q) return
    api(`/api/releve-cartes/lien?q=${encodeURIComponent(q)}`).then((d) => setUrl(d.url)).catch(() => setUrl(null))
  }, [q])
  if (!url || !cartes.length) return null
  return (
    <>
      <button onClick={() => setInstaller(true)} className="btn btn-sm">Installer le favori</button>
      <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-sm"
        title="Ouvre les ventes eBay conclues de ces cartes, puis clique sur ton favori « Relever sur PokeStars »"
        onClick={() => memoriserRecherche(url, { type: 'cartes', name: nom, ids: cartes.map((c) => c.id), image: cartes.at(-1)?.image, retour: window.location.pathname + window.location.search })}>
        Relever les prix eBay
      </a>
      <Modal open={installer} onClose={() => setInstaller(false)} title="Bouton de relevé eBay">
        <p className="text-ink-soft mb-4">
          « Relever les prix eBay » ouvre les ventes conclues de ces cartes (françaises, non gradées, 240 par page).
          Clique alors sur ce favori : chaque vente est rattachée à sa carte grâce au numéro (« 006/165 ») et la
          médiane devient son prix. Tu peux passer à la page suivante d'eBay et recliquer pour en relever davantage.
        </p>
        <InstallationBouton />
      </Modal>
    </>
  )
}

// Prix des offres Cardmarket en français pour chaque état (Near Mint par
// défaut). Un état sans offre l'indique plutôt que d'afficher un prix inventé.
const ETATS_PRIX = ['Near Mint', 'Excellent', 'Bon état', 'Joué', 'Abîmé']
export function PrixParEtat({ parEtat, le, lien }) {
  const [etat, setEtat] = useState('Near Mint')
  if (!parEtat || !Object.keys(parEtat).length) return null
  const p = parEtat[etat]
  return (
    <div className="mt-6 rounded-2xl border border-line p-5 rise">
      <p className="text-sm text-ink-soft">Cardmarket, offres en français, selon l'état</p>
      <div className="flex flex-wrap gap-1.5 mt-3" role="group" aria-label="État de la carte">
        {ETATS_PRIX.map((e) => (
          <button key={e} type="button" aria-pressed={e === etat} onClick={() => setEtat(e)}
            className={`rounded-full px-3 py-1 text-xs font-semibold border cursor-pointer ${e === etat ? 'bg-ink text-screen border-ink' : 'border-line text-ink-soft hover:text-ink'}`}>
            {e}{parEtat[e] ? '' : ' ·'}
          </button>
        ))}
      </div>
      {p ? (
        <>
          <p className="font-display font-extrabold text-3xl leading-none mt-3 tabular">{euro(p.prix)}</p>
          <p className="text-xs text-ink-soft mt-2 tabular">
            Offre la moins chère en {etat}{p.nb > 1 ? ` (${p.nb} offres, jusqu'à ${euro(p.max)})` : ' (seule offre)'}
            {le ? `, relevé le ${new Date(le).toLocaleDateString('fr-FR')}` : ''}.
          </p>
        </>
      ) : (
        <p className="text-sm text-ink-soft mt-3">Aucune offre en français dans cet état lors du dernier relevé.</p>
      )}
      {lien && <a href={lien} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="inline-block text-xs font-semibold underline underline-offset-2 mt-2 hover:text-ink">Voir les offres sur Cardmarket</a>}
    </div>
  )
}

// Cote d'une version gradée (« PSA 10 ») : ses propres ventes eBay françaises,
// jamais mélangées avec la carte brute. Sans relevé, le lien eBay ouvre les
// ventes conclues de cette note pour les relever avec le favori.
const SOCIETES_DEFAUT = ['PSA', 'CGC', 'BGS', 'PCA', 'Collect Aura', 'SGC', 'Ace']
const NOTES_DEFAUT = ['10', '9,5', '9', '8,5', '8', '7', '6', '5', '4', '3', '2', '1']
// Tableau des notes : sociétés dans l'ordre habituel, meilleures notes d'abord.
function ordonnerGradations(liste) {
  const rang = (g) => { const i = SOCIETES_DEFAUT.findIndex((s) => g.startsWith(`${s} `)); return i < 0 ? 99 : i }
  const note = (g) => Number(g.split(' ').pop().replace(',', '.'))
  return [...liste].sort((a, b) => rang(a.gradation) - rang(b.gradation) || note(b.gradation) - note(a.gradation))
}

export function CoteGradee({ carte, onInstaller, onChoix }) {
  const [choix, setChoix] = useState(() => {
    try { return JSON.parse(localStorage.getItem('gradation-choisie')) || { societe: 'PSA', note: '10' } } catch { return { societe: 'PSA', note: '10' } }
  })
  const [listes, setListes] = useState({ societes: SOCIETES_DEFAUT, notes: NOTES_DEFAUT })
  const [data, setData] = useState(null)
  const [erreur, setErreur] = useState(null)

  useEffect(() => { api('/api/gradations').then(setListes).catch(() => {}) }, [])
  useEffect(() => {
    try { localStorage.setItem('gradation-choisie', JSON.stringify(choix)) } catch {}
    setData(null); setErreur(null)
    api(`/api/cartes/${encodeURIComponent(carte.id)}/gradee?societe=${encodeURIComponent(choix.societe)}&note=${encodeURIComponent(choix.note)}`)
      .then(setData).catch((e) => setErreur(e.message))
  }, [carte.id, choix])

  const r = data?.releve
  const gradation = data?.gradation || `${choix.societe} ${choix.note}`
  // La fiche ajoute à la collection l'exemplaire dans cette note.
  useEffect(() => { onChoix?.(gradation) }, [gradation])
  return (
    <div className="mt-6 rise">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          <span className="text-ink-soft">Société</span>
          <select value={choix.societe} onChange={(e) => setChoix((c) => ({ ...c, societe: e.target.value }))} className="field">
            {listes.societes.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-ink-soft">Note</span>
          <select value={choix.note} onChange={(e) => setChoix((c) => ({ ...c, note: e.target.value }))} className="field tabular">
            {listes.notes.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      {/* Toutes les notes relevées pour cette carte, toutes sociétés : un clic affiche le détail. */}
      {data?.toutes?.length > 0 && (
        <div className="mt-4 rounded-2xl border border-line overflow-hidden">
          <p className="px-4 pt-3 pb-1 text-sm font-bold">Cote par gradation</p>
          <table className="w-full text-sm tabular">
            <thead>
              <tr className="text-xs text-ink-soft text-left">
                <th className="px-4 py-1.5 font-normal">Société et note</th>
                <th className="px-4 py-1.5 font-normal text-right">Cote</th>
                <th className="px-4 py-1.5 font-normal text-right">Ventes</th>
              </tr>
            </thead>
            <tbody>
              {ordonnerGradations(data.toutes).map((t) => {
                const actif = t.gradation === gradation
                return (
                  <tr key={t.gradation} className={`border-t border-line ${actif ? 'bg-poke-yellow/20' : 'hover:bg-screen'}`}>
                    <td className="px-4 py-1.5">
                      <button type="button" className="font-semibold underline-offset-2 hover:underline cursor-pointer text-left" aria-pressed={actif}
                        onClick={() => { const m = t.gradation.match(/^(.+) (\S+)$/); if (m) setChoix({ societe: m[1], note: m[2] }) }}>
                        {t.gradation}
                      </button>
                    </td>
                    <td className="px-4 py-1.5 text-right font-bold">{euro(t.mediane)}</td>
                    <td className="px-4 py-1.5 text-right text-ink-soft">{t.nb}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="px-4 py-2 text-xs text-ink-soft border-t border-line">Médiane des 3 dernières ventes eBay françaises de chaque note.</p>
        </div>
      )}

      {erreur && <p className="text-down font-semibold mt-4">{erreur}</p>}
      {!data && !erreur && <div className="skeleton h-28 mt-4" />}
      {data && (r ? (
        <div className="mt-4 rounded-2xl bg-nuit text-white p-5">
          <p className="text-sm text-white/70">Médiane des {r.nb > 1 ? `${r.nb} dernières ventes` : 'dernière vente'} eBay en {gradation}, cartes françaises</p>
          <div className="flex items-end gap-4 mt-1">
            <p className="font-display font-extrabold text-5xl leading-none"><CountUp value={r.mediane} format={(n) => euro(n)} /></p>
            {r.variation !== null && r.variation !== undefined && <span className="pb-1 rounded-full bg-surface px-2 py-0.5"><Variation value={r.variation} /></span>}
          </div>
          <ul className="text-xs text-white/70 mt-3 tabular grid gap-0.5">
            {(r.ventes || []).map((v, i) => <li key={i}>{new Date(v.date).toLocaleDateString('fr-FR')} : {euro(v.prix)}</li>)}
          </ul>
          {r.nb < 3 && <p className="text-xs text-poke-yellow mt-2">Peu de ventes en {gradation} : prix indicatif, à confirmer par d'autres relevés.</p>}
        </div>
      ) : (
        <div className="mt-4 rounded-2xl border border-line p-5">
          <p className="font-bold">Pas encore de vente relevée en {gradation}</p>
          <p className="text-sm text-ink-soft mt-1">
            Ajoute-la à ta collection en {gradation} : ses ventes eBay seront relevées automatiquement chaque jour. Tu peux aussi ouvrir
            les ventes conclues ci-dessous et cliquer sur ton favori « Relever sur PokeStars » : seules les ventes françaises
            en {gradation} exactement seront gardées.
          </p>
        </div>
      ))}

      {data?.liens && (
        <div className="grid sm:grid-cols-2 gap-2.5 mt-3">
          <Lien href={data.liens.ebayVendus} sub={`Françaises en ${gradation}, prix réellement payés`}
            onClick={() => memoriserRecherche(data.liens.ebayVendus, { ...carte, gradation })}>eBay, ventes conclues {gradation}</Lien>
          <Lien href={data.liens.ebay} sub={`Françaises en ${gradation} en vente`}>eBay, annonces {gradation}</Lien>
        </div>
      )}
      <p className="text-sm text-ink-soft mt-3">
        La cote gradée vient uniquement des ventes eBay relevées pour cette note.{' '}
        <button onClick={onInstaller} className="font-semibold text-ink underline underline-offset-2 cursor-pointer">Installer le favori</button>
      </p>
    </div>
  )
}

function Lien({ href, children, sub, onClick, accent }) {
  if (!href) return null
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={onClick}
      className={`flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border hover:-translate-y-0.5 transition-all ${accent ? 'sm:col-span-2 border-[#14593a] bg-[#e8f3ec] text-[#14593a] hover:border-ink' : 'border-line bg-surface hover:border-ink'}`}>
      <span>
        <span className="block font-bold">{children}</span>
        {sub && <span className="block text-xs text-ink-soft">{sub}</span>}
      </span>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-ink-soft">
        <path d="M6 3h7v7M13 3 4 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </a>
  )
}

export function CarteDetail({ carte, token, onLogin, onClose, onBourse }) {
  const toast = useToast()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [ajout, setAjout] = useState('idle')
  const [installer, setInstaller] = useState(false)
  // « Brute » : prix de la carte telle quelle ; « Gradée » : cote d'une note précise (PSA 10…).
  const [version, setVersion] = useState('brute')
  const [gradation, setGradation] = useState(null)
  const gradee = version === 'gradee' && gradation

  useEffect(() => {
    api(`/api/cartes/${encodeURIComponent(carte.id)}`).then(setData).catch((e) => setError(e.message))
  }, [carte.id])

  // Référence : le parent se réaffiche à chaque lot de prix reçu et recréerait sinon l'écouteur.
  const fermer = useRef(onClose)
  fermer.current = onClose
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && fermer.current()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [])

  // Exemplaires déjà possédés : lus dans la collection à l'ouverture, pour que
  // l'état survive à un rechargement. Même correspondance que le serveur
  // (nom, extension et numéro).
  const [possedes, setPossedes] = useState(0)
  useEffect(() => {
    if (!token) return
    api('/api/items', { token })
      .then((items) => {
        // Identifiant TCGdex d'abord (unique) ; nom + extension + numéro pour les
        // cartes enregistrées sans identifiant.
        const it = items.find((i) => i.type === 'carte' && (i.carte_id && carte.id
          ? i.carte_id === carte.id
          : i.nom === carte.name && (i.set_extension || null) === (carte.setName || null) && String(i.numero_carte ?? '') === String(carte.number ?? '')))
        setPossedes(it ? Number(it.quantite) : 0)
      })
      .catch(() => {})
  }, [token, carte.name, carte.setName, carte.number])

  async function ajouter(e) {
    const bouton = e?.currentTarget
    if (!token) return onLogin()
    setAjout('pending')
    try {
      const r = await api('/api/items/from-catalogue', {
        token, method: 'POST',
        body: {
          nom: carte.name, type: 'carte', image: carte.imageHigh || carte.image, set_extension: carte.setName, numero_carte: carte.number, carte_id: carte.id,
          // Exemplaire gradé : son état porte la note, et le serveur prend la cote de cette note (jamais celle de la carte brute).
          ...(gradee ? { etat: `Gradée — ${gradation}` } : { prix: data?.prix?.prix || data?.releve?.mediane || null }),
        },
      })
      if (!gradee) setPossedes((n) => Number(r?.item?.quantite) || n + 1)
      setAjout('idle'); toast(gradee ? `Carte ajoutée à ta collection en ${gradation}` : 'Carte ajoutée à ta collection'); confettisSur(bouton)
    } catch (e) { setAjout('idle'); toast(e.message, 'error') }
  }

  const fr = data?.ebayFr
  const rel = data?.releve
  const second = rel || data?.prix
  const b = data?.bourse

  return createPortal(
    <>
    <div className="fixed inset-0 z-50 bg-nuit/85 backdrop-blur-md overflow-y-auto fade-in" onClick={onClose}>
      <div className="min-h-full flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl grid md:grid-cols-[minmax(0,380px)_1fr] gap-8 items-center" onClick={(e) => e.stopPropagation()}
          role="dialog" aria-modal="true" aria-label={carte.name}>

          {/* La carte se retourne à l'ouverture, puis réagit au pointeur. */}
          <div className="mx-auto w-full max-w-[340px] md:max-w-none" style={{ perspective: '1400px' }}>
            <div className="flip-in relative aspect-[63/88]" style={{ transformStyle: 'preserve-3d' }}>
              <Holo className="absolute inset-0 rounded-[4.5%/3.2%] overflow-hidden shadow-[0_30px_60px_-20px_rgba(0,0,0,.7)]" max={18}
                style={{ backfaceVisibility: 'hidden' }}>
                {/* L'image de la grille est déjà en cache : elle s'affiche tout de suite, la HD la remplace en fondu. */}
                <img src={carte.image} alt={carte.name} className="w-full h-full object-cover block bg-surface-2 text-transparent"
                  onError={(e) => { if (carte.imageFallback && e.currentTarget.src !== carte.imageFallback) e.currentTarget.src = carte.imageFallback }} />
                {carte.imageHigh && (
                  <img src={carte.imageHigh} alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover opacity-0 transition-opacity duration-500"
                    onLoad={(e) => { e.currentTarget.style.opacity = 1 }}
                    onError={(e) => {
                      const el = e.currentTarget
                      if (carte.imageHighFallback && el.src !== carte.imageHighFallback) el.src = carte.imageHighFallback
                      else el.remove()
                    }} />
                )}
              </Holo>
              <DosDeCarte />
            </div>
          </div>

          <div className="bg-surface rounded-[28px] p-6 sm:p-8 slide-in">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm text-ink-soft">{[data?.extension || carte.setName, `n° ${data?.numero || carte.number}`].join(', ')}</p>
                <h2 className="text-3xl sm:text-4xl leading-tight">{carte.name}</h2>
                {data?.rarete && <p className="text-sm text-ink-soft mt-1">{data.rarete}{data.illustrateur ? `, illustrée par ${data.illustrateur}` : ''}</p>}
                {/* Identification officielle, telle qu'imprimée en bas de la carte. */}
                {data && (data.codeOfficiel || data.regulation || data.variantes?.length > 0) && (
                  <p className="text-xs text-ink-soft mt-1 tabular">
                    {[data.codeOfficiel && `${data.codeOfficiel} ${data.numero || ''}`.trim(),
                      data.regulation && `Régulation ${data.regulation}`,
                      data.variantes?.length > 0 && `Existe en : ${data.variantes.join(', ').toLowerCase()}`].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
              <button onClick={onClose} className="btn btn-ghost btn-sm -mr-2" aria-label="Fermer">✕</button>
            </div>

            {error && <p className="mt-6 text-down font-semibold">{error}</p>}
            {!data && !error && (
              <div className="mt-6 grid gap-3"><div className="skeleton h-16 w-48" /><div className="skeleton h-28" /><div className="skeleton h-24" /></div>
            )}

            {data && (
              <>
                <div className="mt-6 inline-flex rounded-full border border-line p-1" role="group" aria-label="Version de la carte">
                  {[['brute', 'Brute'], ['gradee', 'Gradée']].map(([v, l]) => (
                    <button key={v} type="button" aria-pressed={version === v} onClick={() => setVersion(v)}
                      className={`rounded-full px-4 py-1.5 text-sm font-semibold cursor-pointer ${version === v ? 'bg-ink text-screen' : 'text-ink-soft hover:text-ink'}`}>{l}</button>
                  ))}
                </div>

                {version === 'gradee' && <CoteGradee carte={carte} onInstaller={() => setInstaller(true)} onChoix={setGradation} />}

                {version === 'brute' && <>
                {data.prix ? (
                  <div className="mt-6 rounded-2xl bg-nuit text-white p-5 rise">
                    <p className="text-sm text-white/70">{SOURCES[data.prix.source]?.titre}</p>
                    <div className="flex items-end gap-4 mt-1">
                      <p className="font-display font-extrabold text-5xl leading-none"><CountUp value={data.prix.prix} format={(n) => euro(n)} /></p>
                      {data.prix.variation !== null && data.prix.variation !== undefined && (
                        <span className="pb-1 rounded-full bg-surface px-2 py-0.5"><Variation value={data.prix.variation} /></span>
                      )}
                    </div>
                    {/* Détail des sources, pour comprendre le prix retenu. */}
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-white/70 mt-3 tabular">
                      {data.cardmarketFr && <>
                        <dt>Cardmarket, offres en français</dt>
                        <dd>{euro(data.cardmarketFr.prix)} ({data.cardmarketFr.nb} offres, le {new Date(data.cardmarketFr.le).toLocaleDateString('fr-FR')})</dd>
                      </>}
                      {data.cardmarketFr?.parEdition && <>
                        <dt>Édition 1 / Édition 2 (FR)</dt>
                        <dd>Édition 1 : {data.cardmarketFr.parEdition.ed1 ? euro(data.cardmarketFr.parEdition.ed1) : '—'} · Édition 2 : {data.cardmarketFr.parEdition.ed2 ? euro(data.cardmarketFr.parEdition.ed2) : '—'}</dd>
                      </>}
                      {data.guideCardmarket?.prix && <>
                        <dt>Cardmarket, toutes langues</dt>
                        <dd>{euro(data.guideCardmarket.prix)} (moyenne 30 jours du guide des prix)</dd>
                      </>}
                      {rel && <>
                        <dt className="text-white/50">eBay FR, ventes conclues</dt>
                        <dd className="text-white/50">{euro(rel.mediane)} ({rel.nb > 1 ? `médiane des ${rel.nb} dernières ventes` : 'une seule vente'}, la dernière le {new Date(rel.derniere || rel.le).toLocaleDateString('fr-FR')})</dd>
                      </>}
                    </dl>
                    {data.prix.ecarte && <p className="text-xs text-poke-yellow mt-2">Les ventes eBay relevées sont trop rares et bien au-dessus de la cote : elles sont écartées.</p>}
                    {data.prix.source === 'mixte' && <p className="text-xs text-white/60 mt-2">Peu de ventes eBay : le prix est ramené vers la cote Cardmarket.</p>}
                    {data.prix.source === 'cardmarket' && !data.prix.ecarte && <p className="text-xs text-white/60 mt-2">Cote Cardmarket : moyenne des ventes des 30 derniers jours (guide des prix).</p>}
                  </div>
                ) : null}

                {data.cardmarketFr && <PrixParEtat parEtat={data.cardmarketFr.parEtat} le={data.cardmarketFr.le} lien={data.liens?.cardmarketFr} />}

                {fr && (
                  <div className={`mt-6 rounded-2xl p-5 rise ${second ? 'border border-line' : 'bg-nuit text-white'}`}>
                    <p className={`text-sm ${second ? 'text-ink-soft' : 'text-white/70'}`}>Annonces eBay en cours, cartes françaises</p>
                    <p className={`font-display font-extrabold leading-none mt-1 ${second ? 'text-2xl' : 'text-5xl'}`}><CountUp value={fr.price} format={(n) => euro(n)} /></p>
                    <p className={`text-xs mt-2 ${second ? 'text-ink-soft' : 'text-white/60'}`}>
                      Médiane de {fr.samples} annonces en cours, non gradées, de {euro(fr.min)} à {euro(fr.max)}.
                    </p>
                  </div>
                )}

                {!data.prix && !fr && (
                  <div className="mt-6 rounded-2xl bg-nuit text-white p-5 rise">
                    <p className="font-bold">Pas encore de prix pour cette carte</p>
                    <p className="text-sm text-white/70 mt-1">
                      Cardmarket n'a pas encore de cote pour cette carte. Ouvre « Cardmarket, offres en français » plus bas
                      pour voir les prix du moment.
                    </p>
                  </div>
                )}
                </>}

                <div className="mt-6 rounded-2xl border-2 border-ink p-4 flex flex-wrap items-center gap-4 justify-between">
                  <div>
                    <p className="font-bold">Bourse PokeStars</p>
                    <p className="text-sm text-ink-soft">
                      {b?.nb_ventes ? <>Dernière vente entre membres : <strong className="text-ink tabular">{euro(b.dernier)}</strong> ({b.nb_ventes} vente{b.nb_ventes > 1 ? 's' : ''})</> : 'Aucune vente conclue entre membres pour l\'instant.'}
                      {b?.nb_offres > 0 && <>, {b.nb_offres} annonce{b.nb_offres > 1 ? 's' : ''} dès {euro(b.meilleure_offre)}</>}
                    </p>
                  </div>
                  <button onClick={onBourse} className="btn btn-sm">{b?.nb_offres > 0 ? 'Voir les annonces' : 'Voir la Bourse'}</button>
                </div>

                {version === 'brute' && <>
                <h3 className="font-bold mt-6 mb-2">Acheter ou comparer ailleurs</h3>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <Lien accent href={data.liens.cardmarketFr || data.liens.cardmarket} sub="Filtre « Français » à cocher sur Cardmarket"
                    onClick={() => memoriserCardmarket(carte)}>Cardmarket, offres en français</Lien>
                  <Lien href={data.liens.ebay} sub="Cartes françaises non gradées en vente">eBay</Lien>
                  <Lien href={data.liens.ebayVendus} sub="Françaises non gradées, prix réellement payés"
                    onClick={() => memoriserRecherche(data.liens.ebayVendus, carte)}>eBay, ventes conclues</Lien>
                </div>

                <p className="text-sm text-ink-soft mt-3">
                  Le prix affiché vient de Cardmarket et se met à jour tout seul chaque jour. Pour comparer avec les ventes eBay : ouvre « eBay, ventes conclues », puis clique sur ton favori « Relever sur PokeStars ».{' '}
                  <button onClick={() => setInstaller(true)} className="font-semibold text-ink underline underline-offset-2 cursor-pointer">Installer le favori</button>
                </p>
                </>}

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  {gradee ? (
                    <button onClick={ajouter} disabled={ajout !== 'idle'} className="btn btn-primary">
                      {ajout === 'pending' ? 'Ajout…' : `Ajouter en ${gradation} à ma collection`}
                    </button>
                  ) : possedes > 0 ? (
                    <>
                      <span key={possedes} className="pop inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-up text-white font-bold text-sm">
                        ✓ Dans ta collection{possedes > 1 ? `, ${possedes} exemplaires` : ''}
                      </span>
                      <button onClick={ajouter} disabled={ajout !== 'idle'} className="btn btn-sm">
                        {ajout === 'pending' ? 'Ajout…' : 'Ajouter un exemplaire'}
                      </button>
                    </>
                  ) : (
                    <button onClick={ajouter} disabled={ajout !== 'idle'} className="btn btn-primary">
                      {ajout === 'pending' ? 'Ajout…' : 'Ajouter à ma collection'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
    <Modal open={installer} onClose={() => setInstaller(false)} title="Bouton de relevé eBay">
      <InstallationBouton />
    </Modal>
    </>,
    document.body
  )
}
