// Boost d'annonces, comme sur Vinted : le vendeur paie pour que son annonce
// remonte en tête de la marketplace pendant quelques jours. Les annonces
// boostées portent la mention « Sponsorisée » (la loi impose de signaler un
// classement payant). Le paiement passe par Stripe (voir server/stripe.js) ;
// ce fichier ne touche qu'à la base.
import { pool } from './db.js'

// Formules proposées. Les prix se règlent ici (ou par variables d'environnement).
export const BOOSTS = [
  { id: '3j', jours: 3, prix: Number(process.env.BOOST_PRIX_3J ?? 1.49), label: '3 jours' },
  { id: '7j', jours: 7, prix: Number(process.env.BOOST_PRIX_7J ?? 2.99), label: '7 jours', conseille: true },
]
export const formuleBoost = (id) => BOOSTS.find((b) => b.id === id) || null

export async function ensureBoostTables(db = pool) {
  await db.query(`
    ALTER TABLE annonce ADD COLUMN IF NOT EXISTS boost_jusqu_a timestamptz;
    CREATE INDEX IF NOT EXISTS annonce_boost_idx ON annonce(boost_jusqu_a) WHERE boost_jusqu_a IS NOT NULL;
    CREATE TABLE IF NOT EXISTS boost (
      id                serial PRIMARY KEY,
      annonce_id        integer NOT NULL REFERENCES annonce(id) ON DELETE CASCADE,
      user_id           integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      formule           varchar(10) NOT NULL,
      jours             integer NOT NULL,
      montant           numeric(10,2) NOT NULL,
      statut            varchar(12) NOT NULL DEFAULT 'a_payer' CHECK (statut IN ('a_payer', 'paye', 'annule')),
      stripe_session_id varchar(100),
      created_at        timestamptz NOT NULL DEFAULT now(),
      paye_at           timestamptz,
      debut             timestamptz,
      fin               timestamptz
    );
    CREATE INDEX IF NOT EXISTS boost_attente_idx ON boost(created_at) WHERE statut = 'a_payer';
  `)
}

// Boost payé : l'annonce est mise en avant pour la durée achetée. Si elle l'est
// déjà, la nouvelle période s'ajoute à la suite. Sans effet si le boost n'est
// plus à payer (déjà activé par le webhook, par exemple) : renvoie null.
export async function activerBoost(boostId) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const { rows: [b] } = await db.query(
      `SELECT b.*, a.boost_jusqu_a FROM boost b JOIN annonce a ON a.id = b.annonce_id
       WHERE b.id = $1 FOR UPDATE OF b, a`, [boostId])
    if (!b || b.statut !== 'a_payer') { await db.query('ROLLBACK'); return null }
    const { rows: [x] } = await db.query(
      `UPDATE boost SET statut = 'paye', paye_at = now(),
              debut = GREATEST(now(), COALESCE($2, now())),
              fin = GREATEST(now(), COALESCE($2, now())) + make_interval(days => jours)
       WHERE id = $1 RETURNING *`, [b.id, b.boost_jusqu_a])
    await db.query('UPDATE annonce SET boost_jusqu_a = $2 WHERE id = $1', [b.annonce_id, x.fin])
    await db.query('COMMIT')
    return x
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally {
    db.release()
  }
}
