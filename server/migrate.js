// Migration idempotente : ajoute les colonnes de suivi de cote sur la table item.
// Lancer avec : npm run migrate
import { pool } from './db.js'
import { recomputeItem } from './recompute.js'

const statements = [
  `ALTER TABLE item ADD COLUMN IF NOT EXISTS cote_updated_at timestamptz`,
  `ALTER TABLE item ADD COLUMN IF NOT EXISTS cote_source varchar(40)`,
  `ALTER TABLE item ADD COLUMN IF NOT EXISTS cote_samples integer`,
  // Les noms venant du catalogue atteignent 43 caractères : trop peu de marge
  // sous varchar(50). referentiel.nom est déjà en varchar(255).
  `ALTER TABLE item ALTER COLUMN nom TYPE varchar(255)`,

  // ── Journal des opérations ───────────────────────────────────────────────
  // Une ligne par achat ou par vente. item.quantite, item.prix_achat et
  // item.plus_value_realisee en sont des agrégats, recalculés par rejeu
  // chronologique. Pas de user_id : la propriété découle de item.user_id.
  //
  // L'ancienne table s'appelait `achat`. Le renommage vient EN PREMIER : placé
  // après un CREATE TABLE IF NOT EXISTS achat, ce dernier recréerait une table
  // vide au passage suivant, et la reprise y réinjecterait tout en double.
  `DO $$ BEGIN
     IF to_regclass('public.achat') IS NOT NULL AND to_regclass('public.transaction') IS NULL THEN
       ALTER TABLE achat RENAME TO transaction;
       ALTER INDEX IF EXISTS achat_item_id_idx RENAME TO transaction_item_id_idx;
     END IF;
   END $$`,

  `CREATE TABLE IF NOT EXISTS transaction (
     id             serial PRIMARY KEY,
     item_id        integer NOT NULL REFERENCES item(id) ON DELETE CASCADE,
     date_operation date NOT NULL DEFAULT CURRENT_DATE,
     sens           varchar(10) NOT NULL DEFAULT 'achat' CHECK (sens IN ('achat', 'vente')),
     quantite       integer NOT NULL DEFAULT 1 CHECK (quantite > 0),
     prix_unitaire  numeric(10,2) NOT NULL DEFAULT 0 CHECK (prix_unitaire >= 0),
     created_at     timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS transaction_item_id_idx ON transaction(item_id)`,

  `DO $$ BEGIN
     IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_name = 'transaction' AND column_name = 'date_achat') THEN
       ALTER TABLE transaction RENAME COLUMN date_achat TO date_operation;
     END IF;
   END $$`,

  // Les lignes héritées de `achat` deviennent des achats via le DEFAULT.
  `ALTER TABLE transaction ADD COLUMN IF NOT EXISTS sens varchar(10) NOT NULL
     DEFAULT 'achat' CHECK (sens IN ('achat', 'vente'))`,

  // Gain effectivement encaissé, issu du rejeu chronologique des opérations.
  `ALTER TABLE item ADD COLUMN IF NOT EXISTS plus_value_realisee numeric(12,2) NOT NULL DEFAULT 0`,

  // Reprise unique : chaque item devient un achat reprenant son prix et sa
  // quantité. Le drapeau en `settings` la rend définitivement non rejouable —
  // sans lui, toute ligne volontairement supprimée réapparaîtrait à la
  // migration suivante.
  `INSERT INTO transaction (item_id, quantite, prix_unitaire, date_operation, sens)
   SELECT i.id, GREATEST(COALESCE(i.quantite, 1), 1), COALESCE(i.prix_achat, 0), CURRENT_DATE, 'achat'
   FROM item i
   WHERE i.nom IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'backfill_transactions')
     AND NOT EXISTS (SELECT 1 FROM transaction t WHERE t.item_id = i.id)`,
  `INSERT INTO settings (key, value) VALUES ('backfill_transactions', 'done')
   ON CONFLICT (key) DO NOTHING`,

  // Doublon créé par une version antérieure de cette migration (voir plus haut).
  // `transaction` porte les mêmes lignes : la copie n'a plus lieu d'être.
  `DO $$ BEGIN
     IF to_regclass('public.achat') IS NOT NULL AND to_regclass('public.transaction') IS NOT NULL THEN
       DROP TABLE achat;
     END IF;
   END $$`,
]

try {
  for (const sql of statements) {
    await pool.query(sql)
    console.log('OK :', sql)
  }

  // Les agrégats de `item` doivent refléter le journal : sans ce passage, un
  // item dont la reprise vient de créer l'opération garderait l'ancienne
  // quantité. Idempotent, puisqu'il recalcule à partir des opérations.
  const { rows } = await pool.query('SELECT id FROM item')
  for (const { id } of rows) await recomputeItem(id)
  console.log(`OK : agrégats recalculés pour ${rows.length} item(s)`)

  console.log('\nMigration terminée.')
} catch (err) {
  console.error('Échec de la migration :', err)
  process.exitCode = 1
} finally {
  await pool.end()
}
