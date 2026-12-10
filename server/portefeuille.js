// « Ma bourse » : évolution de la valeur d'une collection dans le temps.
//
// Le passé est reconstruit jour par jour :
//   - le stock, le coût de revient et la plus-value encaissée viennent du
//     journal des achats et ventes (exacts) ;
//   - chaque article est valorisé au dernier prix connu à la date : une cote
//     enregistrée (cote_historique) ou, à défaut, la dernière vente conclue du
//     même produit à la Bourse PokeStars ;
//   - sans prix connu, l'article compte à son prix d'achat (plus-value nulle),
//     ce qui évite d'inventer une hausse ou une baisse.
// Chaque consultation enregistre aussi la photo du jour (portefeuille_jour) :
// l'historique devient réel au fil du temps et prime sur la reconstruction.
import { Router } from 'express'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { produitKey, LANGUE_COTEE } from './marketplace.js'

export const portefeuilleRouter = Router()

export async function ensurePortefeuilleTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cote_historique (
      item_id integer NOT NULL REFERENCES item(id) ON DELETE CASCADE,
      jour    date NOT NULL DEFAULT CURRENT_DATE,
      cote    numeric(10,2) NOT NULL,
      source  varchar(40),
      PRIMARY KEY (item_id, jour)
    );
    CREATE TABLE IF NOT EXISTS portefeuille_jour (
      user_id integer NOT NULL REFERENCES user_account(id) ON DELETE CASCADE,
      jour    date NOT NULL,
      valeur  numeric(12,2) NOT NULL,
      investi numeric(12,2) NOT NULL,
      realise numeric(12,2) NOT NULL,
      PRIMARY KEY (user_id, jour)
    );`)
}

// À appeler à chaque changement de cote d'un item (une ligne par jour au plus).
export async function noterCote(itemId, cote, source, db = pool) {
  if (!(Number(cote) > 0)) return
  await db.query(
    `INSERT INTO cote_historique (item_id, jour, cote, source) VALUES ($1, CURRENT_DATE, $2, $3)
     ON CONFLICT (item_id, jour) DO UPDATE SET cote = $2, source = $3`, [itemId, cote, source || null])
}

const CATEGORIES = ['ETB', 'Demi-Display', 'Display Bundle', 'Display', 'Bundle', 'Booster', 'Coffret', 'Tin', 'UPC', 'Tripack', 'Pokébox']
function cleProduit(item) {
  const categorie = item.type === 'carte' ? 'Carte' : CATEGORIES.find((c) => item.nom.toLowerCase().startsWith(c.toLowerCase())) || null
  return produitKey({ nom: item.nom, categorie, set_extension: item.set_extension, numero_carte: item.numero_carte })
}

const JOUR = 86400000
const iso = (t) => new Date(t).toISOString().slice(0, 10)
const arrondi = (n) => Math.round(n * 100) / 100

export function calculerPortefeuille({ items, transactions, cotes, ventesBourse, photos, aujourdhui }) {
  const parItem = new Map(items.map((i) => [i.id, { item: i, ops: [], cotes: [], bourse: ventesBourse.get(cleProduit(i)) || [] }]))
  for (const t of transactions) parItem.get(t.item_id)?.ops.push(t)
  for (const c of cotes) parItem.get(c.item_id)?.cotes.push(c)
  if (!transactions.length) return { serie: [], articles: [] }

  const debut = transactions.reduce((m, t) => (t.jour < m ? t.jour : m), aujourdhui)
  const jours = []
  for (let t = Date.parse(debut); t <= Date.parse(aujourdhui) && jours.length < 1100; t += JOUR) jours.push(iso(t))

  const serie = jours.map((jour) => ({ jour, valeur: 0, investi: 0, realise: 0, estime: 0 }))
  const articles = []
  for (const { item, ops, cotes: lc, bourse } of parItem.values()) {
    ops.sort((a, b) => (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : a.id - b.id))
    let k = 0, stock = 0, cout = 0, realise = 0
    let prix30 = null, prixAuj = null
    // Prix connus (cotes enregistrées et ventes Bourse) fusionnés et triés, lus avec un curseur.
    const connus = [...lc, ...bourse].sort((a, b) => (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0))
    let kp = 0, dernierConnu = null
    for (const [i, jour] of jours.entries()) {
      while (k < ops.length && ops[k].jour <= jour) {
        const o = ops[k++], q = Number(o.quantite), pu = Number(o.prix_unitaire)
        if (o.sens === 'vente') {
          const unit = stock > 0 ? cout / stock : 0
          realise += q * (pu - unit); cout -= q * unit; stock -= q
        } else { stock += q; cout += q * pu }
      }
      const coutUnit = stock > 0 ? cout / stock : 0
      let prix
      if (jour === aujourdhui && Number(item.cote_actuelle) > 0) prix = Number(item.cote_actuelle)
      else {
        while (kp < connus.length && connus[kp].jour <= jour) dernierConnu = connus[kp++].prix
        // Avant le premier prix connu : on retient ce premier prix de marché
        // (plutôt que le prix d'achat, qui créerait une marche artificielle le
        // jour où la cote apparaît). Sans aucun prix connu : prix d'achat.
        prix = dernierConnu ?? connus[0]?.prix ?? coutUnit
        if (dernierConnu === null && stock > 0) serie[i].estime += stock * prix
      }
      serie[i].valeur += stock * prix
      serie[i].investi += cout
      serie[i].realise += realise
      if (i === Math.max(0, jours.length - 31)) prix30 = prix
      if (jour === aujourdhui) prixAuj = prix
    }
    if (stock > 0 || realise !== 0) {
      articles.push({
        id: item.id, nom: item.nom, type: item.type, image: item.image, set_extension: item.set_extension,
        quantite: stock, valeur: arrondi(stock * (prixAuj ?? 0)), investi: arrondi(cout), realise: arrondi(realise),
        plus_value: arrondi(stock * (prixAuj ?? 0) - cout),
        variation_30j: prix30 > 0 && prixAuj ? prixAuj / prix30 - 1 : null,
        historique: bourse.length > 1 || lc.length > 1,
      })
    }
  }

  // Les photos réellement enregistrées priment sur la reconstruction.
  for (const p of serie) {
    const photo = photos.get(p.jour)
    if (photo && p.jour !== aujourdhui) Object.assign(p, { valeur: Number(photo.valeur), investi: Number(photo.investi), realise: Number(photo.realise), estime: 0 })
    p.valeur = arrondi(p.valeur); p.investi = arrondi(p.investi); p.realise = arrondi(p.realise); p.estime = arrondi(p.estime)
  }
  return { serie, articles }
}

// Évolution de la collection (« Ma Bourse »). Ne pas nommer /api/portefeuille :
// ce chemin est pris par le portefeuille vendeur Stripe (stripe.js), monté avant.
portefeuilleRouter.get('/api/ma-bourse', authMiddleware, async (req, res) => {
  const uid = req.user.id
  try {
    const [{ rows: [{ auj }] }, items, transactions, cotes, photos] = await Promise.all([
      pool.query(`SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS auj`),
      pool.query(`SELECT id, nom, type, image, set_extension, numero_carte, cote_actuelle FROM item WHERE user_id = $1 AND nom IS NOT NULL`, [uid]),
      pool.query(`SELECT t.id, t.item_id, t.sens, t.quantite, t.prix_unitaire, to_char(t.date_operation, 'YYYY-MM-DD') AS jour
                  FROM transaction t JOIN item i ON i.id = t.item_id WHERE i.user_id = $1`, [uid]),
      pool.query(`SELECT c.item_id, to_char(c.jour, 'YYYY-MM-DD') AS jour, c.cote AS prix
                  FROM cote_historique c JOIN item i ON i.id = c.item_id WHERE i.user_id = $1 ORDER BY c.jour`, [uid]),
      pool.query(`SELECT to_char(jour, 'YYYY-MM-DD') AS jour, valeur, investi, realise FROM portefeuille_jour WHERE user_id = $1`, [uid]),
    ])
    const { rows: ventes } = await pool.query(
      `SELECT produit_key, prix, to_char(conclue_at, 'YYYY-MM-DD') AS jour FROM vente
       WHERE statut = 'conclue' AND langue = $1 ORDER BY conclue_at`, [LANGUE_COTEE])
    const ventesBourse = new Map()
    for (const v of ventes) {
      if (!ventesBourse.has(v.produit_key)) ventesBourse.set(v.produit_key, [])
      ventesBourse.get(v.produit_key).push({ jour: v.jour, prix: Number(v.prix) })
    }
    const r = calculerPortefeuille({
      items: items.rows,
      transactions: transactions.rows,
      cotes: cotes.rows.map((c) => ({ ...c, prix: Number(c.prix) })),
      ventesBourse,
      photos: new Map(photos.rows.map((p) => [p.jour, p])),
      aujourdhui: auj,
    })
    const fin = r.serie.at(-1)
    if (fin) {
      await pool.query(
        `INSERT INTO portefeuille_jour (user_id, jour, valeur, investi, realise) VALUES ($1, CURRENT_DATE, $2, $3, $4)
         ON CONFLICT (user_id, jour) DO UPDATE SET valeur = $2, investi = $3, realise = $4`,
        [uid, fin.valeur, fin.investi, fin.realise])
    }
    res.json(r)
  } catch (err) {
    console.error('[portefeuille]', err)
    res.status(500).json({ error: 'L\'historique de ta collection n\'a pas pu être calculé.' })
  }
})
