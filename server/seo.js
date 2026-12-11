// Référencement (Google) : chaque adresse du site reçoit son propre titre, sa
// description, son adresse canonique et un court contenu lisible sans
// JavaScript. Sert aussi robots.txt et le plan du site (sitemap.xml), et
// redirige www.pokestars.fr vers pokestars.fr.
import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import { pool } from './db.js'

const NOM = 'PokeStars'
const DESCRIPTION = 'Suis ta collection Pokémon et sa valeur, achète et vends cartes et produits scellés entre collectionneurs, avec vérification de chaque article par PokeStars.'

// Pages publiques : titre, description et texte affiché aux moteurs de recherche.
const PAGES = {
  '': { titre: 'PokeStars : collection, marketplace et bourse Pokémon', description: DESCRIPTION, h1: 'PokeStars, le site des collectionneurs Pokémon', priorite: '1.0' },
  marketplace: { titre: 'Marketplace Pokémon : cartes et produits scellés entre collectionneurs', description: 'Achète et vends des cartes Pokémon, displays, ETB et coffrets entre particuliers. Chaque article est vérifié par PokeStars avant de t\'être envoyé.', h1: 'Marketplace Pokémon', priorite: '0.9', frequence: 'hourly' },
  bourse: { titre: 'Bourse Pokémon : cours et PokéIndex', description: 'Le cours des cartes et produits scellés Pokémon, fixé par les ventes conclues entre membres, et le PokéIndex qui suit tout le marché.', h1: 'Bourse Pokémon et PokéIndex', priorite: '0.8', frequence: 'daily' },
  catalogue: { titre: 'Catalogue et cote des produits scellés Pokémon', description: 'Displays, ETB, coffrets, tripacks et blisters Pokémon : la cote de chaque produit scellé, mise à jour avec Cardmarket et les ventes entre membres.', h1: 'Catalogue des produits scellés Pokémon', priorite: '0.8', frequence: 'daily' },
  rachat: { titre: 'Rachat de collection Pokémon', description: 'Vends ta collection Pokémon en une fois : envoie quelques photos, PokeStars te fait une offre.', h1: 'Rachat de collection Pokémon', priorite: '0.7', frequence: 'weekly' },
  securite: { titre: 'Règles de sécurité : acheter et vendre sans risque', description: 'Comment PokeStars protège acheteurs et vendeurs : paiement bloqué, vérification de chaque article, vidéos des colis et remboursement en cas de problème.', h1: 'Règles de sécurité', priorite: '0.5', frequence: 'monthly' },
  pokedex: { canonique: '' },
}
const LEGAL = {
  cgu: { titre: 'Conditions générales d\'utilisation et de vente', description: 'Les conditions d\'utilisation de PokeStars et les règles de vente sur la marketplace.' },
  confidentialite: { titre: 'Politique de confidentialité', description: 'Les données personnelles traitées par PokeStars, pourquoi, combien de temps, et tes droits.' },
  mentions: { titre: 'Mentions légales', description: 'Éditeur, hébergeur et propriété intellectuelle du site PokeStars.' },
}
// Pages réservées aux membres : pas d'intérêt pour les moteurs de recherche.
const PRIVEES = new Set(['auth', 'vendeur', 'publier', 'releve-ebay', 'messages', 'likes', 'portefeuille', 'compte', 'reinitialiser', 'items', 'plus-value', 'add', 'verifications'])

const echapper = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const euro = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`
const couper = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

export function baseUrl(req) {
  const publique = (process.env.PUBLIC_URL || '').replace(/\/$/, '')
  return publique || `${req.protocol}://${req.get('host')}`
}

// www.pokestars.fr → pokestars.fr, en redirection permanente (une seule adresse pour Google).
export function sansWww(req, res, next) {
  const hote = req.hostname || ''
  if (!hote.startsWith('www.')) return next()
  const publique = (process.env.PUBLIC_URL || '').replace(/\/$/, '')
  res.redirect(301, `${publique || `${req.protocol}://${hote.slice(4)}`}${req.originalUrl}`)
}

async function annoncePourSeo(id) {
  const { rows: [a] } = await pool.query(
    `SELECT a.id, a.nom, a.categorie, a.etat, a.langue, a.set_extension, a.numero_carte, a.prix, a.description,
            a.photos, a.image_url, a.statut, a.updated_at, u.pseudo, u.vendeur_ville
     FROM annonce a JOIN user_account u ON u.id = a.user_id WHERE a.id = $1`, [id])
  return a
}

function urlImage(base, a) {
  const p = (Array.isArray(a.photos) && a.photos[0]) || a.image_url
  if (!p) return null
  return /^https?:\/\//.test(p) ? p : `${base}${p.startsWith('/') ? '' : '/'}${p}`
}

// Déclaration de la marque pour Google (page d'accueil) : le nom du site, ses
// autres graphies et son logo, pour qu'il ne prenne pas « pokestars » pour une
// faute de frappe d'une autre marque.
const AUTRES_NOMS = ['PokéStars', 'Poke Stars', 'pokestars.fr']
function marque(base) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${base}/#site`, name: NOM, alternateName: AUTRES_NOMS, url: `${base}/`, inLanguage: 'fr-FR', description: DESCRIPTION, publisher: { '@id': `${base}/#organisation` } },
      { '@type': 'Organization', '@id': `${base}/#organisation`, name: NOM, alternateName: AUTRES_NOMS, url: `${base}/`, logo: `${base}/logo-pokestars.png`, description: DESCRIPTION },
    ],
  }
}

// Ce que Google doit savoir de l'adresse demandée.
async function infosPage(req, base) {
  const [premier = '', second] = req.path.replace(/^\/+|\/+$/g, '').split('/').map(decodeURIComponent)

  if (premier === 'annonce' && /^\d+$/.test(second || '')) {
    const a = await annoncePourSeo(second)
    if (!a || a.statut === 'supprimee') return { statut: 404, titre: 'Annonce introuvable', description: 'Cette annonce n\'existe plus.', robots: 'noindex' }
    const extension = a.set_extension && !a.nom.toLowerCase().includes(a.set_extension.toLowerCase()) ? a.set_extension : null
    const detail = [extension, a.numero_carte && `n° ${a.numero_carte}`].filter(Boolean).join(', ')
    const titre = `${a.nom}${detail ? ` (${detail})` : ''} : ${euro(a.prix)}`
    const etat = [a.etat, a.langue].filter(Boolean).join(', ')
    const description = couper(`${a.nom}${detail ? `, ${detail}` : ''}${etat ? `, ${etat}` : ''}. ${euro(a.prix)} sur la marketplace PokeStars, article vérifié avant envoi. ${a.description || ''}`.trim(), 160)
    const image = urlImage(base, a)
    const disponible = a.statut === 'active'
    const jsonld = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: a.nom,
      ...(a.description ? { description: a.description } : {}),
      ...(image ? { image } : {}),
      ...(a.categorie ? { category: a.categorie } : {}),
      offers: {
        '@type': 'Offer',
        url: `${base}/annonce/${a.id}`,
        price: Number(a.prix).toFixed(2),
        priceCurrency: 'EUR',
        availability: disponible ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
        itemCondition: /scell|neuf/i.test(a.etat || '') ? 'https://schema.org/NewCondition' : 'https://schema.org/UsedCondition',
        seller: { '@type': 'Person', name: a.pseudo || 'Membre PokeStars' },
      },
    }
    return {
      titre, description, image, type: 'product', jsonld, chemin: `/annonce/${a.id}`,
      ...(disponible ? {} : { robots: 'noindex' }),
      contenu: `<h1>${echapper(a.nom)}</h1><p>${echapper([detail, etat].filter(Boolean).join(' · '))}</p><p>Prix : ${echapper(euro(a.prix))}${a.pseudo ? `, vendu par ${echapper(a.pseudo)}${a.vendeur_ville ? ` (${echapper(a.vendeur_ville)})` : ''}` : ''}</p>${a.description ? `<p>${echapper(a.description)}</p>` : ''}`,
    }
  }

  if (premier === 'legal') {
    const d = LEGAL[second]
    if (!d) return { statut: 404, titre: 'Page introuvable', description: DESCRIPTION, robots: 'noindex' }
    return { ...d, chemin: `/legal/${second}`, contenu: `<h1>${echapper(d.titre)}</h1><p>${echapper(d.description)}</p>` }
  }

  if (PRIVEES.has(premier)) return { titre: NOM, description: DESCRIPTION, robots: 'noindex', chemin: `/${premier}` }

  const p = PAGES[premier]
  if (!p) return { statut: 404, titre: 'Page introuvable', description: DESCRIPTION, robots: 'noindex' }
  if (premier === '') return { ...p, chemin: '/', jsonld: marque(base), contenu: `<h1>${echapper(p.h1)}</h1><p>${echapper(p.description)}</p>` }
  if (p.canonique !== undefined) return { ...PAGES[p.canonique], chemin: `/${p.canonique}` }
  if (second) return { statut: 404, titre: 'Page introuvable', description: DESCRIPTION, robots: 'noindex' }
  return { ...p, chemin: premier ? `/${premier}` : '/', contenu: `<h1>${echapper(p.h1)}</h1><p>${echapper(p.description)}</p>` }
}

const LIENS = `<nav><a href="/">Accueil</a> · <a href="/marketplace">Marketplace</a> · <a href="/bourse">Bourse</a> · <a href="/catalogue">Catalogue</a> · <a href="/rachat">Rachat de collection</a> · <a href="/securite">Règles de sécurité</a></nav>`

function rendre(gabarit, base, i) {
  const titre = i.titre === PAGES[''].titre ? i.titre : `${i.titre} | ${NOM}`
  const url = `${base}${i.chemin || '/'}`
  const image = i.image || `${base}/partage.png`
  const tete = [
    `<title>${echapper(titre)}</title>`,
    `<meta name="description" content="${echapper(i.description)}" />`,
    i.robots ? `<meta name="robots" content="${i.robots}" />` : '',
    i.chemin && !i.robots ? `<link rel="canonical" href="${echapper(url)}" />` : '',
    `<meta property="og:site_name" content="${NOM}" />`,
    `<meta property="og:locale" content="fr_FR" />`,
    `<meta property="og:type" content="${i.type || 'website'}" />`,
    `<meta property="og:title" content="${echapper(titre)}" />`,
    `<meta property="og:description" content="${echapper(i.description)}" />`,
    `<meta property="og:url" content="${echapper(url)}" />`,
    `<meta property="og:image" content="${echapper(image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    i.jsonld ? `<script type="application/ld+json">${JSON.stringify(i.jsonld).replace(/</g, '\\u003c')}</script>` : '',
  ].filter(Boolean).join('\n    ')
  return gabarit
    .replace(/<!--seo-->[\s\S]*?<!--\/seo-->/, tete)
    .replace('<div id="root"></div>', `<div id="root">${i.contenu ? `<main style="max-width:720px;margin:40px auto;padding:0 16px;font-family:sans-serif">${i.contenu}${LIENS}</main>` : ''}</div>`)
}

async function sitemap(base) {
  const { rows } = await pool.query(`SELECT id, updated_at, created_at FROM annonce WHERE statut = 'active' ORDER BY created_at DESC LIMIT 45000`)
  const jour = (d) => new Date(d).toISOString().slice(0, 10)
  const url = (loc, { lastmod, frequence, priorite } = {}) =>
    `  <url><loc>${echapper(base + loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}${frequence ? `<changefreq>${frequence}</changefreq>` : ''}${priorite ? `<priority>${priorite}</priority>` : ''}</url>`
  const lignes = [
    ...Object.entries(PAGES).filter(([, p]) => p.titre).map(([k, p]) => url(k ? `/${k}` : '/', { frequence: p.frequence || 'daily', priorite: p.priorite })),
    ...Object.keys(LEGAL).map((k) => url(`/legal/${k}`, { frequence: 'yearly', priorite: '0.2' })),
    ...rows.map((a) => url(`/annonce/${a.id}`, { lastmod: jour(a.updated_at || a.created_at), frequence: 'daily', priorite: '0.7' })),
  ]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lignes.join('\n')}\n</urlset>\n`
}

// Routes à monter avant les fichiers statiques du site construit.
export function seoRouter(dist) {
  const router = express.Router()
  // index.html relu à chaque nouvelle compilation (npm run build), sans redémarrer.
  const fichier = path.join(dist, 'index.html')
  let gabarit = null
  let version = 0
  const lireGabarit = () => {
    const m = fs.statSync(fichier).mtimeMs
    if (!gabarit || m !== version) { gabarit = fs.readFileSync(fichier, 'utf8'); version = m }
    return gabarit
  }

  router.get('/robots.txt', (req, res) => {
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\n${[...PRIVEES].map((p) => `Disallow: /${p}`).join('\n')}\n\nSitemap: ${baseUrl(req)}/sitemap.xml\n`)
  })

  router.get('/sitemap.xml', async (req, res) => {
    try { res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(await sitemap(baseUrl(req))) }
    catch (err) { console.error('[seo] sitemap', err.message); res.status(500).type('text/plain').send('Plan du site indisponible.') }
  })

  // Pages du site : index.html complété pour l'adresse demandée.
  router.get(/^\/(?!api\/|uploads\/|assets\/)[^.]*$/, async (req, res) => {
    const base = baseUrl(req)
    let infos
    try { infos = await infosPage(req, base) } catch (err) {
      console.error('[seo]', err.message)
      infos = { titre: PAGES[''].titre, description: DESCRIPTION }
    }
    res.status(infos.statut || 200).set('Cache-Control', 'no-cache').type('html').send(rendre(lireGabarit(), base, infos))
  })
  return router
}
