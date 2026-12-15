import express from 'express'
import { COMPANION_SETS } from './sets-compagnons.js'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { OAuth2Client } from 'google-auth-library'
import { pool } from './db.js'
import { runReferentielSearch } from './hermes-agent.js'
import { hashPassword, checkPassword, signToken, authMiddleware } from './auth.js'
import { recomputeItem, StockInsuffisant } from './recompute.js'
import { marketRouter, ensureMarketTables, requireAdmin } from './marketplace.js'
import { messagerieRouter, ensureMessagerieTables } from './messagerie.js'
import { cartesRouter, ensureCartesTables, gradationDeEtat, cotesGradees } from './cartes.js'
import { portefeuilleRouter, ensurePortefeuilleTables, noterCote } from './portefeuille.js'
import { cataloguePrixRouter, ensureCataloguePrixTables, prixActuelProduit } from './catalogue-prix.js'
import { syncCotesCollection, completerRaretes } from './sync-cotes.js'

import { photosRouter } from './photos.js'
import { rachatRouter, ensureRachatTables } from './rachat.js'
import { confianceRouter, ensureConfianceTables } from './confiance.js'
import { notificationsRouter, ensureNotificationsTables } from './notifications.js'
import { suiviColisRouter, ensureSuiviColisTables } from './suivi-colis.js'
import { promoRouter, ensurePromoTables } from './promo.js'
import { stripeRouter, ensureStripeTables, apresAction, webhookStripe } from './stripe.js'
import { videosRouter, ensureVideosTables } from './videos.js'
import { whatsappActif } from './whatsapp.js'
import { cardmarketRouter, ensureCardmarketTables, planifierCardmarket } from './cardmarket-prix.js'
import { cardmarketGuideRouter, ensureGuideTables, planifierGuide } from './cardmarket-guide.js'
import { scanRouter } from './scan-classeur.js'
import { compteRouter, ensureCompteTables, limite } from './compte.js'
import { aideRouter } from './aide.js'
import { seoRouter, sansWww, extensions } from './seo.js'
import { scanPromoFr, scanCorrige } from './scans-promos.js'

const googleOAuthClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID)

const app = express()
// Le site peut être ouvert depuis le PC (localhost) ou depuis un téléphone du
// réseau local / Tailscale (192.168.x.x, 10.x.x.x, 100.x.x.x), toujours sur le port 5173.
const ORIGINE_LOCALE = /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|100\.\d+\.\d+\.\d+):5173$/
// En ligne (VPS) : PUBLIC_URL=https://… est l'adresse publique du site, servi par cette même API.
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '')
app.set('trust proxy', 'loopback')
app.use(sansWww)
app.use(cors({ origin: (o, ok) => ok(null, !o || o === PUBLIC_URL || ORIGINE_LOCALE.test(o)), credentials: true }))
// Scan de classeur : photos volumineuses, avec sa propre limite, avant express.json().
// En-têtes de sécurité : pas d'affichage du site dans une page tierce, pas de
// devinette du type de fichier, et l'adresse complète n'est pas transmise aux autres sites.
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  })
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000')
  next()
})
app.use(scanRouter)
// Webhook Stripe : corps brut, pour vérifier la signature (avant express.json()).
app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), webhookStripe)
app.use(express.json())
// Les images sont enregistrées en base avec http://localhost:3001, qui ne
// répond pas depuis un téléphone. Pour une requête arrivée par une autre
// adresse (ex. 192.168.1.100:3001), on la substitue dans les réponses JSON,
// et on remet localhost dans ce que le client renvoie, pour garder la base stable.
const API_LOCALE = 'http://localhost:3001'
app.use((req, res, next) => {
  const hote = req.get('host') || ''
  if (!hote || /^(localhost|127\.0\.0\.1)(:|$)/.test(hote)) return next()
  const distante = PUBLIC_URL || `http://${hote}`
  if (req.body && typeof req.body === 'object') {
    req.body = JSON.parse(JSON.stringify(req.body).replaceAll(distante, API_LOCALE))
  }
  res.json = (corps) => {
    res.type('json')
    return res.send(JSON.stringify(corps ?? null).replaceAll(API_LOCALE, distante))
  }
  next()
})
app.use(cookieParser())
app.use(photosRouter)
app.use(apresAction)
app.use(stripeRouter)
app.use(videosRouter)
app.use(compteRouter)
app.use(aideRouter)
app.use(marketRouter)
app.use(confianceRouter)
app.use(notificationsRouter)
app.use(suiviColisRouter)
app.use(promoRouter)
app.use(cartesRouter)
app.use(portefeuilleRouter)
app.use(cataloguePrixRouter)
app.use(messagerieRouter)
app.use(rachatRouter)
app.use(cardmarketRouter)
app.use(cardmarketGuideRouter)

// Proxy d'images — évite les blocages navigateur sur les CDN externes
const ALLOWED_IMG_HOSTS = ['assets.tcgdex.net', 'assets.pokemon.com', 'www.pokepedia.fr', 'raw.githubusercontent.com', 'images.pokemontcg.io', 'pokecardex-scans.b-cdn.net',
  // Photos des produits scellés du catalogue : passées par ce relais pour être
  // utilisables en WebGL (l'ouverture 3D d'un ETB les détoure dans le navigateur).
  'cdn.shopify.com', 'hikarudistribution.com',
  // Photos des demi-displays (voir DEMI_DISPLAY_BOX_MAP côté catalogue).
  'www.cardshunter.fr', 'pokesumo.com', 'iconiqcards.com', 'www.pokelite.fr', 'liliecollections.com', 'www.ultrajeux.com', 'cdn1.pokemoncarte.com', 'cdn2.pokemoncarte.com', 'cdn3.pokemoncarte.com',
  'www.pokezenith.com', 'tcgplayer-cdn.tcgplayer.com', 'cdn.chocobonplan.com', 'cdn.gradedcardcenter.com', 'collectorsemporium.com', 'embedded.parkage.com',
  'en.destocktcg.fr', 'joshscards.com', 'lorenzone.fr', 'mgs-shop.fr', 'missplaybros.com', 'pokemagic.fr', 'snooop.gg', 'www.antretemps.com',
  'www.blazingtail.fr', 'www.cardport.de', 'www.guizettefamily.com', 'www.monpokestore.fr',
  // Scans des promos Méga-Évolution (SET_OVERRIDES.mep).
  'limitlesstcg.nyc3.cdn.digitaloceanspaces.com']
app.get('/api/img', async (req, res) => {
  const { url } = req.query
  if (!url) return res.status(400).end()
  try {
    const host = new URL(url).hostname
    if (!ALLOWED_IMG_HOSTS.some(h => host === h)) return res.status(403).end()
    // TCGdex renvoie parfois une erreur passagère (502) : un second essai,
    // puis l'image anglaise si la française manque.
    const essayer = (u) => fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } }).catch(() => ({ ok: false, status: 502 }))
    let upstream = await essayer(url)
    if (!upstream.ok && upstream.status >= 500) upstream = await essayer(url)
    if (!upstream.ok && host === 'assets.tcgdex.net' && url.includes('/fr/')) upstream = await essayer(url.replace('/fr/', '/en/'))
    if (!upstream.ok) return res.status(upstream.status).end()
    // Le relais ne sert que des images, quel que soit l'hôte.
    const type = upstream.headers.get('content-type') || ''
    if (type && !type.startsWith('image/')) return res.status(415).end()
    res.set('Content-Type', type || 'image/png')
    res.set('Cache-Control', 'public, max-age=86400')
    const buf = Buffer.from(await upstream.arrayBuffer())
    res.send(buf)
  } catch {
    res.status(502).end()
  }
})

async function ensureTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      key varchar(100) PRIMARY KEY,
      value text
    );
    CREATE TABLE IF NOT EXISTS referentiel (
      id serial PRIMARY KEY,
      nom varchar(255) NOT NULL UNIQUE,
      reference varchar(100),
      categorie varchar(100),
      source varchar(50) DEFAULT 'hermes-agent',
      origine varchar(255),
      created_at timestamptz DEFAULT now()
    );
    ALTER TABLE referentiel ADD COLUMN IF NOT EXISTS origine varchar(255);
    ALTER TABLE referentiel ADD COLUMN IF NOT EXISTS annee integer;
    ALTER TABLE referentiel ADD COLUMN IF NOT EXISTS date_sortie date;
    ALTER TABLE referentiel ADD COLUMN IF NOT EXISTS image_url text;
    ALTER TABLE referentiel ADD COLUMN IF NOT EXISTS logo_url text;
    ALTER TABLE referentiel ADD COLUMN IF NOT EXISTS tcg_set_id varchar(50);
    ALTER TABLE IF EXISTS carte ADD COLUMN IF NOT EXISTS source varchar(50);
    ALTER TABLE IF EXISTS carte ADD COLUMN IF NOT EXISTS origine varchar(255);
    ALTER TABLE IF EXISTS carte ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
    -- Identifiant TCGdex d'une carte de la collection (ex. sv03.5-001) : relie
    -- l'article au prix affiché dans le catalogue.
    ALTER TABLE IF EXISTS item ADD COLUMN IF NOT EXISTS carte_id varchar(60);
    -- Rareté TCGdex d'une carte (« Double rare », « Illustration rare »…) : sert
    -- aux boutons de tri des cartes dans Ma collection.
    ALTER TABLE IF EXISTS item ADD COLUMN IF NOT EXISTS rarete varchar(60);
    -- Carte alternative (SAR, V / VMAX / GX alternatives…), voir infosRarete.
    ALTER TABLE IF EXISTS item ADD COLUMN IF NOT EXISTS alternative boolean;
    -- Version full art d'un Pokémon EX / ex / GX / V (voir infosRarete).
    ALTER TABLE IF EXISTS item ADD COLUMN IF NOT EXISTS full_art boolean;
    -- Origine d'une carte : 'achat' (achetée à l'unité) ou 'pack' (tirée d'un
    -- booster, sans vrai prix d'achat). Sépare leur plus-value. NULL = achetée.
    ALTER TABLE IF EXISTS item ADD COLUMN IF NOT EXISTS origine varchar(10);
    -- Identification complète d'un exemplaire de carte (au-delà de extension +
    -- numéro) : langue imprimée et variante (reverse, édition 1, tampon…).
    -- NULL = non précisé (supposé français, version normale).
    ALTER TABLE IF EXISTS item ADD COLUMN IF NOT EXISTS langue varchar(20);
    -- Toute carte ajoutée est française par défaut ; l'utilisateur change la
    -- langue lui-même si besoin.
    ALTER TABLE IF EXISTS item ALTER COLUMN langue SET DEFAULT 'Français';
    ALTER TABLE IF EXISTS item ADD COLUMN IF NOT EXISTS variante varchar(30);
    -- Code officiel imprimé sur les cartes (« BKT », « MEW »…), en plus du code
    -- TCGdex (« xy8 ») : rempli par server/dev/codes-extensions.mjs.
    ALTER TABLE IF EXISTS extension ADD COLUMN IF NOT EXISTS code_officiel varchar(12);
    -- Un compte créé par la connexion Google n'a pas de mot de passe.
    ALTER TABLE IF EXISTS user_account ALTER COLUMN password_hash DROP NOT NULL;
  `)
}

ensureTables().then(ensureMarketTables).then(ensureNotificationsTables).then(ensureSuiviColisTables).then(ensurePromoTables).then(ensureCompteTables).then(ensureCartesTables).then(ensurePortefeuilleTables).then(ensureCataloguePrixTables).then(ensureMessagerieTables).then(ensureConfianceTables).then(ensureVideosTables).then(ensureStripeTables).then(ensureRachatTables).then(ensureCardmarketTables).then(planifierCardmarket).then(ensureGuideTables).then(planifierGuide).catch(console.error)

async function fetchFrenchName(speciesUrl) {
  try {
    const r = await fetch(speciesUrl)
    const species = await r.json()
    const frName = species.names.find((n) => n.language.name === 'fr')?.name
    return frName || null
  } catch {
    return null
  }
}

async function fetchFromPokeApi(limit) {
  const listRes = await fetch(`https://pokeapi.co/api/v2/pokemon?limit=${limit}`)
  const listData = await listRes.json()

  const batchSize = 100
  const details = []
  for (let i = 0; i < listData.results.length; i += batchSize) {
    const batch = listData.results.slice(i, i + batchSize)
    const batchDetails = await Promise.all(batch.map((p) => fetch(p.url).then((r) => r.json())))
    const namesFr = await Promise.all(batchDetails.map((d) => fetchFrenchName(d.species.url)))
    batchDetails.forEach((d, idx) => { d._nameFr = namesFr[idx] })
    details.push(...batchDetails)
  }

  return details.map((d) => ({
    id: d.id,
    name: d.name,
    name_fr: d._nameFr,
    sprite: d.id <= 1025
      ? `https://assets.pokemon.com/assets/cms2/img/pokedex/full/${String(d.id).padStart(3, '0')}.png`
      : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${d.id}.png`,
    types: d.types.map((t) => t.type.name),
    stats: d.stats.map((s) => ({ name: s.stat.name, value: s.base_stat })),
  }))
}

async function savePokemon(pokemon) {
  await pool.query(
    `INSERT INTO pokemon (id, name, name_fr, sprite, types, stats, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (id) DO UPDATE
     SET name = $2, name_fr = $3, sprite = $4, types = $5, stats = $6, updated_at = now()`,
    [pokemon.id, pokemon.name, pokemon.name_fr, pokemon.sprite, JSON.stringify(pokemon.types), JSON.stringify(pokemon.stats)]
  )
}

app.get('/api/pokemon', async (req, res) => {
  const limit = Number(req.query.limit) || 60

  try {
    const cached = await pool.query('SELECT * FROM pokemon ORDER BY id ASC LIMIT $1', [limit])
    if (cached.rows.length >= limit) {
      return res.json(cached.rows)
    }

    const fresh = await fetchFromPokeApi(limit)
    await Promise.all(fresh.map(savePokemon))
    res.json(fresh)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de récupérer les Pokémon.' })
  }
})

let setsCache = null
let setsCacheAt = 0
const SETS_CACHE_KEY = 'tcgdex_sets_map'
const ONE_DAY = 24 * 60 * 60 * 1000

async function getTcgdexSetsMap() {
  if (setsCache && Date.now() - setsCacheAt < ONE_DAY) return setsCache

  // Essayer de charger depuis la DB d'abord
  try {
    const row = await pool.query('SELECT value, updated_at FROM settings WHERE key = $1', [SETS_CACHE_KEY])
    if (row.rows.length > 0) {
      const age = Date.now() - new Date(row.rows[0].updated_at).getTime()
      if (age < ONE_DAY) {
        setsCache = JSON.parse(row.rows[0].value)
        setsCacheAt = Date.now() - age
        return setsCache
      }
    }
  } catch {}

  // Reconstruction depuis TCGdex
  const listRes = await fetch('https://api.tcgdex.net/v2/fr/sets')
  const sets = await listRes.json()

  const map = {}
  const batchSize = 30
  for (let i = 0; i < sets.length; i += batchSize) {
    const batch = sets.slice(i, i + batchSize)
    const details = await Promise.all(
      batch.map((s) => fetch(`https://api.tcgdex.net/v2/fr/sets/${s.id}`).then((r) => r.json()).catch(() => null))
    )
    details.forEach((d, idx) => {
      if (!d) return
      map[batch[idx].id] = { name: d.name, releaseDate: d.releaseDate, series: d.serie?.name || null, seriesId: d.serie?.id || null }
    })
  }

  setsCache = map
  setsCacheAt = Date.now()

  // Persister en DB pour les prochains redémarrages
  try {
    await pool.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()`,
      [SETS_CACHE_KEY, JSON.stringify(map)]
    )
  } catch {}

  return map
}

function proxyImg(url) {
  if (!url) return url
  // Déjà proxifié
  if (url.includes('localhost:3001/api/img')) return url
  return `http://localhost:3001/api/img?url=${encodeURIComponent(url)}`
}

function cardRowToApi(row) {
  const raw = row.image
  const low = raw.includes('/high.png') ? raw.replace('/high.png', '/low.png') : raw
  const high = raw.includes('/low.png') ? raw.replace('/low.png', '/high.png') : raw.replace('/high.png', '/high.png') || raw
  return {
    id: row.id,
    name: row.name,
    number: row.number,
    image: proxyImg(low),
    imageHigh: proxyImg(high),
    setName: row.set_name,
    setSeries: row.set_series,
    seriesId: row.series_id,
    releaseDate: row.release_date,
    edition: row.edition,
    hasFirstEdition: row.has_first_edition,
  }
}

async function saveCards(pokemonId, cards) {
  await pool.query('DELETE FROM carte WHERE pokemon_id = $1', [pokemonId])
  for (const c of cards) {
    await pool.query(
      `INSERT INTO carte (id, pokemon_id, name, number, image, set_name, set_series, series_id, release_date, edition, has_first_edition, source, origine)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'tcgdex-api', 'tcgdex.dev')
       ON CONFLICT (id) DO UPDATE
       SET name = $3, number = $4, image = $5, set_name = $6, set_series = $7, series_id = $8, release_date = $9, edition = $10, has_first_edition = $11, updated_at = now(), source = 'tcgdex-api', origine = 'tcgdex.dev'`,
      [c.id, pokemonId, c.name, c.number, c.image, c.setName, c.setSeries, c.seriesId, c.releaseDate, c.edition, c.hasFirstEdition || false]
    )
  }
}

app.get('/api/pokemon/:id/cards', async (req, res) => {
  const id = Number(req.params.id)
  const forceRefresh = req.query.refresh === '1'

  try {
    // Cache de 7 jours — les promos ajoutées à TCGdex après le premier chargement seront récupérées
    if (!forceRefresh) {
      const cached = await pool.query(
        `SELECT * FROM carte WHERE pokemon_id = $1
         AND (updated_at IS NULL OR updated_at > now() - interval '7 days')
         ORDER BY release_date ASC`,
        [id]
      )
      if (cached.rows.length > 0) return res.json(cached.rows.map(cardRowToApi))
    }

    // Nom français du Pokémon pour la recherche complémentaire par nom (promos)
    const pkRow = await pool.query('SELECT name_fr FROM pokemon WHERE id = $1', [id])
    const nameFr = pkRow.rows[0]?.name_fr

    const [listRes, setsMap] = await Promise.all([
      fetch(`https://api.tcgdex.net/v2/fr/cards?dexId=eq:${id}`),
      getTcgdexSetsMap(),
    ])
    if (!listRes.ok) throw new Error('TCGdex request failed')
    let list = await listRes.json()

    // Recherche complémentaire par nom français — capture Tag Teams (Escouades), promos non indexées par dexId
    if (nameFr) {
      try {
        const nameRes = await fetch(`https://api.tcgdex.net/v2/fr/cards?name=like:${encodeURIComponent(nameFr)}`)
        if (nameRes.ok) {
          const nameList = await nameRes.json()
          const seen = new Set(list.map((c) => c.id))
          // smp inclus même sans image TCGdex — images FR disponibles sur pokecardex-scans CDN (PRSM)
          // Mot entier : « Mew » ne doit pas ramener les cartes de Mewtwo.
          const echappe = nameFr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          const motEntier = new RegExp('(^|[^\\p{L}])' + echappe + '($|[^\\p{L}])', 'iu')
          const extras = (Array.isArray(nameList) ? nameList : []).filter((c) => {
            if (seen.has(c.id)) return false
            if (!motEntier.test(c.name || '')) return false
            if (c.image) return true
            return c.id.startsWith('smp-')
          })
          if (extras.length > 0) list = [...list, ...extras]
        }
      } catch {}
    }

    const BASE_URL = process.env.VITE_API_URL || 'http://localhost:3001'

    function toCard(c) {
      const setId = c.id.slice(0, c.id.length - c.localId.length - 1)
      const setInfo = setsMap[setId] || {}
      // smp : pas d'image sur TCGdex FR → images françaises sur pokecardex-scans CDN (PRSM)
      // URL pattern : /sets/PRSM/FR/{numéro}.jpg?class=md — ex: SM168 → 168
      let imgBase = c.image || null
      let imageUrl, imageHighUrl
      const promoFr = scanCorrige(c.id) || (!imgBase && scanPromoFr(c.id))
      if (promoFr) {
        imageUrl = `${BASE_URL}/api/img?url=${encodeURIComponent(promoFr.low)}`
        imageHighUrl = `${BASE_URL}/api/img?url=${encodeURIComponent(promoFr.high)}`
      } else if (!imgBase && setId === 'smp') {
        const num = parseInt(c.localId.replace(/^SM0*/, ''), 10)
        imageUrl = `${BASE_URL}/api/img?url=${encodeURIComponent(`https://pokecardex-scans.b-cdn.net/sets/PRSM/FR/${num}.jpg?class=md`)}`
        imageHighUrl = `${BASE_URL}/api/img?url=${encodeURIComponent(`https://pokecardex-scans.b-cdn.net/sets/PRSM/FR/${num}.jpg?class=hd`)}`
      } else if (imgBase) {
        imageUrl = `${BASE_URL}/api/img?url=${encodeURIComponent(imgBase + '/low.png')}`
        imageHighUrl = `${BASE_URL}/api/img?url=${encodeURIComponent(imgBase + '/high.png')}`
      } else {
        return null
      }
      return {
        id: c.id,
        name: c.name,
        number: c.localId,
        image: imageUrl,
        imageHigh: imageHighUrl,
        setName: setInfo.name || setId,
        setSeries: setInfo.series || null,
        seriesId: setInfo.seriesId || null,
        releaseDate: setInfo.releaseDate || null,
      }
    }

    let cards = list
      .filter((c) => c.image || c.id.startsWith('smp-'))
      .map(toCard)
      .filter(Boolean)
      .filter((c) => c.seriesId !== 'tcgp')
      .sort((a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999'))
      .map((c) => ({ ...c, edition: null }))

    // 1ère Édition — uniquement pour les séries Wizards / Neo
    const FIRST_EDITION_SERIES = ['base', 'neo']
    const candidates = cards.filter((c) => FIRST_EDITION_SERIES.includes(c.seriesId))
    if (candidates.length > 0) {
      const details = await Promise.all(
        candidates.map((c) => fetch(`https://api.tcgdex.net/v2/fr/cards/${c.id}`).then((r) => r.json()).catch(() => null))
      )
      const firstEdMap = {}
      details.forEach((d, idx) => { if (d) firstEdMap[candidates[idx].id] = !!d.variants?.firstEdition })
      cards = cards.map((c) => ({ ...c, hasFirstEdition: firstEdMap[c.id] || false }))
    }

    await saveCards(id, cards)
    res.json(cards)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de récupérer les cartes.' })
  }
})

app.get('/api/items', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      // quantite > 0 : les items entièrement vendus quittent la collection et
      // ne restent visibles que dans l'onglet Plus-value.
      'SELECT * FROM item WHERE user_id = $1 AND nom IS NOT NULL AND quantite > 0 ORDER BY id ASC',
      [req.user.id]
    )
    res.json(result.rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de récupérer les items.' })
  }
})

app.patch('/api/items/:id', authMiddleware, async (req, res) => {
  const id = Number(req.params.id)
  // prix_achat et quantite sont désormais dérivés de la table achat : ils ne
  // sont plus modifiables ici, sous peine de contredire l'historique.
  const { cote_actuelle, image, etat, set_extension, numero_carte, origine, langue, variante } = req.body

  if (origine !== undefined && !['achat', 'pack'].includes(origine)) {
    return res.status(400).json({ error: 'Origine invalide (achat ou pack).' })
  }
  if ([cote_actuelle, image, etat, set_extension, numero_carte, origine, langue, variante].every((v) => v === undefined)) {
    return res.status(400).json({ error: 'Au moins un champ est obligatoire.' })
  }

  try {
    // `user_id` est indispensable dans chaque WHERE : sans lui, tout utilisateur
    // authentifié pourrait modifier l'item d'un autre en devinant son id.
    const owner = req.user.id
    let result
    if (cote_actuelle !== undefined) {
      result = await pool.query(
        `UPDATE item SET cote_actuelle = $1, cote_updated_at = now(), cote_source = 'manuel'
         WHERE id = $2 AND user_id = $3 RETURNING *`,
        [cote_actuelle, id, owner]
      )
    } else if (origine !== undefined) {
      result = await pool.query(`UPDATE item SET origine = $1 WHERE id = $2 AND user_id = $3 RETURNING *`, [origine, id, owner])
    } else if (image !== undefined) {
      result = await pool.query(`UPDATE item SET image = $1 WHERE id = $2 AND user_id = $3 RETURNING *`, [image, id, owner])
    } else if (etat !== undefined) {
      // La cote d'une carte dépend de son état (prix Cardmarket par état) :
      // elle sera recalculée à la prochaine synchronisation de la collection.
      result = await pool.query(`UPDATE item SET etat = $1, cote_updated_at = NULL WHERE id = $2 AND user_id = $3 RETURNING *`, [etat, id, owner])
    } else if (langue !== undefined) {
      // La cote d'une carte dépend aussi de sa langue (prix français ou non).
      result = await pool.query(`UPDATE item SET langue = $1, cote_updated_at = NULL WHERE id = $2 AND user_id = $3 RETURNING *`, [langue ? String(langue).slice(0, 20) : null, id, owner])
    } else if (variante !== undefined) {
      result = await pool.query(`UPDATE item SET variante = $1 WHERE id = $2 AND user_id = $3 RETURNING *`, [variante ? String(variante).slice(0, 30) : null, id, owner])
    } else if (set_extension !== undefined) {
      result = await pool.query(`UPDATE item SET set_extension = $1 WHERE id = $2 AND user_id = $3 RETURNING *`, [set_extension, id, owner])
    } else {
      result = await pool.query(`UPDATE item SET numero_carte = $1 WHERE id = $2 AND user_id = $3 RETURNING *`, [numero_carte, id, owner])
    }
    if (result.rows.length === 0) return res.status(404).json({ error: 'Item introuvable.' })
    if (cote_actuelle !== undefined) await noterCote(id, cote_actuelle, 'manuel').catch(() => {})
    res.json(result.rows[0])
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de mettre à jour la cote.' })
  }
})

// ─── Historique d'achat ────────────────────────────────────────────────────
// item.quantite et item.prix_achat sont des agrégats de la table achat : somme
// des quantités, et moyenne pondérée des prix unitaires. Ils restent stockés
// (une vingtaine de lectures côté client en dépendent) mais ne sont écrits que
// par cette fonction, appelée après toute mutation d'un achat.
// Une vente antidatée peut rendre négative une séquence jusque-là valide : la
// mutation et son recalcul doivent donc être atomiques, sans quoi une ligne
// incohérente resterait en base après le refus.
async function withRecompute(itemId, work) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    await work(db)
    const item = await recomputeItem(itemId, db)
    await db.query('COMMIT')
    return item
  } catch (err) {
    await db.query('ROLLBACK')
    throw err
  } finally {
    db.release()
  }
}

// La propriété d'une opération découle de son item : une jointure sur user_id
// évite qu'un compte lise ou modifie l'historique d'un autre.
async function ownedItemId(transactionId, userId) {
  const { rows } = await pool.query(
    `SELECT t.item_id FROM transaction t JOIN item i ON i.id = t.item_id
     WHERE t.id = $1 AND i.user_id = $2`,
    [transactionId, userId]
  )
  return rows[0]?.item_id ?? null
}

function listTransactions(itemId) {
  return pool.query(
    'SELECT * FROM transaction WHERE item_id = $1 ORDER BY date_operation ASC, id ASC',
    [itemId]
  ).then(r => r.rows)
}

async function respondWithItem(res, itemId, status = 200) {
  const [item, transactions] = await Promise.all([
    pool.query('SELECT * FROM item WHERE id = $1', [itemId]).then(r => r.rows[0]),
    listTransactions(itemId),
  ])
  res.status(status).json({ item, transactions })
}

function erreurStock(res) {
  return res.status(400).json({ error: 'Stock insuffisant : cette vente dépasse ce que tu détiens à cette date.' })
}

app.get('/api/items/:id/transactions', authMiddleware, async (req, res) => {
  const id = Number(req.params.id)
  try {
    const owned = await pool.query('SELECT 1 FROM item WHERE id = $1 AND user_id = $2', [id, req.user.id])
    if (owned.rows.length === 0) return res.status(404).json({ error: 'Item introuvable.' })
    res.json(await listTransactions(id))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de récupérer les opérations.' })
  }
})

app.post('/api/items/:id/transactions', authMiddleware, async (req, res) => {
  const id = Number(req.params.id)
  const { date_operation, sens, quantite, prix_unitaire } = req.body
  const s = sens === 'vente' ? 'vente' : 'achat'
  const qty = Number(quantite) > 0 ? Math.floor(Number(quantite)) : 1
  const prix = Number(prix_unitaire) >= 0 ? Number(prix_unitaire) : 0
  try {
    const owned = await pool.query('SELECT 1 FROM item WHERE id = $1 AND user_id = $2', [id, req.user.id])
    if (owned.rows.length === 0) return res.status(404).json({ error: 'Item introuvable.' })
    await withRecompute(id, (db) => db.query(
      `INSERT INTO transaction (item_id, date_operation, sens, quantite, prix_unitaire)
       VALUES ($1, COALESCE($2::date, CURRENT_DATE), $3, $4, $5)`,
      [id, date_operation || null, s, qty, prix]
    ))
    await respondWithItem(res, id, 201)
  } catch (err) {
    if (err instanceof StockInsuffisant) return erreurStock(res)
    console.error(err)
    res.status(500).json({ error: 'Impossible d\'enregistrer l\'opération.' })
  }
})

app.patch('/api/transactions/:id', authMiddleware, async (req, res) => {
  const trId = Number(req.params.id)
  const { date_operation, sens, quantite, prix_unitaire } = req.body
  if ([date_operation, sens, quantite, prix_unitaire].every(v => v === undefined)) {
    return res.status(400).json({ error: 'Au moins un champ est obligatoire.' })
  }
  try {
    const itemId = await ownedItemId(trId, req.user.id)
    if (!itemId) return res.status(404).json({ error: 'Opération introuvable.' })
    // COALESCE : seuls les champs fournis sont modifiés, en une seule requête.
    await withRecompute(itemId, (db) => db.query(
      `UPDATE transaction SET
         date_operation = COALESCE($1::date, date_operation),
         sens           = COALESCE($2, sens),
         quantite       = COALESCE($3::integer, quantite),
         prix_unitaire  = COALESCE($4::numeric, prix_unitaire)
       WHERE id = $5`,
      [
        date_operation ?? null,
        sens === 'achat' || sens === 'vente' ? sens : null,
        quantite === undefined ? null : Math.max(1, Math.floor(Number(quantite))),
        prix_unitaire === undefined ? null : Math.max(0, Number(prix_unitaire)),
        trId,
      ]
    ))
    await respondWithItem(res, itemId)
  } catch (err) {
    if (err instanceof StockInsuffisant) return erreurStock(res)
    console.error(err)
    res.status(500).json({ error: 'Impossible de modifier l\'opération.' })
  }
})

app.delete('/api/transactions/:id', authMiddleware, async (req, res) => {
  const trId = Number(req.params.id)
  try {
    const itemId = await ownedItemId(trId, req.user.id)
    if (!itemId) return res.status(404).json({ error: 'Opération introuvable.' })
    // Supprimer un achat peut rendre une vente ultérieure impossible : le
    // recalcul le détecte et la suppression est alors annulée.
    await withRecompute(itemId, (db) => db.query('DELETE FROM transaction WHERE id = $1', [trId]))
    await respondWithItem(res, itemId)
  } catch (err) {
    if (err instanceof StockInsuffisant) return erreurStock(res)
    console.error(err)
    res.status(500).json({ error: 'Impossible de supprimer l\'opération.' })
  }
})

// Vue plus-value : contrairement à /api/items, inclut les items entièrement
// vendus (quantite = 0), seul endroit où retrouver leur gain et leur historique.
app.get('/api/plus-value', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, nom, type, image, quantite, prix_achat, cote_actuelle, plus_value_realisee,
              COALESCE(origine, 'pack') AS origine,
              (cote_actuelle - prix_achat) * quantite AS plus_value_latente
       FROM item
       WHERE user_id = $1 AND nom IS NOT NULL
         AND (quantite > 0 OR plus_value_realisee <> 0)
       ORDER BY plus_value_realisee DESC, nom ASC`,
      [req.user.id]
    )
    res.json(rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de calculer la plus-value.' })
  }
})

// Ajout en un clic depuis le catalogue : prix d'achat à 0, à compléter ensuite
// depuis la collection. Chaque clic ajoute une ligne d'achat — c'est elle qui
// porte la quantité, item.quantite n'en étant que la somme.
// Synchronisation des cotes de la collection sur les prix du catalogue (produits
// scellés et cartes), voir sync-cotes.js. Appelée à l'ouverture de la collection ;
// `force` ignore le délai de 30 min entre deux synchros d'un même article.
// Une cote saisie à la main n'est jamais écrasée.
app.post('/api/items/cotes-auto', authMiddleware, async (req, res) => {
  try {
    const sync = await syncCotesCollection(req.user.id, { force: req.body?.force === true })
    // Profite du passage pour compléter les raretés manquantes des cartes.
    const raretes = await completerRaretes(req.user.id).catch(() => 0)
    res.json({ ...sync, raretes })
  } catch (err) {
    console.error('[cotes-auto]', err.message)
    res.status(500).json({ error: "Les cotes n'ont pas pu être mises à jour." })
  }
})

app.post('/api/items/from-catalogue', authMiddleware, async (req, res) => {
  const { nom, type, image, set_extension, numero_carte, quantite } = req.body

  if (!nom) return res.status(400).json({ error: 'Le nom est obligatoire.' })

  const t = type === 'carte' ? 'carte' : 'scelle'
  const qty = Number(quantite) > 0 ? Math.floor(Number(quantite)) : 1
  const set = set_extension || null
  const num = numero_carte || null
  const carteId = t === 'carte' && req.body.carte_id ? String(req.body.carte_id).slice(0, 60) : null
  // État et langue facultatifs (scan de classeur) ; Near Mint et français par défaut.
  const ETATS = ['Near Mint', 'Excellent', 'Bon état', 'Joué', 'Abîmé']
  // Carte gradée ajoutée depuis l'onglet « Gradée » de la fiche : « Gradée — PSA 10 ».
  const gradation = gradationDeEtat(req.body.etat)
  const etatCarte = gradation ? `Gradée — ${gradation}` : ETATS.includes(req.body.etat) ? req.body.etat : 'Near Mint'
  const langueCarte = typeof req.body.langue === 'string' && req.body.langue.length <= 30 ? req.body.langue : null
  // Produit scellé : illustration choisie (booster « Dracaufeu » de Générations…),
  // une ligne de collection par illustration.
  const varianteScelle = t === 'scelle' && typeof req.body.variante === 'string' && req.body.variante.trim()
    ? req.body.variante.trim().slice(0, 80) : null

  try {
    // Prix du marché au moment de l'ajout : celui affiché sur la page d'où vient
    // l'ajout, sinon (produit scellé) le prix du catalogue relu côté serveur.
    // Il sert de cote, que l'utilisateur peut corriger ensuite.
    let prix = Number(req.body.prix) > 0 ? Math.round(Number(req.body.prix) * 100) / 100 : null
    if (!prix && t === 'scelle') prix = await prixActuelProduit(nom).catch(() => null)
    // Carte gradée : jamais le prix de la carte brute. Sa cote vient des ventes
    // eBay de cette note ; sans relevé, elle reste vide jusqu'au prochain relevé.
    if (gradation) {
      prix = carteId ? (await cotesGradees([carteId], gradation).catch(() => ({})))[carteId]?.mediane || null : null
      prix = prix ? Math.round(Number(prix) * 100) / 100 : null
    }

    // `IS NOT DISTINCT FROM` et non `=` : set_extension et numero_carte sont
    // nullables, et NULL = NULL ne serait jamais vrai.
    // Une carte gradée est un exemplaire à part (sa propre cote) : elle ne
    // s'ajoute qu'à la même carte dans la même note, et une carte brute jamais
    // à une gradée.
    const existing = await pool.query(
      `SELECT id FROM item
       WHERE user_id = $1 AND nom = $2 AND type = $3
         AND set_extension IS NOT DISTINCT FROM $4
         AND numero_carte  IS NOT DISTINCT FROM $5
         ${t === 'scelle' ? 'AND variante IS NOT DISTINCT FROM $6'
           : gradation ? 'AND etat = $6' : "AND COALESCE(etat, '') NOT LIKE 'Gradée%'"}`,
      t === 'scelle' ? [req.user.id, nom, t, set, num, varianteScelle]
        : gradation ? [req.user.id, nom, t, set, num, etatCarte] : [req.user.id, nom, t, set, num]
    )

    const created = existing.rows.length === 0
    let itemId
    if (created) {
      const inserted = await pool.query(
        // Une carte ajoutée est Near Mint par défaut (l'utilisateur change l'état
        // lui-même) ; sa cote est recalculée pour cet état à la synchronisation
        // suivante (cote_updated_at vide), le prix du catalogue n'étant qu'un départ.
        `INSERT INTO item (user_id, nom, prix_achat, cote_actuelle, image, quantite, type, set_extension, numero_carte, carte_id,
                           cote_source, cote_updated_at, etat, origine, langue, variante)
         VALUES ($1, $2, 0, $7::numeric, $3, 0, $4, $5, $6, $8, CASE WHEN $7::numeric > 0 THEN 'catalogue' END,
                 CASE WHEN $7::numeric > 0 AND NOT $9::boolean THEN now() END, $10, $11, COALESCE($12, 'Français'), $13)
         RETURNING id`,
        [req.user.id, nom, image || null, t, set, num, prix || 0, carteId, t === 'carte', t === 'carte' ? etatCarte : null, t === 'carte' ? 'pack' : null, t === 'carte' ? langueCarte : null, varianteScelle]
      )
      itemId = inserted.rows[0].id
    } else {
      itemId = existing.rows[0].id
      if (carteId) await pool.query(`UPDATE item SET carte_id = $2 WHERE id = $1 AND carte_id IS NULL`, [itemId, carteId])
      // Un item déjà présent sans cote (ajouté avant que le prix soit connu) la reçoit.
      if (prix) await pool.query(`UPDATE item SET cote_actuelle = $2 WHERE id = $1 AND COALESCE(cote_actuelle, 0) = 0`, [itemId, prix])
    }
    if (prix) await noterCote(itemId, prix, 'catalogue').catch(() => {})

    // La quantité n'est plus incrémentée directement : elle découle de la somme
    // des achats, dont voici une nouvelle ligne, au prix du marché du jour.
    // Prix d'achat inconnu à l'ajout, pour une carte comme pour un produit
    // scellé : 0 € (demande utilisateur). Le prix du marché ne sert que de cote ;
    // l'utilisateur saisit son vrai prix d'achat s'il le connaît.
    await pool.query(
      `INSERT INTO transaction (item_id, sens, quantite, prix_unitaire) VALUES ($1, 'achat', $2, 0)`,
      [itemId, qty]
    )
    const item = await recomputeItem(itemId)
    res.status(created ? 201 : 200).json({ item, created })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible d\'ajouter à la collection.' })
  }
})

app.post('/api/items', authMiddleware, async (req, res) => {
  const { nom, prix_achat, cote_actuelle, image, quantite, type, etat, set_extension, numero_carte } = req.body

  if (!nom || prix_achat === undefined || prix_achat === null) {
    return res.status(400).json({ error: 'Le nom et le prix d\'achat sont obligatoires.' })
  }

  const qty = Number(quantite) > 0 ? Math.floor(Number(quantite)) : 1

  try {
    const result = await pool.query(
      `INSERT INTO item (user_id, nom, prix_achat, cote_actuelle, image, quantite, type, etat, set_extension, numero_carte)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        req.user.id, nom, prix_achat, cote_actuelle ?? prix_achat, image ?? null, qty,
        type === 'carte' ? 'carte' : 'scelle',
        etat || (type === 'carte' ? 'Near Mint' : null), set_extension || null, numero_carte || null,
      ]
    )
    // Le formulaire manuel saisit un prix et une quantité : ils constituent le
    // premier achat de l'item, sans quoi son historique naîtrait vide et le
    // recalcul ramènerait la quantité à 0.
    const item = result.rows[0]
    await pool.query(
      `INSERT INTO transaction (item_id, sens, quantite, prix_unitaire) VALUES ($1, 'achat', $2, $3)`,
      [item.id, qty, prix_achat]
    )
    res.status(201).json(await recomputeItem(item.id))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible d\'enregistrer l\'achat.' })
  }
})

app.get('/api/extensions', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT e.*, b.ordre AS bloc_ordre FROM extension e
       LEFT JOIN bloc b ON b.id = e.bloc_id
       ORDER BY COALESCE(b.ordre, 99) ASC, e.ordre ASC`
    )
    res.json(result.rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de récupérer les extensions.' })
  }
})

app.get('/api/societes-gradation', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM societe_gradation ORDER BY nom ASC')
    res.json(result.rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de récupérer les sociétés de gradation.' })
  }
})

// Sets compagnons (Coffre Étincelant, Galerie de Dresseurs…) : voir sets-compagnons.js.

// Le code TCGdex d'un set compagnon ne correspond pas toujours au code
// pokemontcg.io (utilisé en repli quand TCGdex n'a pas d'image) : la simple
// suppression du point échoue pour swsh12.5gg → swsh12pt5gg.
const COMPANION_PTCGO_OVERRIDES = {
  'swsh12.5gg': 'swsh12pt5gg',
}

const PKX_SCANS = 'https://pokecardex-scans.b-cdn.net/sets'
const LIMITLESS_SCANS = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci'

// Collection Classique du 30e Anniversaire : numéro TCGdex → numéro Pokécardex
// (voir SET_OVERRIDES['30th-c']). Sert aux scans et à l'ordre d'affichage.
const PKX_30C = {
  '001': 160, '002': 166, '003': 169, '004': 178, '005': 161,
  '006': 167, '007': 163, '008': 183, '009': 180, '010': 171,
  '011': 172, '012': 185, '013': 182, '014': 159, '015': 162,
  '016': 177, '017': 181, '018': 173, '019': 174, '020': 175,
  '021': 176, '022': 170, '023': 179, '024': 164, '025': 168,
  '026': 186, '027': 187, '028': 184, '029': 165, '030': 188,
}

// Corrections par set, quand les données TCGdex sont absentes ou fausses.
const SET_OVERRIDES = {
  // Série des 25 ans. TCGdex n'a aucun scan pour la Collection Classique et
  // sert des scans anglais pour plusieurs cartes du set principal ; Pokécardex
  // a les 50 en français, numérotées d'une traite sous le code CEL :
  // 1-25 = set principal, 26-50 = Collection Classique (CC001 → 26).
  cel25: {
    scanFr: localId => `${PKX_SCANS}/CEL/FR/${Number(localId)}.jpg`,
  },
  // Promos Méga-Évolution (onglet Cartes promo) : aucune image chez TCGdex ni
  // pokemontcg.io ; Limitless a les scans français (107 sur 108, 14/11/2026).
  mep: { limitless: 'MEP' },
  // Promos Écarlate et Violet / Épée et Bouclier : images Limitless pour les
  // cartes récentes que TCGdex n'a pas encore (SVP 175-224, SWSH301…).
  // Absentes de TCGdex et de Limitless : scans français de Poképédia.
  svp: {
    limitlessSecours: 'SVP',
    images: {
      190: 'https://www.pokepedia.fr/images/4/4f/Carte_Promo_SV_190.png',
      191: 'https://www.pokepedia.fr/images/4/4d/Carte_Promo_SV_191.png',
      192: 'https://www.pokepedia.fr/images/9/92/Carte_Promo_SV_192.png',
      225: 'https://www.pokepedia.fr/images/e/ee/Carte_Promo_SV_225.png',
    },
  },
  swshp: {
    limitlessSecours: 'SP', numeroLimitless: (id) => id.replace(/^SWSH/, ''),
    images: {
      SWSH299: 'https://www.pokepedia.fr/images/a/aa/Carte_Promo_SWSH_SWSH299.png',
      SWSH300: 'https://www.pokepedia.fr/images/6/68/Carte_Promo_SWSH_SWSH300.png',
      // Seule image trouvée : l'anglaise (TCGdex annonce une française absente).
      SWSH301: `${LIMITLESS_SCANS}/SP/SP_301_R_EN_LG.png`,
    },
  },

  // Légendes Brillantes : TCGdex n'a aucune image pour ce set (78 cartes sur
  // 78), le code retombait donc sur pokemontcg.io, qui est anglophone.
  // Pokécardex a les 78 en français sous le code SLE.
  'sm3.5': {
    scanFr: localId => `${PKX_SCANS}/SLE/FR/${Number(localId)}.jpg`,
  },

  // Majesté des Dragons : même cas, 78 cartes sans image FR chez TCGdex.
  // Code Pokécardex : DRM. Attention, `MD` répond aussi mais couvre un set
  // bien plus large — c'est Mystérieux Trésors, pas celui-ci.
  'sm7.5': {
    scanFr: localId => `${PKX_SCANS}/DRM/FR/${Number(localId)}.jpg`,
  },
  cel25cc: {
    scanFr: localId => `${PKX_SCANS}/CEL/FR/${25 + Number(localId.replace(/^CC/, ''))}.jpg`,
    names: {
      CC005: 'Léviator Obscur',          // TCGdex FR renvoie « Pikachu Surfeur-V »
      CC011: 'Groudon de la Team Magma', // TCGdex FR renvoie « Pikachu Surfeur-VMAX »
    },
  },

  // Collection Classique du 30e Anniversaire : mêmes 30 réimpressions
  // historiques que TCGdex (mêmes noms), mais TCGdex n'a aucun scan pour ce
  // set compagnon (image absente). Pokécardex les a sous le code "30C",
  // à la suite du set principal (159-188) — mais dans un ORDRE DIFFÉRENT de
  // celui de TCGdex (ex. TCGdex #001 = Dracaufeu, mais c'est le n°160 chez
  // Pokécardex, pas 159) : pas de simple décalage numérique possible ici
  // (contrairement à cel25cc ci-dessus), table de correspondance vérifiée
  // carte par carte (30 scans téléchargés et identifiés visuellement un par
  // un, 19/09/2026).
  '30th-c': {
    scanFr: localId => `${PKX_SCANS}/30C/FR/${PKX_30C[localId]}.jpg`,
    // Affichée dans l'ordre de Pokécardex (159 → 188), pas celui de TCGdex.
    ordre: (localId) => PKX_30C[localId] ?? Infinity,
  },

  // 30e Anniversaire : les trois Mew « RGB » (n° R, G, B chez TCGdex) n'ont pas
  // d'image qui s'affiche. Pokécardex les a à la suite de la Collection
  // Classique, sous le même code 30C (fiches 26634 à 26636 relevées le
  // 09/11/2026) : R = 189, G = 190, B = 191. Ils ferment la page, après la
  // Collection Classique, dans l'ordre R, G, B.
  '30th': {
    scansFr: {
      R: `${PKX_SCANS}/30C/FR/189.jpg`,
      G: `${PKX_SCANS}/30C/FR/190.jpg`,
      B: `${PKX_SCANS}/30C/FR/191.jpg`,
    },
    aLaFin: ['R', 'G', 'B'],
  },
}

function mapSetCards(setCards, ptcgoCode, BASE_URL, override) {
  const proxy = url => `${BASE_URL}/api/img?url=${encodeURIComponent(url)}`
  return (setCards || []).map(c => {
    const base = { id: c.id, name: override?.names?.[c.localId] || c.name, number: c.localId }

    // Scan français explicite : prioritaire, y compris sur une image TCGdex
    // existante (celle-ci pouvant être en anglais). `scanFr` vaut pour tout le
    // set, `scansFr` pour quelques cartes seulement.
    if (override?.scanFr || override?.scansFr?.[c.localId]) {
      const url = override.scansFr?.[c.localId] || override.scanFr(c.localId)
      return { ...base, image: proxy(`${url}?class=md`), imageHigh: proxy(`${url}?class=hd`) }
    }
    // Scans Limitless : `limitless` pour tout le set (TCGdex n'y a aucune
    // image), `limitlessSecours` pour les seules cartes sans image TCGdex.
    // Français d'abord ; repli anglais (ou pokemontcg.io en secours).
    // Image imposée pour une carte précise (TCGdex en annonce une qui n'existe pas).
    const imposee = override?.images?.[c.localId]
    if (imposee) return { ...base, image: proxy(imposee.replace('_LG.', '_SM.')), imageHigh: proxy(imposee) }
    const codeLimitless = override?.limitless || (!c.image && override?.limitlessSecours)
    if (codeLimitless) {
      const n = String(override.numeroLimitless ? override.numeroLimitless(c.localId) : c.localId).padStart(3, '0')
      const url = (lang, taille) => `${LIMITLESS_SCANS}/${codeLimitless}/${codeLimitless}_${n}_R_${lang}_${taille}.png`
      const secours = !override.limitless
      return {
        ...base,
        image: proxy(url('FR', 'SM')),
        imageHigh: proxy(url('FR', 'LG')),
        imageFallback: proxy(secours ? `https://images.pokemontcg.io/${ptcgoCode}/${c.localId}.png` : url('EN', 'SM')),
        imageHighFallback: proxy(secours ? `https://images.pokemontcg.io/${ptcgoCode}/${c.localId}_hires.png` : url('EN', 'LG')),
      }
    }
    // Carte promo sans image TCGdex : scan français de Poképédia, l'anglais en repli.
    const promoFr = scanCorrige(c.id) || (!c.image && scanPromoFr(c.id))
    if (promoFr) {
      return {
        ...base,
        image: proxy(promoFr.low),
        imageHigh: proxy(promoFr.high),
        imageFallback: proxy(`https://images.pokemontcg.io/${ptcgoCode}/${c.localId}.png`),
        imageHighFallback: proxy(`https://images.pokemontcg.io/${ptcgoCode}/${c.localId}_hires.png`),
      }
    }
    if (c.image) {
      // Sur les sets récents, TCGdex annonce des URL françaises qui répondent
      // 404 tant que le scan FR n'est pas publié, alors que l'anglais existe
      // déjà (15 cartes concernées sur Nuit Noire). Le repli n'est pas testé
      // ici — une requête par carte serait coûteuse — mais fourni au client,
      // qui bascule dessus si l'image française échoue.
      const en = c.image.replace('/fr/', '/en/')
      const fallback = en !== c.image
      return {
        ...base,
        image: proxy(`${c.image}/low.png`),
        imageHigh: proxy(`${c.image}/high.png`),
        imageFallback: fallback ? proxy(`${en}/low.png`) : null,
        imageHighFallback: fallback ? proxy(`${en}/high.png`) : null,
      }
    }
    // Galeries (swsh11tg-TG06, swsh12.5gg-GG35) : TCGdex n'annonce pas d'image,
    // mais le scan français existe, rangé sous l'extension mère (swsh11/TG06).
    const fr = imageGalerieFr(c.id)
    if (fr) {
      return {
        ...base,
        image: proxy(`${fr}/low.png`),
        imageHigh: proxy(`${fr}/high.png`),
        imageFallback: proxy(`https://images.pokemontcg.io/${ptcgoCode}/${c.localId}.png`),
        imageHighFallback: proxy(`https://images.pokemontcg.io/${ptcgoCode}/${c.localId}_hires.png`),
      }
    }
    return {
      ...base,
      image: proxy(`https://images.pokemontcg.io/${ptcgoCode}/${c.localId}.png`),
      imageHigh: proxy(`https://images.pokemontcg.io/${ptcgoCode}/${c.localId}_hires.png`),
    }
  })
}

// Image française TCGdex d'une carte de galerie Épée et Bouclier, ou null :
// « swsh11tg-TG06 » → https://assets.tcgdex.net/fr/swsh/swsh11/TG06
function imageGalerieFr(carteId) {
  const m = /^(swsh[\d.]+)(?:tg|gg)-((?:TG|GG)\d+)$/i.exec(carteId || '')
  return m ? `https://assets.tcgdex.net/fr/swsh/${m[1]}/${m[2].toUpperCase()}` : null
}

// Rareté de chaque carte d'une extension, pour les boutons « Communes » /
// « Rares » de sa page. La liste des cartes d'un set ne donne pas la rareté :
// on demande à TCGdex les cartes du set pour chaque rareté (une requête par
// rareté, 8 à la fois). Une extension ne change pas : gardé 24 h en mémoire.
const raretesDesSets = new Map()
let listeRaretes = null
async function raretesDuSet(setId) {
  const deja = raretesDesSets.get(setId)
  if (deja && Date.now() - deja.at < 24 * 3600e3) return deja.raretes
  const lire = async (url) => {
    const r = await fetch(url, { headers: { 'User-Agent': 'PokeStars/1.0' }, signal: AbortSignal.timeout(20000) })
    if (!r.ok) throw new Error(`TCGdex ${r.status}`)
    return r.json()
  }
  listeRaretes ||= lire('https://api.tcgdex.net/v2/fr/rarities').catch((e) => { listeRaretes = null; throw e })
  const noms = await listeRaretes
  const raretes = {}
  let i = 0
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < noms.length) {
      const nom = noms[i++]
      const cartes = await lire(`https://api.tcgdex.net/v2/fr/cards?set.id=eq:${encodeURIComponent(setId)}&rarity=eq:${encodeURIComponent(nom)}`)
      for (const c of cartes) raretes[c.id] = nom
    }
  }))
  raretesDesSets.set(setId, { at: Date.now(), raretes })
  return raretes
}

// Toutes les extensions TCGdex par série, plus récentes d'abord (page /extensions).
app.get('/api/extensions-series', async (req, res) => {
  try { res.set('Cache-Control', 'public, max-age=3600').json(await extensions()) } catch (err) {
    console.warn('[extensions]', err.message)
    res.status(502).json({ error: 'Liste des extensions indisponible pour le moment.' })
  }
})

app.get('/api/sets/:setId/raretes', async (req, res) => {
  const { setId } = req.params
  if (!/^[a-z0-9-]+(\.[0-9]+)?[a-z]?$/i.test(setId)) return res.status(400).json({ error: 'setId invalide' })
  try {
    res.json(await raretesDuSet(setId))
  } catch (err) {
    console.warn('[raretes]', setId, err.message)
    res.status(502).json({ error: 'Raretés indisponibles pour le moment.' })
  }
})

app.get('/api/sets/:setId/cards', async (req, res) => {
  const { setId } = req.params
  if (!/^[a-z0-9]+(\.[0-9]+)?[a-z]?$/.test(setId)) return res.status(400).json({ error: 'setId invalide' })
  try {
    const BASE_URL = process.env.VITE_API_URL || 'http://localhost:3001'
    let r = await fetch(`https://api.tcgdex.net/v2/fr/sets/${setId}`)
    let set = r.ok ? await r.json() : null
    // Séries absentes de TCGdex en français (POP 5, 6 et 8, onglet Cartes
    // promo) : on prend la version anglaise.
    if (!set?.cards?.length) {
      const en = await fetch(`https://api.tcgdex.net/v2/en/sets/${setId}`)
      if (en.ok) { r = en; set = await en.json() }
    }
    if (!r.ok || !set) return res.status(r.ok ? 404 : r.status).json({ error: 'Set introuvable' })

    // Promos HeartGold SoulSilver : « hsp » chez pokemontcg.io (onglet Cartes promo).
    const ptcgoCode = { hgssp: 'hsp' }[setId] || setId.replace('.', '')
    let cards = mapSetCards(set.cards, ptcgoCode, BASE_URL, SET_OVERRIDES[setId])
    let totalExtra = 0

    // Fusionner le set compagnon (ex: Coffre Étincelant / Shiny Vault)
    const companionId = COMPANION_SETS[setId]
    if (companionId) {
      try {
        const rc = await fetch(`https://api.tcgdex.net/v2/fr/sets/${companionId}`)
        if (rc.ok) {
          const companion = await rc.json()
          const companionPtcgo = COMPANION_PTCGO_OVERRIDES[companionId] || companionId.replace('.', '')
          const companionCards = mapSetCards(companion.cards, companionPtcgo, BASE_URL, SET_OVERRIDES[companionId])
          // Ordre propre au set compagnon quand TCGdex ne suit pas celui de Pokécardex.
          const ordre = SET_OVERRIDES[companionId]?.ordre
          if (ordre) companionCards.sort((a, b) => ordre(a.number) - ordre(b.number))
          totalExtra = companion.cardCount?.total || companionCards.length
          cards = [...cards, ...companionCards]
        }
      } catch {}
    }

    // Cartes à placer tout à la fin de la page, après le set compagnon.
    const aLaFin = SET_OVERRIDES[setId]?.aLaFin
    if (aLaFin) {
      const fin = aLaFin.map((n) => cards.find((c) => c.id === `${set.id}-${n}`)).filter(Boolean)
      cards = [...cards.filter((c) => !fin.includes(c)), ...fin]
    }

    res.json({
      id: set.id,
      name: set.name.replace(/^POP Series /, 'POP Série '),
      logo: set.logo ? `${set.logo}.png` : null,
      releaseDate: set.releaseDate,
      serie: set.serie?.name || null,
      total: (set.cardCount?.total || cards.length - totalExtra) + totalExtra,
      cards,
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de récupérer les cartes du set.' })
  }
})

app.get('/api/catalogue', async (req, res) => {
  const { categorie } = req.query
  try {
    const cats = categorie ? [categorie] : ['ETB', 'Display']
    const result = await pool.query(
      `SELECT * FROM referentiel WHERE categorie = ANY($1) ORDER BY date_sortie DESC NULLS LAST, nom ASC`,
      [cats]
    )
    res.json(result.rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de récupérer le catalogue.' })
  }
})

app.post('/api/catalogue/find-images', authMiddleware, requireAdmin, async (req, res) => {
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'ANTHROPIC_API_KEY non configuré.' })
  const { categorie = 'ETB' } = req.body
  req.setTimeout(600000)
  try {
    const produits = await pool.query(
      `SELECT id, nom FROM referentiel WHERE categorie = $1 ORDER BY date_sortie DESC`,
      [categorie]
    )
    const liste = produits.rows.map(p => `- ${p.nom}`).join('\n')
    const query = `Trouve les images officielles des boîtes produit Pokemon TCG ${categorie} — validation obligatoire sur 3 sources (cardmarket.com/fr, pokemon.com/fr, bulbapedia.bulbagarden.net) avant d'inclure chaque produit.\n\nListe des produits à illustrer :\n${liste}`
    const result = await runReferentielSearch(query)

    let updated = 0
    for (const item of (result.added || [])) {
      if (!item.image_url || !item.nom) continue
      const match = produits.rows.find(p => p.nom.toLowerCase().includes(item.nom.toLowerCase().replace(/etb — |display — /i, '')))
      if (match) {
        await pool.query(`UPDATE referentiel SET image_url = $1 WHERE id = $2`, [item.image_url, match.id])
        updated++
      }
    }
    res.json({ updated, raw: result })
  } catch (err) {
    console.error('[find-images]', err)
    res.status(500).json({ error: err.message })
  }
})

app.post('/api/catalogue/enrich', authMiddleware, requireAdmin, async (req, res) => {
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'ANTHROPIC_API_KEY non configuré.' })
  const { era = 'toutes les ères depuis 1999' } = req.body
  req.setTimeout(600000)
  const query = `ETB Elite Trainer Box et Display booster box Pokémon TCG ${era} France`
  try {
    const result = await runReferentielSearch(query)
    res.json(result)
  } catch (err) {
    console.error('[Catalogue enrich]', err)
    res.status(500).json({ error: err.message })
  }
})

app.get('/api/referentiel', authMiddleware, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM referentiel ORDER BY categorie, nom')
    res.json(result.rows)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

app.post('/api/referentiel/enrich', authMiddleware, requireAdmin, async (req, res) => {
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY non configuré dans .env' })
  }
  const { query = 'produits Pokemon TCG disponibles en France 2024 2025 coffrets boosters ETB display tin' } = req.body
  req.setTimeout(600000)
  try {
    const result = await runReferentielSearch(query)
    res.json(result)
  } catch (err) {
    console.error('[Hermes] Erreur:', err)
    res.status(500).json({ error: err.message })
  }
})

// ─── AUTH ────────────────────────────────────────────────────────────────────

const limiteConnexion = limite({ max: 10, minutes: 15, message: 'Trop de tentatives de connexion. Réessaie dans 15 minutes.' })

app.post('/api/auth/register', limiteConnexion, async (req, res) => {
  const { email, password, pseudo, cgu } = req.body
  if (!email || !password) return res.status(400).json({ error: 'Email et mot de passe obligatoires.' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) return res.status(400).json({ error: 'Adresse e-mail invalide.' })
  if (password.length < 8) return res.status(400).json({ error: 'Mot de passe trop court (8 caractères min).' })
  if (cgu !== true) return res.status(400).json({ error: 'Accepte les conditions générales et la politique de confidentialité pour créer ton compte.' })
  try {
    const hash = await hashPassword(password)
    const result = await pool.query(
      'INSERT INTO user_account (email, password_hash, pseudo, cgu_acceptees_at) VALUES ($1, $2, $3, now()) RETURNING id, email, pseudo',
      [email.toLowerCase().trim(), hash, String(pseudo || '').trim().slice(0, 50) || null]
    )
    const user = result.rows[0]
    const token = signToken({ id: user.id, email: user.email })
    res.cookie('token', token, { httpOnly: true, sameSite: 'lax', maxAge: 30 * 24 * 60 * 60 * 1000 })
    res.status(201).json({ user, token })
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Cet email est déjà utilisé.' })
    console.error(err)
    res.status(500).json({ error: 'Erreur lors de l\'inscription.' })
  }
})

app.post('/api/auth/google', limiteConnexion, async (req, res) => {
  const { credential } = req.body
  if (!credential) return res.status(400).json({ error: 'Token Google manquant.' })
  if (!process.env.GOOGLE_CLIENT_ID) return res.status(500).json({ error: 'GOOGLE_CLIENT_ID non configuré.' })
  // Jeton refusé par Google (401) et échec côté base (500) ont chacun leur
  // message : sinon une erreur SQL se présentait comme un « token invalide ».
  let payload
  try {
    const ticket = await googleOAuthClient.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID })
    payload = ticket.getPayload()
  } catch (err) {
    console.error('[Google Auth] jeton refusé :', err.message)
    return res.status(401).json({ error: 'Token Google invalide.' })
  }
  try {
    const email = payload.email.toLowerCase()
    // pseudo est en varchar(50).
    const name = (payload.name || payload.given_name || email.split('@')[0]).slice(0, 50)

    let result = await pool.query('SELECT id, email, pseudo FROM user_account WHERE email = $1', [email])
    let user = result.rows[0]
    if (!user) {
      result = await pool.query(
        // Le bouton Google rappelle que continuer vaut acceptation des CGU.
        'INSERT INTO user_account (email, pseudo, cgu_acceptees_at) VALUES ($1, $2, now()) RETURNING id, email, pseudo',
        [email, name]
      )
      user = result.rows[0]
    }

    const token = signToken({ id: user.id, email: user.email })
    res.cookie('token', token, { httpOnly: true, sameSite: 'lax', maxAge: 30 * 24 * 60 * 60 * 1000 })
    res.json({ user, token })
  } catch (err) {
    console.error('[Google Auth]', err.message)
    res.status(500).json({ error: 'La connexion Google a échoué côté serveur. Réessaie dans un instant.' })
  }
})

app.post('/api/auth/login', limiteConnexion, async (req, res) => {
  const { email, password } = req.body
  if (!email || !password) return res.status(400).json({ error: 'Email et mot de passe obligatoires.' })
  try {
    const result = await pool.query('SELECT * FROM user_account WHERE email = $1', [email.toLowerCase().trim()])
    const user = result.rows[0]
    if (!user) return res.status(401).json({ error: 'Email ou mot de passe incorrect.' })
    if (!user.password_hash) return res.status(400).json({ error: 'Ce compte utilise la connexion Google.' })
    if (!(await checkPassword(password, user.password_hash))) {
      return res.status(401).json({ error: 'Email ou mot de passe incorrect.' })
    }
    const token = signToken({ id: user.id, email: user.email })
    res.cookie('token', token, { httpOnly: true, sameSite: 'lax', maxAge: 30 * 24 * 60 * 60 * 1000 })
    res.json({ user: { id: user.id, email: user.email, pseudo: user.pseudo }, token })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Erreur lors de la connexion.' })
  }
})

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('token')
  res.json({ ok: true })
})

app.get('/api/auth/me', authMiddleware, async (req, res) => {
  const result = await pool.query('SELECT id, email, pseudo, created_at, is_vendeur FROM user_account WHERE id = $1', [req.user.id])
  if (!result.rows[0]) return res.status(404).json({ error: 'Utilisateur introuvable.' })
  res.json(result.rows[0])
})

// Annule le dernier ajout fait depuis le catalogue ou un set (second clic sur
// « Dans ta collection ») : retire l'achat le plus récent de cet article, soit
// un exemplaire. Sans plus aucune opération, l'article quitte la collection.
// Même reconnaissance de l'article que /api/items/from-catalogue (identifiant
// TCGdex pour une carte, sinon nom + extension + numéro).
app.post('/api/items/retirer-du-catalogue', authMiddleware, async (req, res) => {
  const { nom, type, set_extension, numero_carte, carte_id } = req.body || {}
  if (!nom) return res.status(400).json({ error: 'Le nom est obligatoire.' })
  const t = type === 'carte' ? 'carte' : 'scelle'
  // Retrait d'une carte gradée : l'exemplaire de cette note ; sinon un exemplaire brut.
  const gradation = gradationDeEtat(req.body?.etat)
  try {
    const { rows: [item] } = t === 'carte' && carte_id
      ? await pool.query(
          `SELECT id FROM item WHERE user_id = $1 AND type = 'carte' AND carte_id = $2
             AND ${gradation ? 'etat = $3' : "COALESCE(etat, '') NOT LIKE 'Gradée%'"} ORDER BY id DESC LIMIT 1`,
          gradation ? [req.user.id, String(carte_id), `Gradée — ${gradation}`] : [req.user.id, String(carte_id)])
      : await pool.query(
          `SELECT id FROM item WHERE user_id = $1 AND nom = $2 AND type = $3
             AND set_extension IS NOT DISTINCT FROM $4 AND numero_carte IS NOT DISTINCT FROM $5
           ORDER BY id DESC LIMIT 1`,
          [req.user.id, nom, t, set_extension || null, numero_carte || null])
    if (!item) return res.json({ quantite: 0 })

    const { rows: [achat] } = await pool.query(
      `SELECT id FROM transaction WHERE item_id = $1 AND sens = 'achat' ORDER BY created_at DESC, id DESC LIMIT 1`, [item.id])
    if (achat) await withRecompute(item.id, (db) => db.query('DELETE FROM transaction WHERE id = $1', [achat.id]))

    const { rows: [reste] } = await pool.query(
      `SELECT i.quantite, (SELECT count(*)::int FROM transaction WHERE item_id = i.id) AS operations FROM item i WHERE i.id = $1`, [item.id])
    if (!reste || reste.operations === 0) {
      await pool.query('DELETE FROM item WHERE id = $1 AND user_id = $2', [item.id, req.user.id])
      return res.json({ quantite: 0 })
    }
    res.json({ quantite: Number(reste.quantite) })
  } catch (err) {
    if (err instanceof StockInsuffisant) {
      return res.status(409).json({ error: 'Cet exemplaire a déjà été vendu : retire-le depuis ta collection.' })
    }
    console.error('[retirer-du-catalogue]', err)
    res.status(500).json({ error: 'Impossible de retirer cet article.' })
  }
})

app.delete('/api/items/:id', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      'DELETE FROM item WHERE id = $1 AND user_id = $2 RETURNING id',
      [req.params.id, req.user.id]
    )
    if (!result.rows[0]) return res.status(404).json({ error: 'Item introuvable.' })
    res.json({ ok: true })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Impossible de supprimer l\'item.' })
  }
})

// En ligne : l'API sert aussi le site construit (npm run build → dist/).
// Chaque page reçoit son titre et sa description pour Google (server/seo.js) ;
// toute autre adresse hors /api et /uploads renvoie index.html.
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
if (process.env.SERVIR_SITE === '1' && fs.existsSync(path.join(DIST, 'index.html'))) {
  app.use(seoRouter(DIST))
  app.use(express.static(DIST, { index: false, maxAge: '1h' }))
  app.get(/^\/(?!api\/|uploads\/).*/, (req, res) => res.sendFile(path.join(DIST, 'index.html')))
}

const port = process.env.PORT || 3001
app.listen(port, process.env.HOST || undefined, () => {
  console.log(`API démarrée sur http://${process.env.HOST || 'localhost'}:${port}${PUBLIC_URL ? ` (site public : ${PUBLIC_URL})` : ''}`)
  console.log(whatsappActif()
    ? '[WhatsApp] Alertes de rachat actives.'
    : '[WhatsApp] Alertes de rachat désactivées : renseigne WHATSAPP_TELEPHONE et WHATSAPP_CLE dans .env (voir server/whatsapp.js).')
})
