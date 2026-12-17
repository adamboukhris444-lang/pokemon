// Suivi automatique des colis de la marketplace (API Suivi v2 de La Poste).
//
// Un numéro saisi par le vendeur (vers le centre de vérification) ou par le
// centre (vers l'acheteur) est enregistré ici, puis interrogé régulièrement
// auprès de La Poste : Lettre suivie, Colissimo et Chronopost. Dès le premier
// scan (« pris en charge »), puis aux étapes qui comptent (en livraison, en
// attente au bureau de poste, problème, livré), acheteur et vendeur sont
// prévenus dans la conversation de la commande : cloche du site et e-mail.
//
// Un même numéro peut servir à plusieurs ventes (un lot part dans un seul
// colis) : le colis est suivi une fois, les ventes qui le portent sont prévenues.
//
// Clés :
//   LAPOSTE_OKAPI_KEY (developer.laposte.fr, API « Suivi », offre gratuite) ;
//   SHIP24_API_KEY (ship24.com, « Tracking API » facturée par colis, 10 colis
//   par mois en gratuit) pour les autres transporteurs : Mondial Relay, Colis
//   Privé, Relais Colis, UPS, DHL, GLS… Un numéro que La Poste ne reconnaît pas
//   passe à Ship24, qui trouve lui-même le transporteur. Le colis n'y est créé
//   qu'une fois (c'est ce qui est compté), les vérifications suivantes relisent
//   ses résultats sans rien consommer.
// Sans clé, rien n'est interrogé et les numéros restent affichés tels quels.
import { Router } from 'express'
import { pool } from './db.js'
import { authMiddleware } from './auth.js'
import { messageSysteme } from './messagerie.js'
import { notifier } from './notifications.js'

export const suiviColisRouter = Router()

const URL_LAPOSTE = 'https://api.laposte.fr/suivi/v2/idships'
const cle = () => String(process.env.LAPOSTE_OKAPI_KEY || '').trim()
const URL_SHIP24 = 'https://api.ship24.com/public/v1'
const cleShip24 = () => String(process.env.SHIP24_API_KEY || '').trim()
const actif = () => Boolean(cle() || cleShip24())

// Rythme des vérifications : plus serré avant le premier scan (c'est lui qu'on
// attend), plus lâche ensuite. Au-delà de 30 jours, le colis n'est plus suivi.
const MINUTE = 60 * 1000
const DELAI = { attente: 60 * MINUTE, en_route: 120 * MINUTE, distribution: 30 * MINUTE, probleme: 120 * MINUTE }
const ABANDON_JOURS = 30
// Sans aucun scan au bout de 48 h, l'expéditeur est relancé (une fois).
const RELANCE_HEURES = 48

export async function ensureSuiviColisTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS colis_suivi (
      numero             varchar(80) PRIMARY KEY,
      transporteur       varchar(30) NOT NULL DEFAULT 'laposte',
      produit            varchar(60),
      -- attente (pas encore scanné), en_route, distribution (en livraison ou au
      -- guichet), probleme, livre, retour, introuvable, non_suivi, abandonne
      statut             varchar(20) NOT NULL DEFAULT 'attente',
      code               varchar(10),
      libelle            text,
      evenements         jsonb NOT NULL DEFAULT '[]',
      premier_scan_at    timestamptz,
      livre_at           timestamptz,
      notifie            text[] NOT NULL DEFAULT '{}',
      relance_at         timestamptz,
      erreur             text,
      derniere_verif_at  timestamptz,
      prochaine_verif_at timestamptz NOT NULL DEFAULT now(),
      created_at         timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE colis_suivi ADD COLUMN IF NOT EXISTS ship24_cree boolean NOT NULL DEFAULT false;
    CREATE INDEX IF NOT EXISTS colis_suivi_prochaine_idx ON colis_suivi(prochaine_verif_at)
      WHERE statut NOT IN ('livre', 'retour', 'non_suivi', 'abandonne');
  `)
  // Colis déjà en route avant la mise en place du suivi automatique.
  await pool.query(`
    INSERT INTO colis_suivi (numero)
    SELECT DISTINCT n FROM (
      SELECT suivi_vendeur AS n FROM vente WHERE etape = 'vers_centre' AND suivi_vendeur IS NOT NULL
      UNION SELECT suivi_acheteur FROM vente WHERE etape = 'expedie' AND suivi_acheteur IS NOT NULL
    ) x ON CONFLICT DO NOTHING`)
  planifier()
}

// ── La Poste ─────────────────────────────────────────────────────────────────

// Codes d'événement de l'API Suivi v2, regroupés en statuts simples.
//   DR1 : étiquette créée, colis pas encore remis à La Poste (pas un scan)
//   PC1/PC2 : pris en charge, ET1..ET4 : en cours d'acheminement, EP1 : en attente de présentation
//   DO1..DO3 : douane, MD2 : en cours de livraison, AG1 : à retirer au guichet ou en point de retrait
//   PB1/PB2 : problème, ND1 : non distribuable, RE1 : retourné à l'expéditeur
//   DI1 : distribué, DI2 : distribué à l'expéditeur (retour)
export function statutDuCode(code) {
  const c = String(code || '').toUpperCase()
  if (!c || c.startsWith('DR')) return 'attente'
  if (c === 'DI2') return 'retour'
  if (c.startsWith('DI')) return 'livre'
  if (c === 'MD2' || c === 'AG1') return 'distribution'
  if (c.startsWith('PB') || c === 'ND1' || c === 'RE1') return 'probleme'
  return 'en_route'
}

// Interroge La Poste. Renvoie { trouve: false } si le numéro n'est pas (encore)
// connu, { invalide: true } s'il n'a pas un format La Poste, sinon les événements.
export async function interrogerLaPoste(numero) {
  const r = await fetch(`${URL_LAPOSTE}/${encodeURIComponent(numero)}?lang=fr_FR`, {
    headers: { 'X-Okapi-Key': cle(), Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  })
  const data = await r.json().catch(() => ({}))
  if (r.status === 404) return { trouve: false }
  if (r.status === 400) return { invalide: true, message: data.returnMessage || data.message }
  if (r.status === 401 || r.status === 403) throw new Error(`accès refusé par La Poste (${r.status}) : clé ou souscription à l'API Suivi à vérifier`)
  if (!r.ok) throw new Error(`La Poste a répondu ${r.status}`)
  const s = data.shipment || {}
  const evenements = (s.event || [])
    .map((e) => ({ code: e.code, libelle: e.label, date: e.date }))
    .sort((a, b) => new Date(b.date) - new Date(a.date))
  return { trouve: true, produit: s.product || null, evenements, final: Boolean(s.isFinal) }
}

// ── Ship24 (autres transporteurs) ────────────────────────────────────────────

// Noms affichés des transporteurs les plus courants (code Ship24 → nom).
const NOMS_TRANSPORTEURS = {
  'fr-mondial-relay': 'Mondial Relay', 'mondial-relay': 'Mondial Relay', 'fr-colis-prive': 'Colis Privé', 'colis-prive': 'Colis Privé',
  'fr-relais-colis': 'Relais Colis', 'relais-colis': 'Relais Colis', ups: 'UPS', 'dhl-express': 'DHL', dhl: 'DHL', 'dhl-parcel': 'DHL',
  gls: 'GLS', 'gls-fr': 'GLS', 'fr-gls': 'GLS', 'dpd-fr': 'DPD', dpd: 'DPD', 'fr-chronopost': 'Chronopost', chronopost: 'Chronopost',
  'fr-colissimo': 'Colissimo', 'la-poste-colissimo': 'Colissimo', fedex: 'FedEx', 'amazon-shipping': 'Amazon', vinted: 'Vinted Go',
}
const nomTransporteur = (code) => NOMS_TRANSPORTEURS[code] || null

// Étapes Ship24 (statusMilestone) → statuts du site, et un code pour le message
// « à retirer en point relais » (comme AG1 chez La Poste).
function statutShip24(e) {
  const m = e?.statusMilestone, code = String(e?.statusCode || '')
  if (/return/.test(code)) return 'retour'
  if (m === 'delivered') return 'livre'
  if (m === 'out_for_delivery' || m === 'available_for_pickup') return 'distribution'
  if (m === 'failed_attempt' || m === 'exception') return 'probleme'
  if (m === 'in_transit') return 'en_route'
  return 'attente' // pending, info_received : étiquette créée, pas encore remis
}

const lireShip24 = (data) => {
  const t = data?.data?.trackings?.[0]
  if (!t) return { trouve: false }
  const evenements = (t.events || [])
    .map((e) => ({
      code: e.statusMilestone === 'available_for_pickup' ? 'AG1' : (e.statusCode || e.statusMilestone || null),
      libelle: [e.status, e.location].filter(Boolean).join(' – '),
      date: e.occurrenceDatetime || e.datetime || null,
      statut: statutShip24(e),
      transporteur: e.courierCode || null,
    }))
    .sort((a, b) => new Date(b.date) - new Date(a.date))
  const codes = [...(t.shipment?.courierCode || []), ...evenements.map((e) => e.transporteur)].filter(Boolean)
  const nom = codes.map(nomTransporteur).find(Boolean) || null
  const final = t.shipment?.statusMilestone === 'delivered'
  return { trouve: evenements.length > 0, produit: nom, evenements, final }
}

// Crée le colis chez Ship24 (une fois : c'est ce qui est compté) ou relit ses
// résultats. Renvoie la même forme que interrogerLaPoste.
export async function interrogerShip24(numero, dejaCree) {
  const headers = { Authorization: `Bearer ${cleShip24()}`, 'Content-Type': 'application/json', Accept: 'application/json' }
  const r = dejaCree
    ? await fetch(`${URL_SHIP24}/trackers/search/${encodeURIComponent(numero)}/results`, { headers, signal: AbortSignal.timeout(20000) })
    : await fetch(`${URL_SHIP24}/trackers/track`, {
      method: 'POST', headers, body: JSON.stringify({ trackingNumber: numero, destinationCountryCode: 'FR' }), signal: AbortSignal.timeout(20000),
    })
  const data = await r.json().catch(() => ({}))
  if (r.status === 401 || r.status === 403) throw new Error(`accès refusé par Ship24 (${r.status}) : clé à vérifier`)
  if (r.status === 402 || r.status === 429) return { quota: true, message: data?.errors?.[0]?.message || 'quota Ship24 atteint' }
  if (r.status === 404) return { trouve: false, cree: dejaCree }
  if (r.status === 400 || r.status === 422) return { invalide: true, message: data?.errors?.[0]?.message || 'numéro refusé par Ship24' }
  if (!r.ok) throw new Error(`Ship24 a répondu ${r.status}`)
  return { ...lireShip24(data), cree: true }
}

// ── Mise à jour d'un colis et notifications ──────────────────────────────────

// Ventes qui portent ce numéro, avec le sens du trajet.
async function ventesDuNumero(numero) {
  const { rows } = await pool.query(
    `SELECT id, annonce_id, acheteur_id, vendeur_id, nom, etape,
            CASE WHEN suivi_acheteur = $1 THEN 'acheteur' ELSE 'vendeur' END AS sens
     FROM vente WHERE (suivi_vendeur = $1 OR suivi_acheteur = $1) AND statut <> 'annulee'`, [numero])
  return rows
}

async function admins() {
  const { rows } = await pool.query('SELECT id FROM user_account WHERE is_admin')
  return rows.map((r) => r.id)
}

// Message à envoyer pour un palier franchi, selon le trajet. null : rien à dire.
const parQui = (colis) => colis.transporteur === 'ship24' ? (colis.produit || 'le transporteur') : 'La Poste'

function messagePour(palier, sens, colis, numero) {
  const qui = parQui(colis)
  const quoi = colis.produit && colis.transporteur !== 'ship24' ? `${colis.produit} n° ${numero}` : `n° ${numero}`
  const detail = colis.libelle ? ` (${colis.libelle})` : ''
  if (sens === 'vendeur') {
    return {
      scan: `Colis pris en charge par ${qui} (${quoi}) : il est en route vers le centre de vérification PokeStars.`,
      probleme: `${qui[0].toUpperCase() + qui.slice(1)} signale un souci sur le colis envoyé au centre de vérification${detail}. Vendeur : vérifie le suivi ${numero} et contacte ${qui} si besoin.`,
      livre: 'Colis livré au centre de vérification PokeStars : il va être ouvert et contrôlé sous caméra.',
      retour: `Le colis envoyé au centre de vérification est retourné au vendeur${detail}.`,
    }[palier] || null
  }
  return {
    scan: `Ton colis a été pris en charge par ${qui} (${quoi}). Il est en route !`,
    distribution: colis.code === 'AG1'
      ? `Ton colis t'attend ${colis.transporteur === 'ship24' ? 'en point relais' : 'au bureau de poste ou en point de retrait'}${detail}. Pense à le retirer avant la fin du délai de garde.`
      : 'Ton colis est en cours de livraison aujourd\'hui.',
    probleme: `${qui[0].toUpperCase() + qui.slice(1)} signale un souci de livraison${detail}. PokeStars suit le colis et revient vers toi si besoin.`,
    livre: 'Ton colis a été livré ! Filme son ouverture en une seule prise, puis confirme la réception dans tes achats.',
    retour: `Le colis est retourné au centre PokeStars${detail}. Nous revenons vers toi.`,
  }[palier] || null
}

// Paliers qui donnent lieu à un message. Chaque palier n'est annoncé qu'une fois
// par colis (colonne `notifie`), même si La Poste répète l'événement.
const PALIERS = ['scan', 'distribution', 'probleme', 'livre', 'retour']

async function annoncer(colis, palier) {
  const ventes = await ventesDuNumero(colis.numero)
  const prevenirAdmins = palier === 'probleme' || palier === 'retour' || (palier === 'livre' && ventes.some((v) => v.sens === 'vendeur'))
  // Un lot : un seul message par conversation suffirait, mais chaque article a
  // la sienne (une annonce = une conversation), donc chaque vente est prévenue.
  for (const v of ventes) {
    const texte = messagePour(palier, v.sens, colis, colis.numero)
    if (texte && v.annonce_id) await messageSysteme(pool, v.annonce_id, v.acheteur_id, texte)
  }
  if (prevenirAdmins && ventes.length) {
    const ids = ventes.map((v) => v.id).join(', ')
    const texte = palier === 'livre'
      ? `Colis ${colis.numero} livré au centre (vente n° ${ids}) : à réceptionner.`
      : `Colis ${colis.numero} (vente n° ${ids}) : ${colis.libelle || palier}.`
    for (const id of await admins()) await notifier(pool, id, { type: 'colis', texte, lien: '/verifications' })
  }
}

// Numéro plausible pour un transporteur : on n'use pas le quota Ship24 sur une faute de frappe.
const numeroPlausible = (n) => /^[A-Z0-9]{8,40}$/i.test(String(n || '').replace(/[\s-]/g, ''))

// Interroge La Poste (ou Ship24) pour un colis, enregistre ce qui a changé et prévient.
export async function actualiserColis(numero) {
  const { rows: [c] } = await pool.query('SELECT * FROM colis_suivi WHERE numero = $1', [numero])
  if (!c) return null
  const age = Date.now() - new Date(c.created_at).getTime()
  const nonSuivi = async (message) => {
    const { rows: [u] } = await pool.query(
      `UPDATE colis_suivi SET statut = 'non_suivi', erreur = $2, derniere_verif_at = now() WHERE numero = $1 RETURNING *`, [numero, message])
    return u
  }
  try {
    let r
    if (c.transporteur === 'ship24') {
      r = await interrogerShip24(numero, c.ship24_cree)
    } else {
      r = cle() ? await interrogerLaPoste(numero) : { invalide: true, message: 'suivi La Poste non configuré' }
      if (r.invalide) {
        // Pas un numéro La Poste (Mondial Relay, Relais Colis…) : Ship24 s'il est configuré.
        if (!cleShip24() || !numeroPlausible(numero)) return nonSuivi(r.message || 'numéro non reconnu par La Poste')
        await pool.query(`UPDATE colis_suivi SET transporteur = 'ship24' WHERE numero = $1`, [numero])
        c.transporteur = 'ship24'
        r = await interrogerShip24(numero, false)
      }
    }
    if (c.transporteur === 'ship24') {
      if (r.cree && !c.ship24_cree) { await pool.query('UPDATE colis_suivi SET ship24_cree = true WHERE numero = $1', [numero]); c.ship24_cree = true }
      if (r.quota) return nonSuivi(`Ship24 : ${r.message} (offre gratuite : 10 colis par mois)`)
      if (r.invalide) return nonSuivi(r.message)
    }
    if (!r.trouve) {
      // Pas encore connu : souvent juste avant le dépôt. On réessaie, puis on abandonne.
      const statut = age > 7 * 24 * 3600 * 1000 ? 'abandonne' : (c.premier_scan_at ? c.statut : 'introuvable')
      const { rows: [u] } = await pool.query(
        `UPDATE colis_suivi SET statut = $2, erreur = NULL, derniere_verif_at = now(), prochaine_verif_at = now() + $3 * interval '1 millisecond'
         WHERE numero = $1 RETURNING *`, [numero, statut, DELAI.attente])
      await relancerSiBesoin(u)
      return u
    }
    const dernier = r.evenements[0] || {}
    const statutDe = (e) => e.statut || statutDuCode(e.code)
    let statut = statutDe(dernier)
    const scanne = r.evenements.some((e) => statutDe(e) !== 'attente')
    if (statut === 'en_route' && r.final) statut = 'livre'
    const termine = statut === 'livre' || statut === 'retour'
    const abandon = !termine && age > ABANDON_JOURS * 24 * 3600 * 1000
    const { rows: [u] } = await pool.query(
      `UPDATE colis_suivi SET statut = $2::varchar, code = $3, libelle = $4, evenements = $5, produit = COALESCE($6, produit),
              premier_scan_at = CASE WHEN $7::boolean THEN COALESCE(premier_scan_at, now()) ELSE premier_scan_at END,
              livre_at = CASE WHEN $2::varchar = 'livre' THEN COALESCE(livre_at, $8::timestamptz, now()) ELSE livre_at END,
              erreur = NULL, derniere_verif_at = now(), prochaine_verif_at = now() + $9 * interval '1 millisecond'
       WHERE numero = $1 RETURNING *`,
      [numero, abandon ? 'abandonne' : statut, dernier.code || null, dernier.libelle || null, JSON.stringify(r.evenements),
        r.produit, scanne, statut === 'livre' ? dernier.date || null : null, DELAI[statut] || DELAI.en_route])

    // Paliers franchis depuis la dernière fois, dans l'ordre.
    const atteints = new Set()
    if (scanne) atteints.add('scan')
    if (statut !== 'attente' && statut !== 'en_route') atteints.add(statut)
    for (const p of PALIERS) {
      if (!atteints.has(p) || u.notifie.includes(p)) continue
      // Un colis déjà livré à la première vérification : pas la peine d'annoncer
      // le scan juste avant la livraison.
      if (p === 'scan' && (atteints.has('livre') || atteints.has('retour'))) continue
      await pool.query('UPDATE colis_suivi SET notifie = array_append(notifie, $2) WHERE numero = $1', [numero, p])
      u.notifie.push(p)
      await annoncer(u, p)
    }
    if (!scanne) await relancerSiBesoin(u)
    return u
  } catch (err) {
    console.error('[suivi colis]', numero, err.message)
    await pool.query(
      `UPDATE colis_suivi SET erreur = $2, derniere_verif_at = now(), prochaine_verif_at = now() + interval '1 hour' WHERE numero = $1`,
      [numero, err.message.slice(0, 300)])
    return null
  }
}

// Aucun scan 48 h après la saisie du numéro : on relance l'expéditeur, une fois.
async function relancerSiBesoin(c) {
  if (!c || c.relance_at || c.premier_scan_at) return
  if (Date.now() - new Date(c.created_at).getTime() < RELANCE_HEURES * 3600 * 1000) return
  await pool.query('UPDATE colis_suivi SET relance_at = now() WHERE numero = $1', [c.numero])
  for (const v of await ventesDuNumero(c.numero)) {
    if (v.sens === 'vendeur') {
      await notifier(pool, v.vendeur_id, {
        type: 'colis',
        texte: `« ${v.nom} » : ${parQui(c)} n'a toujours pas scanné le colis ${c.numero}. As-tu bien déposé le colis ? Vérifie aussi le numéro saisi.`,
        lien: '/vendeur',
      })
    }
  }
  for (const id of await admins()) {
    await notifier(pool, id, { type: 'colis', texte: `Colis ${c.numero} : aucun scan (${parQui(c)}) depuis 48 h.`, lien: '/verifications' })
  }
}

// À appeler quand un numéro est saisi : le colis entre dans le suivi et il est
// interrogé tout de suite (sans faire attendre la réponse à l'utilisateur).
export async function suivreColis(numero) {
  if (!numero) return
  try {
    await pool.query('INSERT INTO colis_suivi (numero) VALUES ($1) ON CONFLICT DO NOTHING', [numero])
    if (actif()) actualiserColis(numero).catch((err) => console.error('[suivi colis]', err.message))
  } catch (err) { console.error('[suivi colis]', err.message) }
}

// ── Vérifications régulières ─────────────────────────────────────────────────

let enCours = false
async function tour() {
  if (enCours || !actif()) return
  enCours = true
  try {
    const { rows } = await pool.query(
      `SELECT numero FROM colis_suivi WHERE statut NOT IN ('livre', 'retour', 'non_suivi', 'abandonne')
         AND prochaine_verif_at <= now() ORDER BY prochaine_verif_at LIMIT 100`)
    for (const { numero } of rows) {
      await actualiserColis(numero)
      await new Promise((ok) => setTimeout(ok, 250)) // bien en dessous de 10 appels/seconde
    }
  } catch (err) { console.error('[suivi colis]', err.message) } finally { enCours = false }
}

let planifie = false
function planifier() {
  if (planifie) return
  planifie = true
  if (!actif()) { console.log('[suivi colis] ni LAPOSTE_OKAPI_KEY ni SHIP24_API_KEY : suivi automatique des colis désactivé'); return }
  setTimeout(tour, 20 * 1000).unref()
  setInterval(tour, 10 * MINUTE).unref()
}

// ── Route ────────────────────────────────────────────────────────────────────

// Suivi des colis d'une vente. L'acheteur et l'admin voient les deux trajets en
// détail ; le vendeur voit le détail de son envoi, mais seulement l'état du
// colis réexpédié (ses étapes peuvent situer l'adresse de l'acheteur).
suiviColisRouter.get('/api/ventes/:id/suivi-colis', authMiddleware, async (req, res) => {
  try {
    const { rows: [v] } = await pool.query(
      `SELECT v.vendeur_id, v.acheteur_id, v.suivi_vendeur, v.suivi_acheteur, u.is_admin
       FROM vente v JOIN user_account u ON u.id = $2 WHERE v.id = $1`, [req.params.id, req.user.id])
    const role = !v ? null : v.is_admin ? 'admin' : v.acheteur_id === req.user.id ? 'acheteur' : v.vendeur_id === req.user.id ? 'vendeur' : null
    if (!role) return res.status(404).json({ error: 'Commande introuvable.' })
    const numeros = [v.suivi_vendeur, v.suivi_acheteur].filter(Boolean)
    const { rows } = numeros.length
      ? await pool.query('SELECT * FROM colis_suivi WHERE numero = ANY($1)', [numeros])
      : { rows: [] }
    const vue = (numero, detail) => {
      const c = rows.find((r) => r.numero === numero)
      if (!numero) return null
      if (!c) return { numero, statut: 'attente', evenements: [] }
      return {
        numero, statut: c.statut, produit: c.produit, transporteur: c.transporteur, premier_scan_at: c.premier_scan_at, livre_at: c.livre_at,
        derniere_verif_at: c.derniere_verif_at,
        libelle: detail ? c.libelle : null,
        evenements: detail ? c.evenements : [],
      }
    }
    res.json({
      actif: actif(),
      vendeur: vue(v.suivi_vendeur, true),
      acheteur: vue(v.suivi_acheteur, role !== 'vendeur'),
    })
  } catch (err) {
    console.error('[suivi colis]', err)
    res.status(500).json({ error: 'Impossible de charger le suivi du colis.' })
  }
})
