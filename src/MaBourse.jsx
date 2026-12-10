import { useEffect, useMemo, useState } from 'react'
import { api, euro, pct, CountUp, Segmented } from './ui.jsx'
import { ArticleImage } from './market.jsx'

const PERIODES = [
  { value: 7, label: '7 j' }, { value: 30, label: '30 j' }, { value: 90, label: '90 j' },
  { value: 365, label: '1 an' }, { value: 0, label: 'Tout' },
]
const dateCourte = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
const signe = (n) => (n > 0 ? '+' : '')
const COULEURS = ['var(--color-poke-yellow)', 'var(--color-type-water)', 'var(--color-up)', 'var(--color-type-psychic)', 'var(--color-type-fire)', 'var(--color-type-dragon)', 'var(--color-ink-soft)']

export function BadgePro() {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-extrabold px-2.5 py-1 rounded-full text-[#3a2600] shadow-sm"
      style={{ background: 'linear-gradient(120deg, #ffe27a, #ffb800 45%, #ffd84d 70%, #fff1b8)' }} title="Fonction PokeStars Pro">
      <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" fill="currentColor" /></svg>
      PRO
    </span>
  )
}

// Courbe de la valeur (aire) et de l'investi (pointillés), avec curseur.
function Courbe({ serie }) {
  const W = 820, H = 260, P = 8
  const [hover, setHover] = useState(null)
  if (serie.length < 2) return <p className="text-sm text-ink-soft py-16 text-center">La courbe apparaît à partir de deux jours d'historique.</p>
  const vals = serie.flatMap((p) => [p.valeur, p.investi])
  const min = Math.min(...vals), max = Math.max(...vals)
  const span = max - min || max * 0.05 || 1
  const lo = Math.max(0, min - span * 0.15), hi = max + span * 0.12
  const x = (i) => P + (i / (serie.length - 1)) * (W - P * 2)
  const y = (v) => 12 + (1 - (v - lo) / (hi - lo)) * (H - 24)
  const ligne = (k) => serie.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ')
  const gain = serie.at(-1).valeur - serie.at(-1).investi >= 0
  const color = gain ? 'var(--color-up)' : 'var(--color-down)'
  // Zone estimée : jours où une partie de la valeur est comptée au prix d'achat.
  const finEstime = serie.findLastIndex((p) => p.estime > 0 && p.estime >= p.valeur * 0.5)
  const largeurEstime = finEstime >= 0 ? x(Math.min(serie.length - 1, finEstime + 0.5)) : 0
  const h = hover !== null ? serie[hover] : null
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full h-auto touch-none" role="img"
        aria-label={`Valeur de la collection : ${euro(serie[0].valeur)} au début de la période, ${euro(serie.at(-1).valeur)} aujourd'hui`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const rel = ((e.clientX - r.left) / r.width) * W
          setHover(Math.max(0, Math.min(serie.length - 1, Math.round(((rel - P) / (W - P * 2)) * (serie.length - 1)))))
        }}
        onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="mb-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity=".32" /><stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
          <pattern id="mb-hachures" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="8" stroke="var(--color-ink-soft)" strokeOpacity=".18" strokeWidth="3" />
          </pattern>
        </defs>
        {[0.25, 0.5, 0.75].map((k) => <line key={k} x1="0" x2={W} y1={12 + k * (H - 24)} y2={12 + k * (H - 24)} stroke="var(--color-line)" strokeDasharray="2 6" />)}
        {finEstime >= 0 && <rect x="0" y="0" width={largeurEstime} height={H} fill="url(#mb-hachures)" />}
        <path d={`${ligne('valeur')} L${x(serie.length - 1)},${H} L${x(0)},${H} Z`} fill="url(#mb-fill)" className="fade-in" />
        <path d={ligne('investi')} fill="none" stroke="var(--color-ink-soft)" strokeWidth="2" strokeDasharray="6 6" opacity=".8" />
        <path d={ligne('valeur')} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" className="draw" style={{ '--len': 3500 }} />
        <circle cx={x(serie.length - 1)} cy={y(serie.at(-1).valeur)} r="5" fill={color}>
          <animate attributeName="r" values="5;10;5" dur="2s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="1;.4;1" dur="2s" repeatCount="indefinite" />
        </circle>
        {h && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1="6" y2={H} stroke="var(--color-ink)" strokeOpacity=".3" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(h.investi)} r="4" fill="var(--color-surface)" stroke="var(--color-ink-soft)" strokeWidth="2" />
            <circle cx={x(hover)} cy={y(h.valeur)} r="6" fill="var(--color-surface)" stroke={color} strokeWidth="3" />
          </g>
        )}
        <text x="0" y={H + 18} fontSize="12" className="fill-ink-soft">{dateCourte(serie[0].jour)}</text>
        <text x={W} y={H + 18} textAnchor="end" fontSize="12" className="fill-ink-soft">Aujourd'hui</text>
      </svg>
      {h && (
        <div className="absolute top-2 pointer-events-none bg-nuit text-white text-xs rounded-xl px-3 py-2 shadow-xl tabular"
          style={{ left: `clamp(0px, calc(${(x(hover) / W) * 100}% - 80px), calc(100% - 175px))` }}>
          <p className="font-bold mb-0.5">{new Date(h.jour).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</p>
          <p>Valeur <strong>{euro(h.valeur)}</strong></p>
          <p className="text-white/70">Investi {euro(h.investi)}</p>
          <p className={h.valeur - h.investi >= 0 ? 'text-[#5be39b]' : 'text-[#ff8a8d]'}>Plus-value {signe(h.valeur - h.investi)}{euro(h.valeur - h.investi)}</p>
        </div>
      )}
    </div>
  )
}

// Anneau de répartition de la valeur.
function Anneau({ parts }) {
  const total = parts.reduce((s, p) => s + p.valeur, 0) || 1
  const R = 52, C = 2 * Math.PI * R
  let cumul = 0
  return (
    <div className="flex items-center gap-5">
      <svg viewBox="0 0 140 140" className="w-32 h-32 shrink-0 -rotate-90" aria-hidden>
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--color-surface-2)" strokeWidth="18" />
        {parts.map((p, i) => {
          const long = (p.valeur / total) * C
          const el = (
            <circle key={p.label} cx="70" cy="70" r={R} fill="none" stroke={COULEURS[i % COULEURS.length]} strokeWidth="18"
              strokeDasharray={`${long} ${C}`} strokeDashoffset={-cumul}
              style={{ animation: `anneau .9s ${150 + i * 120}ms both cubic-bezier(.2,.8,.2,1)`, '--long': long, '--c': C }} />
          )
          cumul += long
          return el
        })}
      </svg>
      <ul className="flex-1 min-w-0 space-y-1.5 text-sm">
        {parts.map((p, i) => (
          <li key={p.label} className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COULEURS[i % COULEURS.length] }} />
            <span className="flex-1 truncate">{p.label}</span>
            <span className="font-semibold tabular">{Math.round((p.valeur / total) * 100)} %</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Ligne({ a, max }) {
  const pv = a.plus_value + a.realise
  const r = a.investi > 0 ? pv / a.investi : null
  return (
    <li className="flex items-center gap-3 py-2">
      <ArticleImage src={a.image} nom={a.nom} alt="" categorie={a.type === 'carte' ? 'Carte' : null} className="w-11 h-11 rounded-lg p-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold truncate">{a.nom}</p>
        <div className="h-1.5 rounded-full bg-surface-2 mt-1 overflow-hidden">
          <div className={`h-full rounded-full origin-left ${pv >= 0 ? 'bg-up' : 'bg-down'}`}
            style={{ width: `${Math.min(100, (Math.abs(pv) / (max || 1)) * 100)}%`, animation: 'grow .8s .2s both cubic-bezier(.2,.8,.2,1)' }} />
        </div>
      </div>
      <div className="text-right tabular">
        <p className={`text-sm font-bold ${pv >= 0 ? 'text-up' : 'text-down'}`}>{signe(pv)}{euro(pv, Math.abs(pv) < 10 ? 2 : 0)}</p>
        {r !== null && <p className="text-xs text-ink-soft">{pct(r)}</p>}
      </div>
    </li>
  )
}

export default function MaBourse({ token }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [periode, setPeriode] = useState(30)
  const [repartition, setRepartition] = useState('type')

  useEffect(() => { api('/api/ma-bourse', { token }).then(setData).catch((e) => setError(e.message)) }, [token])

  const serie = useMemo(() => {
    if (!data?.serie?.length) return []
    return periode ? data.serie.slice(-periode - 1) : data.serie
  }, [data, periode])

  const parts = useMemo(() => {
    const groupes = new Map()
    for (const a of data?.articles || []) {
      if (!a.valeur) continue
      const k = repartition === 'type' ? (a.type === 'carte' ? 'Cartes' : 'Produits scellés') : (a.set_extension || 'Sans extension')
      groupes.set(k, (groupes.get(k) || 0) + a.valeur)
    }
    const liste = [...groupes].map(([label, valeur]) => ({ label, valeur })).sort((a, b) => b.valeur - a.valeur)
    if (liste.length > 6) liste.splice(5, liste.length, { label: 'Autres', valeur: liste.slice(5).reduce((s, p) => s + p.valeur, 0) })
    return liste
  }, [data, repartition])

  if (error) return <p className="panel p-5 text-down font-semibold mb-6">{error}</p>
  if (!data) return <div className="skeleton h-96 mb-6" />
  if (!data.serie?.length) return null

  const fin = serie.at(-1), deb = serie[0]
  const latente = fin.valeur - fin.investi
  const total = latente + fin.realise
  const rendement = fin.investi > 0 ? total / fin.investi : null
  const varPeriode = deb.valeur > 0 ? fin.valeur / deb.valeur - 1 : null
  const tries = [...data.articles].sort((a, b) => (b.plus_value + b.realise) - (a.plus_value + a.realise))
  const top = tries.slice(0, 3)
  // « À surveiller » seulement pour de vraies pertes ; sinon les rendements les plus faibles.
  const pertes = tries.filter((a) => a.plus_value + a.realise < 0).reverse().slice(0, 3)
  const flop = pertes.length ? pertes : [...tries].filter((a) => !top.includes(a) && a.investi > 0)
    .sort((a, b) => (a.plus_value + a.realise) / a.investi - (b.plus_value + b.realise) / b.investi).slice(0, 3)
  const maxPv = Math.max(...tries.map((a) => Math.abs(a.plus_value + a.realise)), 1)
  const estimeAuj = fin.estime > 0 ? fin.estime / (fin.valeur || 1) : 0

  return (
    <section className="mb-8 grid xl:grid-cols-[1fr_340px] gap-5">
      <div className="panel p-5 sm:p-6 rise relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-[.12] blur-3xl pointer-events-none" style={{ background: total >= 0 ? 'var(--color-up)' : 'var(--color-down)' }} aria-hidden />
        <div className="relative flex flex-wrap items-start justify-between gap-4 mb-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold">Ma bourse</h2>
              <BadgePro />
            </div>
            <p className="text-sm text-ink-soft">Toute ta collection, cartes et produits scellés</p>
            <p className="font-display font-extrabold text-5xl leading-none tabular mt-2"><CountUp value={fin.valeur} format={(n) => euro(n)} /></p>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span key={`pv${periode}`} className={`pop text-sm font-bold tabular px-2.5 py-1 rounded-full ${total >= 0 ? 'bg-up/15 text-up' : 'bg-down/15 text-down'}`}>
                {total >= 0 ? '▲' : '▼'} {signe(total)}{euro(total)}{rendement !== null ? ` (${pct(rendement)})` : ''}
              </span>
              <span className="text-sm text-ink-soft">de plus-value totale</span>
            </div>
          </div>
          <Segmented label="Période" value={periode} onChange={setPeriode} options={PERIODES} />
        </div>

        <Courbe key={periode} serie={serie} />

        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-soft mt-1">
          <span className="flex items-center gap-1.5"><span className={`w-4 h-1 rounded-full ${total >= 0 ? 'bg-up' : 'bg-down'}`} />Valeur de la collection</span>
          <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-ink-soft" />Montant investi</span>
          {serie.some((p) => p.estime > 0) && (
            <span className="flex items-center gap-1.5"><span className="w-4 h-3 rounded-sm" style={{ background: 'repeating-linear-gradient(45deg, var(--color-line) 0 2px, transparent 2px 5px)' }} />
              Période estimée : articles sans cote comptés à leur prix d'achat</span>
          )}
        </div>

        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          {[
            ['Sur la période', varPeriode === null ? '–' : pct(varPeriode), varPeriode],
            ['Plus-value latente', `${signe(latente)}${euro(latente)}`, latente],
            ['Déjà encaissé', `${signe(fin.realise)}${euro(fin.realise)}`, fin.realise],
            ['Investi', euro(fin.investi), null],
          ].map(([l, v, ton], i) => (
            <div key={l} className="rise rounded-2xl bg-surface-2 px-4 py-3" style={{ '--i': i + 2 }}>
              <dt className="text-xs text-ink-soft">{l}</dt>
              <dd className={`font-display font-bold text-lg tabular mt-0.5 ${ton > 0.004 ? 'text-up' : ton < -0.004 ? 'text-down' : ''}`}>{v}</dd>
            </div>
          ))}
        </dl>
        {estimeAuj > 0.3 && (
          <p className="text-xs text-ink-soft mt-4">
            {Math.round(estimeAuj * 100)} % de la valeur n'a pas encore de cote : renseigne la cote de tes articles ou fais un relevé eBay pour une courbe plus juste.
            Chaque jour, une photo de ta collection est enregistrée et remplace l'estimation.
          </p>
        )}
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-1 gap-5 content-start">
        <div className="panel p-5 rise" style={{ '--i': 3 }}>
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="font-bold">Répartition</h3>
            <div className="flex gap-1 bg-surface-2 rounded-full p-1 text-xs font-semibold">
              {[['type', 'Type'], ['extension', 'Extension']].map(([v, l]) => (
                <button key={v} onClick={() => setRepartition(v)} aria-pressed={repartition === v}
                  className={`px-2.5 py-1 rounded-full cursor-pointer transition-colors ${repartition === v ? 'bg-ink text-surface' : 'text-ink-soft hover:text-ink'}`}>{l}</button>
              ))}
            </div>
          </div>
          <Anneau key={repartition} parts={parts} />
        </div>
        <div className="panel p-5 rise" style={{ '--i': 4 }}>
          <h3 className="font-bold">Tes meilleures lignes</h3>
          <ul className="divide-y divide-line">{top.map((a) => <Ligne key={a.id} a={a} max={maxPv} />)}</ul>
          {flop.length > 0 && (
            <>
              <h3 className="font-bold mt-4">{pertes.length ? 'À surveiller' : 'Les plus discrètes'}</h3>
              <ul className="divide-y divide-line">{flop.map((a) => <Ligne key={a.id} a={a} max={maxPv} />)}</ul>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
