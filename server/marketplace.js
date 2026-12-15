// Marketplace entre membres et Bourse alimentée par les ventes conclues.
//
// Cycle d'une annonce :
//   active ──(un membre achète)──▶ reservee ──(le vendeur confirme)──▶ vendue
//                                     └──(refus ou annulation)──▶ active
//
// Chaque commande est une ligne `vente`. Seules les ventes `conclue` comptent
// pour la Bourse : un prix affiché n'est qu'une intention, un prix payé est une
// cote. Quand l'annonce provient de la collection du vendeur (`item_id`), la
// confirmation inscrit aussi une opération de vente sur l'item, ce qui alimente
// la plus-value réalisée.
import { Router } from 'express'
import { pool } from './db.js'
import { authMiddleware, verifyToken } from './auth.js'
import { recomputeItem, StockInsuffisant } from './recompute.js'
import { LIVRAISONS, LIVRAISONS_PAR_DEFAUT, COMMISSION, detailPrix, detailLot, reductionPour, reductionsValides, MAX_ARTICLES_LOT } from './frais.js'
import { calculerIndice, variationsProduit } from './indice.js'
import { messageSysteme, offreValable, blocageEntre, MSG_BLOCAGE } from './messagerie.js'
import { photosValides, MAX_PHOTOS } from './photos.js'
import { compterVue, prevenirBaissePrix } from './notifications.js'
import { suivreColis } from './suivi-colis.js'
import { calculerRemise, appliquerRemise, ErreurCode } from './promo.js'
import { BOOSTS, ensureBoostTables } from './boost.js'
import { STRIPE_ACTIF, solderSessionAvantAnnulation } from './stripe.js'
import { REPUTATION_SQL, plafondVendeur, nbAlertesNouvelles, VENTES_POUR_LEVER_PLAFOND, JOURS_CONFIRMATION, JOURS_ENVOI } from './confiance.js'

// Échéance du vendeur sur une commande (voir echeancesVendeur) : confirmer une
// commande payée, puis envoyer l'article au centre. null s'il n'a rien à faire.
const JOUR_MS = 86400000
function dateLimite(v) {
  if (v.statut === 'en_attente' && v.paiement === 'bloque') {
    return { action: 'confirmer', le: new Date(new Date(v.paiement_at || v.created_at).getTime() + JOURS_CONFIRMATION * JOUR_MS) }
  }
  if (v.statut === 'conclue' && v.etape === 'envoi_vendeur' && v.paiement === 'bloque') {
    return { action: 'envoyer', le: new Date(new Date(v.etape_at).getTime() + JOURS_ENVOI * JOUR_MS) }
  }
  return null
}
const avecLimite = (v) => ({ ...v, date_limite: dateLimite(v) })

export const marketRouter = Router()

export async function ensureMarketTables() {
  await pool.query(`
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS is_vendeur boolean NOT NULL DEFAULT false;
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS vendeur_depuis timestamptz;
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS vendeur_bio text;
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS vendeur_ville varchar(100);
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS item_id integer REFERENCES item(id) ON DELETE SET NULL;
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS produit_key varchar(400);
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS langue varchar(20) NOT NULL DEFAULT 'Français';
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS photos text[] NOT NULL DEFAULT '{}';
    -- Règles de sécurité : chaque partie s'engage à filmer (date de l'engagement).
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS engagement_video_at timestamptz;
    CREATE TABLE IF NOT EXISTS vente (
      id            serial PRIMARY KEY,
      annonce_id    integer REFERENCES annonce(id) ON DELETE SET NULL,
      vendeur_id    integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      acheteur_id   integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      produit_key   varchar(400) NOT NULL,
      nom           varchar(255) NOT NULL,
      categorie     varchar(50),
      set_extension varchar(150),
      numero_carte  varchar(20),
      etat          varchar(50),
      image_url     varchar(500),
      prix          numeric(10,2) NOT NULL CHECK (prix > 0),
      statut        varchar(20) NOT NULL DEFAULT 'en_attente'
                    CHECK (statut IN ('en_attente', 'conclue', 'annulee')),
      message       text,
      created_at    timestamptz NOT NULL DEFAULT now(),
      conclue_at    timestamptz
    );
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS langue varchar(20) NOT NULL DEFAULT 'Français';
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS engagement_acheteur_at timestamptz;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS engagement_vendeur_at timestamptz;
    -- Circuit de vérification : vendeur → centre PokeStars (contrôle filmé) → acheteur.
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS etape varchar(30);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS etape_at timestamptz;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS suivi_vendeur varchar(80);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS suivi_acheteur varchar(80);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS verification_note text;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS verifie_par integer REFERENCES user_account(id) ON DELETE SET NULL;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS transaction_id integer;
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS livraisons text[] NOT NULL
      DEFAULT ARRAY['lettre_suivie', 'point_relais', 'colissimo'];
    -- Ce que l'acheteur a payé en plus du prix de l'article. Le prix seul fait le cours.
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS mode_livraison varchar(30);
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS frais_port numeric(10,2) NOT NULL DEFAULT 0;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS commission numeric(10,2) NOT NULL DEFAULT 0;
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS total numeric(10,2);
    -- Adresse où le centre réexpédie l'article (jamais montrée au vendeur), et
    -- dernière adresse de l'acheteur, proposée à son achat suivant.
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS adresse_livraison jsonb;
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS adresse_livraison jsonb;
    -- Lots : plusieurs articles d'un même vendeur, un seul paiement et un seul port.
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS reductions_lot jsonb;
    -- Mode vacances : les annonces du vendeur sont masquées et ne s'achètent
    -- plus jusqu'à son retour (date facultative, incluse).
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS en_vacances boolean NOT NULL DEFAULT false;
    ALTER TABLE user_account ADD COLUMN IF NOT EXISTS vacances_retour date;
    -- Blocage (voir server/messagerie.js) : le membre bloqué ne peut plus écrire, faire d'offre ni acheter
    -- à celui qui l'a bloqué (et inversement, pour que ce soit réciproque).
    CREATE TABLE IF NOT EXISTS blocage (
      user_id    integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      bloque_id  integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, bloque_id),
      CHECK (user_id <> bloque_id)
    );
    -- Cartes gradées : société de gradation et note inscrites sur le boîtier.
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS gradation_societe varchar(30);
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS gradation_note numeric(3,1);
    CREATE TABLE IF NOT EXISTS lot (
      id             serial PRIMARY KEY,
      acheteur_id    integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      vendeur_id     integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      nb             integer NOT NULL,
      sous_total     numeric(10,2) NOT NULL,
      reduction_pct  integer NOT NULL DEFAULT 0,
      reduction      numeric(10,2) NOT NULL DEFAULT 0,
      mode_livraison varchar(30) NOT NULL,
      frais_port     numeric(10,2) NOT NULL DEFAULT 0,
      commission     numeric(10,2) NOT NULL DEFAULT 0,
      total          numeric(10,2) NOT NULL,
      created_at     timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS lot_id integer REFERENCES lot(id) ON DELETE SET NULL;
    -- Prix affiché avant la réduction de lot (le prix payé, lui, fait le cours).
    ALTER TABLE vente ADD COLUMN IF NOT EXISTS prix_annonce numeric(10,2);
    CREATE INDEX IF NOT EXISTS vente_lot_idx ON vente(lot_id) WHERE lot_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS vente_produit_idx ON vente(produit_key, conclue_at) WHERE statut = 'conclue';
    CREATE INDEX IF NOT EXISTS vente_vendeur_idx ON vente(vendeur_id);
    CREATE INDEX IF NOT EXISTS vente_acheteur_idx ON vente(acheteur_id);
  `)

  await ensureBoostTables()

  // Annonces publiées avant l'introduction de la clé produit.
  const { rows } = await pool.query('SELECT id, nom, categorie, set_extension, numero_carte FROM annonce WHERE produit_key IS NULL')
  for (const a of rows) {
    await pool.query('UPDATE annonce SET produit_key = $1 WHERE id = $2', [produitKey(a), a.id])
  }
  // Les anciennes annonces « closed » étaient marquées vendues à la main, sans acheteur.
  await pool.query(`UPDATE annonce SET statut = 'retiree' WHERE statut = 'closed'`)
  // Les admins sont listés dans .env (ADMIN_EMAILS=a@x.fr,b@y.fr) : la liste fait foi à chaque démarrage.
  const admins = String(process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
  await pool.query('UPDATE user_account SET is_admin = (lower(email) = ANY($1))', [admins])
}

// Réservé aux comptes admin (Ajouter, Référentiel IA, recherche d'images).
export async function requireAdmin(req, res, next) {
  const { rows } = await pool.query('SELECT is_admin FROM user_account WHERE id = $1', [req.user.id])
  if (!rows[0]?.is_admin) return res.status(403).json({ error: 'Réservé aux administrateurs.' })
  next()
}

// Deux annonces du même produit doivent tomber sur la même cote, quelle que
// soit la casse ou l'accentuation saisie. L'état n'en fait pas partie : il
// nuance le prix d'une vente, il ne crée pas un autre produit.
function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim()
}
export function produitKey({ nom, categorie, set_extension, numero_carte }) {
  return [norm(categorie), norm(nom), norm(set_extension), norm(numero_carte)].join('|')
}

// La Bourse ne cote que des cartes françaises : une version anglaise ou japonaise
// n'a ni le même public ni le même prix. Les autres langues restent en vente
// sur la marketplace, mais leurs ventes ne font pas le cours.
export const LANGUES = ['Français', 'Anglais', 'Japonais', 'Allemand', 'Italien', 'Espagnol', 'Coréen', 'Chinois']
export const LANGUE_COTEE = 'Français'

async function requireVendeur(req, res, next) {
  const { rows } = await pool.query('SELECT is_vendeur FROM user_account WHERE id = $1', [req.user.id])
  if (!rows[0]?.is_vendeur) return res.status(403).json({ error: 'Active ton profil vendeur pour publier une annonce.' })
  next()
}

async function inTransaction(work) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const out = await work(db)
    await db.query('COMMIT')
    return out
  } catch (err) {
    await db.query('ROLLBACK')
    throw err
  } finally {
    db.release()
  }
}

// ─── Adresse de livraison de l'acheteur ──────────────────────────────────────
// Le vendeur envoie au centre de vérification, qui réexpédie à l'acheteur :
// seuls l'acheteur et le centre (admins) voient l'adresse. Livraison en France
// métropolitaine et Monaco, comme les modes proposés.
const champ = (x, max) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
export function adresseValide(brute) {
  const a = {
    nom: champ(brute?.nom, 100),
    ligne1: champ(brute?.ligne1, 150),
    ligne2: champ(brute?.ligne2, 150),
    code_postal: champ(brute?.code_postal, 10).replace(/\s/g, ''),
    ville: champ(brute?.ville, 100),
    telephone: champ(brute?.telephone, 20),
    relais: champ(brute?.relais, 150),
  }
  if (a.nom.length < 3) return { erreur: 'Indique le nom et le prénom du destinataire.' }
  if (a.ligne1.length < 5) return { erreur: "Indique l'adresse de livraison (numéro et rue)." }
  if (!/^(0[1-9]|[1-8]\d|9[0-5]|98)\d{3}$/.test(a.code_postal)) return { erreur: 'Code postal invalide : livraison en France métropolitaine ou à Monaco.' }
  if (a.ville.length < 2) return { erreur: 'Indique la ville.' }
  // Le téléphone sert au transporteur (avis de passage, point relais).
  if (!/^(\+33|0)[1-9](\d{2}){4}$/.test(a.telephone.replace(/[\s.-]/g, ''))) return { erreur: 'Indique un numéro de téléphone français pour le transporteur.' }
  return { adresse: { ...a, pays: 'France' } }
}
// Ce qu'un vendeur reçoit d'une de ses ventes : tout sauf l'adresse de l'acheteur.
export const sansAdresse = (v) => (v ? (({ adresse_livraison, ...reste }) => reste)(v) : v)

// Dernière adresse saisie, pour préremplir le formulaire d'achat.
marketRouter.get('/api/adresse-livraison', authMiddleware, async (req, res) => {
  const { rows: [u] } = await pool.query('SELECT adresse_livraison FROM user_account WHERE id = $1', [req.user.id])
  res.json(u?.adresse_livraison || null)
})

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

function fail(res, err, fallback) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  if (err instanceof StockInsuffisant) {
    return res.status(400).json({ error: 'Ta collection ne contient plus assez d\'exemplaires de cet article pour confirmer la vente.' })
  }
  console.error(err)
  res.status(500).json({ error: fallback })
}

// Barème affiché par le site (le serveur recalcule toujours lui-même).
marketRouter.get('/api/frais', (req, res) => res.json({ livraisons: LIVRAISONS, commission: COMMISSION, boosts: BOOSTS, societes_gradation: SOCIETES_GRADATION }))

// ─── Profil vendeur ──────────────────────────────────────────────────────────

marketRouter.get('/api/vendeur/me', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.pseudo, u.email, u.is_vendeur, u.is_admin, u.vendeur_depuis, u.vendeur_bio, u.vendeur_ville, u.reductions_lot,
              ${EN_VACANCES_SQL('u')} AS en_vacances, to_char(u.vacances_retour, 'YYYY-MM-DD') AS vacances_retour,
              COALESCE(s.nb_ventes, 0)::int AS nb_ventes, COALESCE(s.chiffre, 0) AS chiffre,
              (SELECT count(*)::int FROM annonce WHERE user_id = u.id AND statut = 'active') AS nb_actives,
              (SELECT count(*)::int FROM vente WHERE vendeur_id = u.id AND statut = 'en_attente') AS nb_en_attente,
              (SELECT COALESCE(sum(prix), 0) FROM vente WHERE vendeur_id = u.id AND paiement = 'libere') AS solde_verse,
              (SELECT COALESCE(sum(prix), 0) FROM vente WHERE vendeur_id = u.id AND statut = 'conclue' AND paiement = 'bloque') AS solde_bloque,
              ${REPUTATION_SQL('u.id')}
       FROM user_account u
       LEFT JOIN (SELECT vendeur_id, count(*) AS nb_ventes, sum(prix) AS chiffre
                  FROM vente WHERE statut = 'conclue' GROUP BY vendeur_id) s ON s.vendeur_id = u.id
       WHERE u.id = $1`,
      [req.user.id]
    )
    if (!rows[0]) return res.status(404).json({ error: 'Compte introuvable.' })
    const [plafond, nb_alertes] = await Promise.all([plafondVendeur(req.user.id), nbAlertesNouvelles(req.user.id)])
    res.json({ ...rows[0], plafond, ventes_pour_lever_plafond: VENTES_POUR_LEVER_PLAFOND, nb_alertes })
  } catch (err) { fail(res, err, 'Impossible de charger ton profil vendeur.') }
})

marketRouter.post('/api/vendeur/activer', authMiddleware, async (req, res) => {
  const { pseudo, bio, ville, charte } = req.body
  if (!charte) return res.status(400).json({ error: 'Accepte la charte du vendeur pour continuer.' })
  if (!pseudo || String(pseudo).trim().length < 3) {
    return res.status(400).json({ error: 'Choisis un pseudo d\'au moins 3 caractères : il sera affiché sur tes annonces.' })
  }
  try {
    const { rows } = await pool.query(
      `UPDATE user_account
       SET is_vendeur = true, vendeur_depuis = COALESCE(vendeur_depuis, now()),
           pseudo = $2, vendeur_bio = $3, vendeur_ville = $4
       WHERE id = $1
       RETURNING id, pseudo, is_vendeur, vendeur_depuis, vendeur_bio, vendeur_ville`,
      [req.user.id, String(pseudo).trim().slice(0, 50), bio || null, ville || null]
    )
    res.json(rows[0])
  } catch (err) { fail(res, err, 'Impossible d\'activer ton profil vendeur.') }
})

marketRouter.get('/api/vendeurs/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.pseudo, u.vendeur_depuis, u.vendeur_bio, u.vendeur_ville, u.reductions_lot,
              ${EN_VACANCES_SQL('u')} AS en_vacances, to_char(u.vacances_retour, 'YYYY-MM-DD') AS vacances_retour,
              (SELECT count(*)::int FROM vente WHERE vendeur_id = u.id AND statut = 'conclue') AS nb_ventes,
              ${REPUTATION_SQL('u.id')}
       FROM user_account u WHERE u.id = $1 AND u.is_vendeur`,
      [req.params.id]
    )
    if (!rows[0]) return res.status(404).json({ error: 'Vendeur introuvable.' })
    const annonces = await pool.query(
      `SELECT * FROM annonce WHERE user_id = $1 AND statut = 'active' ORDER BY created_at DESC`, [req.params.id]
    )
    res.json({ ...rows[0], annonces: annonces.rows })
  } catch (err) { fail(res, err, 'Impossible de charger ce vendeur.') }
})

// ─── Annonces ────────────────────────────────────────────────────────────────

// Sociétés de gradation reconnues, et validation d'une note (1 à 10, demi-points).
export const SOCIETES_GRADATION = ['PSA', 'CGC', 'BGS', 'PCA', 'Collect Aura', 'Ace', 'SGC', 'Autre']
function gradationValide(etat, societe, note) {
  if (etat !== 'Gradée') return { societe: null, note: null }
  if (!SOCIETES_GRADATION.includes(societe)) return { erreur: 'Choisis la société qui a gradé la carte.' }
  const n = Number(String(note ?? '').replace(',', '.'))
  if (!(n >= 1 && n <= 10) || Math.round(n * 2) !== n * 2) return { erreur: 'Indique la note du boîtier, de 1 à 10 (demi-points acceptés).' }
  return { societe, note: n }
}

// Vendeur en vacances : le mode s'arrête seul le lendemain de la date de retour.
export const EN_VACANCES_SQL = (u) => `(${u}.en_vacances AND (${u}.vacances_retour IS NULL OR ${u}.vacances_retour >= current_date))`

const ANNONCE_SELECT = `
  SELECT a.*, u.pseudo, u.vendeur_ville,
         ${EN_VACANCES_SQL('u')} AS vendeur_en_vacances, to_char(u.vacances_retour, 'YYYY-MM-DD') AS vendeur_retour,
         (a.boost_jusqu_a > now()) IS TRUE AS sponsorise,
         (SELECT count(*)::int FROM vente v WHERE v.vendeur_id = a.user_id AND v.statut = 'conclue') AS vendeur_nb_ventes,
         c.dernier AS cours_dernier, c.moyenne AS cours_moyen, c.nb AS cours_nb,
         (SELECT count(*)::int FROM favori f WHERE f.annonce_id = a.id) AS nb_favoris,
         (SELECT round(avg(note)::numeric, 1) FROM avis WHERE cible_id = a.user_id) AS vendeur_note,
         (SELECT count(*)::int FROM avis WHERE cible_id = a.user_id) AS vendeur_nb_avis
  FROM annonce a
  JOIN user_account u ON u.id = a.user_id
  LEFT JOIN LATERAL (
    SELECT (array_agg(prix ORDER BY conclue_at DESC))[1] AS dernier, avg(prix) AS moyenne, count(*)::int AS nb
    FROM vente WHERE produit_key = a.produit_key AND statut = 'conclue' AND langue = a.langue
  ) c ON true`

// ── Recherche dans la marketplace ───────────────────────────────────────────
// Tout se filtre, se trie et se pagine ici, pour que la page reste rapide quel
// que soit le nombre d'annonces. La recherche ignore les accents et la casse,
// exige chaque mot tapé, et comprend les noms anglais des Pokémon
// (« charizard » trouve « Dracaufeu »).
// Majuscules accentuées comprises : selon la configuration de la base, lower() ne les convertit pas.
const AVEC_ACCENTS = 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ'
const SANS_ACCENTS = 'aaaaaaceeeeiiiinooooouuuuyyaaaaaaceeeeiiiinooooouuuuy'
const normSql = (expr) => `translate(lower(${expr}), '${AVEC_ACCENTS}', '${SANS_ACCENTS}')`
const normTexte = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
const echapperLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`)

// Noms des Pokémon (anglais → français), relus au plus une fois par heure.
let nomsPokemon = { at: 0, liste: [] }
async function traductionsPokemon() {
  if (Date.now() - nomsPokemon.at < 3600000) return nomsPokemon.liste
  const { rows } = await pool.query('SELECT name, name_fr FROM pokemon WHERE name_fr IS NOT NULL')
  nomsPokemon = { at: Date.now(), liste: rows.map((r) => [normTexte(r.name).replace(/-/g, ' '), normTexte(r.name_fr)]) }
  return nomsPokemon.liste
}

// Variantes d'un mot cherché : lui-même, plus le nom français des Pokémon dont
// le nom anglais commence par ce mot (à partir de 4 lettres, pour éviter le bruit).
async function variantes(mot) {
  const v = new Set([mot])
  if (mot.length >= 4) {
    for (const [en, fr] of await traductionsPokemon()) if (en.startsWith(mot)) v.add(fr)
  }
  return [...v]
}

export const TRIS_ANNONCES = {
  // Tri par défaut : les annonces boostées (payantes) d'abord, puis les plus récentes.
  recent: 'sponsorise DESC, created_at DESC',
  prix_asc: 'prix ASC, created_at DESC',
  prix_desc: 'prix DESC, created_at DESC',
  // Écart au dernier prix payé : les articles jamais vendus passent après.
  affaire: '(prix - cours_dernier) / NULLIF(cours_dernier, 0) ASC NULLS LAST, created_at DESC',
  populaire: 'nb_favoris DESC, created_at DESC',
}
const PAR_PAGE = 24

// Membre connecté, s'il y en a un (les filtres « mes likes » en ont besoin).
function membreFacultatif(req) {
  const header = req.headers.authorization
  const token = header?.startsWith('Bearer ') ? header.slice(7) : req.cookies?.token
  if (!token) return null
  try { return verifyToken(token) } catch { return null }
}

const liste = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20)
const nombre = (v) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)))

marketRouter.get('/api/annonces', async (req, res) => {
  const q = req.query
  const params = []
  const p = (v) => { params.push(v); return `$${params.length}` }
  const conditions = [`a.statut = 'active'`, `NOT ${EN_VACANCES_SQL('u')}`]
  try {
    const mots = normTexte(q.q).split(/[^a-z0-9]+/).filter(Boolean).slice(0, 8)
    if (mots.length) {
      const champ = normSql(`concat_ws(' ', a.nom, a.set_extension, a.numero_carte, a.categorie, u.pseudo)`)
      for (const mot of mots) {
        const motifs = (await variantes(mot)).map((m) => `%${echapperLike(m)}%`)
        conditions.push(`${champ} LIKE ANY(${p(motifs)}::text[])`)
      }
    }
    const cats = liste(q.cat)
    if (cats.length) conditions.push(`a.categorie = ANY(${p(cats)}::text[])`)
    const etats = liste(q.etat)
    if (etats.length) conditions.push(`a.etat = ANY(${p(etats)}::text[])`)
    const langues = liste(q.langue)
    if (langues.length) conditions.push(`a.langue = ANY(${p(langues)}::text[])`)
    if (q.ext) conditions.push(`a.set_extension = ${p(String(q.ext))}`)
    const min = nombre(q.prix_min), max = nombre(q.prix_max)
    if (min !== null) conditions.push(`a.prix >= ${p(min)}`)
    if (max !== null) conditions.push(`a.prix <= ${p(max)}`)
    if (q.livraison && LIVRAISONS.some((l) => l.id === q.livraison)) conditions.push(`${p(q.livraison)} = ANY(a.livraisons)`)
    if (q.sous_cote === '1') conditions.push('c.dernier IS NOT NULL AND a.prix < c.dernier')
    if (q.gradee === '1') conditions.push(`a.etat = 'Gradée'`)
    const societes = liste(q.societe).filter((x) => SOCIETES_GRADATION.includes(x))
    if (societes.length) conditions.push(`a.gradation_societe = ANY(${p(societes)}::text[])`)
    const noteMin = nombre(q.note_min)
    if (noteMin !== null) conditions.push(`a.gradation_note >= ${p(noteMin)}`)
    if (/^\d+$/.test(String(q.vendeur ?? ''))) conditions.push(`a.user_id = ${p(Number(q.vendeur))}`)
    if (q.favoris === '1') {
      const membre = membreFacultatif(req)
      if (!membre) throw new HttpError(401, 'Connecte-toi pour voir tes likes.')
      conditions.push(`EXISTS (SELECT 1 FROM favori f WHERE f.annonce_id = a.id AND f.user_id = ${p(membre.id)})`)
    }

    const ordre = TRIS_ANNONCES[q.tri] || TRIS_ANNONCES.recent
    const parPage = Math.min(60, Math.max(1, Number(q.par_page) || PAR_PAGE))
    const page = Math.max(1, Math.floor(Number(q.page)) || 1)

    const [{ rows }, { rows: facettes }] = await Promise.all([
      pool.query(
        `SELECT *, count(*) OVER()::int AS total_resultats
         FROM (${ANNONCE_SELECT} WHERE ${conditions.join(' AND ')}) x
         ORDER BY ${ordre}, id DESC
         LIMIT ${parPage} OFFSET ${(page - 1) * parPage}`, params),
      // Les choix proposés dans les filtres : tout ce qui est en ligne, quels
      // que soient les filtres posés (pour pouvoir en changer sans tout effacer).
      pool.query(`
        SELECT 'categorie' AS type, categorie AS valeur, count(*)::int AS n FROM annonce WHERE statut = 'active' AND categorie IS NOT NULL GROUP BY 2
        UNION ALL SELECT 'etat', etat, count(*)::int FROM annonce WHERE statut = 'active' AND etat IS NOT NULL GROUP BY 2
        UNION ALL SELECT 'langue', langue, count(*)::int FROM annonce WHERE statut = 'active' GROUP BY 2
        UNION ALL SELECT 'extension', set_extension, count(*)::int FROM annonce WHERE statut = 'active' AND set_extension IS NOT NULL GROUP BY 2
        UNION ALL SELECT 'prix_max', ceil(max(prix))::text, count(*)::int FROM annonce WHERE statut = 'active'
        UNION ALL SELECT 'societe', gradation_societe, count(*)::int FROM annonce WHERE statut = 'active' AND gradation_societe IS NOT NULL GROUP BY 2`),
    ])
    const total = rows[0]?.total_resultats ?? 0
    const parType = (t) => facettes.filter((f) => f.type === t).map((f) => ({ valeur: f.valeur, n: f.n }))
      .sort((a, b) => b.n - a.n || a.valeur.localeCompare(b.valeur, 'fr'))
    res.json({
      annonces: rows.map(({ total_resultats, ...a }) => a),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / parPage)),
      facettes: {
        categories: parType('categorie'),
        etats: parType('etat'),
        langues: parType('langue'),
        extensions: parType('extension'),
        societes: parType('societe'),
        prix_max: Number(facettes.find((f) => f.type === 'prix_max')?.valeur) || 0,
        livraisons: LIVRAISONS.map(({ id, label }) => ({ id, label })),
      },
    })
  } catch (err) { fail(res, err, 'Impossible de récupérer les annonces.') }
})

marketRouter.get('/api/annonces/mes', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(`${ANNONCE_SELECT} WHERE a.user_id = $1 AND a.statut <> 'supprimee' ORDER BY a.created_at DESC`, [req.user.id])
    res.json(rows)
  } catch (err) { fail(res, err, 'Impossible de récupérer tes annonces.') }
})

// Mes likes : les annonces aimées, les plus récentes d'abord (y compris celles
// vendues ou réservées entre-temps, pour que le membre voie ce qu'elles sont devenues).
marketRouter.get('/api/favoris/annonces', authMiddleware, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `${ANNONCE_SELECT} JOIN favori f ON f.annonce_id = a.id AND f.user_id = $1
       WHERE a.statut <> 'supprimee' ORDER BY (a.statut = 'active') DESC, f.created_at DESC`, [req.user.id])
    res.json(rows)
  } catch (err) { fail(res, err, 'Impossible de charger tes likes.') }
})

// Ventes conclues du même produit (toutes langues), visibles de tous pour se
// faire une idée du prix. Anonymes : ni acheteur ni vendeur.
marketRouter.get('/api/annonces/:id/ventes-conclues', async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Annonce introuvable.' })
  try {
    const { rows: [a] } = await pool.query('SELECT produit_key FROM annonce WHERE id = $1', [req.params.id])
    if (!a) throw new HttpError(404, "Cette annonce n'existe plus.")
    const { rows } = await pool.query(
      `SELECT id, prix, etat, langue, conclue_at FROM vente
       WHERE produit_key = $1 AND statut = 'conclue' AND conclue_at IS NOT NULL
       ORDER BY conclue_at DESC LIMIT 100`, [a.produit_key])
    res.json(rows.map((v) => ({ ...v, prix: Number(v.prix) })))
  } catch (err) { fail(res, err, 'Impossible de charger les ventes conclues.') }
})

// Page de détail : l'annonce, son vendeur, le cours du produit à la Bourse,
// les autres annonces du vendeur et des annonces similaires.
marketRouter.get('/api/annonces/:id', async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return next()
  try {
    const { rows: [a] } = await pool.query(`${ANNONCE_SELECT} WHERE a.id = $1`, [req.params.id])
    if (!a || a.statut === 'supprimee') throw new HttpError(404, 'Cette annonce n\'existe plus.')
    const membre = membreFacultatif(req)
    // Comme sur Vinted, le vendeur voit combien de membres ont regardé son annonce.
    await compterVue(req, a, membre)
    const [vendeur, autres, similaires, cours] = await Promise.all([
      pool.query(
        `SELECT u.id, u.pseudo, u.vendeur_ville, u.vendeur_bio, u.vendeur_depuis, u.created_at, u.reductions_lot,
                ${EN_VACANCES_SQL('u')} AS en_vacances, to_char(u.vacances_retour, 'YYYY-MM-DD') AS vacances_retour,
                (SELECT count(*)::int FROM vente WHERE vendeur_id = u.id AND statut = 'conclue') AS nb_ventes,
                (SELECT count(*)::int FROM annonce WHERE user_id = u.id AND statut = 'active') AS nb_annonces,
                ${REPUTATION_SQL('u.id')}
         FROM user_account u WHERE u.id = $1`, [a.user_id]),
      pool.query(`${ANNONCE_SELECT} WHERE a.user_id = $1 AND a.id <> $2 AND a.statut = 'active' ORDER BY a.created_at DESC LIMIT 8`, [a.user_id, a.id]),
      pool.query(
        `${ANNONCE_SELECT} WHERE a.id <> $1 AND a.user_id <> $2 AND a.statut = 'active' AND NOT ${EN_VACANCES_SQL('u')}
           AND (a.produit_key = $3 OR a.categorie IS NOT DISTINCT FROM $4)
         ORDER BY (a.produit_key = $3) DESC, a.created_at DESC LIMIT 8`, [a.id, a.user_id, a.produit_key, a.categorie]),
      pool.query(
        `SELECT prix, conclue_at FROM vente
         WHERE produit_key = $1 AND statut = 'conclue' AND langue = $2 ORDER BY conclue_at ASC`, [a.produit_key, a.langue]),
    ])
    const ventes = cours.rows.map((v) => Number(v.prix))
    // Membre connecté bloqué par le vendeur (ou l'inverse) : la page le dit au lieu de proposer l'achat.
    const bloque = membre && membre.id !== a.user_id ? await blocageEntre(pool, membre.id, a.user_id) : false
    res.json({
      ...a,
      bloque,
      vendeur: vendeur.rows[0],
      autres: autres.rows,
      similaires: similaires.rows,
      cours: ventes.length ? {
        dernier: ventes.at(-1),
        moyenne: ventes.reduce((x, y) => x + y, 0) / ventes.length,
        nb: ventes.length,
        historique: ventes.slice(-20),
      } : null,
    })
  } catch (err) { fail(res, err, 'Impossible de charger cette annonce.') }
})

marketRouter.post('/api/annonces', authMiddleware, requireVendeur, async (req, res) => {
  let { nom, categorie, etat, set_extension, numero_carte, prix, description, image_url, item_id, langue, livraisons } = req.body
  const photos = photosValides(req.body.photos)
  langue = langue || LANGUE_COTEE
  livraisons = Array.isArray(livraisons) ? [...new Set(livraisons)] : LIVRAISONS_PAR_DEFAUT
  prix = Number(prix)
  try {
    if (item_id) {
      // Une annonce issue de la collection reprend l'identité de l'item : c'est
      // ce qui permet de relier sa vente à la bonne ligne de stock.
      const { rows } = await pool.query(
        'SELECT * FROM item WHERE id = $1 AND user_id = $2 AND quantite > 0', [item_id, req.user.id]
      )
      const item = rows[0]
      if (!item) throw new HttpError(400, 'Cet article n\'est plus dans ta collection.')
      const dejaEnVente = await pool.query(
        `SELECT count(*)::int AS n FROM annonce WHERE item_id = $1 AND statut IN ('active', 'reservee')`, [item.id]
      )
      if (dejaEnVente.rows[0].n >= Number(item.quantite)) {
        throw new HttpError(400, 'Tous tes exemplaires de cet article sont déjà en vente.')
      }
      nom = item.nom
      set_extension = item.set_extension
      numero_carte = item.numero_carte
      categorie = categorie || (item.type === 'carte' ? 'Carte' : null)
      etat = etat || item.etat
      image_url = image_url || item.image
    }
    if (!nom) throw new HttpError(400, 'Indique le nom de l\'article.')
    if (!(prix > 0)) throw new HttpError(400, 'Indique un prix supérieur à 0 €.')
    await verifierPlafond(req.user.id, prix)
    if (req.body.engagement_video !== true) throw new HttpError(400, 'Engage-toi à filmer l\'emballage et l\'envoi de tes ventes (règles de sécurité).')
    if (!photos) throw new HttpError(400, `Photos invalides : ${MAX_PHOTOS} au maximum, envoyées depuis le formulaire.`)
    if (!LANGUES.includes(langue)) throw new HttpError(400, 'Langue de carte inconnue.')
    const grad = gradationValide(etat, req.body.gradation_societe, req.body.gradation_note)
    if (grad.erreur) throw new HttpError(400, grad.erreur)
    if (!livraisons.length || livraisons.some((l) => !LIVRAISONS.some((x) => x.id === l))) {
      throw new HttpError(400, 'Choisis au moins un mode de livraison.')
    }

    const { rows } = await pool.query(
      `INSERT INTO annonce (user_id, item_id, nom, categorie, etat, set_extension, numero_carte, prix, description, image_url, produit_key, langue, livraisons, photos, engagement_video_at,
                            gradation_societe, gradation_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now(), $15, $16) RETURNING *`,
      [req.user.id, item_id || null, nom, categorie || null, etat || null, set_extension || null,
       numero_carte || null, prix, description || null, image_url || null,
       produitKey({ nom, categorie, set_extension, numero_carte }), langue, livraisons, photos,
       grad.societe, grad.note]
    )
    res.status(201).json(rows[0])
  } catch (err) { fail(res, err, 'Impossible de publier l\'annonce.') }
})

async function verifierPlafond(userId, prix) {
  const plafond = await plafondVendeur(userId)
  if (plafond && prix > plafond) {
    throw new HttpError(400, `Tant que tu n'as pas ${VENTES_POUR_LEVER_PLAFOND} ventes finalisées, tes annonces sont limitées à ${plafond} €. `
      + 'Ce plafond protège les acheteurs et se lève tout seul.')
  }
}

// Le vendeur peut retirer ou remettre en vente une annonce, en changer le prix
// et en corriger le détail (titre, état, langue, description, livraisons…).
// Une annonce tirée de la collection garde l'identité de l'item (nom,
// extension, numéro) : c'est elle qui relie la vente à la bonne ligne de stock.
// Les statuts réservée et vendue ne s'atteignent que par une commande.
const texteOuNull = (v, max) => { const t = String(v ?? '').trim().slice(0, max); return t || null }

marketRouter.patch('/api/annonces/:id', authMiddleware, async (req, res) => {
  const { statut, prix } = req.body
  const b = req.body
  const photos = req.body.photos === undefined ? undefined : photosValides(req.body.photos)
  try {
    const { rows } = await pool.query('SELECT * FROM annonce WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id])
    const a = rows[0]
    if (!a || a.statut === 'supprimee') throw new HttpError(404, 'Annonce introuvable.')
    if (a.statut === 'reservee' || a.statut === 'vendue') {
      throw new HttpError(409, 'Cette annonce a une commande : réponds-y depuis l\'onglet Mes ventes.')
    }
    if (photos === null) throw new HttpError(400, `Photos invalides : ${MAX_PHOTOS} au maximum, envoyées depuis le formulaire.`)
    const next = { statut: a.statut, prix: a.prix, photos: photos ?? a.photos }
    if (statut !== undefined) {
      if (!['active', 'retiree'].includes(statut)) throw new HttpError(400, 'Statut inconnu.')
      next.statut = statut
    }
    if (prix !== undefined) {
      if (!(Number(prix) > 0)) throw new HttpError(400, 'Indique un prix supérieur à 0 €.')
      await verifierPlafond(req.user.id, Number(prix))
      next.prix = Number(prix)
    }
    // Détail de l'annonce : seuls les champs envoyés changent.
    const d = {
      nom: a.nom, categorie: a.categorie, set_extension: a.set_extension, numero_carte: a.numero_carte,
      etat: a.etat, langue: a.langue, description: a.description, livraisons: a.livraisons,
      gradation_societe: a.gradation_societe, gradation_note: a.gradation_note,
    }
    const identite = ['nom', 'categorie', 'set_extension', 'numero_carte'].filter((k) => b[k] !== undefined)
    if (identite.length && a.item_id) {
      throw new HttpError(400, 'Cette annonce vient de ta collection : son nom, sa catégorie, son extension et son numéro suivent l\'article.')
    }
    if (b.nom !== undefined) {
      d.nom = texteOuNull(b.nom, 200)
      if (!d.nom) throw new HttpError(400, 'Indique le nom de l\'article.')
    }
    if (b.categorie !== undefined) d.categorie = texteOuNull(b.categorie, 50)
    if (b.set_extension !== undefined) d.set_extension = texteOuNull(b.set_extension, 150)
    if (b.numero_carte !== undefined) d.numero_carte = texteOuNull(b.numero_carte, 30)
    if (b.description !== undefined) d.description = texteOuNull(b.description, 3000)
    if (b.langue !== undefined) {
      if (!LANGUES.includes(b.langue)) throw new HttpError(400, 'Langue de carte inconnue.')
      d.langue = b.langue
    }
    if (b.livraisons !== undefined) {
      const l = Array.isArray(b.livraisons) ? [...new Set(b.livraisons)] : []
      if (!l.length || l.some((x) => !LIVRAISONS.some((y) => y.id === x))) throw new HttpError(400, 'Choisis au moins un mode de livraison.')
      d.livraisons = l
    }
    if (b.etat !== undefined || b.gradation_societe !== undefined || b.gradation_note !== undefined) {
      if (b.etat !== undefined) d.etat = texteOuNull(b.etat, 30)
      const g = gradationValide(d.etat, b.gradation_societe ?? d.gradation_societe, b.gradation_note ?? d.gradation_note)
      if (g.erreur) throw new HttpError(400, g.erreur)
      d.gradation_societe = g.societe; d.gradation_note = g.note
    }
    const upd = await pool.query(
      `UPDATE annonce SET statut = $1, prix = $2, photos = $3, nom = $5, categorie = $6, set_extension = $7, numero_carte = $8,
              etat = $9, langue = $10, description = $11, livraisons = $12, gradation_societe = $13, gradation_note = $14,
              produit_key = $15, updated_at = now()
       WHERE id = $4 RETURNING *`,
      [next.statut, next.prix, next.photos, a.id, d.nom, d.categorie, d.set_extension, d.numero_carte,
       d.etat, d.langue, d.description, d.livraisons, d.gradation_societe, d.gradation_note,
       identite.length ? produitKey(d) : a.produit_key]
    )
    res.json(upd.rows[0])
    // Prix baissé : les membres qui ont liké l'annonce sont prévenus, comme sur Vinted.
    prevenirBaissePrix(upd.rows[0], a.prix)
  } catch (err) { fail(res, err, 'Impossible de modifier l\'annonce.') }
})

// Supprimer une annonce. Si une vente passée y renvoie (commande annulée puis
// annonce remise en vente), on ne peut pas l'effacer sans perdre l'historique
// de cette vente : elle passe alors en « supprimee », invisible partout.
marketRouter.delete('/api/annonces/:id', authMiddleware, async (req, res) => {
  try {
    const { rows: [a] } = await pool.query(
      `SELECT id, statut, EXISTS (SELECT 1 FROM vente v WHERE v.annonce_id = annonce.id) AS a_des_ventes
       FROM annonce WHERE id = $1 AND user_id = $2`, [req.params.id, req.user.id])
    if (!a || a.statut === 'supprimee') throw new HttpError(404, 'Annonce introuvable.')
    if (a.statut === 'reservee') throw new HttpError(409, 'Une commande est en cours sur cette annonce : réponds-y d\'abord depuis ton espace vendeur.')
    if (a.statut === 'vendue') throw new HttpError(409, 'Cette annonce est vendue : elle reste visible pour le suivi de la vente.')
    if (a.a_des_ventes) {
      await pool.query(`UPDATE annonce SET statut = 'supprimee', updated_at = now() WHERE id = $1`, [a.id])
      await pool.query('DELETE FROM favori WHERE annonce_id = $1', [a.id])
    } else {
      await pool.query('DELETE FROM annonce WHERE id = $1', [a.id])
    }
    res.json({ ok: true })
  } catch (err) { fail(res, err, 'Impossible de supprimer l\'annonce.') }
})

// ─── Commandes ───────────────────────────────────────────────────────────────

marketRouter.post('/api/annonces/:id/acheter', authMiddleware, async (req, res) => {
  try {
    const vente = await inTransaction(async (db) => {
      // FOR UPDATE : deux acheteurs simultanés ne peuvent pas réserver la même annonce.
      const { rows } = await db.query('SELECT * FROM annonce WHERE id = $1 FOR UPDATE', [req.params.id])
      const a = rows[0]
      if (!a) throw new HttpError(404, 'Annonce introuvable.')
      if (a.user_id === req.user.id) throw new HttpError(400, 'Tu ne peux pas acheter ta propre annonce.')
      if (a.statut !== 'active') throw new HttpError(409, 'Un autre membre vient de réserver cet article.')
      await verifierPasEnVacances(db, a.user_id)
      if (await blocageEntre(db, a.user_id, req.user.id)) throw new HttpError(403, MSG_BLOCAGE)
      if (req.body?.engagement_video !== true) throw new HttpError(400, 'Engage-toi à filmer l\'ouverture du colis (règles de sécurité).')
      const mode = req.body?.livraison
      if (!mode || !(a.livraisons || []).includes(mode)) throw new HttpError(400, 'Choisis un mode de livraison proposé par le vendeur.')
      // Envoi par le centre : il faut savoir où expédier. En main propre, rien à demander.
      let adresse = null
      if (mode !== 'main_propre') {
        const r = adresseValide(req.body?.adresse)
        if (r.erreur) throw new HttpError(400, r.erreur)
        adresse = r.adresse
        await db.query('UPDATE user_account SET adresse_livraison = $1 WHERE id = $2', [adresse, req.user.id])
      }
      // Prix convenu par une offre acceptée, sinon prix affiché.
      let prix = Number(a.prix)
      if (req.body?.offre_id) {
        const o = await offreValable(db, req.body.offre_id, a.id, req.user.id)
        if (!o) throw new HttpError(409, 'Cette offre n\'est plus valable : fais une nouvelle offre au vendeur.')
        prix = Number(o.montant)
        await db.query(`UPDATE offre SET statut = 'utilisee' WHERE id = $1`, [o.id])
      }
      const frais = detailPrix(prix, mode)
      // Code promo : vérifié avant de réserver, appliqué une fois la commande créée.
      const promo = req.body?.code_promo
        ? await codePromo(db, req.body.code_promo, req.user.id, { articles: prix, port: frais.livraison, commission: frais.commission })
        : null
      await db.query(`UPDATE annonce SET statut = 'reservee', updated_at = now() WHERE id = $1`, [a.id])
      const ins = await db.query(
        `INSERT INTO vente (annonce_id, vendeur_id, acheteur_id, produit_key, nom, categorie, set_extension,
                            numero_carte, etat, image_url, prix, message, langue, mode_livraison, frais_port, commission, total, engagement_acheteur_at, paiement,
                            adresse_livraison)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now(), $18, $19) RETURNING *`,
        [a.id, a.user_id, req.user.id, a.produit_key, a.nom, a.categorie, a.set_extension,
         a.numero_carte, a.etat, a.image_url, prix, req.body?.message || null, a.langue,
         mode, frais.livraison, frais.commission, frais.total,
         // Avec Stripe, la commande attend le paiement de l'acheteur ; sinon le séquestre est simulé.
         STRIPE_ACTIF ? 'a_payer' : 'bloque', adresse]
      )
      if (promo) await appliquerRemise(db, promo, req.user.id, ins.rows)
      await messageSysteme(db, a.id, req.user.id,
        `Commande passée à ${prix.toFixed(2).replace('.', ',')} €.${promo ? ` Code promo ${promo.code} : -${promo.remise.toFixed(2).replace('.', ',')} € pris en charge par PokeStars.` : ''} Le vendeur doit la confirmer depuis son espace vendeur. `
        + 'Règles de sécurité : le vendeur filme l\'emballage et l\'envoi, l\'acheteur filme l\'ouverture du colis en une seule prise.')
      return ins.rows[0]
    })
    res.status(201).json(vente)
  } catch (err) { fail(res, err, 'Impossible de passer la commande.') }
})

// Code promo d'une commande, avec l'erreur rendue lisible par l'acheteur.
async function codePromo(db, code, userId, montants) {
  try { return await calculerRemise(db, code, userId, montants) } catch (e) {
    if (e instanceof ErreurCode) throw new HttpError(400, e.message)
    throw e
  }
}

// Refuse une commande chez un vendeur parti en vacances.
export async function verifierPasEnVacances(db, vendeurId) {
  const { rows: [u] } = await db.query(
    `SELECT ${EN_VACANCES_SQL('u')} AS absent, to_char(u.vacances_retour, 'YYYY-MM-DD') AS vacances_retour FROM user_account u WHERE u.id = $1`, [vendeurId])
  if (u?.absent) {
    const retour = u.vacances_retour
      ? ` jusqu'au ${new Date(`${u.vacances_retour}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : ''
    throw new HttpError(409, `Ce vendeur est en vacances${retour} : il ne peut pas expédier de commande pour l'instant.`)
  }
}

// Le vendeur part en vacances ou revient : { en_vacances, retour: 'AAAA-MM-JJ' | null }.
marketRouter.patch('/api/vendeur/vacances', authMiddleware, requireVendeur, async (req, res) => {
  try {
    const actif = req.body?.en_vacances === true
    let retour = null
    if (actif && req.body?.retour) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(req.body.retour))) throw new HttpError(400, 'Date de retour invalide.')
      retour = String(req.body.retour)
      const jour = new Date(`${retour}T00:00:00`)
      const aujourdhui = new Date(); aujourdhui.setHours(0, 0, 0, 0)
      if (Number.isNaN(jour.getTime()) || jour < aujourdhui) throw new HttpError(400, 'La date de retour doit être aujourd\'hui ou plus tard.')
      if (jour - aujourdhui > 180 * 86400000) throw new HttpError(400, 'Le mode vacances dure au plus 6 mois.')
    }
    const { rows: [u] } = await pool.query(
      `UPDATE user_account SET en_vacances = $2, vacances_retour = $3 WHERE id = $1
       RETURNING ${EN_VACANCES_SQL('user_account')} AS en_vacances, to_char(vacances_retour, 'YYYY-MM-DD') AS vacances_retour`, [req.user.id, actif, retour])
    res.json(u)
  } catch (err) { fail(res, err, 'Impossible d\'enregistrer le mode vacances.') }
})

// ─── Lots ────────────────────────────────────────────────────────────────────
// Comme sur Vinted : plusieurs articles d'un même vendeur, un seul paiement et
// un seul port, avec la réduction que le vendeur accorde selon le nombre
// d'articles. Chaque article reste une commande (`vente`) à part entière, reliée
// aux autres par `lot_id` : confirmation, vérification au centre, litige et
// remboursement se font article par article, comme pour un achat simple.

// Le vendeur règle ses réductions : { "2": 5, "3": 10, "5": 15 } (en %).
marketRouter.patch('/api/vendeur/reductions-lot', authMiddleware, requireVendeur, async (req, res) => {
  try {
    const r = reductionsValides(req.body?.reductions)
    if (r.erreur) throw new HttpError(400, r.erreur)
    await pool.query('UPDATE user_account SET reductions_lot = $2 WHERE id = $1', [req.user.id, r.reductions])
    res.json({ reductions_lot: r.reductions })
  } catch (err) { fail(res, err, 'Impossible d\'enregistrer tes réductions.') }
})

marketRouter.post('/api/lots', authMiddleware, async (req, res) => {
  try {
    const out = await inTransaction(async (db) => {
      const ids = [...new Set((Array.isArray(req.body?.annonces) ? req.body.annonces : []).map(Number).filter(Number.isInteger))]
      if (ids.length < 2) throw new HttpError(400, 'Choisis au moins 2 articles pour faire un lot.')
      if (ids.length > MAX_ARTICLES_LOT) throw new HttpError(400, `Un lot compte au plus ${MAX_ARTICLES_LOT} articles.`)
      // FOR UPDATE, dans l'ordre des id : pas d'interblocage entre deux acheteurs.
      const { rows: annonces } = await db.query('SELECT * FROM annonce WHERE id = ANY($1) ORDER BY id FOR UPDATE', [ids])
      if (annonces.length !== ids.length) throw new HttpError(409, 'Un des articles n\'existe plus : retire-le du lot.')
      const vendeurId = annonces[0].user_id
      if (annonces.some((a) => a.user_id !== vendeurId)) throw new HttpError(400, 'Un lot réunit des articles d\'un seul et même vendeur.')
      if (vendeurId === req.user.id) throw new HttpError(400, 'Tu ne peux pas acheter tes propres annonces.')
      const pris = annonces.find((a) => a.statut !== 'active')
      if (pris) throw new HttpError(409, `« ${pris.nom} » vient d'être réservé par un autre membre : retire-le du lot.`)
      await verifierPasEnVacances(db, vendeurId)
      if (await blocageEntre(db, vendeurId, req.user.id)) throw new HttpError(403, MSG_BLOCAGE)
      if (req.body?.engagement_video !== true) throw new HttpError(400, 'Engage-toi à filmer l\'ouverture du colis (règles de sécurité).')
      const mode = req.body?.livraison
      if (!mode || annonces.some((a) => !(a.livraisons || []).includes(mode))) {
        throw new HttpError(400, 'Choisis un mode de livraison proposé pour tous les articles du lot.')
      }
      let adresse = null
      if (mode !== 'main_propre') {
        const r = adresseValide(req.body?.adresse)
        if (r.erreur) throw new HttpError(400, r.erreur)
        adresse = r.adresse
        await db.query('UPDATE user_account SET adresse_livraison = $1 WHERE id = $2', [adresse, req.user.id])
      }

      const { rows: [vendeur] } = await db.query('SELECT reductions_lot FROM user_account WHERE id = $1', [vendeurId])
      const pct = reductionPour(vendeur?.reductions_lot, annonces.length)
      const d = detailLot(annonces.map((a) => a.prix), mode, pct)
      const promo = req.body?.code_promo
        ? await codePromo(db, req.body.code_promo, req.user.id, { articles: d.articles, port: d.livraison, commission: d.commission })
        : null
      const { rows: [lot] } = await db.query(
        `INSERT INTO lot (acheteur_id, vendeur_id, nb, sous_total, reduction_pct, reduction, mode_livraison, frais_port, commission, total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [req.user.id, vendeurId, annonces.length, d.sous_total, pct, d.reduction, mode, d.livraison, d.commission, d.total])
      await db.query(`UPDATE annonce SET statut = 'reservee', updated_at = now() WHERE id = ANY($1)`, [ids])

      const paiement = STRIPE_ACTIF ? 'a_payer' : 'bloque'
      const ventes = []
      for (const [i, a] of annonces.entries()) {
        const part = d.parts[i]
        const { rows: [v] } = await db.query(
          `INSERT INTO vente (annonce_id, vendeur_id, acheteur_id, produit_key, nom, categorie, set_extension,
                              numero_carte, etat, image_url, prix, message, langue, mode_livraison, frais_port, commission, total,
                              engagement_acheteur_at, paiement, adresse_livraison, lot_id, prix_annonce)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now(), $18, $19, $20, $21) RETURNING *`,
          [a.id, a.user_id, req.user.id, a.produit_key, a.nom, a.categorie, a.set_extension,
           a.numero_carte, a.etat, a.image_url, part.prix, req.body?.message || null, a.langue,
           mode, part.port, part.commission, part.total, paiement, adresse, lot.id, a.prix])
        ventes.push(v)
        await messageSysteme(db, a.id, req.user.id,
          `Commande passée dans un lot de ${annonces.length} articles (lot n° ${lot.id})`
          + `${pct ? `, avec ${pct} % de réduction` : ''} : ${part.prix.toFixed(2).replace('.', ',')} € pour cet article. `
          + 'Le vendeur confirme chaque article depuis son espace vendeur et les envoie dans un seul colis. '
          + 'Règles de sécurité : le vendeur filme l\'emballage et l\'envoi, l\'acheteur filme l\'ouverture du colis en une seule prise.')
      }
      if (promo) {
        await appliquerRemise(db, promo, req.user.id, ventes)
        const { rows: [maj] } = await db.query('UPDATE lot SET total = total - $2 WHERE id = $1 RETURNING *', [lot.id, promo.remise])
        Object.assign(lot, maj)
      }
      return { lot, ventes, paiement, vente_id: ventes[0].id }
    })
    res.status(201).json(out)
  } catch (err) { fail(res, err, 'Impossible de commander ce lot.') }
})

const VENTE_SELECT = `
  SELECT v.*, a.item_id,
         ve.pseudo AS vendeur_pseudo, ac.pseudo AS acheteur_pseudo, ac.email AS acheteur_email,
         to_jsonb(l.*) - 'ouvert_par' - 'decide_par' AS litige,
         av.note AS avis_note, av.commentaire AS avis_commentaire, av.automatique AS avis_automatique
  FROM vente v
  LEFT JOIN litige l ON l.vente_id = v.id
  LEFT JOIN avis av ON av.vente_id = v.id
  LEFT JOIN annonce a ON a.id = v.annonce_id
  JOIN user_account ve ON ve.id = v.vendeur_id
  JOIN user_account ac ON ac.id = v.acheteur_id`

marketRouter.get('/api/ventes/mes', authMiddleware, async (req, res) => {
  try {
    const [ventes, achats] = await Promise.all([
      pool.query(`${VENTE_SELECT} WHERE v.vendeur_id = $1 ORDER BY v.created_at DESC`, [req.user.id]),
      pool.query(`${VENTE_SELECT} WHERE v.acheteur_id = $1 ORDER BY v.created_at DESC`, [req.user.id]),
    ])
    // L'email de l'acheteur sert au vendeur pour organiser l'envoi ; l'acheteur n'a pas besoin du sien.
    res.json({ ventes: ventes.rows.map((v) => avecLimite(sansAdresse(v))), achats: achats.rows.map(({ acheteur_email, ...v }) => avecLimite(v)), adresse_verification: ADRESSE_VERIFICATION })
  } catch (err) { fail(res, err, 'Impossible de charger tes ventes.') }
})

marketRouter.post('/api/ventes/:id/confirmer', authMiddleware, async (req, res) => {
  try {
    const vente = await inTransaction(async (db) => {
      const { rows } = await db.query(
        `SELECT v.*, a.item_id FROM vente v LEFT JOIN annonce a ON a.id = v.annonce_id
         WHERE v.id = $1 AND v.vendeur_id = $2 FOR UPDATE OF v`,
        [req.params.id, req.user.id]
      )
      const v = rows[0]
      if (!v) throw new HttpError(404, 'Commande introuvable.')
      if (v.statut !== 'en_attente') throw new HttpError(409, 'Cette commande a déjà été traitée.')
      if (v.paiement === 'a_payer') throw new HttpError(409, 'L\'acheteur n\'a pas encore payé : tu pourras confirmer dès que son paiement sera reçu.')
      if (req.body?.engagement_video !== true) throw new HttpError(400, 'Engage-toi à filmer l\'emballage de cet article (règles de sécurité).')

      const upd = await db.query(
        `UPDATE vente SET statut = 'conclue', conclue_at = now(), engagement_vendeur_at = now(),
                etape = CASE WHEN mode_livraison = 'main_propre' THEN NULL ELSE 'envoi_vendeur' END, etape_at = now()
         WHERE id = $1 RETURNING *`, [v.id]
      )
      if (v.annonce_id) {
        await db.query(`UPDATE annonce SET statut = 'vendue', updated_at = now() WHERE id = $1`, [v.annonce_id])
        await messageSysteme(db, v.annonce_id, v.acheteur_id,
          v.mode_livraison === 'main_propre'
            ? 'Vente confirmée : convenez ici d\'un lieu et d\'une heure, et vérifiez l\'article ensemble sur place.'
            : 'Vente confirmée. Le vendeur envoie l\'article au centre de vérification PokeStars, où un expert contrôle '
              + 'son authenticité et son état, sous caméra. S\'il est conforme, PokeStars te l\'expédie et tu reçois le numéro de suivi ici.')
      }
      if (v.item_id) {
        // Vente inscrite dans le journal de l'item : stock et plus-value réalisée suivent.
        const { rows: [tr] } = await db.query(
          `INSERT INTO transaction (item_id, sens, quantite, prix_unitaire) VALUES ($1, 'vente', 1, $2) RETURNING id`,
          [v.item_id, v.prix]
        )
        await db.query('UPDATE vente SET transaction_id = $1 WHERE id = $2', [tr.id, v.id])
        await recomputeItem(v.item_id, db)
      }
      return upd.rows[0]
    })
    res.json(sansAdresse(vente))
  } catch (err) { fail(res, err, 'Impossible de confirmer la vente.') }
})

// Le vendeur refuse, ou l'acheteur se rétracte : l'annonce revient en vente.
marketRouter.post('/api/ventes/:id/annuler', authMiddleware, async (req, res) => {
  try {
    const vente = await inTransaction(async (db) => {
      const { rows } = await db.query(
        `SELECT * FROM vente WHERE id = $1 AND (vendeur_id = $2 OR acheteur_id = $2) FOR UPDATE`,
        [req.params.id, req.user.id]
      )
      const v = rows[0]
      if (!v) throw new HttpError(404, 'Commande introuvable.')
      if (v.statut !== 'en_attente') throw new HttpError(409, 'Cette commande a déjà été traitée.')
      // Lot pas encore payé : un seul paiement pour tous les articles, donc tout
      // le lot est annulé. Une fois payé, chaque article s'annule (et se rembourse) seul.
      let groupe = [v]
      if (v.lot_id && v.paiement === 'a_payer') {
        const { rows: autres } = await db.query(
          `SELECT * FROM vente WHERE lot_id = $1 AND id <> $2 AND statut = 'en_attente' AND paiement = 'a_payer' ORDER BY id FOR UPDATE`,
          [v.lot_id, v.id])
        groupe = [v, ...autres]
      }
      // Commande pas encore payée : rien à rembourser (et la page de paiement Stripe est fermée).
      const solde = await solderSessionAvantAnnulation(v)
      let annulee = null
      for (const x of groupe) {
        const upd = await db.query(
          `UPDATE vente SET statut = 'annulee', paiement = $2, paiement_at = now(),
                  stripe_payment_intent = COALESCE($3, stripe_payment_intent), stripe_charge = COALESCE($4, stripe_charge)
           WHERE id = $1 RETURNING *`, [x.id, solde.paiement, solde.pi || null, solde.charge || null])
        annulee ||= upd.rows[0]
        if (x.annonce_id) {
          await messageSysteme(db, x.annonce_id, x.acheteur_id, groupe.length > 1
            ? `Commande du lot n° ${x.lot_id} annulée : l'article est de nouveau en vente.`
            : 'Commande annulée : l\'article est de nouveau en vente.')
          await db.query(
            `UPDATE annonce SET statut = 'active', updated_at = now() WHERE id = $1 AND statut = 'reservee'`, [x.annonce_id]
          )
        }
      }
      return annulee
    })
    res.json(vente.acheteur_id === req.user.id ? vente : sansAdresse(vente))
  } catch (err) { fail(res, err, 'Impossible d\'annuler la commande.') }
})

// ─── Vérification par PokeStars ──────────────────────────────────────────────
// Toute vente expédiée passe par le centre de vérification :
//   envoi_vendeur ─(le vendeur saisit son numéro de suivi)─▶ vers_centre
//   ─(colis reçu, ouvert sous caméra)─▶ recu ─(contrôle)─▶ verifie ou refuse
//   verifie ─(réexpédition, numéro de suivi)─▶ expedie ─(l'acheteur confirme)─▶ livre
// Un article refusé (contrefaçon, état non conforme) annule la vente : elle sort
// de la Bourse, l'acheteur est remboursé et l'article est renvoyé au vendeur.

export const ETAPES = ['envoi_vendeur', 'vers_centre', 'recu', 'verifie', 'refuse', 'expedie', 'livre']
const SUIVANTES = { vers_centre: ['recu'], recu: ['verifie', 'refuse'], verifie: ['expedie'], expedie: ['livre'] }
export const ADRESSE_VERIFICATION = process.env.ADRESSE_VERIFICATION || ''
const numeroSuivi = (x) => String(x || '').trim().toUpperCase().replace(/\s+/g, '')
const suiviValide = (x) => /^[A-Z0-9-]{8,40}$/.test(x)

// Le vendeur a déposé le colis : il donne son numéro de suivi vers le centre.
marketRouter.post('/api/ventes/:id/expedier', authMiddleware, async (req, res) => {
  try {
    const suivi = numeroSuivi(req.body?.suivi)
    if (!suiviValide(suivi)) throw new HttpError(400, 'Indique le numéro de suivi du colis (8 caractères au moins).')
    const vente = await inTransaction(async (db) => {
      const { rows: [v] } = await db.query('SELECT * FROM vente WHERE id = $1 AND vendeur_id = $2 FOR UPDATE', [req.params.id, req.user.id])
      if (!v) throw new HttpError(404, 'Commande introuvable.')
      if (v.etape !== 'envoi_vendeur') throw new HttpError(409, 'Ce colis a déjà été déclaré.')
      // Obligation de filmer : pas d'envoi déclaré sans la vidéo de l'emballage.
      if (!v.video_emballage) throw new HttpError(409, "Filme l'emballage du colis et envoie la vidéo avant de déclarer l'envoi.")
      const { rows: [u] } = await db.query(
        `UPDATE vente SET etape = 'vers_centre', etape_at = now(), suivi_vendeur = $1 WHERE id = $2 RETURNING *`, [suivi, v.id])
      if (v.annonce_id) await messageSysteme(db, v.annonce_id, v.acheteur_id, 'Le vendeur a expédié l\'article au centre de vérification PokeStars.')
      return u
    })
    await suivreColis(suivi)
    res.json(sansAdresse(vente))
  } catch (err) { fail(res, err, 'Impossible d\'enregistrer l\'envoi.') }
})

// L'acheteur confirme la réception (après avoir filmé l'ouverture).
marketRouter.post('/api/ventes/:id/recu', authMiddleware, async (req, res) => {
  try {
    // Obligation de filmer : un colis expédié se confirme avec la vidéo de son ouverture.
    const { rows: [avant] } = await pool.query('SELECT etape, video_ouverture FROM vente WHERE id = $1 AND acheteur_id = $2', [req.params.id, req.user.id])
    if (avant?.etape === 'expedie' && !avant.video_ouverture) throw new HttpError(409, "Envoie d'abord la vidéo de l'ouverture du colis.")
    const { rows: [v] } = await pool.query(
      `UPDATE vente SET etape = CASE WHEN etape = 'expedie' THEN 'livre' ELSE etape END, etape_at = now(),
              paiement = 'libere', paiement_at = now()
       WHERE id = $1 AND acheteur_id = $2 AND statut = 'conclue' AND paiement = 'bloque'
         AND ((etape = 'expedie' AND video_ouverture IS NOT NULL) OR (etape IS NULL AND mode_livraison = 'main_propre'))
         AND NOT EXISTS (SELECT 1 FROM litige l WHERE l.vente_id = vente.id AND l.statut = 'ouvert')
       RETURNING *`,
      [req.params.id, req.user.id])
    if (!v) throw new HttpError(409, 'Cette commande n\'attend pas de confirmation de réception.')
    if (v.annonce_id) await messageSysteme(pool, v.annonce_id, v.acheteur_id, 'Réception confirmée par l\'acheteur : le paiement a été versé au vendeur.')
    res.json(v)
  } catch (err) { fail(res, err, 'Impossible de confirmer la réception.') }
})

const VERIF_SELECT = `
  SELECT v.*, ve.pseudo AS vendeur_pseudo, ac.pseudo AS acheteur_pseudo, a.photos, v2.pseudo AS verificateur
  FROM vente v
  LEFT JOIN annonce a ON a.id = v.annonce_id
  JOIN user_account ve ON ve.id = v.vendeur_id
  JOIN user_account ac ON ac.id = v.acheteur_id
  LEFT JOIN user_account v2 ON v2.id = v.verifie_par`

// File de travail du centre : colis attendus, à contrôler, à réexpédier.
marketRouter.get('/api/admin/verifications', authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(`${VERIF_SELECT} WHERE v.etape IS NOT NULL ORDER BY v.etape_at DESC NULLS LAST, v.id DESC LIMIT 200`)
    res.json(rows)
  } catch (err) { fail(res, err, 'Impossible de charger les vérifications.') }
})

// Avancer une vente d'une étape : réception, verdict (avec note), réexpédition.
marketRouter.post('/api/admin/ventes/:id/etape', authMiddleware, requireAdmin, async (req, res) => {
  const { etape } = req.body || {}
  const note = String(req.body?.note || '').trim().slice(0, 1000)
  try {
    const vente = await inTransaction(async (db) => {
      const { rows: [v] } = await db.query(
        `SELECT v.*, a.item_id FROM vente v LEFT JOIN annonce a ON a.id = v.annonce_id WHERE v.id = $1 FOR UPDATE OF v`, [req.params.id])
      if (!v) throw new HttpError(404, 'Vente introuvable.')
      if (!(SUIVANTES[v.etape] || []).includes(etape)) throw new HttpError(409, 'Cette étape ne suit pas l\'étape actuelle.')
      if (etape === 'refuse' && !note) throw new HttpError(400, 'Explique le refus (contrefaçon, état non conforme…).')
      let suivi = null
      if (etape === 'expedie') {
        suivi = numeroSuivi(req.body?.suivi)
        if (!suiviValide(suivi)) throw new HttpError(400, 'Indique le numéro de suivi vers l\'acheteur.')
      }
      const { rows: [u] } = await db.query(
        `UPDATE vente SET etape = $1::varchar, etape_at = now(),
                verification_note = CASE WHEN $1::varchar IN ('verifie', 'refuse') THEN NULLIF($2::text, '') ELSE verification_note END,
                verifie_par = CASE WHEN $1::varchar IN ('verifie', 'refuse') THEN $3::integer ELSE verifie_par END,
                suivi_acheteur = COALESCE($4::varchar, suivi_acheteur)
         WHERE id = $5 RETURNING *`, [etape, note, req.user.id, suivi, v.id])

      const dire = (texte) => (v.annonce_id ? messageSysteme(db, v.annonce_id, v.acheteur_id, texte) : null)
      if (etape === 'recu') await dire('Colis reçu au centre de vérification. Il est ouvert et contrôlé sous caméra.')
      if (etape === 'verifie') await dire(`Article vérifié par un expert PokeStars : authentique et conforme à l'annonce.${note ? ` Note : ${note}` : ''}`)
      if (etape === 'expedie') await dire(`PokeStars t'a expédié l'article. Numéro de suivi : ${suivi}. Filme l'ouverture du colis en une seule prise.`)
      if (etape === 'refuse') {
        // La vente n'a pas lieu : hors de la Bourse, stock du vendeur rétabli.
        await db.query(`UPDATE vente SET statut = 'annulee', paiement = 'rembourse', paiement_at = now() WHERE id = $1`, [v.id])
        if (v.annonce_id) await db.query(`UPDATE annonce SET statut = 'retiree', updated_at = now() WHERE id = $1`, [v.annonce_id])
        if (v.transaction_id && v.item_id) {
          await db.query('DELETE FROM transaction WHERE id = $1', [v.transaction_id])
          await recomputeItem(v.item_id, db)
        }
        await dire(`Article refusé par le centre de vérification : ${note}. La vente est annulée, tu es remboursé, et l'article est renvoyé au vendeur.`)
      }
      return u
    })
    if (etape === 'expedie') await suivreColis(vente.suivi_acheteur)
    res.json(vente)
  } catch (err) { fail(res, err, 'Impossible de mettre à jour la vérification.') }
})

// ─── Bourse ──────────────────────────────────────────────────────────────────
// Un produit est coté dès sa première vente conclue. Variation : dernier prix
// comparé à la moyenne des ventes précédentes, ce qui reste lisible même pour
// un produit peu échangé, là où une fenêtre de 24 h serait presque toujours vide.

marketRouter.get('/api/bourse', async (req, res) => {
  try {
    const { rows: produits } = await pool.query(`
      WITH v AS (
        SELECT *, row_number() OVER (PARTITION BY produit_key ORDER BY conclue_at DESC, id DESC) AS rang
        FROM vente WHERE statut = 'conclue' AND langue = '${LANGUE_COTEE}'
      )
      SELECT produit_key,
             (array_agg(nom ORDER BY rang))[1] AS nom,
             (array_agg(categorie ORDER BY rang))[1] AS categorie,
             (array_agg(set_extension ORDER BY rang))[1] AS set_extension,
             (array_agg(numero_carte ORDER BY rang))[1] AS numero_carte,
             (array_agg(image_url ORDER BY rang) FILTER (WHERE image_url IS NOT NULL))[1] AS image_url,
             max(prix) FILTER (WHERE rang = 1) AS dernier,
             avg(prix) FILTER (WHERE rang > 1) AS moyenne_precedente,
             avg(prix) AS moyenne,
             min(prix) AS plus_bas, max(prix) AS plus_haut,
             count(*)::int AS nb_ventes,
             sum(prix) AS volume,
             max(conclue_at) AS derniere_vente,
             (array_agg(prix ORDER BY rang) FILTER (WHERE rang <= 20)) AS historique,
             (SELECT min(prix) FROM annonce a WHERE a.produit_key = v.produit_key AND a.statut = 'active' AND a.langue = '${LANGUE_COTEE}') AS meilleure_offre,
             (SELECT count(*)::int FROM annonce a WHERE a.produit_key = v.produit_key AND a.statut = 'active' AND a.langue = '${LANGUE_COTEE}') AS nb_offres
      FROM v GROUP BY produit_key
      ORDER BY max(conclue_at) DESC`)

    for (const p of produits) {
      p.historique = (p.historique || []).map(Number).reverse()
      p.variation = p.moyenne_precedente ? (p.dernier - p.moyenne_precedente) / p.moyenne_precedente : null
    }

    const { rows: [stats] } = await pool.query(`
      SELECT count(*)::int AS nb_ventes, COALESCE(sum(prix), 0) AS volume,
             count(*) FILTER (WHERE conclue_at > now() - interval '7 days')::int AS nb_ventes_7j,
             COALESCE(sum(prix) FILTER (WHERE conclue_at > now() - interval '7 days'), 0) AS volume_7j,
             count(DISTINCT vendeur_id)::int AS nb_vendeurs
      FROM vente WHERE statut = 'conclue' AND langue = '${LANGUE_COTEE}'`)

    const { rows: recentes } = await pool.query(`
      SELECT v.id, v.nom, v.prix, v.etat, v.produit_key, v.conclue_at, u.pseudo AS vendeur_pseudo
      FROM vente v JOIN user_account u ON u.id = v.vendeur_id
      WHERE v.statut = 'conclue' AND v.langue = '${LANGUE_COTEE}' ORDER BY v.conclue_at DESC LIMIT 15`)

    const { rows: topVendeurs } = await pool.query(`
      SELECT u.id, u.pseudo, count(*)::int AS nb_ventes, sum(v.prix) AS volume
      FROM vente v JOIN user_account u ON u.id = v.vendeur_id
      WHERE v.statut = 'conclue' AND v.langue = '${LANGUE_COTEE}'
      GROUP BY u.id, u.pseudo ORDER BY sum(v.prix) DESC LIMIT 5`)

    // PokéIndex et variations par période : calculés en JS sur l'historique complet.
    const { rows: historique } = await pool.query(`
      SELECT produit_key, prix, conclue_at FROM vente
      WHERE statut = 'conclue' AND langue = '${LANGUE_COTEE}' ORDER BY conclue_at ASC, id ASC`)
    const pokeindex = calculerIndice(historique)
    const parProduit = new Map()
    for (const v of historique) {
      if (!parProduit.has(v.produit_key)) parProduit.set(v.produit_key, [])
      parProduit.get(v.produit_key).push(v)
    }
    for (const p of produits) Object.assign(p, variationsProduit(parProduit.get(p.produit_key) || []))

    // Sentiment : part des produits en hausse sur 7 jours (à défaut, depuis la vente précédente).
    const sentiment = { hausses: 0, baisses: 0, stables: 0 }
    for (const p of produits) {
      const v = p.variation_7j ?? p.variation
      if (v === null || v === undefined) continue
      if (v > 0.005) sentiment.hausses++
      else if (v < -0.005) sentiment.baisses++
      else sentiment.stables++
    }
    const variationDe = new Map(produits.map((p) => [p.produit_key, p.variation]))
    for (const r of recentes) r.variation = variationDe.get(r.produit_key) ?? null

    res.json({ produits, stats, recentes, topVendeurs, pokeindex, sentiment })
  } catch (err) { fail(res, err, 'Impossible de charger la Bourse.') }
})

marketRouter.get('/api/bourse/produit', async (req, res) => {
  const key = String(req.query.key || '')
  if (!key) return res.status(400).json({ error: 'Produit manquant.' })
  try {
    const [ventes, offres] = await Promise.all([
      pool.query(
        `SELECT v.id, v.nom, v.categorie, v.set_extension, v.numero_carte, v.etat, v.image_url, v.prix, v.conclue_at,
                u.pseudo AS vendeur_pseudo
         FROM vente v JOIN user_account u ON u.id = v.vendeur_id
         WHERE v.produit_key = $1 AND v.statut = 'conclue' AND v.langue = '${LANGUE_COTEE}' ORDER BY v.conclue_at ASC, v.id ASC`, [key]),
      pool.query(`${ANNONCE_SELECT} WHERE a.produit_key = $1 AND a.statut = 'active' AND a.langue = '${LANGUE_COTEE}' ORDER BY a.prix ASC`, [key]),
    ])
    if (!ventes.rows.length && !offres.rows.length) return res.status(404).json({ error: 'Produit introuvable.' })
    res.json({ ventes: ventes.rows, offres: offres.rows })
  } catch (err) { fail(res, err, 'Impossible de charger ce produit.') }
})
