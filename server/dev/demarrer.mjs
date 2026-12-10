// Lance tout PokeStars en une commande, dans l'ordre :
//
//   npm run demarrer
//
// 1. la base locale (si elle ne tourne pas déjà), puis attend qu'elle réponde ;
// 2. l'API (port 3001) ;
// 3. le site (port 5173).
// Un service qui répond déjà n'est pas relancé. La base tourne en arrière-plan,
// détachée : fermer cette fenêtre ne l'arrête pas (journal dans
// .base-locale.log, arrêt avec « npm run arreter-base »). L'API et le site,
// eux, s'arrêtent avec la fenêtre ou Ctrl+C.
import 'dotenv/config'
import { spawn } from 'node:child_process'
import net from 'node:net'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const racine = new URL('../../', import.meta.url)

function portOuvert(port) {
  return new Promise((ok) => {
    const s = net.connect({ host: '127.0.0.1', port })
    s.once('connect', () => { s.destroy(); ok(true) })
    s.once('error', () => ok(false))
  })
}

async function attendrePort(port, nom, secondes = 120) {
  for (let i = 0; i < secondes; i++) {
    if (await portOuvert(port)) return true
    await new Promise((r) => setTimeout(r, 1000))
  }
  console.error(`[${nom}] ne répond toujours pas sur le port ${port} après ${secondes} s.`)
  return false
}

// Base détachée : processus indépendant de cette fenêtre, sortie dans un fichier.
function lancerDetache(nom, couleur, args) {
  const journal = fileURLToPath(new URL('.base-locale.log', racine))
  const fd = fs.openSync(journal, 'a')
  const p = spawn(process.execPath, args, { cwd: racine, detached: true, windowsHide: true, stdio: ['ignore', fd, fd], env: process.env })
  p.unref()
  console.log(`\x1b[${couleur}m[${nom}]\x1b[0m lancée en arrière-plan (journal : .base-locale.log)`)
}

const enfants = []
function lancer(nom, couleur, commande, args) {
  // Sous Windows, npx est un script .cmd : il faut passer par le shell, avec
  // une seule chaîne de commande (les arguments ici n'ont pas d'espaces).
  const p = process.platform === 'win32'
    ? spawn([commande, ...args].join(' '), { cwd: racine, shell: true, env: process.env })
    : spawn(commande, args, { cwd: racine, env: process.env })
  const prefixe = `\x1b[${couleur}m[${nom}]\x1b[0m `
  const relayer = (flux, sortie) => {
    let reste = ''
    flux.on('data', (d) => {
      const lignes = (reste + d.toString()).split(/\r?\n/)
      reste = lignes.pop()
      for (const l of lignes) if (l.trim()) sortie.write(prefixe + l + '\n')
    })
  }
  relayer(p.stdout, process.stdout)
  relayer(p.stderr, process.stderr)
  p.on('exit', (code) => console.log(`${prefixe}arrêté${code ? ` (code ${code})` : ''}`))
  enfants.push(p)
  return p
}

function toutArreter() {
  for (const p of enfants) {
    if (p.exitCode !== null) continue
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'])
    else p.kill('SIGINT')
  }
  setTimeout(() => process.exit(0), 1500)
}
process.on('SIGINT', toutArreter)
process.on('SIGTERM', toutArreter)
process.on('SIGHUP', toutArreter)       // fenêtre fermée (Windows)

const services = [
  { nom: 'base', couleur: '35', port: Number(process.env.PGPORT) || 5432, cmd: 'node', args: ['server/dev/base-locale.mjs'], attente: 120 },
  { nom: 'api', couleur: '36', port: 3001, cmd: 'node', args: ['server/index.js'], attente: 60 },
  { nom: 'site', couleur: '33', port: 5173, cmd: 'npx', args: ['vite'], attente: 60 },
]

// Port ouvert ne suffit pas pour la base : un processus orphelin peut le tenir
// sans répondre. base-locale sait alors la réparer, on le lance dans ce cas.
async function dejaLance(s) {
  if (!(await portOuvert(s.port))) return false
  if (s.nom !== 'base') return true
  const { default: pg } = await import('pg')
  const c = new pg.Client({ host: 'localhost', port: Number(process.env.PGPORT) || 5432, user: 'postgres', password: process.env.PGPASSWORD || 'postgres', database: 'postgres', connectionTimeoutMillis: 4000 })
  try { await c.connect(); await c.end(); return true } catch { c.end().catch(() => {}); return false }
}

for (const s of services) {
  // Base dont le port est ouvert mais qui ne répond pas encore : elle se répare
  // peut-être après un arrêt brutal. On lui laisse 60 s avant de la croire
  // bloquée ; en lancer une seconde par-dessus les arrêtait toutes les deux.
  if (s.nom === 'base' && (await portOuvert(s.port)) && !(await dejaLance(s))) {
    console.log(`\x1b[${s.couleur}m[${s.nom}]\x1b[0m port ouvert, la base démarre : attente…`)
    for (let i = 0; i < 60 && !(await dejaLance(s)); i++) await new Promise((r) => setTimeout(r, 1000))
  }
  if (await dejaLance(s)) {
    console.log(`\x1b[${s.couleur}m[${s.nom}]\x1b[0m déjà lancé sur le port ${s.port}, gardé tel quel.`)
    continue
  }
  if (s.nom === 'base') lancerDetache(s.nom, s.couleur, s.args)
  else lancer(s.nom, s.couleur, s.cmd, s.args)
  if (!(await attendrePort(s.port, s.nom, s.attente))) {
    if (s.nom === 'base') console.error('Regarde .base-locale.log pour la cause.')
    toutArreter(); break
  }
  // Port ouvert ne veut pas dire base prête : après un arrêt brutal (PC éteint),
  // elle se répare d'abord (« not yet accepting connections ») et l'API, lancée
  // trop tôt, échouait à son démarrage. On attend qu'elle accepte une connexion.
  if (s.nom === 'base') {
    let prete = false
    for (let i = 0; i < s.attente && !prete; i++) {
      prete = await dejaLance(s)
      if (!prete) await new Promise((r) => setTimeout(r, 1000))
    }
    if (!prete) { console.error('[base] ouverte mais ne répond pas. Regarde .base-locale.log pour la cause.'); toutArreter(); break }
  }
}
console.log('\n\x1b[32mPokeStars est prêt : http://localhost:5173\x1b[0m  (Ctrl+C pour tout arrêter)\n')
