import { useEffect, useRef, useState } from 'react'
import { api, Empty, Choix } from './ui.jsx'
import { AnnonceCard } from './market.jsx'
import { BoutonAlerte } from './Confiance.jsx'
import { EVT_NAVIGATION } from './route.js'

const TRIS = {
  recent: 'Plus récentes',
  prix_asc: 'Prix croissant',
  prix_desc: 'Prix décroissant',
  affaire: 'Meilleures affaires',
  populaire: 'Les plus aimées',
}

// Les filtres vivent dans l'adresse (/marketplace?q=dracaufeu&prix_max=50) :
// une recherche se partage, se met en favori et survit au rechargement.
const VIDE = { q: '', cat: '', etat: '', langue: '', ext: '', prix_min: '', prix_max: '', livraison: '', sous_cote: '', favoris: '', gradee: '', societe: '', note_min: '', tri: 'recent' }
const CLES = Object.keys(VIDE)

function lireUrl() {
  const u = new URLSearchParams(window.location.search)
  const f = { ...VIDE }
  for (const k of CLES) if (u.get(k)) f[k] = u.get(k)
  if (!TRIS[f.tri]) f.tri = 'recent'
  return f
}

function versRequete(f) {
  const u = new URLSearchParams()
  for (const k of CLES) if (f[k] && !(k === 'tri' && f[k] === 'recent')) u.set(k, String(f[k]).trim())
  return u.toString()
}

const liste = (v) => (v ? v.split(',') : [])
const basculer = (v, x) => { const l = liste(v); return (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]).join(',') }

function Puce({ actif, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={actif}
      className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-full text-sm font-semibold transition-colors cursor-pointer ${
        actif ? 'bg-ink text-surface' : 'bg-surface border border-line hover:border-ink'}`}>
      {children}
    </button>
  )
}

export default function MarketplacePage({ user, token, vendeur, onPublish, onBecomeSeller, onLogin }) {
  const [f, setF] = useState(lireUrl)
  const [res, setRes] = useState(null)
  const [plus, setPlus] = useState(false)
  const [error, setError] = useState(null)
  const [panneau, setPanneau] = useState(() => ['etat', 'ext', 'prix_min', 'prix_max', 'livraison', 'societe', 'note_min'].some((k) => lireUrl()[k]))
  const requete = useRef(0)

  const maj = (champs) => setF((x) => ({ ...x, ...champs }))
  const requeteCourante = versRequete(f)

  // Un clic sur « Marketplace » dans le menu (adresse sans filtre) remet tout à zéro.
  useEffect(() => {
    const relire = () => setF(lireUrl())
    window.addEventListener(EVT_NAVIGATION, relire)
    return () => window.removeEventListener(EVT_NAVIGATION, relire)
  }, [])

  // Chaque changement de filtre : l'adresse suit, puis la première page est rechargée
  // (avec un court délai, pour ne pas interroger le serveur à chaque lettre tapée).
  useEffect(() => {
    const url = `/marketplace${requeteCourante ? `?${requeteCourante}` : ''}`
    if (url !== window.location.pathname + window.location.search) window.history.replaceState(null, '', url)
    const id = ++requete.current
    const t = setTimeout(() => {
      api(`/api/annonces?${requeteCourante}`, { token })
        .then((r) => { if (id === requete.current) { setRes(r); setError(null) } })
        .catch((e) => { if (id === requete.current) setError(e.message) })
    }, res ? 250 : 0)
    return () => clearTimeout(t)
  }, [requeteCourante, token]) // eslint-disable-line react-hooks/exhaustive-deps

  async function voirPlus() {
    setPlus(true)
    const id = requete.current
    try {
      const r = await api(`/api/annonces?${requeteCourante}&page=${res.page + 1}`, { token })
      if (id === requete.current) setRes((x) => ({ ...r, annonces: [...x.annonces, ...r.annonces] }))
    } catch (e) { setError(e.message) } finally { setPlus(false) }
  }

  const fa = res?.facettes
  const annonces = res?.annonces || []
  const libelleLivraison = (id) => fa?.livraisons.find((l) => l.id === id)?.label || id

  // Filtres posés, affichés en pastilles qu'on retire d'un clic.
  const actifs = [
    ...liste(f.cat).map((c) => ({ label: c, retirer: () => maj({ cat: basculer(f.cat, c) }) })),
    ...liste(f.etat).map((e) => ({ label: e, retirer: () => maj({ etat: basculer(f.etat, e) }) })),
    f.ext && { label: f.ext, retirer: () => maj({ ext: '' }) },
    f.langue && { label: f.langue, retirer: () => maj({ langue: '' }) },
    f.prix_min && { label: `Dès ${f.prix_min} €`, retirer: () => maj({ prix_min: '' }) },
    f.prix_max && { label: `Jusqu'à ${f.prix_max} €`, retirer: () => maj({ prix_max: '' }) },
    f.livraison && { label: libelleLivraison(f.livraison), retirer: () => maj({ livraison: '' }) },
    f.sous_cote && { label: 'Sous la cote', retirer: () => maj({ sous_cote: '' }) },
    f.gradee && { label: '🏆 Gradées', retirer: () => maj({ gradee: '', societe: '', note_min: '' }) },
    ...liste(f.societe).map((x) => ({ label: x, retirer: () => maj({ societe: basculer(f.societe, x) }) })),
    f.note_min && { label: `Note ${f.note_min.replace('.', ',')} et +`, retirer: () => maj({ note_min: '' }) },
    f.favoris && { label: '♥ Mes likes', retirer: () => maj({ favoris: '' }) },
  ].filter(Boolean)
  const nbAvances = ['etat', 'ext', 'langue', 'prix_min', 'prix_max', 'livraison', 'societe', 'note_min'].filter((k) => f[k]).length
  const filtre = actifs.length > 0 || f.q.trim()

  return (
    <div className="py-8 pb-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-7">
        <div>
          <h1 className="text-4xl sm:text-5xl">Marketplace</h1>
          <p className="text-ink-soft mt-2 max-w-xl">
            Cartes et produits scellés vendus par les membres. Chaque achat confirmé fixe la cote du produit à la Bourse.
          </p>
        </div>
        {user && vendeur?.is_vendeur && <button onClick={onPublish} className="btn btn-primary self-start md:self-auto">Publier une annonce</button>}
        {user && vendeur && !vendeur.is_vendeur && <button onClick={onBecomeSeller} className="btn btn-primary self-start md:self-auto">Devenir vendeur</button>}
        {!user && <button onClick={onLogin} className="btn btn-primary self-start md:self-auto">Se connecter pour vendre</button>}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <label className="sr-only" htmlFor="mk-search">Rechercher</label>
        <input id="mk-search" type="search" value={f.q} onChange={(e) => maj({ q: e.target.value })}
          placeholder="Dracaufeu, Charizard, 151, un vendeur…" className="field flex-1" />
        <div className="flex gap-3">
          <label className="sr-only" htmlFor="mk-tri">Trier</label>
          <Choix id="mk-tri" value={f.tri} onChange={(e) => maj({ tri: e.target.value })} className="field flex-1 sm:w-56">
            {Object.entries(TRIS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </Choix>
          <button type="button" onClick={() => setPanneau((v) => !v)} aria-expanded={panneau} aria-controls="mk-filtres"
            className={`btn shrink-0 ${panneau || nbAvances ? 'btn-primary' : ''}`}>
            Filtres{nbAvances ? ` (${nbAvances})` : ''}
          </button>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto sans-barre -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap mb-4" role="group" aria-label="Catégorie">
        {user && (
          <button type="button" onClick={() => maj({ favoris: f.favoris ? '' : '1' })} aria-pressed={!!f.favoris}
            className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-full text-sm font-semibold transition-colors cursor-pointer ${
              f.favoris ? 'bg-poke-red text-white' : 'bg-surface border border-line hover:border-ink'}`}>
            ♥ Mes likes
          </button>
        )}
        <Puce actif={!!f.sous_cote} onClick={() => maj({ sous_cote: f.sous_cote ? '' : '1' })}>📉 Sous la cote</Puce>
        <Puce actif={!!f.gradee} onClick={() => maj(f.gradee ? { gradee: '', societe: '', note_min: '' } : { gradee: '1' })}>🏆 Gradées</Puce>
        <Puce actif={!f.cat} onClick={() => maj({ cat: '' })}>Tout</Puce>
        {fa?.categories.map((c) => (
          <Puce key={c.valeur} actif={liste(f.cat).includes(c.valeur)} onClick={() => maj({ cat: basculer(f.cat, c.valeur) })}>
            {c.valeur} <span className="opacity-60 tabular">{c.n}</span>
          </Puce>
        ))}
      </div>

      {panneau && fa && (
        <div id="mk-filtres" className="panel p-4 sm:p-5 mb-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <fieldset>
            <legend className="text-sm font-semibold mb-2">Prix</legend>
            <div className="flex items-center gap-2">
              <label className="sr-only" htmlFor="mk-pmin">Prix minimum</label>
              <input id="mk-pmin" type="number" min="0" inputMode="decimal" placeholder="Min" value={f.prix_min}
                onChange={(e) => maj({ prix_min: e.target.value })} className="field w-full tabular" />
              <span className="text-ink-soft">–</span>
              <label className="sr-only" htmlFor="mk-pmax">Prix maximum</label>
              <input id="mk-pmax" type="number" min="0" inputMode="decimal" placeholder="Max" value={f.prix_max}
                onChange={(e) => maj({ prix_max: e.target.value })} className="field w-full tabular" />
            </div>
          </fieldset>
          <div>
            <label className="text-sm font-semibold mb-2 block" htmlFor="mk-ext">Extension</label>
            <Choix id="mk-ext" value={f.ext} onChange={(e) => maj({ ext: e.target.value })} className="field w-full">
              <option value="">Toutes les extensions</option>
              {fa.extensions.map((x) => <option key={x.valeur} value={x.valeur}>{x.valeur} ({x.n})</option>)}
            </Choix>
          </div>
          <div>
            <label className="text-sm font-semibold mb-2 block" htmlFor="mk-langue">Langue</label>
            <Choix id="mk-langue" value={f.langue} onChange={(e) => maj({ langue: e.target.value })} className="field w-full">
              <option value="">Toutes les langues</option>
              {fa.langues.map((x) => <option key={x.valeur} value={x.valeur}>{x.valeur} ({x.n})</option>)}
            </Choix>
          </div>
          <div>
            <label className="text-sm font-semibold mb-2 block" htmlFor="mk-livraison">Livraison</label>
            <Choix id="mk-livraison" value={f.livraison} onChange={(e) => maj({ livraison: e.target.value })} className="field w-full">
              <option value="">Tous les modes</option>
              {fa.livraisons.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </Choix>
          </div>
          {fa.etats.length > 0 && (
            <fieldset className="sm:col-span-2 lg:col-span-4">
              <legend className="text-sm font-semibold mb-2">État</legend>
              <div className="flex flex-wrap gap-2">
                {fa.etats.map((x) => (
                  <Puce key={x.valeur} actif={liste(f.etat).includes(x.valeur)} onClick={() => maj({ etat: basculer(f.etat, x.valeur) })}>
                    {x.valeur} <span className="opacity-60 tabular">{x.n}</span>
                  </Puce>
                ))}
              </div>
            </fieldset>
          )}
          {(f.gradee || fa.societes?.length > 0) && (
            <fieldset className="sm:col-span-2 lg:col-span-4">
              <legend className="text-sm font-semibold mb-2">Cartes gradées</legend>
              <div className="flex flex-wrap items-center gap-2">
                {(fa.societes || []).map((x) => (
                  <Puce key={x.valeur} actif={liste(f.societe).includes(x.valeur)}
                    onClick={() => maj({ gradee: '1', societe: basculer(f.societe, x.valeur) })}>
                    {x.valeur} <span className="opacity-60 tabular">{x.n}</span>
                  </Puce>
                ))}
                <label className="sr-only" htmlFor="mk-note">Note minimale</label>
                <Choix id="mk-note" value={f.note_min} onChange={(e) => maj({ note_min: e.target.value, gradee: e.target.value ? '1' : f.gradee })} className="field w-44">
                  <option value="">Toutes les notes</option>
                  {['10', '9.5', '9', '8', '7'].map((n) => <option key={n} value={n}>{n === '10' ? '10 uniquement' : `${n.replace('.', ',')} et plus`}</option>)}
                </Choix>
              </div>
            </fieldset>
          )}
        </div>
      )}

      {actifs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-4" aria-label="Filtres actifs">
          {actifs.map((a) => (
            <button key={a.label} type="button" onClick={a.retirer} aria-label={`Retirer le filtre ${a.label}`}
              className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1 rounded-full text-sm bg-surface border border-line hover:border-ink cursor-pointer">
              {a.label} <span aria-hidden className="opacity-60">✕</span>
            </button>
          ))}
          <button type="button" onClick={() => setF({ ...VIDE, q: f.q, tri: f.tri })} className="text-sm font-semibold underline underline-offset-2 ml-1 cursor-pointer">
            Tout effacer
          </button>
        </div>
      )}

      {f.q.trim().length >= 3 && (
        <div className="mb-5">
          <BoutonAlerte token={token} terme={f.q.trim()} onLogin={onLogin}
            criteres={{ set_extension: f.ext || undefined, prix_max: f.prix_max || undefined, langue: f.langue || undefined }} />
        </div>
      )}

      {error && <p className="panel p-4 text-down font-semibold mb-4">{error}</p>}

      {!res && !error ? (
        <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-3 sm:gap-5">
          {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton h-72 sm:h-80" />)}
        </div>
      ) : res && annonces.length === 0 ? (
        <Empty
          title={filtre ? 'Aucune annonce ne correspond' : 'Aucune annonce en ligne'}
          action={filtre
            ? <button onClick={() => setF({ ...VIDE })} className="btn">Effacer la recherche et les filtres</button>
            : vendeur?.is_vendeur && <button onClick={onPublish} className="btn btn-primary">Publier la première annonce</button>}
        >
          {filtre ? 'Essaie un autre nom, élargis la fourchette de prix ou retire un filtre.' : 'Les membres vendeurs publient ici leurs cartes et produits scellés.'}
        </Empty>
      ) : res && (
        <>
          <p className="text-sm text-ink-soft mb-3 tabular" aria-live="polite">{res.total} annonce{res.total > 1 ? 's' : ''}</p>
          <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-3 sm:gap-5">
            {annonces.map((a, i) => <AnnonceCard key={a.id} a={a} index={i % 24} />)}
          </div>
          {res.page < res.pages && (
            <div className="text-center mt-8">
              <button onClick={voirPlus} disabled={plus} className="btn">
                {plus ? 'Chargement…' : `Voir plus (${res.total - annonces.length} restantes)`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
