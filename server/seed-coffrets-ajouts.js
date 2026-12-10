import 'dotenv/config'
import { pool } from './db.js'

// Coffrets ajoutés à la demande, en plus de ceux de seed-coffret.js (qui n'en
// garde qu'un par extension). Recopient l'extension et la date de sortie du
// coffret principal de la même extension. Relançable sans risque.
//   - Héros Transcendants : Collection Poster Premium, modèles Méga-Lucario-ex
//     et Méga-Gardevoir-ex (demande utilisateur, 23/11/2026).
//   - Évolutions à Paldea : Coffre Aventure à Paldea (valisette, jouet Pikachu,
//     7 promos dont Pikachu, 6 boosters ; sorti en novembre 2023), sans coffret
//     modèle dans cette extension : extension et date données ici.
const AJOUTS = [
  { nom: 'Coffret — Héros Transcendants — Méga-Lucario-ex', modele: 'Coffret — Héros Transcendants' },
  { nom: 'Coffret — Héros Transcendants — Méga-Gardevoir-ex', modele: 'Coffret — Héros Transcendants' },
  // Zénith Suprême : Collection Spéciale Pikachu-VMAX (promos Pikachu-V et Pikachu-VMAX).
  { nom: 'Coffret — Zénith Suprême — Pikachu-V et Pikachu-VMAX', modele: 'Coffret — Zénith Suprême — Regieleki-V' },
  { nom: 'Coffret — Évolutions à Paldea — Coffre Aventure à Paldea', tcg_set_id: 'sv02', annee: 2023, date_sortie: '2023-11-24' },
  // Coffret Fulgudog-V (promos Fulgudog-V et Moumouton, Fulgudog-V jumbo,
  // 2 boosters Stars Étincelantes + 2 autres ; sorti le 18 mars 2022).
  { nom: 'Coffret — Stars Étincelantes — Fulgudog-V', tcg_set_id: 'swsh9', annee: 2022, date_sortie: '2022-03-18' },
  // Collection Premium Eaux Florissantes (151 : Florizarre-ex, Tortank-ex,
  // boosters 151 ; sortie début 2025, date anglaise du 7 février 2025).
  { nom: 'Coffret — 151 — Eaux Florissantes', tcg_set_id: 'sv03.5', annee: 2025, date_sortie: '2025-02-07' },
]

async function main() {
  let cnt = 0
  for (const a of AJOUTS) {
    const { rows: [trouve] } = a.modele
      ? await pool.query(`SELECT source, origine, annee, date_sortie, tcg_set_id FROM referentiel WHERE nom = $1`, [a.modele])
      : { rows: [{ source: 'manuel', origine: 'manuel', annee: a.annee, date_sortie: a.date_sortie, tcg_set_id: a.tcg_set_id }] }
    const m = trouve
    if (!m) { console.warn(`Modèle introuvable : ${a.modele}, ${a.nom} ignoré.`); continue }
    await pool.query(
      `INSERT INTO referentiel (nom, categorie, source, origine, annee, date_sortie, image_url, tcg_set_id)
       VALUES ($1, 'Coffret', $2, $3, $4, $5, NULL, $6)
       ON CONFLICT (nom) DO UPDATE SET categorie = 'Coffret', annee = $4, date_sortie = $5, tcg_set_id = $6`,
      [a.nom, m.source, m.origine, m.annee, m.date_sortie, m.tcg_set_id])
    cnt++
  }
  console.log(`Coffrets ajoutés ou mis à jour : ${cnt}`)
  await pool.end()
}

main().catch((err) => { console.error(err); process.exit(1) })
