// Remplit le code officiel imprimé (« BKT », « MEW »…) de chaque extension,
// depuis TCGdex, à partir de son code TCGdex (« xy8 »). Sans danger : ne fait
// que compléter la colonne extension.code_officiel. À relancer après
// server/fetch-blocks.js, qui recrée la table extension.
//
//   node --env-file=.env server/dev/codes-extensions.mjs
import { pool } from '../db.js'

await pool.query('ALTER TABLE extension ADD COLUMN IF NOT EXISTS code_officiel varchar(12)')
const { rows } = await pool.query(`SELECT id, nom, code FROM extension WHERE code IS NOT NULL ORDER BY id`)
let ok = 0
const absents = []
for (const e of rows) {
  try {
    const r = await fetch(`https://api.tcgdex.net/v2/fr/sets/${encodeURIComponent(e.code)}`, { signal: AbortSignal.timeout(20000) })
    const s = r.ok ? await r.json() : null
    const code = s?.abbreviation?.official || s?.tcgOnline || null
    if (code) { await pool.query('UPDATE extension SET code_officiel = $2 WHERE id = $1', [e.id, String(code).slice(0, 12)]); ok++ }
    else absents.push(`${e.nom} (${e.code})`)
  } catch { absents.push(`${e.nom} (${e.code})`) }
}
console.log(`${ok} extensions sur ${rows.length} ont maintenant leur code officiel.`)
if (absents.length) console.log(`Sans code chez TCGdex (${absents.length}) : ${absents.join(', ')}`)
await pool.end()
