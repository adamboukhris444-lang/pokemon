// Copie des données d'une base PokeStars vers une autre (ex. : pokestars.fr → local).
//
//   node --env-file=.env server/dev/copie-base.cjs export fichier.json   (lecture seule)
//   node --env-file=.env server/dev/copie-base.cjs import fichier.json   (REMPLACE toutes les données)
//
// export : chaque table du schéma public est lue en JSON (types gardés tels quels).
// import : en une seule transaction, toutes les tables sont vidées puis
// remplies avec le contenu du fichier ; les compteurs (serial) sont recalés.
// En cas d'erreur, rien n'est changé (annulation de la transaction).
const fs = require('fs')
const path = require('path')
const pg = require(path.join(__dirname, '..', '..', 'node_modules', 'pg'))

const [mode, fichier] = process.argv.slice(2)
if (!['export', 'import'].includes(mode) || !fichier) {
  console.error('Usage : copie-base.cjs export|import fichier.json'); process.exit(1)
}

;(async () => {
  const c = new pg.Client(); await c.connect()
  const { rows: tables } = await c.query(`SELECT table_name AS t FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`)

  if (mode === 'export') {
    const out = { le: new Date().toISOString(), base: process.env.PGDATABASE, tables: {} }
    for (const { t } of tables) {
      const { rows: [r] } = await c.query(`SELECT COALESCE(json_agg(x), '[]'::json) AS lignes FROM "${t}" x`)
      out.tables[t] = r.lignes
    }
    fs.writeFileSync(fichier, JSON.stringify(out))
    console.log(`Export : ${tables.length} tables, ${Object.values(out.tables).reduce((n, l) => n + l.length, 0)} lignes → ${fichier}`)
  } else {
    const data = JSON.parse(fs.readFileSync(fichier, 'utf8'))
    const ici = new Set(tables.map((r) => r.t))
    const absentes = Object.keys(data.tables).filter((t) => !ici.has(t))
    if (absentes.length) console.warn('Tables du fichier absentes ici (ignorées) :', absentes.join(', '))
    await c.query('BEGIN')
    try {
      // Contraintes de clés étrangères suspendues le temps du remplissage.
      await c.query('SET LOCAL session_replication_role = replica')
      await c.query(`TRUNCATE ${tables.map(({ t }) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`)
      let n = 0
      for (const { t } of tables) {
        const lignes = data.tables[t] || []
        for (let i = 0; i < lignes.length; i += 1000) {
          const lot = lignes.slice(i, i + 1000)
          await c.query(`INSERT INTO "${t}" SELECT * FROM json_populate_recordset(null::"${t}", $1::json)`, [JSON.stringify(lot)])
          n += lot.length
        }
      }
      // Compteurs automatiques recalés sur la plus grande valeur importée.
      const { rows: seqs } = await c.query(`SELECT table_name AS t, column_name AS col, pg_get_serial_sequence(format('%I', table_name), column_name) AS seq
        FROM information_schema.columns WHERE table_schema = 'public' AND pg_get_serial_sequence(format('%I', table_name), column_name) IS NOT NULL`)
      for (const s of seqs) {
        await c.query(`SELECT setval($1, COALESCE((SELECT max("${s.col}") FROM "${s.t}"), 0) + 1, false)`, [s.seq])
      }
      await c.query('COMMIT')
      console.log(`Import : ${n} lignes dans ${tables.length} tables, ${seqs.length} compteurs recalés (données du ${data.le}).`)
    } catch (err) {
      await c.query('ROLLBACK')
      throw err
    }
  }
  await c.end()
})().catch((e) => { console.error('Erreur :', e.message); process.exit(1) })
