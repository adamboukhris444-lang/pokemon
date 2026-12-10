// Envoi d'e-mails (mot de passe oublié, suivi des commandes).
//
// Configuration dans .env :
//   SMTP_HOST, SMTP_PORT (587 ou 465), SMTP_USER, SMTP_PASS
//   SMTP_FROM   expéditeur, ex. « PokeStars <no-reply@pokestars.fr> »
// Sans SMTP_HOST, rien n'est envoyé : l'e-mail est écrit dans le journal du
// serveur, ce qui suffit en local.
import nodemailer from 'nodemailer'

const port = Number(process.env.SMTP_PORT || 587)
const transport = process.env.SMTP_HOST
  ? nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  })
  : null

export const EMAIL_ACTIF = Boolean(transport)
const EXPEDITEUR = process.env.SMTP_FROM || 'PokeStars <no-reply@pokestars.fr>'

// Adresse publique du site, pour les liens des e-mails.
export const urlSite = () => (process.env.PUBLIC_URL || 'http://localhost:5173').replace(/\/$/, '')

const PIED = `\n\n—\nPokeStars, collection, marketplace et bourse Pokémon\n${urlSite()}\nTu reçois cet e-mail parce que tu as un compte PokeStars. Les e-mails de suivi se désactivent depuis « Mon compte ».`

// Ne lève jamais : un e-mail raté ne doit pas faire échouer l'action en cours.
export async function envoyerEmail({ a, sujet, texte }) {
  if (!a || /\.invalid$/i.test(a)) return false
  if (!transport) {
    console.log(`[email] SMTP non configuré, e-mail non envoyé à ${a} : ${sujet}\n${texte}\n`)
    return false
  }
  try {
    await transport.sendMail({ from: EXPEDITEUR, to: a, subject: sujet, text: texte + PIED })
    return true
  } catch (err) {
    console.error('[email] échec de l\'envoi :', err.message)
    return false
  }
}
