// Inventaire de la base (tables, nombre de lignes, taille) : node --env-file=.env server/dev/etat-base.cjs
const pg = require(require('path').join(__dirname, '..', '..', 'node_modules', 'pg'))
;(async () => {
  const c = new pg.Client(); await c.connect()
  const { rows: [t] } = await c.query('SELECT pg_size_pretty(pg_database_size(current_database())) AS taille')
  const { rows } = await c.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`)
  const out = []
  for (const r of rows) { const { rows: [n] } = await c.query(`SELECT count(*)::int AS n FROM "${r.table_name}"`); out.push(`${r.table_name}=${n.n}`) }
  console.log('taille', t.taille, '|', rows.length, 'tables'); console.log(out.join(' '))
  await c.end()
})().catch((e) => { console.error(e.message); process.exit(1) })
