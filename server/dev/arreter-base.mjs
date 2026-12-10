// Arrête proprement la base locale lancée en arrière-plan par « npm run demarrer ».
//
//   npm run arreter-base
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const racine = fileURLToPath(new URL('../../', import.meta.url))
const bin = fs.readdirSync(`${racine}node_modules/@embedded-postgres`)
  .map((d) => `${racine}node_modules/@embedded-postgres/${d}/native/bin/pg_ctl${process.platform === 'win32' ? '.exe' : ''}`)
  .find((f) => fs.existsSync(f))
if (!bin) { console.error('pg_ctl introuvable : lance « npm install ».'); process.exit(1) }
const r = spawnSync(bin, ['-D', `${racine}.base-locale`, 'stop', '-m', 'fast'], { stdio: 'inherit' })
process.exit(r.status ?? 0)
