// Base PostgreSQL locale pour développer sans installer PostgreSQL ni Docker.
//
//   npm run base-locale      (à laisser tourner, puis npm run server et npm run dev)
//
// Au premier lancement : crée la base dans .base-locale/, écrit un .env s'il
// n'existe pas, crée toutes les tables, remplit le catalogue (scripts seed-*),
// les extensions et le Pokédex depuis les API publiques, puis ajoute des
// comptes, une collection, des annonces et des ventes de démonstration.
// Les lancements suivants redémarrent simplement la base existante.
//
// Pour repartir de zéro : arrêter le script et supprimer le dossier .base-locale/.
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import 'dotenv/config'
import EmbeddedPostgres from 'embedded-postgres'

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const DOSSIER = path.join(RACINE, '.base-locale')
const ENV = path.join(RACINE, '.env')
// Port de la base : PGPORT du .env (5432 par défaut). À changer quand un autre
// PostgreSQL occupe déjà 5432 sur la machine (service Windows, par exemple).
const PORT = Number(process.env.PGPORT) || 5432
const MDP_BASE = 'postgres'

// Comptes de démonstration (base locale uniquement). Mot de passe commun à tous.
export const MDP_DEMO = 'demo1234'
const COMPTES = [
  { email: 'sacha@demo.test', pseudo: 'Sacha', vendeur: true, ville: 'Lyon', bio: 'Collectionneur depuis Set de Base. Envoi suivi, carte en sleeve et toploader.' },
  { email: 'ondine@demo.test', pseudo: 'Ondine', vendeur: true, ville: 'Marseille', bio: 'Spécialiste des produits scellés.' },
  { email: 'pierre@demo.test', pseudo: 'Pierre', vendeur: false },
]

const log = (...a) => console.log('[base locale]', ...a)

function ecrireEnv() {
  if (fs.existsSync(ENV)) {
    log(`.env existant conservé : vérifie qu'il pointe sur localhost:${PORT}, base pokemon, utilisateur postgres.`)
    return
  }
  const base = fs.existsSync(path.join(RACINE, '.env.example')) ? fs.readFileSync(path.join(RACINE, '.env.example'), 'utf8') : ''
  const lignes = base
    .replace(/^PGHOST=.*$/m, 'PGHOST=localhost')
    .replace(/^PGPORT=.*$/m, `PGPORT=${PORT}`)
    .replace(/^PGDATABASE=.*$/m, 'PGDATABASE=pokemon')
    .replace(/^PGUSER=.*$/m, 'PGUSER=postgres')
    .replace(/^PGPASSWORD=.*$/m, `PGPASSWORD=${MDP_BASE}`)
  fs.writeFileSync(ENV, `${lignes.trim()}\n\n# Signature des sessions (base locale)\nJWT_SECRET=${crypto.randomBytes(24).toString('hex')}\n`)
  log('.env créé pour la base locale.')
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key varchar(100) PRIMARY KEY, value text, updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS referentiel (
  id serial PRIMARY KEY, nom varchar(255) NOT NULL UNIQUE, reference varchar(100), categorie varchar(100),
  source varchar(50) DEFAULT 'hermes-agent', origine varchar(255), annee integer, date_sortie date,
  image_url text, logo_url text, tcg_set_id varchar(50), created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS item (
  id serial PRIMARY KEY, user_id integer REFERENCES user_account(id) ON DELETE CASCADE,
  nom varchar(255), prix_achat numeric(10,2) DEFAULT 0, cote_actuelle numeric(10,2) DEFAULT 0, image text,
  quantite integer DEFAULT 1, type varchar(20), etat varchar(50), set_extension varchar(150), numero_carte varchar(20));
CREATE TABLE IF NOT EXISTS pokemon (id integer PRIMARY KEY, name text, name_fr text, sprite text, types jsonb, stats jsonb, updated_at timestamptz);
CREATE TABLE IF NOT EXISTS carte (
  id varchar(60) PRIMARY KEY, pokemon_id integer, name text, number text, image text, set_name text, set_series text,
  series_id text, release_date text, edition text, has_first_edition boolean DEFAULT false,
  source varchar(50), origine varchar(255), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS bloc (id serial PRIMARY KEY, nom text UNIQUE, ordre integer);
CREATE TABLE IF NOT EXISTS extension (id serial PRIMARY KEY, nom text UNIQUE, bloc text, bloc_id integer REFERENCES bloc(id), code text, ordre integer);
CREATE TABLE IF NOT EXISTS societe_gradation (id serial PRIMARY KEY, nom text UNIQUE);
INSERT INTO societe_gradation (nom) VALUES ('PSA'), ('PCA'), ('CGC'), ('BGS'), ('Collect Aura'), ('SFG') ON CONFLICT DO NOTHING;
`

// Lance un script du projet avec les variables du .env, comme le ferait npm.
function lancer(fichier, args = []) {
  const r = spawnSync(process.execPath, [fichier, ...args], { cwd: RACINE, stdio: 'inherit' })
  if (r.status !== 0) log(`${fichier} a échoué (code ${r.status}), on continue.`)
}

async function json(url) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`)
  return r.json()
}

async function enParallele(liste, n, fn) {
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < liste.length) { const k = i++; await fn(liste[k], k) }
  }))
}

// Extensions : blocs et sets en français depuis TCGdex (remplace fetch-blocks.js,
// qui dépend de l'agent Hermes sur VPS).
async function remplirExtensions(pool) {
  const series = await json('https://api.tcgdex.net/v2/fr/series')
  let ordreBloc = series.length
  for (const s of series) {
    if (s.id === 'tcgp') continue
    const detail = await json(`https://api.tcgdex.net/v2/fr/series/${s.id}`).catch(() => null)
    if (!detail?.sets?.length) continue
    const { rows: [b] } = await pool.query(
      'INSERT INTO bloc (nom, ordre) VALUES ($1, $2) ON CONFLICT (nom) DO UPDATE SET ordre = $2 RETURNING id',
      [s.name, ordreBloc--]
    )
    for (const [k, set] of detail.sets.entries()) {
      await pool.query(
        `INSERT INTO extension (nom, bloc, bloc_id, code, ordre) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (nom) DO NOTHING`, [set.name, s.name, b.id, set.id, detail.sets.length - k]
      )
    }
  }
  const { rows: [n] } = await pool.query('SELECT count(*)::int AS n FROM extension')
  log(`${n.n} extensions.`)
}

// Pokédex complet, au même format que le serveur (évite une minute d'attente au premier affichage).
async function remplirPokedex(pool) {
  const { results } = await json('https://pokeapi.co/api/v2/pokemon?limit=1350')
  let faits = 0
  await enParallele(results, 24, async (p) => {
    try {
      const d = await json(p.url)
      const sp = await json(d.species.url).catch(() => null)
      const fr = sp?.names?.find((x) => x.language.name === 'fr')?.name || null
      const sprite = d.id <= 1025
        ? `https://assets.pokemon.com/assets/cms2/img/pokedex/full/${String(d.id).padStart(3, '0')}.png`
        : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${d.id}.png`
      await pool.query(
        `INSERT INTO pokemon (id, name, name_fr, sprite, types, stats, updated_at) VALUES ($1,$2,$3,$4,$5,$6,now())
         ON CONFLICT (id) DO NOTHING`,
        [d.id, d.name, fr, sprite, JSON.stringify(d.types.map((t) => t.type.name)),
         JSON.stringify(d.stats.map((s) => ({ name: s.stat.name, value: s.base_stat })))]
      )
    } catch {}
    if (++faits % 150 === 0) log(`Pokédex : ${faits} / ${results.length}`)
  })
}

const img = (serie, set, n) => `https://assets.tcgdex.net/fr/${serie}/${set}/${n}/high.png`

// Produits de démo : [nom, catégorie, extension, numéro, image, prix de départ, dérive par vente]
const PRODUITS = [
  ['Dracaufeu ex', 'Carte', '151', '199', img('sv', 'sv03.5', 199), 118, 0.035],
  ['Mew ex', 'Carte', '151', '205', img('sv', 'sv03.5', 205), 22, -0.03],
  ['Pikachu ex', 'Carte', 'Évolutions Prismatiques', '179', img('sv', 'sv08.5', 179), 95, 0.05],
  ['Évoli ex', 'Carte', 'Évolutions Prismatiques', '167', img('sv', 'sv08.5', 167), 70, 0.012],
  ['Florizarre ex', 'Carte', '151', '182', img('sv', 'sv03.5', 182), 34, -0.02],
  ['Tortank ex', 'Carte', '151', '184', img('sv', 'sv03.5', 184), 38, 0.02],
  ['ETB Évolutions Prismatiques', 'ETB', 'Évolutions Prismatiques', null, null, 89, -0.025],
  ['Display 151', 'Display', '151', null, null, 260, 0.018],
  ['UPC Sulfura ex Team Rocket', 'Coffret', null, null, '/images/upc-sulfura-ex-team-rocket.jpg', 129, 0.03],
  ['UPC Amphinobi ex', 'Coffret', null, null, '/images/upc-amphinobi-ex.jpg', 115, -0.015],
]

async function remplirDemo(pool) {
  const { hashPassword } = await import('../auth.js')
  const { produitKey } = await import('../marketplace.js')
  const hash = await hashPassword(MDP_DEMO)
  const ids = {}
  for (const c of COMPTES) {
    const { rows: [u] } = await pool.query(
      `INSERT INTO user_account (email, password_hash, pseudo, is_vendeur, vendeur_depuis, vendeur_ville, vendeur_bio)
       VALUES ($1,$2,$3,$4, CASE WHEN $4 THEN now() - interval '60 days' END, $5, $6)
       ON CONFLICT (email) DO UPDATE SET pseudo = $3 RETURNING id`,
      [c.email, hash, c.pseudo, c.vendeur, c.ville || null, c.bio || null]
    )
    ids[c.pseudo] = u.id
  }

  // Historique de ventes conclues, étalé sur 30 jours, pour remplir la Bourse.
  let graine = 11
  const alea = () => (graine = (graine * 9301 + 49297) % 233280) / 233280
  const vendeurs = [ids.Sacha, ids.Ondine]
  const derniers = {}
  for (const [nom, categorie, set_extension, numero_carte, image_url, base, derive] of PRODUITS) {
    const key = produitKey({ nom, categorie, set_extension, numero_carte })
    const n = 5 + Math.floor(alea() * 7)
    let prix = base
    for (let k = 0; k < n; k++) {
      prix = Math.max(1, prix * (1 + derive + (alea() - 0.5) * 0.08))
      const jours = 29 - Math.floor((k / n) * 29)
      await pool.query(
        `INSERT INTO vente (vendeur_id, acheteur_id, produit_key, nom, categorie, set_extension, numero_carte, etat, image_url, prix, statut, created_at, conclue_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'conclue', now() - make_interval(days => $11) - interval '5 hours', now() - make_interval(days => $11))`,
        [vendeurs[k % 2], ids.Pierre, key, nom, categorie, set_extension, numero_carte,
         categorie === 'Carte' ? 'Near Mint' : 'Neuf scellé', image_url, prix.toFixed(2), jours]
      )
    }
    derniers[nom] = prix
  }

  // Collection de Sacha : chaque article naît d'un achat, comme dans l'appli.
  const { recomputeItem } = await import('../recompute.js')
  const collection = [
    ['Dracaufeu ex', 'carte', 2, 85], ['Mew ex', 'carte', 1, 18], ['Pikachu ex', 'carte', 1, 60],
    ['Évoli ex', 'carte', 3, 45], ['ETB Évolutions Prismatiques', 'scelle', 2, 55], ['Display 151', 'scelle', 1, 180],
  ]
  const items = {}
  for (const [nom, type, qte, achat] of collection) {
    const p = PRODUITS.find((x) => x[0] === nom)
    const { rows: [it] } = await pool.query(
      `INSERT INTO item (user_id, nom, prix_achat, cote_actuelle, image, quantite, type, etat, set_extension, numero_carte)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [ids.Sacha, nom, achat, derniers[nom].toFixed(2), p[4], qte, type, type === 'carte' ? 'Near Mint' : 'Neuf scellé', p[2], p[3]]
    )
    await pool.query(
      `INSERT INTO transaction (item_id, sens, quantite, prix_unitaire, date_operation) VALUES ($1, 'achat', $2, $3, CURRENT_DATE - 90)`,
      [it.id, qte, achat]
    )
    await recomputeItem(it.id)
    items[nom] = it.id
  }

  // Annonces en ligne : certaines issues de la collection de Sacha, d'autres d'Ondine.
  const annonce = async (vendeur, nom, prix, itemId = null, description = null) => {
    const [, categorie, set_extension, numero_carte, image_url] = PRODUITS.find((x) => x[0] === nom)
    const { rows: [a] } = await pool.query(
      `INSERT INTO annonce (user_id, item_id, nom, categorie, etat, set_extension, numero_carte, prix, description, image_url, produit_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [vendeur, itemId, nom, categorie, categorie === 'Carte' ? 'Near Mint' : 'Neuf scellé', set_extension, numero_carte,
       prix.toFixed(2), description, image_url, produitKey({ nom, categorie, set_extension, numero_carte })]
    )
    return a
  }
  await annonce(ids.Sacha, 'Dracaufeu ex', derniers['Dracaufeu ex'] * 0.97, items['Dracaufeu ex'], 'Sortie de booster, directement mise sous protection.')
  await annonce(ids.Sacha, 'Évoli ex', derniers['Évoli ex'] * 1.05, items['Évoli ex'])
  await annonce(ids.Sacha, 'ETB Évolutions Prismatiques', derniers['ETB Évolutions Prismatiques'] * 1.02, items['ETB Évolutions Prismatiques'])
  const aPika = await annonce(ids.Sacha, 'Pikachu ex', derniers['Pikachu ex'] * 0.99, items['Pikachu ex'])
  await annonce(ids.Ondine, 'Display 151', derniers['Display 151'] * 0.95, null, 'Display scellé, film d\'origine intact.')
  await annonce(ids.Ondine, 'UPC Sulfura ex Team Rocket', derniers['UPC Sulfura ex Team Rocket'] * 1.04)
  await annonce(ids.Ondine, 'Mew ex', derniers['Mew ex'] * 0.9)
  await annonce(ids.Ondine, 'Tortank ex', derniers['Tortank ex'] * 1.1)
  const aFlori = await annonce(ids.Ondine, 'Florizarre ex', derniers['Florizarre ex'])

  // Une commande en attente pour Sacha (Pierre achète son Pikachu) et un achat en cours de Sacha.
  const commander = async (a, acheteur, message) => {
    await pool.query(`UPDATE annonce SET statut = 'reservee' WHERE id = $1`, [a.id])
    await pool.query(
      `INSERT INTO vente (annonce_id, vendeur_id, acheteur_id, produit_key, nom, categorie, set_extension, numero_carte, etat, image_url, prix, message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [a.id, a.user_id, acheteur, a.produit_key, a.nom, a.categorie, a.set_extension, a.numero_carte, a.etat, a.image_url, a.prix, message]
    )
  }
  await commander(aPika, ids.Pierre, 'Bonjour, remise en main propre possible sur Lyon ?')
  await commander(aFlori, ids.Sacha, 'Envoi suivi s\'il te plaît.')
  log('Données de démo ajoutées.')
}

// ── Réparation d'une base mal arrêtée ───────────────────────────────────────
// Si la fenêtre a été fermée brutalement, un processus postgres orphelin peut
// garder le port ouvert sans plus répondre, et un ancien verrou (postmaster.pid)
// peut rester. Avant de démarrer : base saine → on ne touche à rien ; base
// bloquée → on arrête les postgres de ce projet et on retire le verrou.
async function baseRepond() {
  const { default: pgLib } = await import('pg')
  const c = new pgLib.Client({ host: 'localhost', port: PORT, user: 'postgres', password: MDP_BASE, database: 'postgres', connectionTimeoutMillis: 4000 })
  try { await c.connect(); await c.query('SELECT 1'); await c.end(); return true } catch { c.end().catch(() => {}); return false }
}
function portOccupe() {
  return new Promise((ok) => {
    const s = net.connect({ host: '127.0.0.1', port: PORT })
    s.once('connect', () => { s.destroy(); ok(true) })
    s.once('error', () => ok(false))
  })
}
function processusVivant(pid) { try { process.kill(pid, 0); return true } catch { return false } }

async function nettoyerAncienneBase() {
  const verrou = path.join(DOSSIER, 'postmaster.pid')
  const pidVerrou = fs.existsSync(verrou) ? Number(fs.readFileSync(verrou, 'utf8').split(/\r?\n/)[0]) || 0 : 0
  if (await portOccupe()) {
    if (await baseRepond()) return 'deja-lancee'
    log(`Le port ${PORT} est pris par une base qui ne répond plus : arrêt de ses processus.`)
    if (process.platform === 'win32') {
      // Le processus principal mort reste propriétaire du port ; ses enfants
      // orphelins gardent la connexion ouverte. On arrête exactement ceux-là :
      // le propriétaire du port, le PID du verrou de cette base, et leurs enfants.
      const script = `
        $ids = @(${pidVerrou}) + @((Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue).OwningProcess) | Where-Object { $_ -gt 0 } | Select-Object -Unique
        Get-CimInstance Win32_Process -Filter "Name='postgres.exe'" | Where-Object { $ids -contains $_.ParentProcessId -or $ids -contains $_.ProcessId } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
        foreach ($i in $ids) { Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }`
      spawnSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore' })
    } else if (pidVerrou) {
      spawnSync('pkill', ['-P', String(pidVerrou)], { stdio: 'ignore' })
      try { process.kill(pidVerrou, 'SIGKILL') } catch {}
    }
    for (let i = 0; i < 10 && (await portOccupe()); i++) await new Promise((r) => setTimeout(r, 500))
    if (await portOccupe()) log(`Le port ${PORT} est toujours pris : ferme l'autre PostgreSQL ou redémarre l'ordinateur.`)
  }
  if (fs.existsSync(verrou) && (!pidVerrou || !processusVivant(pidVerrou))) { fs.rmSync(verrou, { force: true }); log('Ancien verrou retiré.') }
  return 'propre'
}

async function main() {
  ecrireEnv()
  if (fs.existsSync(path.join(DOSSIER, 'PG_VERSION')) && (await nettoyerAncienneBase()) === 'deja-lancee') {
    log(`Déjà lancée sur localhost:${PORT} et elle répond : rien à faire.`)
    return
  }
  const premiereFois = !fs.existsSync(path.join(DOSSIER, 'PG_VERSION'))
  const pg = new EmbeddedPostgres({
    databaseDir: DOSSIER, user: 'postgres', password: MDP_BASE, port: PORT, persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {}, onError: () => {},
  })
  if (premiereFois) { log('Création de la base…'); await pg.initialise() }
  try {
    await pg.start()
  } catch (err) {
    log(`Démarrage impossible : le port ${PORT} est peut-être déjà pris par un autre PostgreSQL.`)
    throw err
  }

  const arreter = async () => { log('Arrêt…'); await pg.stop().catch(() => {}); process.exit(0) }
  process.on('SIGINT', arreter)
  process.on('SIGTERM', arreter)
  process.on('SIGHUP', arreter)       // fenêtre fermée (Windows)
  if (process.platform === 'win32') process.on('SIGBREAK', arreter)

  if (premiereFois) {
    await pg.createDatabase('pokemon')
    // Les modules du serveur lisent le .env au chargement : on les importe après l'avoir écrit.
    const { pool } = await import('../db.js')
    await pool.query(fs.readFileSync(path.join(RACINE, 'server/seed-auth.sql'), 'utf8'))
    await pool.query(SCHEMA)
    lancer('server/migrate.js')
    const { ensureMarketTables } = await import('../marketplace.js')
    const { ensureCartesTables } = await import('../cartes.js')
    await ensureMarketTables()
    await ensureCartesTables()

    log('Catalogue (scripts seed-*)…')
    for (const f of fs.readdirSync(path.join(RACINE, 'server')).filter((f) => /^seed-.*\.js$/.test(f)).sort()) {
      lancer(`server/${f}`)
    }
    log('Extensions depuis TCGdex…')
    await remplirExtensions(pool).catch((e) => log('Extensions :', e.message))
    log('Pokédex depuis PokéAPI (une minute environ)…')
    await remplirPokedex(pool).catch((e) => log('Pokédex :', e.message))
    await remplirDemo(pool)
    await pool.end()
  }

  log(`Prête sur localhost:${PORT}. Laisse cette fenêtre ouverte, puis lance « npm run server » et « npm run dev ».`)
  log(`Comptes de démo (mot de passe « ${MDP_DEMO} ») : ${COMPTES.map((c) => c.email).join(', ')}`)
}

main().catch((err) => { console.error(err); process.exit(1) })
