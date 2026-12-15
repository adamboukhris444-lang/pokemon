import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Lenis from 'lenis'
import ItemsPage from './ItemsPage.jsx'
import AccueilVitrine, { HeroAccueil } from './Accueil.jsx'
import AddItemPage from './AddItemPage.jsx'
import ReferentielPage from './ReferentielPage.jsx'
import AuthPage from './AuthPage.jsx'
import BoursePage from './BoursePage.jsx'
import MarketplacePage from './MarketplacePage.jsx'
import VendeurPage from './VendeurPage.jsx'
import PublierAnnoncePage from './PublierAnnoncePage.jsx'
import MessagesPage, { useNonLus } from './Messagerie.jsx'
import Cloche from './Notifications.jsx'
import SecuritePage from './SecuritePage.jsx'
import VerificationsPage from './VerificationsPage.jsx'
import RachatPage from './RachatPage.jsx'
import CataloguePage from './CataloguePage.jsx'
import SetPage from './SetPage.jsx'
import ExtensionsPage from './ExtensionsPage.jsx'
import { setPrincipal, setDeCarte } from '../server/sets-compagnons.js'
import PlusValuePage from './PlusValuePage.jsx'
import { API } from './api.js'
import { api, Holo, ToastProvider, Empty, pseudoOf, CountUp, euro, ThemeSwitcher, LogoEtoile, LogoPokeStars, Choix } from './ui.jsx'
import { CarteTuile, CarteDetail, ReleveCartes } from './CartePokemon.jsx'
import { ReleveEbayPage } from './ReleveEbay.jsx'
import AnnoncePage from './AnnoncePage.jsx'
import LikesPage from './LikesPage.jsx'
import PortefeuillePage from './PortefeuillePage.jsx'
import LegalPage from './LegalPage.jsx'
import AideChat from './AideChat.jsx'
import { segments, naviguer, EVT_NAVIGATION } from './route.js'
import ComptePage, { ReinitialiserPage } from './ComptePage.jsx'
import { useFavoris, rechargerFavoris } from './market.jsx'

const TYPES = {
  normal: ['Normal', 'var(--color-type-normal)'], fire: ['Feu', 'var(--color-type-fire)'], water: ['Eau', 'var(--color-type-water)'],
  electric: ['Électrik', 'var(--color-type-electric)'], grass: ['Plante', 'var(--color-type-grass)'], ice: ['Glace', 'var(--color-type-ice)'],
  fighting: ['Combat', 'var(--color-type-fighting)'], poison: ['Poison', 'var(--color-type-poison)'], ground: ['Sol', 'var(--color-type-ground)'],
  flying: ['Vol', 'var(--color-type-flying)'], psychic: ['Psy', 'var(--color-type-psychic)'], bug: ['Insecte', 'var(--color-type-bug)'],
  rock: ['Roche', 'var(--color-type-rock)'], ghost: ['Spectre', 'var(--color-type-ghost)'], dragon: ['Dragon', 'var(--color-type-dragon)'],
  dark: ['Ténèbres', 'var(--color-type-dark)'], steel: ['Acier', 'var(--color-type-steel)'], fairy: ['Fée', 'var(--color-type-fairy)'],
}

function TypeBadge({ type }) {
  const [label, color] = TYPES[type] || [type, '#999']
  return <span className="text-white text-xs font-bold px-2.5 py-0.5 rounded-full" style={{ backgroundColor: color }}>{label}</span>
}

function PokemonCard({ pokemon, index, onSelect }) {
  const main = TYPES[pokemon.types[0]]?.[1] || '#999'
  return (
    <Holo as="button" max={12} onClick={() => onSelect(pokemon.id)} style={{ '--i': index % 60 }}
      className="group rise w-full h-full bg-surface rounded-[18px] border border-line hover:border-ink-soft p-3 pb-4 flex flex-col items-center cursor-pointer overflow-hidden text-left transition-colors duration-200">
      <span className="absolute inset-x-0 top-0 h-24 opacity-20 group-hover:opacity-45 transition-opacity duration-300" style={{ background: `radial-gradient(circle at 50% 100%, ${main}, transparent 70%)` }} />
      <span className="self-end text-ink-soft text-xs font-semibold tabular relative">n° {String(pokemon.id).padStart(4, '0')}</span>
      <img className="w-24 h-24 object-contain relative drop-shadow-[0_6px_8px_rgba(20,33,61,.18)] transition-transform duration-300 ease-[cubic-bezier(.16,1,.3,1)] group-hover:-translate-y-1.5 group-hover:scale-110" src={pokemon.sprite} alt="" loading="lazy" />
      <h3 className="my-2 font-display font-bold text-center leading-tight">{pokemon.name_fr || pokemon.name}</h3>
      <div className="flex gap-1.5 flex-wrap justify-center">
        {pokemon.types.map((t) => <TypeBadge key={t} type={t} />)}
      </div>
    </Holo>
  )
}

function PokemonDetailPage({ pokemon, onBack, token, onLogin, onNavigate }) {
  const [cards, setCards] = useState([])
  const [cardsLoading, setCardsLoading] = useState(false)
  const [cardsError, setCardsError] = useState(null)
  const [prix, setPrix] = useState({})
  const [tri, setTri] = useState('recent')
  const [ouverte, setOuverte] = useState(null)

  function loadCards(refresh = false) {
    if (!pokemon) return
    setCards([]); setPrix({}); setCardsError(null); setCardsLoading(true)
    fetch(`${API}/api/pokemon/${pokemon.id}/cards${refresh ? '?refresh=1' : ''}`)
      .then((r) => { if (!r.ok) throw new Error(); return r.json() })
      .then(setCards)
      .catch(() => setCardsError('Les cartes n\'ont pas pu être chargées depuis TCGdex. Réessaie avec le bouton Rafraîchir.'))
      .finally(() => setCardsLoading(false))
  }
  useEffect(() => { loadCards() }, [pokemon])

  // Les prix arrivent par paquets, les plus récentes d'abord : la grille se
  // remplit au fil de l'eau au lieu d'attendre la dernière carte.
  useEffect(() => {
    if (!cards.length) return
    let annule = false
    const ids = [...cards].reverse().map((c) => c.id)
    ;(async () => {
      for (let i = 0; i < ids.length && !annule; i += 40) {
        const lot = ids.slice(i, i + 40)
        try {
          const res = await api('/api/cartes/prix', { method: 'POST', body: { ids: lot } })
          if (!annule) setPrix((p) => ({ ...p, ...res }))
        } catch {
          if (!annule) setPrix((p) => ({ ...p, ...Object.fromEntries(lot.map((id) => [id, null])) }))
        }
      }
    })()
    return () => { annule = true }
  }, [cards])

  const triees = useMemo(() => {
    const val = (c) => prix[c.id]?.prix ?? -1
    const vari = (c) => prix[c.id]?.variation
    const list = [...cards]
    if (tri === 'recent') return list.reverse()
    if (tri === 'prix') return list.sort((a, b) => val(b) - val(a))
    if (tri === 'hausse') return list.filter((c) => vari(c) > 0).sort((a, b) => vari(b) - vari(a))
    if (tri === 'baisse') return list.filter((c) => vari(c) < 0).sort((a, b) => vari(a) - vari(b))
    return list
  }, [cards, prix, tri])

  const resume = useMemo(() => {
    const cotes = cards.filter((c) => prix[c.id]?.prix)
    if (!cotes.length) return null
    const plusChere = cotes.reduce((m, c) => (prix[c.id].prix > prix[m.id].prix ? c : m))
    return {
      plusChere,
      moyenne: cotes.reduce((s, c) => s + prix[c.id].prix, 0) / cotes.length,
      hausses: cotes.filter((c) => prix[c.id].variation > 0.005).length,
      baisses: cotes.filter((c) => prix[c.id].variation < -0.005).length,
    }
  }, [cards, prix])

  if (!pokemon) return null
  const main = TYPES[pokemon.types[0]]?.[1] || '#999'
  const prixCharges = Object.keys(prix).length
  // Sans aucune carte relevée, un tiret plutôt qu'un chargement sans fin.
  const attente = cards.length && prixCharges >= cards.length ? '–' : '…'

  return (
    <div className="py-6 pb-16 page-in">
      <button onClick={onBack} className="btn btn-ghost btn-sm -ml-3 mb-3">← Pokédex</button>

      <section className="relative overflow-hidden rounded-[28px] bg-nuit text-white p-6 sm:p-10 grid md:grid-cols-[auto_1fr] gap-8 items-center">
        <div className="absolute -left-20 -top-28 w-[420px] h-[420px] rounded-full opacity-40 blur-3xl" style={{ background: main }} aria-hidden />
        <img className="relative w-48 h-48 sm:w-60 sm:h-60 object-contain mx-auto pop drop-shadow-[0_18px_22px_rgba(0,0,0,.45)]" src={pokemon.sprite} alt={pokemon.name_fr || pokemon.name} />
        <div className="relative">
          <p className="text-white/60 font-semibold tabular">n° {String(pokemon.id).padStart(4, '0')}</p>
          <h1 className="text-5xl sm:text-6xl leading-none mt-1 mb-3">{pokemon.name_fr || pokemon.name}</h1>
          <div className="flex gap-1.5 flex-wrap mb-7">{pokemon.types.map((t) => <TypeBadge key={t} type={t} />)}</div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['Cartes', cards.length ? <CountUp value={cards.length} /> : '…'],
              ['Prix moyen', resume ? <CountUp value={resume.moyenne} format={(n) => euro(n)} /> : attente],
              ['En hausse', resume ? <span className="text-[#5be39b]"><CountUp value={resume.hausses} /></span> : attente],
              ['En baisse', resume ? <span className="text-[#ff8a8d]"><CountUp value={resume.baisses} /></span> : attente],
            ].map(([l, v], i) => (
              <div key={l} className="rise rounded-2xl bg-white/10 border border-white/10 px-4 py-3" style={{ '--i': i + 3 }}>
                <p className="text-xs text-white/60">{l}</p>
                <p className="font-display font-extrabold text-2xl mt-0.5">{v}</p>
              </div>
            ))}
          </div>

          {resume && (
            <button onClick={() => setOuverte(resume.plusChere)} style={{ '--i': 8 }}
              className="rise mt-4 w-full sm:w-auto flex items-center gap-3 rounded-2xl bg-poke-yellow text-on-accent pl-2 pr-5 py-2 cursor-pointer hover:-translate-y-0.5 transition-transform">
              <img src={resume.plusChere.image} alt="" className="w-10 rounded-md" />
              <span className="text-left">
                <span className="block text-xs font-semibold">Carte la plus chère</span>
                <span className="block font-bold">{resume.plusChere.setName}, {euro(prix[resume.plusChere.id].prix)}</span>
              </span>
            </button>
          )}
        </div>
      </section>

      <section data-reveal className="mt-12">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
          <div>
            <h2 className="text-3xl">Cartes de {pokemon.name_fr || pokemon.name}</h2>
            <p className="text-sm text-ink-soft mt-1">
              Prix des ventes eBay conclues de cartes françaises, comparés au relevé précédent. Ouvre une carte pour relever son prix.
              {cards.length > 0 && prixCharges < cards.length && <span className="tabular"> Cotes chargées : {prixCharges} sur {cards.length}.</span>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <ReleveCartes q={pokemon.name_fr || pokemon.name} nom={`de ${pokemon.name_fr || pokemon.name}`} cartes={cards} />
            <label className="sr-only" htmlFor="tri-cartes">Trier les cartes</label>
            <Choix id="tri-cartes" className="field w-44 py-2" value={tri} onChange={(e) => setTri(e.target.value)}>
              <option value="recent">Plus récentes</option>
              <option value="ancien">Plus anciennes</option>
              <option value="prix">Plus chères</option>
              <option value="hausse">En hausse</option>
              <option value="baisse">En baisse</option>
            </Choix>
            <button onClick={() => loadCards(true)} disabled={cardsLoading} className="btn btn-sm">
              {cardsLoading ? 'Chargement…' : 'Rafraîchir'}
            </button>
          </div>
        </div>

        {cardsLoading && (
          <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 sm:gap-4">
            {Array.from({ length: 12 }).map((_, i) => <div key={i} className="skeleton aspect-[63/88]" />)}
          </div>
        )}
        {cardsError && <p className="panel p-4 text-down font-semibold">{cardsError}</p>}
        {!cardsLoading && !cardsError && cards.length === 0 && <Empty title="Aucune carte trouvée pour ce Pokémon" />}
        {cards.length > 0 && triees.length === 0 && (
          <Empty title={tri === 'hausse' ? 'Aucune carte en hausse' : 'Aucune carte en baisse'}>
            {prixCharges < cards.length ? 'Les cotes sont encore en cours de chargement.' : 'Essaie un autre tri.'}
          </Empty>
        )}
        <div key={tri} className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-3 sm:gap-x-4 gap-y-6 sm:gap-y-7">
          {triees.map((c, i) => <CarteTuile key={c.id} carte={c} prix={prix[c.id]} index={i} onOpen={setOuverte} />)}
        </div>
      </section>

      {ouverte && (
        <CarteDetail carte={ouverte} token={token} onLogin={onLogin} onClose={() => setOuverte(null)}
          onBourse={() => { setOuverte(null); onNavigate('bourse') }} />
      )}
    </div>
  )
}

// Les trois cartes les plus chères échangées sur PokeStars, en éventail. Le
// cours affiché est celui de la Bourse ; à défaut de ventes, l'étoile du logo.
function EventailCotes({ onNavigate }) {
  const [donnees, setDonnees] = useState(null)
  useEffect(() => { api('/api/bourse').then(setDonnees).catch(() => setDonnees({})) }, [])
  const cartes = (donnees?.produits || [])
    .filter((p) => p.categorie === 'Carte' && p.image_url)
    .sort((a, b) => Number(b.dernier) - Number(a.dernier))
    .slice(0, 3)
  if (!donnees) return <div className="eventail hidden md:block" aria-hidden />
  if (cartes.length < 3) return <LogoEtoile size={220} anime className="ball-in hidden md:block" />
  // La plus chère au centre, devant les deux autres.
  const ordre = [cartes[1], cartes[0], cartes[2]]
  const pose = [{ fan: '-14deg', lift: '0px', z: 1 }, { fan: '0deg', lift: '-18px', z: 3 }, { fan: '14deg', lift: '0px', z: 2 }]
  return (
    <button onClick={() => onNavigate('bourse')} className="eventail hidden md:block cursor-pointer shrink-0"
      aria-label="Voir les cours à la Bourse">
      {ordre.map((c, i) => (
        <div key={c.produit_key} className="eventail-carte" style={{ '--fan': pose[i].fan, '--lift': pose[i].lift, '--i': i, zIndex: pose[i].z }}>
          <Holo className="rounded-[4.5%/3.2%] overflow-hidden shadow-[0_24px_40px_-16px_rgba(0,0,0,.7)]" max={10}>
            <img src={c.image_url} alt={c.nom} className="w-full block" />
          </Holo>
        </div>
      ))}
      <span className="absolute left-1/2 -translate-x-1/2 bottom-0 z-10 whitespace-nowrap rounded-full bg-surface border border-line px-4 py-1.5 text-sm pop"
        style={{ animationDelay: '700ms' }}>
        <span className="text-ink-soft">{cartes[0].nom}</span>{' '}
        <strong className="font-display tabular">{euro(cartes[0].dernier)}</strong>
      </span>
    </button>
  )
}

function Pokedex({ pokemonList, loading, error, onSelect, onNavigate, onOuvrirCarte }) {
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [displayCount, setDisplayCount] = useState(60)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return pokemonList.filter((p) =>
      (!type || p.types.includes(type)) &&
      (!q || p.name.includes(q) || (p.name_fr && p.name_fr.toLowerCase().includes(q)) || String(p.id) === q))
  }, [pokemonList, search, type])

  useEffect(() => setDisplayCount(60), [search, type])

  return (
    <div className="page-in">
      <HeroAccueil onNavigate={onNavigate} onOuvrirCarte={onOuvrirCarte} eventail={<EventailCotes onNavigate={onNavigate} />} texte={
        <div>
          <h1 className="text-6xl sm:text-8xl leading-[0.9] max-w-3xl" aria-label="Ta collection Pokémon, cotée par ceux qui l'échangent.">
            {"Ta collection Pokémon, cotée par ceux qui l'échangent.".split(' ').map((m, i) => (
              <Fragment key={i}><span aria-hidden className="mot" style={{ '--i': i }}>{m}</span>{' '}</Fragment>
            ))}
          </h1>
          <p className="text-lg text-ink-soft mt-5 max-w-xl">
            Range tes cartes et tes produits scellés, vends-les aux autres membres et suis leur cours à la Bourse, fixé par les ventes réellement conclues.
          </p>
          <div className="flex flex-wrap gap-3 mt-7">
            <button onClick={() => onNavigate('bourse')} className="btn btn-primary">Voir la Bourse</button>
            <button onClick={() => onNavigate('marketplace')} className="btn">Parcourir la marketplace</button>
          </div>
        </div>
      } />

      <AccueilVitrine onNavigate={onNavigate} onOuvrirCarte={onOuvrirCarte} />

      <section className="pb-16 pt-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6" data-scroll style={{ '--dy': '50px' }}>
          <h2 className="text-4xl sm:text-6xl">Pokédex</h2>
          <div className="flex gap-3 flex-1 sm:max-w-lg">
            <label className="sr-only" htmlFor="dex-search">Rechercher un Pokémon</label>
            <input id="dex-search" className="field" type="search" placeholder="Nom ou numéro" value={search} onChange={(e) => setSearch(e.target.value)} />
            <label className="sr-only" htmlFor="dex-type">Type</label>
            <Choix id="dex-type" className="field w-40" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Tous types</option>
              {Object.entries(TYPES).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
            </Choix>
          </div>
        </div>

        {loading && (
          <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 sm:gap-4">
            {Array.from({ length: 12 }).map((_, i) => <div key={i} className="skeleton h-52" />)}
          </div>
        )}
        {error && <p className="panel p-5 text-down font-semibold">{error}</p>}

        {!loading && !error && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 sm:gap-4">
              {filtered.slice(0, displayCount).map((p, i) => (
                <div key={p.id} data-scroll style={{ '--dy': `${70 + (i % 7) * 14}px`, '--ds': '.1' }}>
                  <PokemonCard pokemon={p} index={i} onSelect={onSelect} />
                </div>
              ))}
            </div>
            {filtered.length > displayCount && (
              <div className="text-center mt-10">
                <button onClick={() => setDisplayCount((c) => c + 60)} className="btn">
                  Afficher {Math.min(60, filtered.length - displayCount)} Pokémon de plus
                  <span className="text-ink-soft font-normal tabular">{displayCount} sur {filtered.length}</span>
                </button>
              </div>
            )}
            {filtered.length === 0 && <Empty title={`Aucun Pokémon ne correspond à « ${search} »`}>Vérifie l'orthographe ou cherche par numéro.</Empty>}
          </>
        )}
      </section>
    </div>
  )
}

// Petite Poké Ball décorative de l'onglet Bourse : se dandine au survol.
function PokeBallDeco() {
  return (
    <svg className="pokeball-deco shrink-0" width="16" height="16" viewBox="0 0 24 24" aria-hidden>
      <path d="M2.5 12a9.5 9.5 0 0 1 19 0Z" fill="#e3350d" />
      <path d="M2.5 12a9.5 9.5 0 0 0 19 0Z" fill="#fff" />
      <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M2.5 12h6.3M15.2 12h6.3" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="3" fill="#fff" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  )
}

const NAV = [
  { id: 'pokedex', label: 'Pokédex' },
  { id: 'marketplace', label: 'Marketplace' },
  { id: 'bourse', label: 'Bourse', deco: true },
  { id: 'items', label: 'Ma collection' },
  { id: 'plus-value', label: 'Plus-value' },
  { id: 'catalogue', label: 'Catalogue' },
  { id: 'rachat', label: 'Rachat de collection' },
  // Outils d'administration : visibles des seuls comptes admin (ADMIN_EMAILS).
  { id: 'add', label: 'Ajouter', admin: true },
  { id: 'verifications', label: 'Vérifications', admin: true },
]
const TITRES_PAGES = { auth: 'Connexion', vendeur: 'Mes ventes et achats', publier: 'Publier une annonce', messages: 'Messages', securite: 'Règles de sécurité', likes: 'Mes likes', portefeuille: 'Mon portefeuille', compte: 'Mon compte', reinitialiser: 'Nouveau mot de passe', extensions: 'Extensions Pokémon' }
const PAGES = new Set([...NAV.map((n) => n.id), 'auth', 'vendeur', 'publier', 'releve-ebay', 'annonce', 'messages', 'securite', 'rachat', 'likes', 'portefeuille', 'legal', 'compte', 'reinitialiser', 'extensions', 'extension', 'carte'])

function pageFromHash() {
  const h = segments()[0]
  return PAGES.has(h) ? h : 'pokedex'
}

// Paramètre de la page : « /annonce/12 » donne 12.
function paramFromHash() {
  return segments()[1] || null
}

function readUser() {
  try {
    const t = localStorage.getItem('token')
    if (!t) return null
    const u = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    // Jeton expiré (30 jours) : le serveur le refuse, on repasse donc en
    // visiteur au lieu d'afficher un compte dont chaque appel échoue.
    if (u.exp && u.exp * 1000 < Date.now()) { localStorage.removeItem('token'); return null }
    return u
  } catch { return null }
}

// Change de page dans une View Transition : l'ancien contenu s'efface, le
// nouveau glisse en place. Sans support (ou mouvement réduit), changement direct.
const vtOk = typeof document !== 'undefined' && !!document.startViewTransition
  && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
if (vtOk) document.documentElement.classList.add('vt-ok')
function enTransition(maj) {
  if (!vtOk) return maj()
  const html = document.documentElement
  html.classList.add('nav-vt')
  const vt = document.startViewTransition(() => flushSync(maj))
  vt.finished.finally(() => html.classList.remove('nav-vt'))
}

// Défilement adouci (inertie) sur tout le site, comme les sites en motion design.
// Les zones qui défilent seules (listes, chat, menus, fenêtres) gardent leur
// défilement natif, et tout s'arrête pendant qu'une fenêtre bloque la page.
function useDefilementDoux() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const lenis = new Lenis({
      lerp: 0.09, smoothWheel: true, wheelMultiplier: 1,
      prevent: (n) => !!n.closest?.('[data-lenis-prevent], .choix-liste, [role="dialog"], [role="listbox"], .overflow-y-auto, .overflow-auto, textarea'),
    })
    let raf = requestAnimationFrame(function tic(t) { lenis.raf(t); raf = requestAnimationFrame(tic) })
    const suivreBlocage = () => (document.body.style.overflow === 'hidden' ? lenis.stop() : lenis.start())
    const mo = new MutationObserver(suivreBlocage)
    mo.observe(document.body, { attributes: true, attributeFilter: ['style'] })
    return () => { cancelAnimationFrame(raf); mo.disconnect(); lenis.destroy() }
  }, [])
}

// Les images du contenu apparaissent en fondu une fois chargées.
function useFonduImages() {
  useEffect(() => {
    const marquer = (img) => img.setAttribute('data-charge', '')
    const surCharge = (e) => { if (e.target?.tagName === 'IMG') marquer(e.target) }
    const scanner = () => document.querySelectorAll('main img:not([data-charge])').forEach((img) => {
      if (img.complete) marquer(img)
    })
    document.addEventListener('load', surCharge, true)
    document.addEventListener('error', surCharge, true)
    document.documentElement.classList.add('js-img')
    scanner()
    const mo = new MutationObserver(scanner)
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] })
    return () => {
      document.removeEventListener('load', surCharge, true)
      document.removeEventListener('error', surCharge, true)
      mo.disconnect()
      document.documentElement.classList.remove('js-img')
    }
  }, [])
}

// Menu des petits écrans : tiroir plein-hauteur qui glisse depuis la droite,
// avec toutes les pages, l'espace membre et la connexion. Ferme sur Échap, au
// toucher du fond et à chaque navigation.
// Espace du membre, regroupé derrière un seul bouton « profil » comme sur
// Vinted : annonces, commandes, achats, likes, portefeuille, alertes, compte.
// Même liste dans le menu des ordinateurs et dans celui des téléphones.
function entreesProfil({ vendeur, pending, nbLikes }) {
  const estVendeur = vendeur?.is_vendeur
  return [
    ...(estVendeur ? [
      { chemin: 'vendeur/annonces', label: 'Mes annonces', icone: '🏷️' },
      { chemin: 'vendeur/commandes', label: 'Commandes reçues', icone: '📥', badge: pending },
      { chemin: 'publier', label: 'Publier une annonce', icone: '➕' },
    ] : [
      { chemin: 'vendeur', label: 'Devenir vendeur', icone: '🏷️' },
    ]),
    { chemin: 'vendeur/achats', label: 'Mes achats', icone: '🛍️' },
    { chemin: 'likes', label: 'Mes likes', icone: '♥', compte: nbLikes },
    { chemin: 'portefeuille', label: 'Mon portefeuille', icone: '💶' },
    { chemin: 'vendeur/alertes', label: 'Mes alertes', icone: '🔔', badge: vendeur?.nb_alertes },
    { chemin: 'compte', label: 'Mon compte', icone: '⚙️' },
  ]
}
const entreeActive = (chemin, page, param) => {
  const [p, sous] = chemin.split('/')
  return p === page && (sous ? param === sous : !param)
}
const Pastille = ({ n }) => n > 0 && (
  <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-poke-red text-white text-xs font-bold flex items-center justify-center tabular">{n}</span>
)

function MenuProfil({ user, vendeur, pending, page, param, onNavigate, onLogout }) {
  const [ouvert, setOuvert] = useState(false)
  const boite = useRef(null)
  const nbLikes = useFavoris().size
  const pseudo = pseudoOf(vendeur || user)
  useEffect(() => {
    if (!ouvert) return
    const fermer = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !boite.current?.contains(e.target)) setOuvert(false) }
    document.addEventListener('pointerdown', fermer)
    document.addEventListener('keydown', fermer)
    return () => { document.removeEventListener('pointerdown', fermer); document.removeEventListener('keydown', fermer) }
  }, [ouvert])
  const aller = (chemin) => { setOuvert(false); onNavigate(chemin) }
  return (
    <div ref={boite} className="relative hidden lg:block">
      <button onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert} aria-haspopup="menu" title="Mon profil"
        className={`relative flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-full cursor-pointer transition-colors ${ouvert ? 'bg-white/20' : 'hover:bg-white/10'}`}>
        <span className="w-8 h-8 rounded-full bg-poke-yellow text-on-accent font-display font-extrabold flex items-center justify-center" aria-hidden>
          {pseudo.slice(0, 1).toUpperCase()}
        </span>
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden className={`transition-transform ${ouvert ? 'rotate-180' : ''}`}><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="sr-only">Mon profil</span>
        {pending > 0 && (
          <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-poke-red text-white text-xs font-bold flex items-center justify-center pop halo tabular">{pending}</span>
        )}
      </button>
      {ouvert && (
        <div role="menu" className="modal-in absolute right-0 top-12 w-72 bg-surface text-ink border border-line rounded-2xl shadow-2xl p-2 z-50">
          <div className="px-3 pt-2 pb-3 mb-1 border-b border-line">
            <p className="font-bold truncate">{pseudo}</p>
            <p className="text-xs text-ink-soft">{vendeur?.is_vendeur ? `Vendeur${vendeur.nb_ventes ? `, ${vendeur.nb_ventes} vente${vendeur.nb_ventes > 1 ? 's' : ''}` : ''}` : 'Membre'}</p>
          </div>
          {entreesProfil({ vendeur, pending, nbLikes }).map((e) => (
            <button key={e.chemin} role="menuitem" onClick={() => aller(e.chemin)}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-semibold cursor-pointer transition-colors ${
                entreeActive(e.chemin, page, param) ? 'bg-surface-2' : 'hover:bg-surface-2'}`}>
              <span aria-hidden className="w-5 text-center">{e.icone}</span>
              {e.label}
              {e.compte > 0 && !e.badge && <span className="ml-auto text-xs text-ink-soft tabular">{e.compte}</span>}
              <Pastille n={e.badge} />
            </button>
          ))}
          <div className="border-t border-line mt-1 pt-1">
            <button role="menuitem" onClick={() => { setOuvert(false); onLogout() }}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left text-sm font-semibold text-down cursor-pointer hover:bg-surface-2">
              <span aria-hidden className="w-5 text-center">↩</span>
              Déconnexion
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function MenuMobile({ nav, page, param, user, vendeur, pending, nonLus, onNavigate, onLogin, onLogout, onClose }) {
  const nbLikes = useFavoris().size
  const [sortie, setSortie] = useState(false)
  const fermer = useCallback(() => { setSortie(true); setTimeout(onClose, 150) }, [onClose])
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && fermer()
    document.addEventListener('keydown', onKey)
    const avant = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = avant }
  }, [fermer])
  const lien = (actif) => `w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl text-left text-base font-semibold cursor-pointer transition-colors ${
    actif ? 'bg-poke-yellow text-on-accent' : 'text-white/85 hover:bg-white/10 active:bg-white/15'}`
  const pastille = (n) => n > 0 && <span className="ml-auto min-w-6 h-6 px-1.5 rounded-full bg-poke-red text-white text-xs font-bold flex items-center justify-center tabular">{n}</span>
  return (
    <div className="lg:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu" id="menu-mobile">
      <div className={`tiroir-fond absolute inset-0 bg-black/55 backdrop-blur-[2px] ${sortie ? 'en-sortie' : ''}`} onClick={fermer} />
      <div className={`tiroir absolute inset-y-0 right-0 w-[min(22rem,88vw)] bg-nuit text-white flex flex-col shadow-2xl ${sortie ? 'en-sortie' : ''}`}
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="liseret-holo" aria-hidden />
        <div className="flex items-center justify-between px-4 h-14 shrink-0 border-b border-white/10">
          <LogoPokeStars size={28} />
          <button onClick={fermer} className="w-10 h-10 -mr-1.5 rounded-full flex items-center justify-center cursor-pointer hover:bg-white/10" aria-label="Fermer le menu">
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto overscroll-contain p-3 flex flex-col gap-1" aria-label="Navigation principale" data-lenis-prevent>
          {nav.map((n) => (
            <button key={n.id} onClick={() => onNavigate(n.id)} aria-current={page === n.id ? 'page' : undefined} className={`group ${lien(page === n.id)}`}>
              {n.deco && <PokeBallDeco />}
              {n.label}
            </button>
          ))}
          {user && (
            <>
              <hr className="my-2 border-white/10" />
              <p className="px-4 pt-1 pb-1 text-xs font-semibold text-white/50 truncate">Connecté : {pseudoOf(vendeur || user)}</p>
              <button onClick={() => onNavigate('messages')} aria-current={page === 'messages' ? 'page' : undefined} className={lien(page === 'messages')}>
                <span aria-hidden className="w-6 text-center">💬</span>Messages{pastille(nonLus)}
              </button>
              {entreesProfil({ vendeur, pending, nbLikes }).map((e) => (
                <button key={e.chemin} onClick={() => onNavigate(e.chemin)} className={lien(entreeActive(e.chemin, page, param))}>
                  <span aria-hidden className="w-6 text-center">{e.icone}</span>{e.label}{pastille(e.badge)}
                </button>
              ))}
            </>
          )}
        </nav>
        <div className="p-4 border-t border-white/10 shrink-0">
          {user
            ? <button onClick={onLogout} className="w-full px-4 py-3 rounded-full font-semibold text-white/80 bg-white/10 hover:bg-white/15 cursor-pointer">Déconnexion</button>
            : <button onClick={onLogin} className="btn btn-primary w-full">Connexion</button>}
        </div>
      </div>
    </div>
  )
}

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>
}

function Shell() {
  const [pokemonList, setPokemonList] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [page, setPage] = useState(pageFromHash)
  const [param, setParam] = useState(paramFromHash)
  // Titre de l'onglet selon la page (la page d'une annonce met le sien).
  useEffect(() => {
    if (page === 'annonce' || page === 'extension' || page === 'carte') return
    const nom = page === 'legal' ? { cgu: 'CGU / CGV', confidentialite: 'Confidentialité', mentions: 'Mentions légales' }[param]
      : page === 'pokedex' ? null : (NAV.find((n) => n.id === page)?.label || TITRES_PAGES[page])
    document.title = nom ? `${nom} | PokeStars` : 'PokeStars : collection, marketplace et bourse Pokémon'
  }, [page, param])
  const [user, setUser] = useState(readUser)
  const [vendeur, setVendeur] = useState(null)
  const [carteOuverte, setCarteOuverte] = useState(null)
  const [menuOuvert, setMenuOuvert] = useState(false)
  const token = localStorage.getItem('token')

  // L'URL suit la page : le bouton retour du navigateur et les liens partagés fonctionnent.
  useFonduImages()
  useDefilementDoux()

  useEffect(() => {
    const changer = () => enTransition(() => { setPage(pageFromHash()); setParam(paramFromHash()); setSelectedId(null); window.scrollTo(0, 0) })
    // Même adresse (clic sur la page déjà ouverte) : on remet seulement à zéro,
    // par exemple pour revenir du détail d'un Pokémon.
    const surNavigation = (e) => {
      if (!e.detail?.meme) return changer()
      enTransition(() => setSelectedId(null))
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    window.addEventListener(EVT_NAVIGATION, surNavigation)
    window.addEventListener('popstate', changer)
    return () => { window.removeEventListener(EVT_NAVIGATION, surNavigation); window.removeEventListener('popstate', changer) }
  }, [])

  const navigate = useCallback((id) => naviguer(`/${id}`), [])

  const refreshVendeur = useCallback(() => {
    if (!token) { setVendeur(null); return }
    api('/api/vendeur/me', { token }).then(setVendeur).catch(() => setVendeur(null))
  }, [token])
  useEffect(refreshVendeur, [refreshVendeur, user])
  useEffect(() => { rechargerFavoris() }, [user])

  function handleLogin(u) { setUser(u); navigate('marketplace') }

  async function handleLogout() {
    await fetch(`${API}/api/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {})
    localStorage.removeItem('token')
    setUser(null); setVendeur(null)
    navigate('pokedex')
  }

  useEffect(() => {
    fetch(`${API}/api/pokemon?limit=1350`)
      .then((r) => { if (!r.ok) throw new Error(); return r.json() })
      .then(setPokemonList)
      .catch(() => setError('Le Pokédex n\'a pas pu être chargé : vérifie que le serveur est démarré (npm run server).'))
      .finally(() => setLoading(false))
  }, [])

  // Sur petit écran la navigation défile : on garde l'onglet actif visible.
  useEffect(() => {
    document.querySelector('header nav [aria-current="page"]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [page])

  // Indicateur jaune de la navigation : il glisse jusqu'à l'onglet actif.
  const navRef = useRef(null)
  const [indic, setIndic] = useState(null)
  useLayoutEffect(() => {
    const placer = () => {
      const b = navRef.current?.querySelector('[aria-current="page"]')
      setIndic(b ? { left: b.offsetLeft, width: b.offsetWidth } : null)
    }
    placer()
    // La largeur des onglets change quand la police finit de charger ou que la
    // barre passe sur deux lignes : on recale la pastille à chaque fois.
    const ro = new ResizeObserver(placer)
    if (navRef.current) {
      ro.observe(navRef.current)
      navRef.current.querySelectorAll('button').forEach((b) => ro.observe(b))
    }
    document.fonts?.ready.then(placer)
    return () => ro.disconnect()
  }, [page])

  // Apparition au défilement des blocs marqués data-reveal, y compris ceux
  // qui arrivent après le chargement des données.
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver((entrees) => {
      for (const e of entrees) if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target) }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 })
    const scanner = () => document.querySelectorAll('main [data-reveal]:not(.reveal)').forEach((el) => { el.classList.add('reveal'); io.observe(el) })
    scanner()
    const mo = new MutationObserver(scanner)
    const main = document.querySelector('main')
    if (main) mo.observe(main, { childList: true, subtree: true })
    return () => { io.disconnect(); mo.disconnect() }
  }, [page, param])

  const selected = pokemonList.find((p) => p.id === selectedId) || null
  const goLogin = () => navigate('auth')
  const pending = vendeur?.nb_en_attente || 0
  const nonLus = useNonLus(user ? token : null)
  const admin = !!vendeur?.is_admin
  const nav = NAV.filter((n) => !n.admin || admin)

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 bg-nuit text-white border-b border-white/10">
        <div className="liseret-holo" aria-hidden />
        <div className="max-w-[92rem] mx-auto px-4 sm:px-6 h-14 lg:h-16 flex items-center gap-x-3">
          <button className="secousse shrink-0 mr-2 cursor-pointer" onClick={() => navigate('pokedex')} aria-label="Accueil PokeStars">
            <LogoPokeStars size={32} className="[&>span:last-child]:hidden min-[360px]:[&>span:last-child]:inline" />
          </button>

          <nav ref={navRef} className="relative hidden lg:flex gap-0.5 overflow-x-auto flex-1" aria-label="Navigation principale">
            <span aria-hidden className="nav-indicateur absolute top-1/2 h-9 rounded-full bg-poke-yellow"
              style={{ transform: `translate(${indic?.left ?? 0}px, -50%)`, width: indic?.width ?? 0, opacity: indic ? 1 : 0 }} />
            {nav.map((n) => (
              <button key={n.id} onClick={() => navigate(n.id)} aria-current={page === n.id ? 'page' : undefined}
                className={`group relative z-10 px-3 lg:px-2 2xl:px-3 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors duration-300 cursor-pointer ${
                  n.deco ? 'inline-flex items-center gap-1.5 ' : ''}${
                  page === n.id ? 'text-on-accent' : 'text-white/70 hover:text-white hover:bg-white/10'}`}>
                {n.deco && <PokeBallDeco />}
                {n.label}
              </button>
            ))}
          </nav>

          <div className="shrink-0 flex items-center gap-1.5 ml-auto">
            <ThemeSwitcher />
            {user && <Cloche token={token} />}
            {user && (
              <a href="/messages" aria-current={page === 'messages' ? 'page' : undefined} title="Messages"
                className={`relative inline-flex items-center gap-2 px-3 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${
                  page === 'messages' ? 'bg-surface text-ink' : 'text-white/80 hover:text-white hover:bg-white/10'}`}>
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden><path d="M4 5h16v11H8l-4 4V5Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>
                <span className="hidden 2xl:inline">Messages</span>
                {nonLus > 0 && (
                  <span key={nonLus} className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-poke-red text-white text-xs font-bold flex items-center justify-center pop tabular" aria-label={`${nonLus} message${nonLus > 1 ? 's' : ''} non lu${nonLus > 1 ? 's' : ''}`}>{nonLus}</span>
                )}
              </a>
            )}
            {/* Téléphone et tablette : connexion visible, le reste passe dans le menu. */}
            {!user && (
              <button onClick={goLogin} className={`lg:hidden btn btn-sm ${page === 'auth' ? 'btn-primary' : ''} border-white`}>Connexion</button>
            )}
            <button onClick={() => setMenuOuvert(true)} aria-expanded={menuOuvert} aria-controls="menu-mobile"
              className="lg:hidden relative w-10 h-10 -mr-1.5 rounded-full flex items-center justify-center cursor-pointer hover:bg-white/10 transition-colors">
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              <span className="sr-only">Ouvrir le menu</span>
              {pending > 0 && <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-poke-red ring-2 ring-nuit" aria-hidden />}
            </button>
            {user ? (
              <MenuProfil user={user} vendeur={vendeur} pending={pending} page={page} param={param}
                onNavigate={navigate} onLogout={handleLogout} />
            ) : (
              <button onClick={goLogin} className={`hidden lg:inline-flex btn btn-sm ${page === 'auth' ? 'btn-primary' : ''} border-white`}>Connexion</button>
            )}
          </div>
        </div>
      </header>

      {menuOuvert && (
        <MenuMobile nav={nav} page={page} param={param} user={user} vendeur={vendeur} pending={pending} nonLus={nonLus}
          onNavigate={(id) => { setMenuOuvert(false); navigate(id) }}
          onLogin={() => { setMenuOuvert(false); goLogin() }}
          onLogout={() => { setMenuOuvert(false); handleLogout() }}
          onClose={() => setMenuOuvert(false)} />
      )}

      <main key={page + (param ?? '') + (selectedId ?? '')} className="max-w-7xl w-full mx-auto px-4 sm:px-6 flex-1 page-in">
        {page === 'pokedex' && (selected
          ? <PokemonDetailPage pokemon={selected} onBack={() => enTransition(() => setSelectedId(null))} token={token} onLogin={goLogin} onNavigate={navigate} />
          : <Pokedex pokemonList={pokemonList} loading={loading} error={error} onSelect={(id) => { enTransition(() => setSelectedId(id)); window.scrollTo(0, 0) }} onNavigate={navigate}
            onOuvrirCarte={(c) => setCarteOuverte({ id: c.id, name: c.nom, image: c.image, imageHigh: c.image, setName: c.extension, number: c.numero })} />)}

        {page === 'marketplace' && (
          <MarketplacePage user={user} token={token} vendeur={vendeur} onLogin={goLogin}
            onPublish={() => navigate('publier')} onBecomeSeller={() => navigate('vendeur')} />
        )}
        {page === 'bourse' && <BoursePage user={user} token={token} onLogin={goLogin} onMarketplace={() => navigate('marketplace')} />}
        {page === 'portefeuille' && <PortefeuillePage token={token} user={user} vendeur={vendeur} onLogin={goLogin} onMarketplace={() => navigate('marketplace')} />}
        {page === 'vendeur' && (user
          ? <VendeurPage user={user} token={token} vendeur={vendeur} onVendeurChange={refreshVendeur}
              onPublish={() => navigate('publier')} onMarketplace={() => navigate('marketplace')} />
          : <AuthPage onLogin={(u) => { setUser(u); navigate('vendeur') }} />)}
        {page === 'publier' && (!user ? <AuthPage onLogin={handleLogin} /> : vendeur && !vendeur.is_vendeur ? (
          <Empty title="Active ton profil vendeur pour publier" action={<button onClick={() => navigate('vendeur')} className="btn btn-primary">Devenir vendeur</button>}>
            Le profil vendeur affiche ton pseudo sur tes annonces et te donne accès aux commandes.
          </Empty>
        ) : (
          <PublierAnnoncePage token={token} itemId={param} onPublished={() => { refreshVendeur(); navigate('vendeur') }} onBack={() => window.history.back()} />
        ))}

        {page === 'items' && <ItemsPage token={token} user={user} onLogin={goLogin} />}
        {page === 'plus-value' && <PlusValuePage token={token} user={user} onLogin={goLogin} />}
        {(page === 'add' || page === 'referentiel' || page === 'verifications') && !admin && (
          <Empty title="Réservé aux administrateurs">Cette page n'est accessible qu'aux comptes admin de PokeStars.</Empty>
        )}
        {page === 'add' && admin && <AddItemPage token={token} user={user} onItemAdded={() => navigate('items')} onLogin={goLogin} />}
        {page === 'catalogue' && <CataloguePage token={token} user={user} admin={admin} onLogin={goLogin} />}
        {page === 'extensions' && <ExtensionsPage />}
        {page === 'extension' && param && (
          <SetPage key={param} setId={param} routee token={token} onLogin={goLogin}
            libelleRetour="Extensions" onBack={() => navigate('extensions')} />
        )}
        {page === 'carte' && param && (
          <SetPage key={param} setId={setPrincipal(setDeCarte(param))} carteId={param} routee token={token} onLogin={goLogin}
            libelleRetour="Extensions" onBack={() => navigate('extensions')} />
        )}
        {page === 'referentiel' && admin && <ReferentielPage token={token} />}
        {page === 'verifications' && admin && <VerificationsPage token={token} />}
        {page === 'messages' && <MessagesPage token={token} user={user} param={param} onLogin={goLogin} />}
        {page === 'auth' && <AuthPage onLogin={handleLogin} />}
        {page === 'securite' && <SecuritePage />}
        {page === 'legal' && <LegalPage doc={param} />}
        {page === 'compte' && <ComptePage token={token} onLogin={goLogin} onLogout={handleLogout} />}
        {page === 'reinitialiser' && <ReinitialiserPage jeton={param} onDone={goLogin} />}
        {page === 'rachat' && <RachatPage token={token} user={user} admin={admin} param={param} onLogin={goLogin} />}
        {page === 'annonce' && param && (
          <AnnoncePage id={param} user={user} token={token} onLogin={goLogin} onRetour={() => navigate('marketplace')} />
        )}
        {page === 'likes' && <LikesPage token={token} user={user} onLogin={goLogin} onMarketplace={() => navigate('marketplace')} />}
        {page === 'releve-ebay' && <ReleveEbayPage token={token} onLogin={goLogin} onOuvrirCarte={setCarteOuverte} />}
      </main>

      {carteOuverte && (
        <CarteDetail carte={carteOuverte} token={token} onLogin={goLogin} onClose={() => setCarteOuverte(null)}
          onBourse={() => { setCarteOuverte(null); navigate('bourse') }} />
      )}

      <footer className="border-t border-line mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-soft">
          <LogoPokeStars size={22} className="text-ink" />
          <span>Cours établis à partir des ventes conclues entre membres.</span>
          <a href="/securite" className="hover:text-ink underline">Règles de sécurité</a>
          <a href="/rachat" className="hover:text-ink underline">Rachat de collection</a>
          <a href="/extensions" className="hover:text-ink underline">Extensions Pokémon</a>
          <a href="/legal/cgu" className="hover:text-ink underline">CGU / CGV</a>
          <a href="/legal/confidentialite" className="hover:text-ink underline">Confidentialité</a>
          <a href="/legal/mentions" className="hover:text-ink underline">Mentions légales</a>
          {user && <a href="/compte" className="hover:text-ink underline">Mon compte</a>}
          <span className="sm:ml-auto">Pokémon et ses marques appartiennent à leurs détenteurs respectifs.</span>
        </div>
      </footer>
      <AideChat />
    </div>
  )
}
