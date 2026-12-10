// Scan d'un classeur : photo(s) d'une page de classeur → cartes reconnues.
//
// 1. Claude (vision) lit chaque carte visible : nom imprimé, numéro « 199/165 »,
//    code d'extension imprimé s'il est lisible, PV, attaques, et décrit le dessin.
// 2. Chaque carte lue est retrouvée chez TCGdex (nom + numéro), puis départagée
//    par le nombre de cartes imprimé (« /165 ») et le code d'extension. Numéro
//    illisible : toutes les versions du nom, filtrées par PV et attaques.
// 3. S'il reste plusieurs versions possibles, Claude compare le dessin de la
//    carte aux scans officiels de chaque version et choisit la bonne.
// Rien n'est ajouté ici : l'écran de validation montre les cartes trouvées et
// l'utilisateur choisit lesquelles ajouter (via /api/items/from-catalogue).
import { Router } from 'express'
import express from 'express'
import Anthropic from '@anthropic-ai/sdk'
import { authMiddleware } from './auth.js'
import { scanPromoFr, scanCorrige } from './scans-promos.js'

export const scanRouter = Router()
// Photos en base64 : bien au-delà de la limite par défaut (100 ko) d'express.json.
scanRouter.use('/api/scan-classeur', express.json({ limit: '40mb' }))

// Modèle du scan : Opus 5.5 par défaut (le plus précis) ; SCAN_MODELE=claude-haiku-5-5 (ou
// claude-sonnet-5-5) dans l'environnement pour un scan moins cher.
const MODELE = process.env.SCAN_MODELE || 'claude-opus-5-5'
// Prix en $ par million de tokens (entrée, sortie), pour le suivi du coût.
const PRIX = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] }
const TCGDEX = 'https://api.tcgdex.net/v2/fr'
const IMAGES_MAX = 6

const CONSIGNE = `Tu reçois la photo d'une ou plusieurs pages de classeur de cartes Pokémon (JCC).
Compte d'abord toutes les cartes visibles, même floues, coupées au bord ou vues de biais (nombre_visibles), puis liste CHAQUE carte, dans l'ordre de lecture (de gauche à droite, de haut en bas) : la liste doit en contenir autant.
Pour chaque carte, recopie ce qui est imprimé dessus :
- nom : le nom du Pokémon ou de la carte tel qu'imprimé, avec son suffixe (« Dracaufeu-ex », « Pikachu V », « Méga-Lucario-ex », « Dresseur : … » non, juste « Professeur Turum »). Garde la langue de la carte.
- numero : le numéro de la carte en bas (« 199 » pour « 199/165 », « TG05 », « SWSH020 »…), tel qu'imprimé, zéros compris (« 006 »).
- total : le nombre après la barre (« 165 » pour « 199/165 »), ou null s'il n'y en a pas.
- code_extension : le petit code d'extension imprimé à côté du numéro (« MEW », « PAF », « SSP »…), ou null s'il est illisible ou absent.
- langue : « fr », « en », « jp » ou autre code, d'après le texte de la carte.
- certitude : « haute » si nom et numéro sont nettement lisibles, « moyenne » si l'un des deux est deviné, « basse » sinon.
- position : où est la carte sur la photo (« photo 1, rangée 2, colonne 1 »).
- pv : les PV imprimés en haut à droite (« 210 »), ou null.
- attaques : les noms d'attaques et de talents lisibles, sinon une liste vide.
- pokemon : l'espèce du Pokémon DESSINÉ, reconnue à son apparence, en français et sans suffixe (« Flambusard », « Raikou », « Dracaufeu ») ; pour une carte Dresseur ou Énergie, son nom.
- dessin : une description courte de l'illustration (pose du Pokémon, décor, couleurs, cadre normal / pleine illustration / doré / arc-en-ciel).
Si le numéro est illisible, mets numero à null : ne l'invente pas. Si le nom est illisible, déduis-le du dessin et mets la certitude à « basse ».
Ne compte pas une même carte deux fois. Ignore les emplacements vides et les cartes retournées dont seul le dos est visible.`

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['nombre_visibles', 'cartes'],
  properties: {
    nombre_visibles: { type: 'integer' },
    cartes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['nom', 'numero', 'total', 'code_extension', 'langue', 'certitude', 'position', 'pv', 'attaques', 'pokemon', 'dessin'],
        properties: {
          nom: { type: 'string' },
          numero: { type: ['string', 'null'] },
          position: { type: 'string' },
          pv: { type: ['string', 'null'] },
          attaques: { type: 'array', items: { type: 'string' } },
          pokemon: { type: 'string' },
          dessin: { type: 'string' },
          total: { type: ['string', 'null'] },
          code_extension: { type: ['string', 'null'] },
          langue: { type: 'string' },
          certitude: { type: 'string', enum: ['haute', 'moyenne', 'basse'] },
        },
      },
    },
  },
}

let client = null
const claude = () => (client ||= new Anthropic())

// Appel à Claude avec suivi des tokens. Le repli serveur en cas de refus
// n'existe pas pour Haiku 5.5 : il n'est demandé que pour Opus et Sonnet.
async function appeler(params, compteur) {
  const repli = MODELE.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }
  const reponse = await claude().beta.messages.create({ model: MODELE, ...repli, ...params })
  const u = reponse.usage || {}
  const [pe, ps] = PRIX[MODELE] || [0, 0]
  const entree = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)
  const cout = (entree * pe + (u.output_tokens || 0) * ps) / 1e6
  if (compteur) {
    compteur.appels += 1
    compteur.entree += entree
    compteur.sortie += u.output_tokens || 0
    compteur.cout += cout
  }
  console.log(`[scan-classeur] ${MODELE} : ${entree} tokens entrée, ${u.output_tokens || 0} sortie, ${cout.toFixed(4)} $`)
  return reponse
}

// Scan carte par carte : chaque photo ne montre qu'une carte.
const CONSIGNE_CARTE = `Cette photo montre UNE SEULE carte Pokémon (JCC), tenue en main ou posée sur une table : décris uniquement cette carte, la plus grande et la plus nette de la photo. Ignore les autres cartes éventuellement visibles au bord. La liste « cartes » contient donc une seule carte (aucune si la photo ne montre pas de carte lisible), et nombre_visibles vaut 1 (ou 0).
`

// Lecture des cartes par Claude. Fallback serveur en cas de refus (voir la doc
// « refusals and fallback ») ; un refus final renvoie une erreur lisible.
async function lireCartes(images, compteur, essai = 1, uneCarte = false) {
  const contenu = [
    ...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.media_type, data: im.data } })),
    { type: 'text', text: uneCarte ? CONSIGNE_CARTE + CONSIGNE : CONSIGNE },
  ]
  const reponse = await appeler({
    max_tokens: 16000,
    output_config: { effort: 'high', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: contenu }],
  }, compteur)
  if (reponse.stop_reason === 'refusal') throw new Error('La photo n\'a pas pu être analysée.')
  if (reponse.stop_reason === 'max_tokens') throw new Error('Trop de cartes sur la photo : envoie une page à la fois.')
  const texte = reponse.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
  const lu = JSON.parse(texte)
  const cartes = lu.cartes || []
  console.log(`[scan-classeur] lecture ${essai} : ${cartes.length} carte(s) sur ${lu.nombre_visibles} visibles`)
  // Une carte par photo : jamais plus d'une, et pas de relecture.
  if (uneCarte) return cartes.slice(0, 1)
  // Liste incomplète (il arrive qu'une seule carte soit décrite) : une relecture.
  // Jusqu'à 3 lectures ; on garde la plus complète.
  if (essai < 3 && cartes.length < (lu.nombre_visibles || 0)) {
    const autre = await lireCartes(images, compteur, essai + 1)
    if (autre.length > cartes.length) return autre
  }
  return cartes
}

// ── Correspondance TCGdex ────────────────────────────────────────────────────
const setsCache = new Map()
function infosSet(setId) {
  if (!setsCache.has(setId)) {
    setsCache.set(setId, fetch(`${TCGDEX}/sets/${encodeURIComponent(setId)}`).then((r) => r.json())
      .then((s) => ({ total: s.cardCount?.official ?? null, code: s.abbreviation?.official ?? null, nom: s.name }))
      .catch(() => { setsCache.delete(setId); return {} }))
  }
  return setsCache.get(setId)
}
// Cartes du jeu physique seulement (pas Pokémon TCG Pocket : A1-…, P-A-…).
const physique = (id) => !/^(A\d|P-A|B\d)/i.test(id)
const sansZeros = (n) => String(n || '').replace(/^0+(?=\w)/, '')

async function chercher(nom, numero) {
  const essais = [...new Set([numero, sansZeros(numero), sansZeros(numero).padStart(3, '0')])].filter(Boolean)
  const trouvees = new Map()
  for (const n of essais) {
    const r = await fetch(`${TCGDEX}/cards?name=${encodeURIComponent(nom)}&localId=${encodeURIComponent(n)}`).then((x) => x.json()).catch(() => [])
    for (const c of Array.isArray(r) ? r : []) if (physique(c.id) && sansZeros(c.localId).toLowerCase() === sansZeros(numero).toLowerCase()) trouvees.set(c.id, c)
  }
  return [...trouvees.values()]
}

const compact = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f\u2010-\u2015\s-]/g, '').toLowerCase()

// Nombre de scans comparés au dessin d'une carte, au plus.
const MAX_DESSINS = 24

// Toutes les cartes dont le nom commence par celui de l'espèce (« Flambusard »
// → Flambusard, Flambusard V, Flambusard-ex…), du jeu physique.
async function toutesLesVersions(espece) {
  const r = await fetch(`${TCGDEX}/cards?name=${encodeURIComponent(espece)}`).then((x) => x.json()).catch(() => [])
  return (Array.isArray(r) ? r : []).filter((c) => physique(c.id) && compact(c.name).startsWith(compact(espece)))
}

// Toutes les versions d'une carte par son nom (sans le numéro), filtrées par
// les PV lus.
async function chercherParNom(nom, lue) {
  const pv = String(lue.pv || '').replace(/\D/g, '')
  const lire = async (avecPv) => {
    const r = await fetch(`${TCGDEX}/cards?name=${encodeURIComponent(nom)}${avecPv && pv ? `&hp=${pv}` : ''}`).then((x) => x.json()).catch(() => [])
    const toutes = (Array.isArray(r) ? r : []).filter((c) => physique(c.id))
    // Nom exact, sinon un nom qui le prolonge (« Raikou » → « Raikou-ex » quand
    // le suffixe a été mal lu).
    const exactes = toutes.filter((c) => compact(c.name) === compact(nom))
    return exactes.length ? exactes : toutes.filter((c) => compact(c.name).startsWith(compact(nom)))
  }
  // PV mal lus : on réessaie sans eux.
  let cands = await lire(true)
  if (!cands.length && pv) cands = await lire(false)
  return cands
}

// Garde les versions dont une attaque ou un talent porte un nom lu sur la carte.
async function filtrerParAttaques(cands, lue, max = 12) {
  const attaques = (lue.attaques || []).map(compact).filter(Boolean)
  if (attaques.length && cands.length > 1 && cands.length <= 60) {
    const details = await Promise.all(cands.map((c) => fetch(`${TCGDEX}/cards/${encodeURIComponent(c.id)}`).then((x) => x.json()).catch(() => null)))
    const avec = cands.filter((c, i) => {
      const d = details[i]
      const noms = [...(d?.attacks || []), ...(d?.abilities || [])].map((a) => compact(a.name))
      return attaques.some((a) => noms.includes(a))
    })
    if (avec.length) cands = avec
  }
  return cands.slice(0, max)
}

async function retrouver(lue) {
  const nom = String(lue.nom || '').trim()
  const numero = String(lue.numero || '').trim()
  if (!nom) return { lue, carte: null, alternatives: [] }
  // Nom lu, et nom sans suffixe (« Mewtwo-EX » → « Mewtwo ») : TCGdex n'écrit pas
  // toujours le suffixe pareil (« Mewtwo EX » avec une espace pour XY).
  const base = nom.split(/[- ](ex|EX|GX|V|VMAX|VSTAR|V-UNION)\b/)[0].trim()
  const parId = new Map()
  if (numero) for (const n of [...new Set([nom, base])]) for (const c of await chercher(n, numero)) parId.set(c.id, c)
  // Numéro illisible ou faux : toutes les cartes de l'espèce DESSINÉE (« Flambusard »,
  // quel que soit le suffixe lu : V, ex, VMAX…), que la comparaison du dessin
  // départagera. Le texte lu (suffixe, PV) n'écarte rien : il est souvent mal lu.
  if (!parId.size) {
    const espece = String(lue.pokemon || '').trim() || base
    for (const n of [...new Set([espece, base])]) for (const c of await toutesLesVersions(n)) parId.set(c.id, c)
    let cands = [...parId.values()]
    // Trop de versions pour les comparer toutes : les attaques lues, puis les PV, resserrent.
    if (cands.length > MAX_DESSINS) cands = await filtrerParAttaques(cands, lue, MAX_DESSINS * 3)
    if (cands.length > MAX_DESSINS && lue.pv) {
      const pv = String(lue.pv).replace(/\D/g, '')
      const r = await fetch(`${TCGDEX}/cards?name=${encodeURIComponent(espece)}&hp=${pv}`).then((x) => x.json()).catch(() => [])
      const ids = new Set((Array.isArray(r) ? r : []).map((c) => c.id))
      const avecPv = cands.filter((c) => ids.has(c.id))
      if (avecPv.length) cands = avecPv
    }
    parId.clear()
    for (const c of cands) parId.set(c.id, c)
  }
  const cands = [...parId.values()]
  const notees = await Promise.all(cands.map(async (c) => {
    const setId = c.id.slice(0, c.id.lastIndexOf('-'))
    const s = await infosSet(setId)
    let score = 0
    if (lue.total && s.total && Number(lue.total) === Number(s.total)) score += 2
    if (lue.code_extension && s.code && lue.code_extension.toUpperCase() === String(s.code).toUpperCase()) score += 3
    if (compact(c.name) === compact(nom)) score += 1
    if (numero && sansZeros(c.localId).toLowerCase() === sansZeros(numero).toLowerCase()) score += 1
    return {
      score,
      carte: {
        id: c.id, nom: c.name, numero: c.localId, extension: s.nom || setId,
        image: scanCorrige(c.id)?.low || (c.image ? `${c.image}/low.png` : (scanPromoFr(c.id)?.low || null)),
        numeroComplet: s.total ? `${c.localId}/${s.total}` : c.localId,
      },
    }
  }))
  notees.sort((a, b) => b.score - a.score)
  // Une seule candidate, ou une qui se détache : retenue. Sinon, l'utilisateur choisit.
  const sure = notees.length === 1 || (notees.length > 1 && notees[0].score > notees[1].score)
  return {
    lue,
    carte: sure ? notees[0].carte : null,
    alternatives: notees.map((n) => n.carte).slice(0, MAX_DESSINS),
  }
}

// ── Comparaison du dessin ────────────────────────────────────────────────────
// Quand le texte ne suffit pas (numéro illisible, plusieurs versions d'une
// même carte : normale, pleine illustration, promo…), Claude compare la carte
// de la photo aux scans officiels des versions candidates et choisit celle
// dont l'illustration correspond.
const SCHEMA_DESSIN = {
  type: 'object',
  additionalProperties: false,
  required: ['choix', 'certitude', 'raison'],
  properties: {
    choix: { type: ['integer', 'null'] },
    certitude: { type: 'string', enum: ['haute', 'moyenne', 'basse'] },
    raison: { type: 'string' },
  },
}
async function comparerDessin(images, resultat, compteur) {
  const cands = resultat.alternatives.filter((a) => a.image).slice(0, MAX_DESSINS)
  if (cands.length < 2) return resultat
  const { lue } = resultat
  const contenu = [
    ...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.media_type, data: im.data } })),
    { type: 'text', text: `Sur la photo, regarde la carte ${lue.position} (Pokémon dessiné : ${lue.pokemon || lue.nom}). Illustration décrite : ${lue.dessin}.
Voici les scans officiels de toutes les cartes possibles de ce Pokémon, numérotés. Le texte lu sur la photo peut être faux (suffixe V ou ex, PV) : fie-toi d'abord au DESSIN. Compare l'illustration (pose du Pokémon, cadrage, décor, couleurs, cadre normal / pleine illustration / doré) et la mise en page de la carte.
Réponds le numéro du scan qui est la même carte, ou null si aucun ne correspond.
Plusieurs scans peuvent avoir exactement la même illustration (carte d'extension et sa réédition en promo, par exemple) : choisis alors seulement si le numéro, le symbole d'extension ou l'étoile « PROMO » se lisent sur la photo ; sinon donne le premier de ces scans avec la certitude « basse ».` },
  ]
  cands.forEach((c, i) => {
    contenu.push({ type: 'text', text: `Scan ${i + 1} : ${c.nom}, ${c.extension} n° ${c.numeroComplet}` })
    contenu.push({ type: 'image', source: { type: 'url', url: c.image } })
  })
  try {
    const reponse = await appeler({
      max_tokens: 4000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA_DESSIN } },
      messages: [{ role: 'user', content: contenu }],
    }, compteur)
    if (reponse.stop_reason === 'refusal') return resultat
    const r = JSON.parse(reponse.content.filter((b) => b.type === 'text').map((b) => b.text).join(''))
    const choisie = Number.isInteger(r.choix) ? cands[r.choix - 1] : null
    if (!choisie) return resultat
    return { ...resultat, carte: r.certitude === 'basse' ? null : choisie, parDessin: { id: choisie.id, certitude: r.certitude, raison: r.raison } }
  } catch (err) {
    console.error('[scan-classeur] dessin', err.status || '', err.message)
    return resultat
  }
}

scanRouter.post('/api/scan-classeur', authMiddleware, async (req, res) => {
  const images = (Array.isArray(req.body?.images) ? req.body.images : [])
    .filter((im) => typeof im?.data === 'string' && /^image\/(jpeg|png|webp|gif)$/.test(im.media_type))
    .slice(0, IMAGES_MAX)
  if (!images.length) return res.status(400).json({ error: 'Aucune photo reçue.' })
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'Analyse de photo indisponible : clé ANTHROPIC_API_KEY absente.' })
  try {
    const compteur = { modele: MODELE, appels: 0, entree: 0, sortie: 0, cout: 0 }
    // mode « carte » : une photo = une carte (scan carte par carte).
    const uneCarte = req.body?.mode === 'carte'
    const lues = await lireCartes(uneCarte ? images.slice(0, 1) : images, compteur, 1, uneCarte)
    const resultats = []
    // 4 recherches TCGdex à la fois.
    for (let i = 0; i < lues.length; i += 4) resultats.push(...await Promise.all(lues.slice(i, i + 4).map(retrouver)))
    // Cartes non départagées par le texte : comparaison du dessin, 4 à la fois.
    for (let i = 0; i < resultats.length; i += 4) {
      const lot = resultats.slice(i, i + 4)
      const faits = await Promise.all(lot.map((r) => ((!r.carte || r.lue.certitude !== 'haute') && r.alternatives.length > 1 ? comparerDessin(images, r, compteur) : r)))
      faits.forEach((f, k) => { resultats[i + k] = f })
    }
    console.log(`[scan-classeur] total ${MODELE} : ${compteur.appels} appels, ${compteur.entree} + ${compteur.sortie} tokens, ${compteur.cout.toFixed(4)} $`)
    res.json({ cartes: resultats, conso: compteur })
  } catch (err) {
    console.error('[scan-classeur]', err.status || '', err.message)
    if (err instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'Trop de demandes d\'analyse : réessaie dans une minute.' })
    if (err instanceof Anthropic.APIError) return res.status(502).json({ error: 'Le service d\'analyse de photo ne répond pas, réessaie plus tard.' })
    res.status(500).json({ error: err.message || 'Analyse impossible.' })
  }
})
