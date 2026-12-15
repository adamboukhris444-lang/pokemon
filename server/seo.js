// Référencement (Google) : chaque adresse du site reçoit son propre titre, sa
// description, son adresse canonique et un court contenu lisible sans
// JavaScript. Sert aussi robots.txt et le plan du site (sitemap.xml), et
// redirige www.pokestars.fr vers pokestars.fr.
import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import { pool } from './db.js'
import { prixCartes, ficheCarte } from './cartes.js'
import { COMPANION_SETS, setPrincipal, setDeCarte } from './sets-compagnons.js'
import { numeroImprime } from './reimpressions.js'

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

// ── Extensions et cartes (TCGdex) ────────────────────────────────────────────
// Chaque extension (/extension/sv03.5) et chaque carte (/carte/sv03.5-199) a sa
// page, lue par Google sans JavaScript : c'est là que se trouvent les recherches
// des collectionneurs (« Lugia 149/147 prix »).
const TCGDEX = 'https://api.tcgdex.net/v2/fr'
const JOUR = 24 * 60 * 60 * 1000
const memo = new Map()
function retenir(cle, duree, charger) {
  const m = memo.get(cle)
  if (m && Date.now() - m.at < duree) return m.promesse
  const promesse = charger().catch((err) => { memo.delete(cle); throw err })
  memo.set(cle, { at: Date.now(), promesse })
  return promesse
}
async function lireJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) })
  if (!r.ok) { const err = new Error(`TCGdex ${r.status} sur ${url}`); err.statut = r.status; throw err }
  return r.json()
}

// Séries et leurs extensions, plus récentes d'abord, sans Pokémon TCG Pocket
// ni les sous-sets (affichés avec leur set principal).
export function extensions() {
  return retenir('extensions', JOUR, async () => {
    const series = await lireJson(`${TCGDEX}/series`)
    const sousSets = new Set(Object.values(COMPANION_SETS))
    const details = await Promise.all(series.filter((x) => x.id !== 'tcgp')
      .map((x) => lireJson(`${TCGDEX}/series/${encodeURIComponent(x.id)}`).catch(() => null)))
    return details.filter(Boolean).map((x) => ({
      id: x.id, nom: x.name, sortie: x.releaseDate || null,
      sets: (x.sets || []).filter((e) => !sousSets.has(e.id) && (e.cardCount?.total || 0) > 0)
        .map((e) => ({ id: e.id, nom: e.name, logo: e.logo ? `${e.logo}.png` : null, cartes: e.cardCount.total })).reverse(),
    })).filter((x) => x.sets.length).sort((a, b) => String(b.sortie || '').localeCompare(String(a.sortie || '')))
  })
}

// Numéro tel qu'il est imprimé : « 136/103 », ou celui de la carte d'origine
// pour une réimpression (Lugia de la Collection Classique : « 149/147 »).
const numeroAffiche = (id, localId, officiel) =>
  numeroImprime(id) || (/^\d+$/.test(localId) && officiel ? `${localId}/${officiel}` : localId)

// Une extension et ses cartes (avec celles de son sous-set), ou null.
function extensionAvecCartes(setId) {
  return retenir(`set:${setId}`, JOUR / 4, async () => {
    const set = await lireJson(`${TCGDEX}/sets/${encodeURIComponent(setId)}`).catch((err) => { if (err.statut === 404) return null; throw err })
    if (!set?.cards?.length) return null
    const sousId = COMPANION_SETS[setId]
    const sous = sousId ? await lireJson(`${TCGDEX}/sets/${encodeURIComponent(sousId)}`).catch(() => null) : null
    const cartes = (e) => (e?.cards || []).map((c) => ({
      id: c.id, nom: c.name, numero: numeroAffiche(c.id, c.localId, e.cardCount?.official),
      image: c.image ? `${c.image}/high.webp` : null,
    }))
    return {
      id: set.id, nom: set.name, serie: set.serie?.name || null, sortie: set.releaseDate || null,
      logo: set.logo ? `${set.logo}.png` : null, sousNom: sous?.name || null,
      cartes: [...cartes(set), ...cartes(sous)],
    }
  })
}

const dateFr = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
const SOURCES_PRIX = {
  ebay: 'médiane des 3 dernières ventes eBay de cartes françaises non gradées',
  cardmarket_fr: 'offre Cardmarket en français la moins chère (Near Mint)',
  cardmarket_fr_etat: 'offre Cardmarket en français la moins chère (Near Mint)',
  cardmarket: 'cote Cardmarket, moyenne sur 30 jours',
}
const fil = (base, etapes) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: etapes.map(([nom, chemin], i) => ({ '@type': 'ListItem', position: i + 1, name: nom, item: `${base}${chemin}` })),
})

async function pageExtensions() {
  const series = await extensions()
  const nb = series.reduce((n, x) => n + x.sets.length, 0)
  return {
    titre: 'Extensions Pokémon : liste des cartes et prix',
    description: `Les ${nb} extensions du JCC Pokémon en français, de ${series.at(-1).nom} à ${series[0].nom} : la liste des cartes de chaque extension et leur prix.`,
    chemin: '/extensions',
    contenu: `<h1>Extensions Pokémon</h1><p>Les ${nb} extensions du jeu de cartes Pokémon en français, avec la liste de leurs cartes et le prix de chacune.</p>`
      + series.map((x) => `<h2>${echapper(x.nom)}</h2><ul>${x.sets.map((e) => `<li><a href="/extension/${encodeURIComponent(e.id)}">${echapper(e.nom)}</a> (${e.cartes} cartes)</li>`).join('')}</ul>`).join(''),
  }
}

async function pageExtension(base, demande) {
  const id = setPrincipal(demande)
  if (id !== demande) return { redirection: `/extension/${encodeURIComponent(id)}` }
  const set = await extensionAvecCartes(id)
  if (!set) return { statut: 404, titre: 'Extension introuvable', description: DESCRIPTION, robots: 'noindex' }
  const prix = await prixCartes(set.cartes.map((c) => c.id), { completer: false }).catch(() => ({}))
  const prixDe = (c) => Number(prix[c.id]?.prix) || null
  const cheres = set.cartes.filter(prixDe).sort((a, b) => prixDe(b) - prixDe(a)).slice(0, 10)
  const ligne = (c) => `<li><a href="/carte/${encodeURIComponent(c.id)}">${echapper(c.nom)} ${echapper(c.numero)}</a>${prixDe(c) ? ` : ${euro(prixDe(c))}` : ''}</li>`
  const infos = [set.serie && `série ${set.serie}`, set.sortie && `sortie le ${dateFr(set.sortie)}`, `${set.cartes.length} cartes`].filter(Boolean).join(', ')
  return {
    titre: `${set.nom} : liste des cartes et prix`,
    description: couper(`Les ${set.cartes.length} cartes de l'extension Pokémon ${set.nom}${set.sousNom ? ` et ${set.sousNom}` : ''} et leur prix${cheres.length ? ` : ${cheres.slice(0, 3).map((c) => `${c.nom} ${euro(prixDe(c))}`).join(', ')}` : ''}.`, 160),
    chemin: `/extension/${encodeURIComponent(set.id)}`,
    image: set.logo || undefined,
    jsonld: fil(base, [['Accueil', '/'], ['Extensions', '/extensions'], [set.nom, `/extension/${encodeURIComponent(set.id)}`]]),
    contenu: `<h1>${echapper(set.nom)} : liste des cartes et prix</h1><p>Extension Pokémon en français, ${echapper(infos)}${set.sousNom ? `, avec ${echapper(set.sousNom)}` : ''}.</p>`
      + (cheres.length ? `<h2>Les cartes les plus chères</h2><ol>${cheres.map(ligne).join('')}</ol>` : '')
      + `<h2>Toutes les cartes</h2><ul>${set.cartes.map(ligne).join('')}</ul><p><a href="/extensions">Toutes les extensions Pokémon</a></p>`,
  }
}

async function pageCarte(base, id) {
  const f = await ficheCarte(id).catch(() => null)
  if (!f) return { statut: 404, titre: 'Carte introuvable', description: DESCRIPTION, robots: 'noindex' }
  const set = await extensionAvecCartes(setPrincipal(setDeCarte(f.id))).catch(() => null)
  const i = set ? set.cartes.findIndex((c) => c.id === f.id) : -1
  const carte = i >= 0 ? set.cartes[i] : null
  const numero = carte?.numero || numeroImprime(f.id) || f.numero
  const nom = `${f.nom} ${numero}`
  const p = Number(f.prix?.prix) || null
  const source = SOURCES_PRIX[f.prix?.source]
  const lienSet = set ? `/extension/${encodeURIComponent(set.id)}` : null
  const voisins = [set?.cartes[i - 1] && ['Carte précédente', set.cartes[i - 1]], set?.cartes[i + 1] && ['Carte suivante', set.cartes[i + 1]]].filter(Boolean)
  const details = [f.rarete && f.rarete !== 'Sans Rareté' && `Rareté : ${f.rarete}`, f.illustrateur && `Illustration : ${f.illustrateur}`].filter(Boolean)
  return {
    titre: `${nom} ${f.extension || ''} : prix`.replace(/\s+/g, ' '),
    description: couper(`${nom}, carte Pokémon de l'extension ${f.extension}${f.rarete && f.rarete !== 'Sans Rareté' ? ` (${f.rarete})` : ''}.${p ? ` Prix : ${euro(p)}${source ? `, ${source}` : ''}.` : ''} Dernières ventes et cote sur PokeStars.`, 160),
    chemin: `/carte/${encodeURIComponent(f.id)}`,
    image: carte?.image || undefined,
    jsonld: fil(base, [['Accueil', '/'], ['Extensions', '/extensions'], ...(set ? [[set.nom, lienSet]] : []), [nom, `/carte/${encodeURIComponent(f.id)}`]]),
    contenu: `<h1>${echapper(nom)}, ${echapper(f.extension || '')}</h1>`
      + (p ? `<p>Prix : <strong>${euro(p)}</strong>${source ? ` (${echapper(source)})` : ''}.</p>` : '<p>Pas encore de prix pour cette carte.</p>')
      + (f.ventes?.length ? `<h2>Dernières ventes</h2><ul>${f.ventes.map((v) => `<li>${dateFr(v.date)} : ${euro(v.prix)}</li>`).join('')}</ul>` : '')
      + (details.length ? `<p>${details.map(echapper).join(' · ')}</p>` : '')
      + (lienSet ? `<p>Extension : <a href="${lienSet}">${echapper(set.nom)}</a></p>` : '')
      + (voisins.length ? `<p>${voisins.map(([t, c]) => `${t} : <a href="/carte/${encodeURIComponent(c.id)}">${echapper(c.nom)} ${echapper(c.numero)}</a>`).join(' · ')}</p>` : ''),
  }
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

  if (premier === 'extensions' && !second) return pageExtensions()
  if (premier === 'extension' && second) return pageExtension(base, second)
  if (premier === 'carte' && second) return pageCarte(base, second)

  if (PRIVEES.has(premier)) return { titre: NOM, description: DESCRIPTION, robots: 'noindex', chemin: `/${premier}` }

  const p = PAGES[premier]
  if (!p) return { statut: 404, titre: 'Page introuvable', description: DESCRIPTION, robots: 'noindex' }
  if (premier === '') return { ...p, chemin: '/', jsonld: marque(base), contenu: `<h1>${echapper(p.h1)}</h1><p>${echapper(p.description)}</p>` }
  if (p.canonique !== undefined) return { ...PAGES[p.canonique], chemin: `/${p.canonique}` }
  if (second) return { statut: 404, titre: 'Page introuvable', description: DESCRIPTION, robots: 'noindex' }
  return { ...p, chemin: premier ? `/${premier}` : '/', contenu: `<h1>${echapper(p.h1)}</h1><p>${echapper(p.description)}</p>` }
}

const LIENS = `<nav><a href="/">Accueil</a> · <a href="/marketplace">Marketplace</a> · <a href="/bourse">Bourse</a> · <a href="/catalogue">Catalogue</a> · <a href="/extensions">Extensions</a> · <a href="/rachat">Rachat de collection</a> · <a href="/securite">Règles de sécurité</a></nav>`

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

const ligneUrl = (base, loc, { lastmod, frequence, priorite } = {}) =>
  `  <url><loc>${echapper(base + loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}${frequence ? `<changefreq>${frequence}</changefreq>` : ''}${priorite ? `<priority>${priorite}</priority>` : ''}</url>`
const urlset = (lignes) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lignes.join('\n')}\n</urlset>\n`

// Index du plan du site : les pages, les extensions et les cartes de chaque extension.
async function indexSitemaps(base) {
  const series = await extensions().catch(() => [])
  const fichiers = ['/sitemap-pages.xml', '/sitemap-extensions.xml',
    ...series.flatMap((x) => x.sets.map((e) => `/sitemap-cartes/${encodeURIComponent(e.id)}.xml`))]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${fichiers.map((f) => `  <sitemap><loc>${echapper(base + f)}</loc></sitemap>`).join('\n')}\n</sitemapindex>\n`
}
async function sitemapExtensions(base) {
  const series = await extensions()
  return urlset([ligneUrl(base, '/extensions', { frequence: 'weekly', priorite: '0.8' }),
    ...series.flatMap((x) => x.sets.map((e) => ligneUrl(base, `/extension/${encodeURIComponent(e.id)}`, { frequence: 'daily', priorite: '0.7' })))])
}
async function sitemapCartes(base, setId) {
  const set = await extensionAvecCartes(setId)
  if (!set) return null
  return urlset(set.cartes.map((c) => ligneUrl(base, `/carte/${encodeURIComponent(c.id)}`, { frequence: 'daily', priorite: '0.6' })))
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

  const envoyerXml = (fabriquer) => async (req, res) => {
    try {
      const xml = await fabriquer(baseUrl(req), req)
      if (!xml) return res.status(404).type('text/plain').send('Plan du site introuvable.')
      res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(xml)
    } catch (err) { console.error('[seo] sitemap', err.message); res.status(500).type('text/plain').send('Plan du site indisponible.') }
  }
  router.get('/sitemap.xml', envoyerXml(indexSitemaps))
  router.get('/sitemap-pages.xml', envoyerXml(sitemap))
  router.get('/sitemap-extensions.xml', envoyerXml(sitemapExtensions))
  router.get(/^\/sitemap-cartes\/(.+)\.xml$/, envoyerXml((base, req) => sitemapCartes(base, decodeURIComponent(req.params[0]))))

  // Pages du site : index.html complété pour l'adresse demandée.
  const page = async (req, res) => {
    const base = baseUrl(req)
    let infos
    try { infos = await infosPage(req, base) } catch (err) {
      console.error('[seo]', err.message)
      infos = { titre: PAGES[''].titre, description: DESCRIPTION }
    }
    if (infos.redirection) return res.redirect(301, infos.redirection)
    res.status(infos.statut || 200).set('Cache-Control', 'no-cache').type('html').send(rendre(lireGabarit(), base, infos))
  }
  // Identifiants d'extension et de carte avec un point (« sv03.5-199 ») : routes à part,
  // la route générale écartant les adresses à point (fichiers).
  router.get(['/extension/:id', '/carte/:id'], page)
  router.get(/^\/(?!api\/|uploads\/|assets\/)[^.]*$/, page)
  return router
}
