// Base PostgreSQL du site en ligne (VPS), sans installation système :
// lancée par le service systemd « pokestars-base » (voir server/prod/README.md).
//
// Au premier lancement : crée la base dans BASE_DOSSIER puis la base « pokemon ».
// Si IMPORT_SQL désigne un fichier, il est chargé une seule fois (copie de la
// base locale), puis renommé en .importe.
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import 'dotenv/config'
import EmbeddedPostgres from 'embedded-postgres'

const DOSSIER = process.env.BASE_DOSSIER || path.join(process.env.HOME || '.', 'pokestars-base')
const PORT = Number(process.env.PGPORT) || 5440
const log = (...a) => console.log('[base]', ...a)

const base = new EmbeddedPostgres({
  databaseDir: DOSSIER,
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD,
  port: PORT,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C.UTF-8'],
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
})

const neuve = !fs.existsSync(path.join(DOSSIER, 'PG_VERSION'))
if (neuve) { log('Création de la base dans', DOSSIER); await base.initialise() }
await base.start()
log(`PostgreSQL démarré sur 127.0.0.1:${PORT}`)
if (neuve) await base.createDatabase(process.env.PGDATABASE || 'pokemon')

const sql = process.env.IMPORT_SQL
if (sql && fs.existsSync(sql)) {
  log('Import de', sql)
  const client = new pg.Client({ host: '127.0.0.1', port: PORT, user: process.env.PGUSER || 'postgres', password: process.env.PGPASSWORD, database: process.env.PGDATABASE || 'pokemon' })
  await client.connect()
  await client.query(fs.readFileSync(sql, 'utf8'))
  await client.end()
  fs.renameSync(sql, `${sql}.importe`)
  log('Import terminé.')
}

const arreter = async () => { log('Arrêt…'); await base.stop(); process.exit(0) }
process.on('SIGTERM', arreter)
process.on('SIGINT', arreter)
setInterval(() => {}, 1 << 30)
