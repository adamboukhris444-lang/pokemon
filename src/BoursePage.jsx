import { useEffect, useMemo, useState } from 'react'
import { api, euro, pct, CountUp, Variation, Sparkline, Modal, Empty, CatChip, Segmented } from './ui.jsx'
import { ArticleImage, lienAnnonce } from './market.jsx'
import Bourse3D from './Bourse3D.jsx'
import { troisDActive } from './Scene3D.jsx'

const PERIODES = [
  { value: 7, label: '7 j' },
  { value: 30, label: '30 j' },
  { value: 90, label: '90 j' },
  { value: 0, label: 'Tout' },
]

const dateCourte = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
const nombre = (n, d = 0) => Number(n).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })

// Favoris : propres à ce navigateur, simple confort de lecture.
function useFavoris() {
  const [favoris, setFavoris] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem('bourse-favoris') || '[]')) } catch { return new Set() }
  })
  const basculer = (key) => setFavoris((f) => {
    const n = new Set(f)
    if (n.has(key)) n.delete(key)
    else n.add(key)
    try { localStorage.setItem('bourse-favoris', JSON.stringify([...n])) } catch {}
    return n
  })
  return [favoris, basculer]
}

function Etoile({ actif, onClick, label }) {
  return (
    <button onClick={(e) => { e.stopPropagation(); onClick() }} aria-pressed={actif} title={label} aria-label={label}
      className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-transform hover:scale-110 ${actif ? 'text-poke-yellow' : 'text-ink-soft hover:text-ink'}`}>
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden className={actif ? 'pop' : ''}>
        <path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z"
          fill={actif ? 'currentColor' : 'none'} stroke={actif ? 'var(--color-on-accent)' : 'currentColor'} strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

// ── Bandeau défilant ────────────────────────────────────────────────────────
function Ticker({ ventes }) {
  if (!ventes.length) return null
  const items = [...ventes, ...ventes]
  return (
    <div className="ticker bg-nuit text-white overflow-hidden rounded-2xl" aria-label="Dernières ventes conclues">
      <div className="ticker-track py-2.5">
        {items.map((v, i) => {
          const up = v.variation > 0.005, down = v.variation < -0.005
          return (
            <span key={i} className="flex items-center gap-2 px-5 text-sm whitespace-nowrap border-r border-white/15" aria-hidden={i >= ventes.length}>
              <span className="font-semibold">{v.nom}</span>
              <span className="tabular text-poke-yellow font-bold">{euro(v.prix)}</span>
              {v.variation !== null && v.variation !== undefined && (
                <span className={`tabular text-xs font-bold ${up ? 'text-[#5be39b]' : down ? 'text-[#ff8a8d]' : 'text-white/50'}`}>
                  {up ? '▲' : down ? '▼' : '■'} {pct(v.variation)}
                </span>
              )}
            </span>
          )
        })}
      </div>
    </div>
  )
}

// ── Graphique du PokéIndex (courbe + volumes) ──────────────────────────────
function IndexChart({ serie }) {
  const W = 760, H = 230, HV = 54, PAD = 6
  const [hover, setHover] = useState(null)
  if (serie.length < 2) return <p className="text-sm text-ink-soft py-16 text-center">L'indice se dessine à partir de deux jours de ventes.</p>
  const vals = serie.map((p) => p.valeur)
  const min = Math.min(...vals), max = Math.max(...vals)
  const span = max - min || max * 0.02 || 1
  const lo = min - span * 0.12, hi = max + span * 0.12
  const x = (i) => PAD + (i / (serie.length - 1)) * (W - PAD * 2)
  const y = (v) => 10 + (1 - (v - lo) / (hi - lo)) * (H - 20)
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const up = vals.at(-1) >= vals[0]
  const color = up ? 'var(--color-up)' : 'var(--color-down)'
  const vmax = Math.max(1, ...serie.map((p) => p.volume))
  const bw = Math.max(1.5, (W - PAD * 2) / serie.length - 2)
  const h = hover !== null ? serie[hover] : null

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H + HV + 22}`} className="w-full h-auto touch-none" role="img"
        aria-label={`PokéIndex : ${nombre(vals[0], 1)} au début de la période, ${nombre(vals.at(-1), 1)} aujourd'hui`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const rel = ((e.clientX - r.left) / r.width) * W
          setHover(Math.max(0, Math.min(serie.length - 1, Math.round(((rel - PAD) / (W - PAD * 2)) * (serie.length - 1)))))
        }}
        onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="idx-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity=".28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((k) => (
          <line key={k} x1="0" x2={W} y1={10 + k * (H - 20)} y2={10 + k * (H - 20)} stroke="var(--color-line)" strokeDasharray="2 6" />
        ))}
        <path d={`${d} L${x(vals.length - 1)},${H} L${x(0)},${H} Z`} fill="url(#idx-fill)" className="fade-in" />
        <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" className="draw" style={{ '--len': 3000 }} />
        <circle cx={x(vals.length - 1)} cy={y(vals.at(-1))} r="5" fill={color}>
          <animate attributeName="r" values="5;9;5" dur="2s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="1;.45;1" dur="2s" repeatCount="indefinite" />
        </circle>
        {serie.map((p, i) => {
          const bh = p.volume ? Math.max(2, (p.volume / vmax) * (HV - 6)) : 0
          return bh ? (
            <rect key={p.jour} x={x(i) - bw / 2} y={H + HV - bh} width={bw} height={bh} rx="1.5"
              fill={hover === i ? color : 'var(--color-ink-soft)'} opacity={hover === i ? 1 : 0.35} />
          ) : null
        })}
        {h && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1="6" y2={H + HV} stroke="var(--color-ink)" strokeOpacity=".3" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(h.valeur)} r="5" fill="var(--color-surface)" stroke={color} strokeWidth="2.5" />
          </g>
        )}
        <text x="0" y={H + HV + 18} fontSize="12" className="fill-ink-soft">{dateCourte(serie[0].jour)}</text>
        <text x={W} y={H + HV + 18} textAnchor="end" fontSize="12" className="fill-ink-soft">Aujourd'hui</text>
      </svg>
      {h && (
        <div className="absolute top-2 pointer-events-none bg-nuit text-white text-xs rounded-xl px-3 py-2 shadow-xl tabular"
          style={{ left: `clamp(0px, calc(${(x(hover) / W) * 100}% - 70px), calc(100% - 150px))` }}>
          <p className="font-bold">{new Date(h.jour).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' })}</p>
          <p>Indice <strong>{nombre(h.valeur, 1)}</strong></p>
          <p className="text-white/70">{h.nb ? `${h.nb} vente${h.nb > 1 ? 's' : ''}, ${euro(h.volume, 0)}` : 'Aucune vente'}</p>
        </div>
      )}
    </div>
  )
}

// ── Jauge de sentiment ──────────────────────────────────────────────────────
function Sentiment({ hausses, baisses, stables }) {
  const total = hausses + baisses + stables
  const part = total ? (hausses + stables / 2) / total : 0.5
  const [angle, setAngle] = useState(-90)
  // L'aiguille part de la gauche et se pose sur sa valeur.
  useEffect(() => { const t = setTimeout(() => setAngle(-90 + part * 180), 200); return () => clearTimeout(t) }, [part])
  const verdict = part > 0.65 ? 'Marché haussier' : part > 0.55 ? 'Plutôt haussier' : part >= 0.45 ? 'Marché stable' : part >= 0.35 ? 'Plutôt baissier' : 'Marché baissier'
  return (
    <div className="panel p-5 rise">
      <p className="text-sm text-ink-soft">Sentiment du marché, 7 jours</p>
      <svg viewBox="0 0 200 112" className="w-full max-w-[240px] mx-auto mt-2 block" role="img" aria-label={`${verdict} : ${hausses} produits en hausse, ${baisses} en baisse`}>
        <defs>
          <linearGradient id="jauge" x1="0" x2="1">
            <stop offset="0%" stopColor="var(--color-down)" />
            <stop offset="50%" stopColor="var(--color-poke-yellow)" />
            <stop offset="100%" stopColor="var(--color-up)" />
          </linearGradient>
        </defs>
        <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="url(#jauge)" strokeWidth="16" strokeLinecap="round" />
        <g style={{ transform: `rotate(${angle}deg)`, transformOrigin: '100px 100px', transition: 'transform 1.4s cubic-bezier(.3, 1.5, .5, 1)' }}>
          <line x1="100" y1="100" x2="100" y2="34" stroke="var(--color-ink)" strokeWidth="4" strokeLinecap="round" />
        </g>
        <circle cx="100" cy="100" r="8" fill="var(--color-ink)" />
      </svg>
      <p className="font-display font-bold text-xl text-center -mt-1">{verdict}</p>
      <div className="flex justify-center gap-4 text-sm mt-2 tabular">
        <span className="text-up font-semibold">▲ {hausses}</span>
        <span className="text-ink-soft">■ {stables}</span>
        <span className="text-down font-semibold">▼ {baisses}</span>
      </div>
    </div>
  )
}

// ── Carte du marché : taille = volume 30 j, couleur = variation 7 j ────────
function CarteMarche({ produits, onOpen }) {
  const tuiles = [...produits].sort((a, b) => (b.volume_30j || 0) - (a.volume_30j || 0))
  const maxVol = Math.max(1, ...tuiles.map((p) => p.volume_30j || 0))
  return (
    <div className="flex flex-wrap gap-1.5">
      {tuiles.map((p, i) => {
        const v = p.variation_7j ?? p.variation
        const force = v === null || v === undefined ? 0 : Math.min(85, Math.abs(v) * 450 + 18)
        const teinte = v > 0.005 ? 'var(--color-up)' : v < -0.005 ? 'var(--color-down)' : 'var(--color-ink-soft)'
        const poids = 1 + ((p.volume_30j || 0) / maxVol) * 5
        return (
          <button key={p.produit_key} onClick={() => onOpen(p)} style={{
            // Base proportionnelle à l'écran : mosaïque de 3 tuiles par ligne sur téléphone.
            flexGrow: poids, flexBasis: `clamp(88px, ${8 + poids * 2.4}vw, ${110 + poids * 22}px)`, '--i': Math.min(i, 20),
            background: `color-mix(in oklab, ${teinte} ${force}%, var(--color-surface))`,
          }}
            className="rise min-h-24 rounded-xl p-3 text-left cursor-pointer flex flex-col justify-between border border-line hover:scale-[1.03] hover:z-10 hover:shadow-lg transition-transform">
            <span className="font-semibold text-sm leading-tight line-clamp-2">{p.nom}</span>
            <span className="flex flex-wrap items-end justify-between gap-x-2 mt-2">
              <span className="font-display font-bold tabular whitespace-nowrap">{euro(p.dernier, 0)}</span>
              <span className="text-xs font-bold tabular whitespace-nowrap">{v === null || v === undefined ? '–' : pct(v)}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

// ── Graphique de prix d'un produit ─────────────────────────────────────────
function PriceChart({ ventes }) {
  const W = 640, H = 220, P = 40
  const [hover, setHover] = useState(null)
  if (ventes.length < 2) {
    return <p className="text-sm text-ink-soft py-10 text-center">Le graphique apparaît dès la deuxième vente sur la période.</p>
  }
  const prix = ventes.map((v) => Number(v.prix))
  const min = Math.min(...prix), max = Math.max(...prix)
  const span = max - min || max * 0.1 || 1
  const lo = min - span * 0.15, hi = max + span * 0.15
  const x = (i) => P + (i / (ventes.length - 1)) * (W - P - 8)
  const y = (v) => 8 + (1 - (v - lo) / (hi - lo)) * (H - 16)
  const d = prix.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const color = prix.at(-1) >= prix[0] ? 'var(--color-up)' : 'var(--color-down)'
  const h = hover !== null ? ventes[hover] : null
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H + 20}`} className="w-full h-auto touch-none" role="img" aria-label="Historique des prix de vente"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const rel = ((e.clientX - r.left) / r.width) * W
          setHover(Math.max(0, Math.min(ventes.length - 1, Math.round(((rel - P) / (W - P - 8)) * (ventes.length - 1)))))
        }}
        onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="pc-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity=".22" /><stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[hi - (hi - lo) * 0.1, (hi + lo) / 2, lo + (hi - lo) * 0.1].map((v) => (
          <g key={v}>
            <line x1={P} x2={W} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeDasharray="2 5" />
            <text x={P - 6} y={y(v) + 4} textAnchor="end" fontSize="11" className="fill-ink-soft tabular">{Math.round(v)}</text>
          </g>
        ))}
        <path d={`${d} L${x(prix.length - 1)},${H} L${x(0)},${H} Z`} fill="url(#pc-fill)" />
        <path key={ventes.length} d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" className="draw" style={{ '--len': 2000 }} />
        {prix.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5.5 : 2.5} fill={hover === i ? color : 'var(--color-surface)'} stroke={color} strokeWidth="2" />)}
        {h && <line x1={x(hover)} x2={x(hover)} y1="8" y2={H} stroke="var(--color-ink)" strokeOpacity=".25" />}
        <text x={P} y={H + 16} fontSize="11" className="fill-ink-soft">{dateCourte(ventes[0].conclue_at)}</text>
        <text x={W} y={H + 16} fontSize="11" textAnchor="end" className="fill-ink-soft">{dateCourte(ventes.at(-1).conclue_at)}</text>
      </svg>
      {h && (
        <div className="absolute top-1 pointer-events-none bg-nuit text-white text-xs rounded-lg px-2.5 py-1.5 shadow-lg tabular"
          style={{ left: `clamp(0px, calc(${(x(hover) / W) * 100}% - 60px), calc(100% - 140px))` }}>
          <strong>{euro(h.prix)}</strong>, {dateCourte(h.conclue_at)}{h.etat ? `, ${h.etat}` : ''}
        </div>
      )}
    </div>
  )
}

function ProduitModal({ produit, favori, onFavori, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [periode, setPeriode] = useState(0)

  useEffect(() => {
    api(`/api/bourse/produit?key=${encodeURIComponent(produit.produit_key)}`).then(setData).catch((e) => setError(e.message))
  }, [produit.produit_key])

  const ventes = useMemo(() => {
    if (!data) return []
    if (!periode) return data.ventes
    const debut = Date.now() - periode * 86400000
    return data.ventes.filter((v) => new Date(v.conclue_at).getTime() >= debut)
  }, [data, periode])

  const stats = [
    ['7 jours', produit.variation_7j, 'pct'], ['30 jours', produit.variation_30j, 'pct'],
    ['Plus haut', produit.plus_haut, 'euro'], ['Plus bas', produit.plus_bas, 'euro'],
    ['Moyenne', produit.moyenne, 'euro'], ['Ventes', produit.nb_ventes, 'brut'],
  ]

  return (
    <Modal open onClose={onClose} title={produit.nom} width="max-w-4xl">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 mb-5">
        <ArticleImage src={produit.image_url} nom={produit.nom} alt="" categorie={produit.categorie} className="w-20 h-24 rounded-xl bg-screen" />
        <div>
          <p className="text-sm text-ink-soft flex items-center gap-2"><CatChip categorie={produit.categorie} />{produit.set_extension}</p>
          <p className="font-display font-extrabold text-4xl tabular leading-none mt-1"><CountUp value={produit.dernier} format={(n) => euro(n)} /></p>
          <Variation value={produit.variation} className="mt-1" />
        </div>
        <div className="ml-auto"><Etoile actif={favori} onClick={onFavori} label={favori ? 'Retirer des favoris' : 'Ajouter aux favoris'} /></div>
      </div>

      <dl className="grid grid-cols-3 sm:grid-cols-6 gap-2 mb-5">
        {stats.map(([l, v, type], i) => (
          <div key={l} className="rise rounded-xl bg-surface-2 px-3 py-2.5" style={{ '--i': i }}>
            <dt className="text-xs text-ink-soft">{l}</dt>
            <dd className={`font-bold tabular mt-0.5 ${type === 'pct' && v > 0.005 ? 'text-up' : type === 'pct' && v < -0.005 ? 'text-down' : ''}`}>
              {v === null || v === undefined ? '–' : type === 'pct' ? pct(v) : type === 'euro' ? euro(v) : v}
            </dd>
          </div>
        ))}
      </dl>

      {error && <p className="text-down font-semibold">{error}</p>}
      {!data && !error && <div className="skeleton h-56" />}
      {data && (
        <>
          <div className="flex justify-end mb-2">
            <Segmented label="Période" value={periode} onChange={setPeriode} options={PERIODES} />
          </div>
          <PriceChart ventes={ventes} />

          <div className="grid md:grid-cols-2 gap-6 mt-6">
            <section>
              <h3 className="font-bold text-lg mb-2">En vente maintenant</h3>
              {data.offres.length === 0 ? (
                <p className="text-ink-soft text-sm">Personne ne vend ce produit pour le moment.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {data.offres.map((a) => (
                    <li key={a.id}>
                      <a href={lienAnnonce(a.id)} className="flex items-center gap-3 py-2.5 group">
                        <span className="flex-1 min-w-0 text-sm">
                          <span className="block font-semibold truncate group-hover:underline">{a.pseudo}</span>
                          <span className="block text-xs text-ink-soft">{a.etat || 'État non précisé'}</span>
                        </span>
                        <span className="font-display font-bold tabular">{euro(a.prix)}</span>
                        <span className="btn btn-primary btn-sm">Voir</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3 className="font-bold text-lg mb-2">Dernières ventes</h3>
              <ul className="divide-y divide-line max-h-72 overflow-y-auto pr-1">
                {[...data.ventes].reverse().map((v) => (
                  <li key={v.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="text-ink-soft tabular w-24 shrink-0">{new Date(v.conclue_at).toLocaleDateString('fr-FR')}</span>
                    <span className="text-ink-soft flex-1 truncate">{v.vendeur_pseudo}</span>
                    <span className="font-bold tabular">{euro(v.prix)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
    </Modal>
  )
}

function Mover({ p, onOpen }) {
  return (
    <button onClick={() => onOpen(p)} className="w-full flex items-center gap-3 py-2.5 text-left cursor-pointer group">
      <ArticleImage src={p.image_url} nom={p.nom} alt="" categorie={p.categorie} className="w-12 h-[3.75rem] rounded-md bg-screen shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-sm truncate group-hover:underline">{p.nom}</span>
        <span className="block text-xs text-ink-soft tabular">{euro(p.dernier)}</span>
      </span>
      <Sparkline data={p.historique} width={64} height={26} fill={false} />
      <Variation value={p.variation_7j ?? p.variation} />
    </button>
  )
}

const COLONNES = [
  { id: 'nom', label: 'Produit', val: (p) => p.nom.toLowerCase(), asc: true },
  { id: 'dernier', label: 'Cours', val: (p) => Number(p.dernier) },
  { id: 'v7', label: '7 j', val: (p) => p.variation_7j ?? -Infinity },
  { id: 'v30', label: '30 j', val: (p) => p.variation_30j ?? -Infinity },
  { id: 'vol', label: 'Volume 30 j', val: (p) => p.volume_30j || 0 },
  { id: 'nb', label: 'Ventes', val: (p) => p.nb_ventes },
]

export default function BoursePage({ onMarketplace }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [periode, setPeriode] = useState(30)
  const [tri, setTri] = useState({ col: 'vol', desc: true })
  const [cat, setCat] = useState('')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(null)
  const [favoris, basculerFavori] = useFavoris()

  useEffect(() => { api('/api/bourse').then(setData).catch((e) => setError(e.message)) }, [])

  // Repli si le serveur n'a pas encore été relancé avec le calcul de l'indice.
  const idx = data?.pokeindex || { serie: [], valeur: 1000 }
  const serie = useMemo(() => {
    if (!idx?.serie) return []
    return periode ? idx.serie.slice(-periode - 1) : idx.serie
  }, [idx, periode])
  const varPeriode = serie.length > 1 ? serie.at(-1).valeur / serie[0].valeur - 1 : null
  const volPeriode = serie.reduce((s, p) => s + p.volume, 0)
  const nbPeriode = serie.reduce((s, p) => s + p.nb, 0)

  const categories = useMemo(() => [...new Set((data?.produits || []).map((p) => p.categorie).filter(Boolean))].sort(), [data])

  const produits = useMemo(() => {
    if (!data) return []
    const q = search.trim().toLowerCase()
    const c = COLONNES.find((x) => x.id === tri.col)
    return data.produits
      .filter((p) => !q || [p.nom, p.set_extension].some((f) => (f || '').toLowerCase().includes(q)))
      .filter((p) => (cat === '★' ? favoris.has(p.produit_key) : !cat || p.categorie === cat))
      .sort((a, b) => {
        const va = c.val(a), vb = c.val(b)
        return (va > vb ? 1 : va < vb ? -1 : 0) * (tri.desc ? -1 : 1)
      })
  }, [data, tri, cat, search, favoris])

  const movers = useMemo(() => {
    const cotes = (data?.produits || []).map((p) => ({ ...p, v: p.variation_7j ?? p.variation })).filter((p) => p.v !== null && p.v !== undefined)
    return {
      hausses: cotes.filter((p) => p.v > 0).sort((a, b) => b.v - a.v).slice(0, 4),
      baisses: cotes.filter((p) => p.v < 0).sort((a, b) => a.v - b.v).slice(0, 4),
    }
  }, [data])

  if (error) return <div className="py-10"><p className="panel p-5 text-down font-semibold">{error}</p></div>

  return (
    <div className="pb-16">
      <div className="pt-6">{data && <Ticker ventes={data.recentes} />}</div>

      {/* Grand écran : le PokéIndex en 3D, avant le tableau de bord. */}
      {data && data.pokeindex?.serie?.length > 3 && troisDActive() && <Bourse3D data={data} />}

      <div className="pt-6 flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-4xl sm:text-5xl">Bourse</h1>
          <p className="text-ink-soft mt-2 max-w-xl">
            Les cours des cartes françaises, établis par les prix réellement payés entre membres.
          </p>
        </div>
        <button onClick={onMarketplace} className="btn btn-ink self-start md:self-auto">Voir les annonces</button>
      </div>

      {!data ? (
        <div className="grid gap-5"><div className="skeleton h-96" /><div className="skeleton h-64" /></div>
      ) : data.produits.length === 0 ? (
        <Empty title="Aucun produit coté pour l'instant" action={<button onClick={onMarketplace} className="btn btn-primary">Parcourir la marketplace</button>}>
          La Bourse s'ouvre avec la première vente conclue : dès qu'un vendeur confirme une commande, le produit apparaît ici avec son cours.
        </Empty>
      ) : (
        <>
          {/* PokéIndex */}
          <section className="grid lg:grid-cols-[1fr_280px] gap-5 mb-5">
            <div className="panel p-5 sm:p-6 rise">
              <div className="flex flex-wrap items-start justify-between gap-4 mb-3">
                <div>
                  <p className="text-sm text-ink-soft">PokéIndex</p>
                  <div className="flex items-end gap-3 flex-wrap">
                    <p className="font-display font-extrabold text-5xl leading-none tabular"><CountUp value={idx.valeur} format={(n) => nombre(n, 1)} /></p>
                    {varPeriode !== null && (
                      <span key={periode} className={`pop text-sm font-bold tabular px-2.5 py-1 rounded-full mb-1 ${varPeriode >= 0 ? 'bg-up/15 text-up' : 'bg-down/15 text-down'}`}>
                        {varPeriode >= 0 ? '▲' : '▼'} {pct(varPeriode)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-soft mt-1.5">
                    Base 1000 à la première vente. {nbPeriode} vente{nbPeriode > 1 ? 's' : ''}, {euro(volPeriode, 0)} échangés sur la période.
                  </p>
                </div>
                <Segmented label="Période" value={periode} onChange={setPeriode} options={PERIODES} />
              </div>
              <IndexChart key={periode} serie={serie} />
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-1 gap-5 content-start">
              <Sentiment {...(data.sentiment || { hausses: 0, baisses: 0, stables: 0 })} />
              <div className="panel p-5 rise" style={{ '--i': 2 }}>
                <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-sm">
                  <div><dt className="text-ink-soft">Volume total</dt><dd className="font-display font-bold text-lg tabular"><CountUp value={data.stats.volume} format={(n) => euro(n, 0)} /></dd></div>
                  <div><dt className="text-ink-soft">Ventes 7 j</dt><dd className="font-display font-bold text-lg tabular"><CountUp value={data.stats.nb_ventes_7j} /></dd></div>
                  <div><dt className="text-ink-soft">Produits cotés</dt><dd className="font-display font-bold text-lg tabular"><CountUp value={data.produits.length} /></dd></div>
                  <div><dt className="text-ink-soft">Vendeurs</dt><dd className="font-display font-bold text-lg tabular"><CountUp value={data.stats.nb_vendeurs} /></dd></div>
                </dl>
              </div>
            </div>
          </section>

          {/* Carte du marché */}
          <section data-reveal className="panel p-5 sm:p-6 mb-5">
            <div className="flex flex-wrap items-end justify-between gap-2 mb-4">
              <div>
                <h2 className="text-xl font-bold">Carte du marché</h2>
                <p className="text-sm text-ink-soft">Taille : volume échangé sur 30 jours. Couleur : variation sur 7 jours.</p>
              </div>
              <div className="flex items-center gap-2 text-xs text-ink-soft" aria-hidden>
                <span>Baisse</span>
                <span className="w-24 h-2.5 rounded-full" style={{ background: 'linear-gradient(90deg, var(--color-down), var(--color-surface-2), var(--color-up))' }} />
                <span>Hausse</span>
              </div>
            </div>
            <CarteMarche produits={data.produits} onOpen={setOpen} />
          </section>

          {/* Hausses, baisses, vendeurs */}
          <section data-reveal className="grid md:grid-cols-3 gap-5 mb-5">
            <div className="panel p-5">
              <h2 className="font-bold text-lg text-up">Plus fortes hausses</h2>
              <div className="divide-y divide-line">{movers.hausses.map((p) => <Mover key={p.produit_key} p={p} onOpen={setOpen} />)}</div>
              {movers.hausses.length === 0 && <p className="text-sm text-ink-soft mt-2">Aucune hausse cette semaine.</p>}
            </div>
            <div className="panel p-5">
              <h2 className="font-bold text-lg text-down">Plus fortes baisses</h2>
              <div className="divide-y divide-line">{movers.baisses.map((p) => <Mover key={p.produit_key} p={p} onOpen={setOpen} />)}</div>
              {movers.baisses.length === 0 && <p className="text-sm text-ink-soft mt-2">Aucune baisse cette semaine.</p>}
            </div>
            <div className="panel p-5">
              <h2 className="font-bold text-lg">Meilleurs vendeurs</h2>
              <ol className="mt-1 divide-y divide-line">
                {data.topVendeurs.map((v, i) => (
                  <li key={v.id} className="flex items-center gap-3 py-2.5">
                    <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${i === 0 ? 'bg-poke-yellow text-on-accent' : 'bg-screen'}`}>{i + 1}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold truncate">{v.pseudo || 'Membre'}</span>
                      <span className="block text-xs text-ink-soft">{v.nb_ventes} vente{v.nb_ventes > 1 ? 's' : ''}</span>
                    </span>
                    <span className="font-bold tabular text-sm">{euro(v.volume, 0)}</span>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* Cotes */}
          <section data-reveal className="panel overflow-hidden">
            <div className="p-5 flex flex-col gap-3 border-b border-line">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="font-bold text-xl">Toutes les cotes</h2>
                <label className="sr-only" htmlFor="b-search">Rechercher un produit coté</label>
                <input id="b-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un produit" className="field sm:w-64 py-2" />
              </div>
              <div>
                <Segmented label="Catégorie" value={cat} onChange={setCat} options={[
                  { value: '', label: 'Tout', count: data.produits.length },
                  { value: '★', label: '★ Favoris', count: favoris.size },
                  ...categories.map((c) => ({ value: c, label: c })),
                ]} />
              </div>
            </div>

            {produits.length === 0 ? (
              <p className="p-6 text-ink-soft">{cat === '★' ? 'Ajoute des produits à tes favoris avec l\'étoile pour les suivre ici.' : 'Aucun produit coté ne correspond.'}</p>
            ) : (
              <>
              {/* Téléphone : une ligne compacte par produit (nom, cours, variation 7 j). */}
              <ul className="md:hidden divide-y divide-line">
                {produits.map((p) => (
                  <li key={p.produit_key} className="flex items-center gap-2 pl-2 pr-4 py-3 cursor-pointer active:bg-surface-2" onClick={() => setOpen(p)}>
                    <Etoile actif={favoris.has(p.produit_key)} onClick={() => basculerFavori(p.produit_key)} label={favoris.has(p.produit_key) ? 'Retirer des favoris' : 'Ajouter aux favoris'} />
                    <ArticleImage src={p.image_url} nom={p.nom} alt="" categorie={p.categorie} className="w-11 h-14 rounded-md bg-screen shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm leading-snug line-clamp-2">{p.nom}</p>
                      <p className="text-xs text-ink-soft flex items-center gap-1.5 mt-0.5 min-w-0"><CatChip categorie={p.categorie} /><span className="truncate">{p.set_extension}</span></p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-display font-bold tabular">{euro(p.dernier)}</p>
                      <Variation value={p.variation_7j} vide="–" className="text-xs" />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block overflow-x-auto">
                <table className="tableau min-w-[880px]">
                  <thead>
                    <tr>
                      <th className="w-10"><span className="sr-only">Favori</span></th>
                      {COLONNES.map((c) => (
                        <th key={c.id} className={`${c.id === 'nom' ? '' : 'num'} cursor-pointer select-none hover:text-ink ${tri.col === c.id ? 'text-ink' : ''}`}
                          aria-sort={tri.col === c.id ? (tri.desc ? 'descending' : 'ascending') : 'none'}
                          onClick={() => setTri((t) => ({ col: c.id, desc: t.col === c.id ? !t.desc : !c.asc }))}>
                          {c.label}<span className={`ml-1 text-xs ${tri.col === c.id ? '' : 'opacity-30'}`}>{tri.col === c.id ? (tri.desc ? '↓' : '↑') : '↕'}</span>
                        </th>
                      ))}
                      <th>Tendance</th>
                      <th className="num">Meilleure offre</th>
                    </tr>
                  </thead>
                  <tbody>
                    {produits.map((p, i) => (
                      <tr key={p.produit_key} onClick={() => setOpen(p)} tabIndex={0}
                        onKeyDown={(e) => e.key === 'Enter' && setOpen(p)}
                        className="rise cursor-pointer" style={{ '--i': Math.min(i, 15) }}>
                        <td className="px-2"><Etoile actif={favoris.has(p.produit_key)} onClick={() => basculerFavori(p.produit_key)} label={favoris.has(p.produit_key) ? 'Retirer des favoris' : 'Ajouter aux favoris'} /></td>
                        <td>
                          <div className="flex items-center gap-3">
                            <ArticleImage src={p.image_url} nom={p.nom} alt="" categorie={p.categorie} className="w-12 h-[3.75rem] rounded-md bg-screen shrink-0" />
                            <div className="min-w-0">
                              <p className="font-semibold truncate max-w-[240px]">{p.nom}</p>
                              <p className="text-xs text-ink-soft flex items-center gap-1.5"><CatChip categorie={p.categorie} />{p.set_extension}</p>
                            </div>
                          </div>
                        </td>
                        <td className="num font-display font-bold text-base">{euro(p.dernier)}</td>
                        <td className="num"><Variation value={p.variation_7j} vide="–" /></td>
                        <td className="num"><Variation value={p.variation_30j} vide="–" /></td>
                        <td className="num">{euro(p.volume_30j || 0, 0)}</td>
                        <td className="num">{p.nb_ventes}</td>
                        <td><Sparkline data={p.historique} width={100} height={30} /></td>
                        <td className="num">
                          {p.meilleure_offre ? (
                            <span className="font-semibold">{euro(p.meilleure_offre)}<span className="block text-xs text-ink-soft font-normal">{p.nb_offres} annonce{p.nb_offres > 1 ? 's' : ''}</span></span>
                          ) : <span className="text-ink-soft">Aucune</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </section>
        </>
      )}

      {open && (
        <ProduitModal produit={open} favori={favoris.has(open.produit_key)} onFavori={() => basculerFavori(open.produit_key)} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}
