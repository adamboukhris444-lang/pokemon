// Alerte WhatsApp sur le téléphone de l'équipe, via CallMeBot (gratuit).
//
// Mise en route (une seule fois) :
//   1. Enregistre dans tes contacts le numéro de CallMeBot indiqué sur
//      https://www.callmebot.com/blog/free-api-whatsapp-messages/
//   2. Envoie-lui sur WhatsApp : I allow callmebot to send me messages
//   3. Il te répond avec ta clé (apikey). Mets-la dans .env :
//        WHATSAPP_TELEPHONE=+33612345678
//        WHATSAPP_CLE=123456
//        SITE_URL=http://localhost:5173   (adresse du site, pour le lien dans l'alerte)
//   4. Redémarre le serveur.
//
// Sans ces variables, rien n'est envoyé (un message l'indique au démarrage).
import { pool } from './db.js'

const telephone = () => (process.env.WHATSAPP_TELEPHONE || '').replace(/[^\d+]/g, '')
const cle = () => (process.env.WHATSAPP_CLE || '').trim()
const site = () => (process.env.SITE_URL || 'http://localhost:5173').replace(/\/$/, '')

export const whatsappActif = () => !!(telephone() && cle())

export async function envoyerWhatsApp(texte) {
  if (!whatsappActif()) return false
  const url = 'https://api.callmebot.com/whatsapp.php?' + new URLSearchParams({
    phone: telephone(), text: texte.slice(0, 1500), apikey: cle(),
  })
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) })
    const corps = await r.text()
    if (!r.ok || /error|invalid/i.test(corps.slice(0, 500))) {
      console.error('[WhatsApp] Envoi refusé par CallMeBot :', r.status, corps.replace(/<[^>]+>/g, ' ').trim().slice(0, 200))
      return false
    }
    return true
  } catch (e) {
    console.error('[WhatsApp] Envoi impossible :', e.message)
    return false
  }
}

// Prévient l'équipe d'une action du vendeur sur une demande de rachat.
// Ne bloque jamais la réponse au membre : appeler sans await.
export async function alerterRachat(rachatId, quoi) {
  if (!whatsappActif()) return
  try {
    const { rows: [r] } = await pool.query(
      `SELECT r.titre, u.pseudo FROM rachat r JOIN user_account u ON u.id = r.user_id WHERE r.id = $1`, [rachatId])
    if (!r) return
    await envoyerWhatsApp(`🟡 PokeStars · Rachat de collection\n${r.pseudo || 'Un membre'} — « ${r.titre} »\n${quoi}\n\nRépondre : ${site()}/rachat/${rachatId}`)
  } catch (e) {
    console.error('[WhatsApp] Alerte rachat impossible :', e.message)
  }
}
