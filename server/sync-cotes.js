// Synchronise la cote de chaque article d'une collection sur le prix affiché
// au catalogue :
//   - produit scellé (ETB, display…) : prixActuelsProduits, même ordre que la
//     page Catalogue (ventes eBay, Cardmarket FR, Bourse, annonces, boutique) ;
//   - carte : prixCartes, le prix affiché dans la grille d'un set.
// Une cote saisie à la main (cote_source = 'manuel') n'est jamais écrasée. Un
// article déjà synchronisé il y a moins de 30 min est laissé tel quel, pour ne
// pas tout relire à chaque ouverture de la collection.
import { pool } from './db.js'
import { prixActuelsProduits } from './catalogue-prix.js'
import { prixCartes, infosRarete, prixPourExemplaire, gradationDeEtat, cotesGradees } from './cartes.js'
import { noterCote } from './portefeuille.js'

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Identifiant TCGdex lu dans l'URL de l'image (éventuellement passée par le
// proxy /api/img?url=…) : assets.tcgdex.net/fr/sv/sv03.5/001/low.png → sv03.5-001.
export function carteIdDepuisImage(image) {
  if (!image) return null
  let url = String(image)
  try { url = new URL(url).searchParams.get('url') || url } catch {}
  const m = url.match(/assets\.tcgdex\.net\/[a-z-]+\/[^/]+\/([^/]+)\/([^/?#]+)/i)
  return m ? `${m[1]}-${m[2]}` : null
}

// Nom français d'un set → identifiant TCGdex (liste gardée 24 h).
let sets = null
async function idSetParNom(nom) {
  if (!sets || Date.now() - sets.at > 86400000) {
    const r = await fetch('https://api.tcgdex.net/v2/fr/sets', { headers: { 'User-Agent': 'PokeStars/1.0' } })
    if (!r.ok) throw new Error(`TCGdex ${r.status}`)
    const liste = await r.json()
    sets = { at: Date.now(), parNom: new Map(liste.map((s) => [norm(s.name), s.id])) }
  }
  return sets.parNom.get(norm(nom)) || null
}

async function carteIdDe(item) {
  if (item.carte_id) return item.carte_id
  const parImage = carteIdDepuisImage(item.image)
  if (parImage) return parImage
  if (!item.set_extension || !item.numero_carte) return null
  const set = await idSetParNom(item.set_extension).catch(() => null)
  return set ? `${set}-${item.numero_carte}` : null
}

// Rareté des cartes de la collection qui n'en ont pas encore (lue sur TCGdex,
// 5 cartes à la fois) et repérage des alternatives (infosRarete), pour les
// boutons Communes / ex / AR / Alternatives.
// Renvoie le nombre de cartes complétées.
export async function completerRaretes(userId) {
  const { rows } = await pool.query(
    `SELECT id, image, set_extension, numero_carte, carte_id FROM item
     WHERE user_id = $1 AND type = 'carte' AND nom IS NOT NULL AND quantite > 0
       AND (rarete IS NULL OR alternative IS NULL OR full_art IS NULL)`, [userId])
  let n = 0, i = 0
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < rows.length) {
      const it = rows[i++]
      const id = await carteIdDe(it).catch(() => null)
      if (!id) continue
      const { rarete, alternative, fullArt } = await infosRarete(id).catch(() => ({}))
      if (!rarete) continue
      await pool.query(`UPDATE item SET rarete = $2, alternative = $4, full_art = $5, carte_id = COALESCE(carte_id, $3) WHERE id = $1`,
        [it.id, rarete.slice(0, 60), id, alternative === true, fullArt === true])
      n++
    }
  }))
  return n
}

export async function syncCotesCollection(userId, { force = false } = {}) {
  const { rows: items } = await pool.query(
    `SELECT id, nom, type, image, set_extension, numero_carte, carte_id, cote_actuelle, etat, langue, origine, variante FROM item
     WHERE user_id = $1 AND nom IS NOT NULL AND quantite > 0
       AND COALESCE(cote_source, '') <> 'manuel'
       AND ($2 OR cote_updated_at IS NULL OR cote_updated_at < now() - interval '30 minutes')`,
    [userId, force])
  if (!items.length) return { maj: 0, verifies: 0 }

  const scelles = items.filter((i) => i.type !== 'carte')
  const cartes = items.filter((i) => i.type === 'carte')

  // Nom du produit au catalogue : « ETB — 151 ». Un article saisi autrement
  // (« ETB 151 », casse ou accents différents) y est rattaché par son nom normalisé.
  const { rows: ref } = await pool.query(`SELECT nom FROM referentiel`).catch(() => ({ rows: [] }))
  const parNorm = new Map(ref.map((r) => [norm(r.nom), r.nom]))
  const nomCatalogue = (nom) => parNorm.get(norm(nom)) || nom
  const prixScelles = await prixActuelsProduits(scelles.map((i) => nomCatalogue(i.nom))).catch(() => ({}))
  const idsCartes = new Map()
  for (const it of cartes) {
    const id = await carteIdDe(it)
    if (id) idsCartes.set(it.id, id)
  }
  const prixCarte = idsCartes.size ? await prixCartes([...new Set(idsCartes.values())]).catch(() => ({})) : {}

  // Cartes gradées (« Gradée — PSA 10 ») : cote tirée des seules ventes eBay
  // de cette note, relevées pour la carte. Sans relevé, la cote reste inchangée.
  const parGradation = new Map()
  for (const it of cartes) {
    const g = gradationDeEtat(it.etat)
    if (g && idsCartes.has(it.id)) parGradation.set(g, [...(parGradation.get(g) || []), idsCartes.get(it.id)])
  }
  const prixGrades = {}
  for (const [g, ids] of parGradation) prixGrades[g] = await cotesGradees([...new Set(ids)], g).catch(() => ({}))

  let maj = 0
  for (const it of items) {
    // Carte : prix de sa langue (française : prix FR selon l'état ; autre
    // langue : cote Cardmarket toutes langues).
    const gradation = it.type === 'carte' ? gradationDeEtat(it.etat) : null
    const grade = gradation ? prixGrades[gradation]?.[idsCartes.get(it.id)] : null
    const p = gradation
      ? (grade ? { prix: grade.mediane, source: 'ebay_gradee' } : null)
      : it.type === 'carte' ? prixPourExemplaire(prixCarte[idsCartes.get(it.id)], it) : prixScelles[nomCatalogue(it.nom)]
    const prix = Math.round(Number(p?.prix) * 100) / 100
    if (it.type === 'carte' && idsCartes.has(it.id) && !it.carte_id) {
      await pool.query(`UPDATE item SET carte_id = $2 WHERE id = $1`, [it.id, idsCartes.get(it.id)]).catch(() => {})
    }
    // Gradée sans vente relevée dans cette note : la cote de la carte brute
    // serait fausse (un PSA 10 vaut souvent bien plus). Elle est marquée « à
    // relever » : la collection l'affiche comme en attente, le relevé quotidien
    // des cartes gradées la remplira.
    if (gradation && !grade) {
      await pool.query(
        `UPDATE item SET cote_source = 'catalogue:gradee_a_relever', cote_updated_at = now() WHERE id = $1`, [it.id])
      continue
    }
    if (!(prix > 0)) continue
    const source = `catalogue:${p.source || 'inconnu'}`.slice(0, 40)
    await pool.query(
      `UPDATE item SET cote_actuelle = $2, cote_source = $3, cote_updated_at = now() WHERE id = $1`,
      [it.id, prix, source])
    if (Number(it.cote_actuelle) !== prix) maj++
    await noterCote(it.id, prix, source).catch(() => {})
    // L'achat moyen n'est jamais rempli automatiquement : il reste à 0 €
    // tant que l'utilisateur ne le saisit pas lui-même.
  }
  return { maj, verifies: items.length }
}
