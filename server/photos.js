// Photos des annonces : envoyées une par une par le vendeur, rangées sur le
// disque (uploads/annonces) et servies en statique sous /uploads.
//
// Le navigateur redimensionne et réencode chaque photo avant l'envoi (ce qui
// retire aussi les métadonnées EXIF, dont la position GPS). Ici on vérifie
// seulement le format réel du fichier (ses premiers octets, pas son nom) et on
// lui donne un nom aléatoire : on ne garde jamais le nom choisi par l'utilisateur.
import { Router } from 'express'
import express from 'express'
import { randomUUID } from 'node:crypto'
import { mkdirSync, existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { authMiddleware } from './auth.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads')
const DOSSIER = path.join(RACINE, 'annonces')
mkdirSync(DOSSIER, { recursive: true })

export const MAX_PHOTOS = 8
const TAILLE_MAX = 6 * 1024 * 1024
const CHEMIN = /^\/uploads\/annonces\/[0-9a-f-]{36}\.(jpg|png|webp)$/

// Format d'après la signature du fichier.
function formatDe(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  return null
}

// Liste de photos reçue avec une annonce : uniquement des fichiers envoyés ici.
export function photosValides(liste) {
  if (liste === undefined || liste === null) return []
  if (!Array.isArray(liste)) return null
  const propres = [...new Set(liste)]
  if (propres.length > MAX_PHOTOS) return null
  if (!propres.every((p) => typeof p === 'string' && CHEMIN.test(p) && existsSync(path.join(RACINE, p.slice('/uploads/'.length))))) return null
  return propres
}

export const photosRouter = Router()

// Fichiers servis tels quels, sans laisser le navigateur deviner un autre type.
photosRouter.use('/uploads', express.static(RACINE, {
  maxAge: '30d', immutable: true, index: false, dotfiles: 'deny',
  setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
}))

photosRouter.post('/api/annonces/photos', authMiddleware,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: TAILLE_MAX }),
  async (req, res) => {
    try {
      const buf = req.body
      if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'Aucune photo reçue.' })
      const ext = formatDe(buf)
      if (!ext) return res.status(415).json({ error: 'Formats acceptés : JPEG, PNG ou WebP.' })
      const nom = `${randomUUID()}.${ext}`
      await writeFile(path.join(DOSSIER, nom), buf)
      res.status(201).json({ url: `/uploads/annonces/${nom}` })
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Impossible d\'enregistrer la photo.' })
    }
  })

// Photo trop lourde : message lisible plutôt que l'erreur brute d'Express.
photosRouter.use((err, req, res, next) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Photo trop lourde (6 Mo maximum).' })
  next(err)
})
