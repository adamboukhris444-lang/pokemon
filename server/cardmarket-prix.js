// Cotes françaises Cardmarket, mises à jour automatiquement par l'API officielle.
//
// Chaque jour (et à la demande d'un admin), le serveur lit les offres en
// français (idLanguage=2) de chaque carte et de chaque produit scellé connu, et
// en tire une cote : médiane des offres les moins chères en bon état (voir
// coteDesOffres). Les cartes ont leur identifiant Cardmarket grâce à TCGdex ;
// les produits scellés sont retrouvés par recherche, ou associés à la main par
// un admin (lien de la page produit Cardmarket).
//
// Ordre de mise à jour : les cotes les plus anciennes d'abord, dans la limite
// quotidienne de requêtes de l'API (CM_LIMITE_JOUR, 4 000 par défaut).
import { Router } from 'express'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { requireAdmin } from './marketplace.js'
import * as cm from './sources/cardmarket.js'
import { lienRechercheCardmarket } from './cardmarket-guide.js'

export const cardmarketRouter = Router()
const LIMITE_JOUR = Number(process.env.CM_LIMITE_JOUR || 4000)
const PAUSE_MS = Number(process.env.CM_PAUSE_MS || 350)
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

export async function ensureCardmarketTables() {
  await pool.query(`
    -- Produits scellés : identifiant Cardmarket et dernière cote française.
    CREATE TABLE IF NOT EXISTS cardmarket_produit (
      nom         varchar(255) PRIMARY KEY,
      id_product  integer,
      nom_cm      varchar(255),
      origine     varchar(10) NOT NULL DEFAULT 'auto' CHECK (origine IN ('auto', 'admin', 'introuvable')),
      prix        numeric(10,2),
      nb          integer,
      min         numeric(10,2),
      max         numeric(10,2),
      offres      integer,
      prix_le     timestamptz,
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    -- Journal des passages de mise à jour.
    CREATE TABLE IF NOT EXISTS cardmarket_passage (
      id          serial PRIMARY KEY,
      debut       timestamptz NOT NULL DEFAULT now(),
      fin         timestamptz,
      cartes      integer NOT NULL DEFAULT 0,
      produits    integer NOT NULL DEFAULT 0,
      requetes    integer NOT NULL DEFAULT 0,
      erreur      text
    );`)
}

const lienProduit = (idProduct) => `https://www.cardmarket.com/fr/Pokemon/Products?idProduct=${idProduct}&language=2`

// ── Cartes ───────────────────────────────────────────────────────────────────
// Cartes à coter : celles dont TCGdex donne un identifiant Cardmarket (cache
// carte_prix), les moins récemment cotées en premier.
async function cartesACoter(limite) {
  const { rows } = await pool.query(`
    SELECT cp.id, (cp.data->'cardmarket'->>'idProduct')::int AS id_product
    FROM carte_prix cp
    LEFT JOIN LATERAL (SELECT max(created_at) AS le FROM cardmarket_releve r WHERE r.carte_id = cp.id AND r.user_id IS NULL) d ON true
    WHERE cp.data->'cardmarket'->>'idProduct' IS NOT NULL
    ORDER BY d.le ASC NULLS FIRST
    LIMIT $1`, [limite])
  return rows
}

async function coterCarte({ id, id_product }) {
  const offres = await cm.offresFrancaises(id_product)
  const c = cm.coteDesOffres(offres)
  if (!c) return false
  // Les offres (prix, état) sont gardées : elles donnent le prix de chaque état.
  await pool.query(
    `INSERT INTO cardmarket_releve (carte_id, user_id, prix, nb, min, max, offres, url) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7)`,
    [id, c.prix, c.nb, c.min, c.max, JSON.stringify(offres.slice(0, 300).map((o) => ({ prix: o.prix, etat: o.etat, foil: o.foil }))), lienProduit(id_product)])
  return true
}

// ── Produits scellés ─────────────────────────────────────────────────────────
// Nom Cardmarket (en français) de chaque catégorie du catalogue, et catégories
// Cardmarket acceptées pour elle.
const CATEGORIES = {
  ETB: ['Coffret Dresseur d\'Élite', /elite trainer/i],
  Booster: ['Booster', /booster/i],
  Display: ['Display', /booster box|display/i],
  // Seule une catégorie Cardmarket de demi-boîte est acceptée : le Display
  // complet ne doit jamais donner son prix au Demi-Display.
  'Demi-Display': ['Demi-Display', /half|demi/i],
  Bundle: ['Bundle', /bundle/i],
  // Caisse de 10 bundles : seule une catégorie display est acceptée.
  'Display Bundle': ['Bundle Display', /display/i],
  // Boîte de 10 mini tins : seule une catégorie display est acceptée.
  'Mini Tin': ['Mini Tin Display', /display/i],
  'Mini Tin seule': ['Mini Tin', /tin/i],
  Tripack: ['Tripack', /blister|pack/i],
  'Duo Pack': ['Duopack', /blister|pack/i],
  Coffret: ['Coffret', /box|collection/i],
  'Pokébox': ['Pokébox', /tin|box/i],
  UPC: ['Ultra Premium Collection', /premium|collection/i],
  'Kit AP': ['Kit Avant-Première', /prerelease|build/i],
}
const mots = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((m) => m.length > 1)

// Trouve l'identifiant Cardmarket d'un produit du catalogue (« ETB — 151 »).
export async function resoudreProduit(nom) {
  const [cat, ...reste] = nom.split(' — ')
  const [prefixe, motifCategorie] = CATEGORIES[cat] || [cat, /./]
  const cherche = reste.join(' ') || nom
  const resultats = await cm.chercherProduits(`${prefixe} ${cherche}`).catch(() => [])
  const attendus = mots(cherche)
  let meilleur = null
  for (const p of resultats) {
    if (!motifCategorie.test(p.categorie) || /single/i.test(p.categorie)) continue
    const dans = new Set([...mots(p.nom), ...mots(p.nomEn), ...mots(p.extension)])
    const score = attendus.length ? attendus.filter((m) => dans.has(m)).length / attendus.length : 0
    if (!meilleur || score > meilleur.score) meilleur = { ...p, score }
  }
  return meilleur && meilleur.score >= 0.6 ? meilleur : null
}

async function produitsACoter(limite) {
  const { rows } = await pool.query(`
    WITH noms AS (
      SELECT nom FROM produit_prix UNION SELECT nom FROM produit_releve UNION SELECT nom FROM item WHERE type = 'scelle'
    )
    SELECT n.nom, p.id_product, p.origine FROM noms n
    LEFT JOIN cardmarket_produit p ON p.nom = n.nom
    WHERE n.nom LIKE '% — %' AND COALESCE(p.origine, 'auto') <> 'introuvable'
    ORDER BY p.prix_le ASC NULLS FIRST
    LIMIT $1`, [limite])
  return rows
}

async function coterProduit({ nom, id_product }) {
  let idProduct = id_product, nomCm = null
  if (!idProduct) {
    const p = await resoudreProduit(nom)
    if (!p) {
      await pool.query(`INSERT INTO cardmarket_produit (nom, origine) VALUES ($1, 'introuvable')
                        ON CONFLICT (nom) DO UPDATE SET origine = 'introuvable', updated_at = now()`, [nom])
      return false
    }
    idProduct = p.idProduct; nomCm = p.nom
  }
  const c = cm.coteDesOffres(await cm.offresFrancaises(idProduct))
  await pool.query(`
    INSERT INTO cardmarket_produit (nom, id_product, nom_cm, origine, prix, nb, min, max, offres, prix_le, updated_at)
    VALUES ($1, $2, $3, 'auto', $4, $5, $6, $7, $8, now(), now())
    ON CONFLICT (nom) DO UPDATE SET id_product = EXCLUDED.id_product, nom_cm = COALESCE(EXCLUDED.nom_cm, cardmarket_produit.nom_cm),
      prix = EXCLUDED.prix, nb = EXCLUDED.nb, min = EXCLUDED.min, max = EXCLUDED.max, offres = EXCLUDED.offres,
      prix_le = now(), updated_at = now()`,
    [nom, idProduct, nomCm, c?.prix ?? null, c?.nb ?? 0, c?.min ?? null, c?.max ?? null, c?.offres ?? 0])
  return !!c
}

// Cote Cardmarket FR d'un produit scellé (pour le catalogue et la collection).
export async function coteCardmarketProduits(noms) {
  if (!noms.length) return {}
  const { rows } = await pool.query(
    `SELECT nom, id_product, nom_cm, prix, nb, offres, prix_le FROM cardmarket_produit WHERE nom = ANY($1) AND prix IS NOT NULL`, [noms])
  return Object.fromEntries(rows.map((r) => [r.nom, {
    prix: Number(r.prix), nb: r.nb, offres: r.offres, le: r.prix_le, lien: lienRechercheCardmarket(r.nom_cm, r.id_product),
  }]))
}

// ── Passage de mise à jour ───────────────────────────────────────────────────
let enCours = null
export const passageEnCours = () => !!enCours

export function lancerPassage() {
  if (!cm.isConfigured()) return Promise.reject(new Error('Clés Cardmarket absentes.'))
  if (enCours) return enCours
  enCours = (async () => {
    const { rows: [pas] } = await pool.query('INSERT INTO cardmarket_passage DEFAULT VALUES RETURNING id')
    const bilan = { cartes: 0, produits: 0, erreur: null }
    const depart = cm.requetesDuJour()
    const reste = () => LIMITE_JOUR - cm.requetesDuJour()
    try {
      // Les produits scellés d'abord : peu nombreux, et chacun peut demander une recherche.
      for (const p of await produitsACoter(500)) {
        if (reste() < 3) break
        try { if (await coterProduit(p)) bilan.produits++ } catch (e) { if (e.statut === 401 || e.statut === 429) throw e }
        await pause(PAUSE_MS)
      }
      for (const c of await cartesACoter(Math.max(0, reste()))) {
        if (reste() < 1) break
        try { if (await coterCarte(c)) bilan.cartes++ } catch (e) { if (e.statut === 401 || e.statut === 429) throw e }
        await pause(PAUSE_MS)
      }
    } catch (e) {
      bilan.erreur = e.statut === 401 ? 'Clés Cardmarket refusées (401) : vérifie les 4 clés CM_* du .env.'
        : e.statut === 429 ? 'Limite de requêtes Cardmarket atteinte pour aujourd\'hui.' : e.message
      console.error('[cardmarket]', bilan.erreur)
    } finally {
      await pool.query(`UPDATE cardmarket_passage SET fin = now(), cartes = $1, produits = $2, requetes = $3, erreur = $4 WHERE id = $5`,
        [bilan.cartes, bilan.produits, cm.requetesDuJour() - depart, bilan.erreur, pas.id]).catch(() => {})
      enCours = null
    }
    console.log(`[cardmarket] passage terminé : ${bilan.cartes} cartes, ${bilan.produits} produits.`)
    return bilan
  })()
  return enCours
}

// Un passage par jour, le premier quelques minutes après le démarrage.
export function planifierCardmarket() {
  if (!cm.isConfigured()) { console.log('[cardmarket] clés absentes : cotes Cardmarket FR désactivées.'); return }
  setTimeout(() => lancerPassage().catch(() => {}), 3 * 60 * 1000)
  setInterval(() => lancerPassage().catch(() => {}), 24 * 60 * 60 * 1000)
}

// ── Administration ───────────────────────────────────────────────────────────
cardmarketRouter.get('/api/admin/cardmarket', authMiddleware, requireAdmin, async (req, res) => {
  try {
    const [{ rows: passages }, { rows: [n] }, { rows: introuvables }] = await Promise.all([
      pool.query('SELECT * FROM cardmarket_passage ORDER BY id DESC LIMIT 5'),
      pool.query(`SELECT (SELECT count(DISTINCT carte_id)::int FROM cardmarket_releve WHERE user_id IS NULL) AS cartes,
                         (SELECT count(*)::int FROM cardmarket_produit WHERE prix IS NOT NULL) AS produits`),
      pool.query(`SELECT nom FROM cardmarket_produit WHERE origine = 'introuvable' ORDER BY nom LIMIT 200`),
    ])
    res.json({ configure: cm.isConfigured(), enCours: passageEnCours(), requetesDuJour: cm.requetesDuJour(), limiteJour: LIMITE_JOUR,
      cotees: n, passages, introuvables: introuvables.map((r) => r.nom) })
  } catch (err) { console.error(err); res.status(500).json({ error: 'État Cardmarket indisponible.' }) }
})

cardmarketRouter.post('/api/admin/cardmarket/lancer', authMiddleware, requireAdmin, (req, res) => {
  if (!cm.isConfigured()) return res.status(400).json({ error: 'Ajoute d\'abord les 4 clés Cardmarket (CM_*) dans le fichier .env, puis relance le serveur.' })
  lancerPassage().catch(() => {})
  res.status(202).json({ ok: true })
})

// Association manuelle d'un produit scellé à sa page Cardmarket (lien collé).
cardmarketRouter.post('/api/admin/cardmarket/produit', authMiddleware, requireAdmin, async (req, res) => {
  const nom = String(req.body?.nom || '').trim()
  const idProduct = Number((String(req.body?.lien || '').match(/idProduct=(\d+)/) || [])[1] || req.body?.idProduct)
  if (!nom || !(idProduct > 0)) return res.status(400).json({ error: 'Colle le lien Cardmarket du produit (avec ?idProduct=…).' })
  await pool.query(`
    INSERT INTO cardmarket_produit (nom, id_product, origine) VALUES ($1, $2, 'admin')
    ON CONFLICT (nom) DO UPDATE SET id_product = $2, origine = 'admin', prix_le = NULL, updated_at = now()`, [nom, idProduct])
  let cote = null
  if (cm.isConfigured()) { try { await coterProduit({ nom, id_product: idProduct }); cote = (await coteCardmarketProduits([nom]))[nom] || null } catch {} }
  res.json({ nom, idProduct, cote })
})
