// Relevé eBay par petits lots quotidiens (demande de l'utilisateur du
// 2026-12-17) : quelques centaines de recherches d'affilée font bloquer le
// navigateur par eBay (« robot »), alors chaque jour on n'en fait qu'un lot,
// en reprenant là où le lot précédent s'est arrêté. Quand la file est finie,
// elle recommence au début (les ventes déjà enregistrées ne sont pas doublées).
//
// Deux files dans donnees/file-releve.json, une recherche eBay par carte :
//   - brute : ventes non gradées (prix de la carte) ;
//   - gradee : ventes gradées, toutes sociétés et notes.
// Ordre (demande de l'utilisateur : « je veux juste les cartes alternatives,
// quand elles sont finies, gradées ou non, le reste ») :
//   1. alternatives du bloc Méga-Évolution, de la plus chère à la moins chère ;
//   2. alternatives des autres séries (Écarlate et Violet, Épée et Bouclier,
//      Soleil et Lune…), de la plus chère à la moins chère ;
//   3. le reste : cartes rares non alternatives du bloc Méga-Évolution
//      (Méga Hyper Rare, Hyper rare, Ultra Rare), puis, en brut, ses autres cartes.
// Les alternatives viennent de relever-gradees.mjs --cibles --alternatives.
//
// Usage (depuis C:\pokestars) :
//   node --env-file=.env server/dev/releve-ebay/lot-du-jour.mjs --preparer
//       (re)construit les files, positions remises à zéro (~3 min).
//   node server/dev/releve-ebay/lot-du-jour.mjs --lot brute|gradee [N]
//       JSON des N prochaines recherches de cette file (50 par défaut).
//   node --env-file=.env server/dev/releve-ebay/lot-du-jour.mjs --enregistrer brute|gradee <fichier> [--ecrire]
//       enregistre les ventes reçues (fichier du récepteur, dans donnees/) puis,
//       avec --ecrire, avance la file du nombre de recherches terminées.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const ici = path.dirname(fileURLToPath(import.meta.url))
const racine = path.resolve(ici, '../../..')
const FICHIER_FILE = path.join(ici, 'donnees', 'file-releve.json')
const SETS_MEGA = ['me01', 'me02', 'me02.5', 'me03', 'me04', 'me05', 'me06']
const BLOC_MEGA = /^me\d+(\.\d+)?-/
const SOCIETES = ' (PSA,CGC,PCA,BGS,Aura,SGC,Ace)'
const args = process.argv.slice(2)
const sorte = args[1]

const tcgdex = (chemin) => fetch(`https://api.tcgdex.net/v2/fr/${chemin}`).then((r) => {
  if (!r.ok) throw new Error(`TCGdex ${r.status} ${chemin}`)
  return r.json()
})
const lireFile = () => JSON.parse(fs.readFileSync(FICHIER_FILE, 'utf8'))
const ecrireFile = (f) => fs.writeFileSync(FICHIER_FILE, JSON.stringify(f, null, 1))
const sansSocietes = (r) => r.endsWith(SOCIETES) ? r.slice(0, -SOCIETES.length) : r

if (args[0] === '--preparer') {
  const { pool } = await import('../../db.js')
  const { infosRarete } = await import('../../cartes.js')
  const { rows } = await pool.query(`SELECT id, (data->'cardmarket'->>'actuel')::numeric AS prix FROM carte_prix`)
  const prix = new Map(rows.map((r) => [r.id, Number(r.prix) || 0]))

  // Cibles gradées de relever-gradees.mjs : alternatives de toutes les séries
  // et cartes rares du bloc Méga-Évolution. infosRarete dit qui est alternative.
  const sortie = execFileSync(process.execPath, ['--env-file=.env', path.join(ici, 'relever-gradees.mjs'), '--cibles', '--alternatives'],
    { cwd: racine, encoding: 'utf8', maxBuffer: 50e6, stdio: ['ignore', 'pipe', 'ignore'] })
  const cibles = JSON.parse(sortie.trim().split('\n').at(-1))
  const estAlt = new Map()
  let i = 0
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < cibles.length) {
      const c = cibles[i++]
      // « Illustration rare » comptée avec les alternatives, comme dans relever-gradees.mjs.
      const r = await infosRarete(c.carte_id).catch(() => ({}))
      estAlt.set(c.carte_id, r.alternative === true || r.rarete === 'Illustration rare')
    }
  }))
  const groupe = (id) => estAlt.get(id) ? (BLOC_MEGA.test(id) ? 0 : 1) : 2
  const classer = (liste) => liste.map((c, i) => ({ ...c, i }))
    .sort((a, b) => groupe(a.id) - groupe(b.id) || (prix.get(b.id) || 0) - (prix.get(a.id) || 0) || a.i - b.i)
    .map(({ i, ...c }) => c)

  const gradee = classer(cibles.map((c) => ({ id: c.carte_id, numero: c.numero, recherche: c.recherche })))
  const brute = cibles.map((c) => ({ id: c.carte_id, numero: c.numero, recherche: sansSocietes(c.recherche) }))
  const vues = new Set(brute.map((c) => c.id))
  for (const s of SETS_MEGA) {
    const set = await tcgdex(`sets/${s}`)
    const total = set.cardCount?.official
    for (const c of set.cards) {
      if (vues.has(c.id) || !/^\d+$/.test(c.localId)) continue
      const numero = `${c.localId}/${total}`
      brute.push({ id: c.id, numero, recherche: `${c.name.replace(/[-\u2010\u2011]/g, ' ')} ${numero}` })
    }
  }
  const b = classer(brute)
  ecrireFile({ brute: { recherches: b, position: 0 }, gradee: { recherches: gradee, position: 0 } })
  const alt = [...estAlt.values()].filter(Boolean).length
  console.log(`Files prêtes : ${alt} alternatives en tête ; brute ${b.length} recherches, gradée ${gradee.length}.`)
  await pool.end()
  process.exit(0)
}

if (!['brute', 'gradee'].includes(sorte)) {
  console.error('Usage : lot-du-jour.mjs --preparer | --lot brute|gradee [N] | --enregistrer brute|gradee <fichier> [--ecrire]')
  process.exit(1)
}
const file = lireFile()
const f = file[sorte]
const prochaines = (n) => Array.from({ length: Math.min(n, f.recherches.length) }, (_, i) => f.recherches[(f.position + i) % f.recherches.length])

if (args[0] === '--lot') {
  console.log(JSON.stringify(prochaines(Number(args[2]) || 50).map((c) => c.recherche)))
  process.exit(0)
}

if (args[0] === '--enregistrer') {
  // Nom seul (comme le donne le récepteur) : fichier du dossier donnees/.
  const fichier = /[\\/]/.test(args[2] || '') ? args[2] : `donnees/${args[2]}`
  const ecrire = args.includes('--ecrire')
  const recues = JSON.parse(fs.readFileSync(path.resolve(ici, fichier), 'utf8'))
  const repere = recues.find((v) => v.repere === 'fin')
  const faites = repere ? repere.faites : 0

  if (sorte === 'gradee') {
    const sortie = execFileSync(process.execPath, ['--env-file=.env', path.join(ici, 'relever-gradees.mjs'), fichier, '--alternatives', ...(ecrire ? ['--ecrire'] : [])],
      { cwd: racine, encoding: 'utf8', maxBuffer: 50e6, stdio: ['ignore', 'pipe', 'ignore'] })
    console.log(sortie.trim().split('\n').at(-1))
  } else {
    // Ventes non gradées : chaque vente reste à la carte de sa recherche, si son
    // titre porte le numéro complet de la carte et n'annonce pas de gradation.
    const { pool } = await import('../../db.js')
    const { attribuerVentesCartes, lirePrixEuro } = await import('../../cartes.js')
    const ebay = await import('../../sources/ebay.js')
    const lues = recues.filter((v) => v.recherche && v.prix)
      .map((v) => ({ recherche: v.recherche, titre: String(v.titre || '').slice(0, 200), prix: lirePrixEuro(v.prix), date: v.date ? String(v.date).slice(0, 40) : null }))
      .filter((v) => v.prix && !ebay.gradationDuTitre(v.titre))
    const cle = (v) => `${v.titre}|${Number(v.prix)}|${v.date}`
    let cartes = 0, ajoutees = 0
    for (const c of f.recherches) {
      const siennes = lues.filter((v) => v.recherche === c.recherche).map(({ recherche, ...v }) => v)
      if (!siennes.length) continue
      const ventes = attribuerVentesCartes(siennes, [c]).get(c.id) || []
      if (!ventes.length) continue
      const { rows: anciens } = await pool.query(
        `SELECT ventes FROM ebay_releve WHERE carte_id = $1 AND gradation IS NULL`, [c.id])
      const deja = new Set(anciens.flatMap((r) => (r.ventes || []).map(cle)))
      const nouvelles = ventes.filter((v) => !deja.has(cle(v)))
      cartes++
      if (!nouvelles.length) continue
      ajoutees += nouvelles.length
      if (ecrire) {
        const { prix, retenus } = ebay.medianeRobuste(nouvelles.map((v) => v.prix))
        await pool.query(
          `INSERT INTO ebay_releve (carte_id, user_id, mediane, nb, min, max, ecartees, ventes) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7)`,
          [c.id, prix.toFixed(2), retenus.length, retenus[0], retenus.at(-1), nouvelles.length - retenus.length, JSON.stringify(nouvelles)])
      }
    }
    console.log(`${lues.length} ventes non gradées lues, ${cartes} cartes avec des ventes, ${ajoutees} nouvelles${ecrire ? ' enregistrées' : ' (essai)'}.`)
    await pool.end()
  }

  if (!repere) console.log('Pas de repère de fin dans le fichier : la file n\'avance pas.')
  if (ecrire && faites) {
    f.position = (f.position + faites) % f.recherches.length
    ecrireFile(file)
  }
  console.log(`${faites} recherches terminées${repere?.bloque ? ' (eBay a bloqué la suite)' : ''} ; file ${sorte} : ${f.position}/${f.recherches.length}${ecrire ? '' : ' (essai : position inchangée)'}.`)
}
