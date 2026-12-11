// Modifier une annonce déjà en ligne : prix, état, langue, description,
// livraisons, photos… sans la supprimer (elle garde ses likes et ses
// conversations). Une annonce tirée de la collection garde le nom, la
// catégorie, l'extension et le numéro de l'article : le serveur les refuse.
import { useEffect, useState } from 'react'
import { api, euro, useToast, Modal, Choix } from './ui.jsx'
import { useFrais } from './market.jsx'
import PhotosAnnonce from './PhotosAnnonce.jsx'
import { ETAT_OPTIONS, CATEGORIES, LANGUES } from './PublierAnnoncePage.jsx'

const versFormulaire = (a) => ({
  nom: a.nom || '',
  categorie: a.categorie || '',
  set_extension: a.set_extension || '',
  numero_carte: a.numero_carte || '',
  prix: Number(a.prix).toFixed(2).replace('.', ','),
  etat: a.etat || '',
  gradation_societe: a.gradation_societe || '',
  gradation_note: a.gradation_note != null ? String(Number(a.gradation_note)).replace('.', ',') : '',
  langue: a.langue || 'Français',
  description: a.description || '',
})

function Champ({ label, htmlFor, children, className = '' }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="block text-sm font-semibold mb-1.5">{label}</label>
      {children}
    </div>
  )
}

export default function ModifierAnnonce({ annonce, token, onClose, onSaved }) {
  const toast = useToast()
  const frais = useFrais()
  const [form, setForm] = useState(null)
  const [photos, setPhotos] = useState([])
  const [livraisons, setLivraisons] = useState([])
  const [busy, setBusy] = useState(false)
  const [erreur, setErreur] = useState(null)

  useEffect(() => {
    if (!annonce) return
    setForm(versFormulaire(annonce))
    setPhotos(annonce.photos || [])
    setLivraisons(annonce.livraisons || [])
    setErreur(null)
  }, [annonce])

  if (!annonce || !form) return null
  const depuisCollection = Boolean(annonce.item_id)
  const set = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }))

  async function enregistrer(e) {
    e.preventDefault()
    const prix = Number(String(form.prix).replace(',', '.'))
    if (!(prix > 0)) return setErreur('Indique un prix supérieur à 0 €.')
    if (!livraisons.length) return setErreur('Coche au moins un mode d\'envoi.')
    setBusy(true); setErreur(null)
    try {
      const body = {
        prix, photos, livraisons,
        etat: form.etat, langue: form.langue, description: form.description,
        gradation_societe: form.etat === 'Gradée' ? form.gradation_societe : null,
        gradation_note: form.etat === 'Gradée' ? form.gradation_note : null,
        ...(depuisCollection ? {} : {
          nom: form.nom, categorie: form.categorie, set_extension: form.set_extension, numero_carte: form.numero_carte,
        }),
      }
      const upd = await api(`/api/annonces/${annonce.id}`, { token, method: 'PATCH', body })
      toast('Annonce mise à jour')
      onSaved(upd)
    } catch (err) { setErreur(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open={!!annonce} onClose={onClose} title="Modifier l'annonce" width="max-w-2xl">
      <form onSubmit={enregistrer} className="flex flex-col gap-4">
        {depuisCollection ? (
          <p className="rounded-2xl bg-screen px-4 py-3 text-sm">
            <strong>{annonce.nom}</strong>{annonce.set_extension ? `, ${annonce.set_extension}` : ''}
            <span className="block text-ink-soft mt-0.5">Cette annonce vient de ta collection : son nom et son extension suivent l'article.</span>
          </p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            <Champ label="Titre" htmlFor="m-nom" className="sm:col-span-2">
              <input id="m-nom" name="nom" value={form.nom} onChange={set} required maxLength={200} className="field w-full" />
            </Champ>
            <Champ label="Catégorie" htmlFor="m-cat">
              <Choix id="m-cat" name="categorie" value={form.categorie} onChange={set} className="field w-full">
                <option value="">Choisir</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Choix>
            </Champ>
            <Champ label="Extension" htmlFor="m-ext">
              <input id="m-ext" name="set_extension" value={form.set_extension} onChange={set} maxLength={150} className="field w-full" />
            </Champ>
            {form.categorie === 'Carte' && (
              <Champ label="Numéro de la carte" htmlFor="m-num">
                <input id="m-num" name="numero_carte" value={form.numero_carte} onChange={set} maxLength={30} className="field w-full tabular" />
              </Champ>
            )}
          </div>
        )}

        <div className="grid sm:grid-cols-3 gap-4">
          <Champ label="Prix" htmlFor="m-prix">
            <div className="relative">
              <input id="m-prix" name="prix" inputMode="decimal" value={form.prix} onChange={set} required className="field w-full tabular pr-9" />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-bold text-ink-soft">€</span>
            </div>
          </Champ>
          <Champ label="État" htmlFor="m-etat">
            <Choix id="m-etat" name="etat" value={form.etat} onChange={set} className="field w-full">
              <option value="">Choisir</option>
              {ETAT_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
            </Choix>
          </Champ>
          <Champ label="Langue" htmlFor="m-langue">
            <Choix id="m-langue" name="langue" value={form.langue} onChange={set} className="field w-full">
              {LANGUES.map((l) => <option key={l} value={l}>{l}</option>)}
            </Choix>
          </Champ>
        </div>

        {form.etat === 'Gradée' && (
          <div className="grid sm:grid-cols-2 gap-4">
            <Champ label="Société de gradation" htmlFor="m-societe">
              <Choix id="m-societe" name="gradation_societe" value={form.gradation_societe} onChange={set} className="field w-full">
                <option value="">Choisir</option>
                {(frais?.societes_gradation || []).map((o) => <option key={o} value={o}>{o}</option>)}
              </Choix>
            </Champ>
            <Champ label="Note du boîtier" htmlFor="m-note">
              <input id="m-note" name="gradation_note" inputMode="decimal" placeholder="10, 9,5…" value={form.gradation_note} onChange={set} className="field w-full tabular" />
            </Champ>
          </div>
        )}

        <Champ label="Description" htmlFor="m-desc">
          <textarea id="m-desc" name="description" rows={4} maxLength={3000} value={form.description} onChange={set} className="field w-full" />
        </Champ>

        <fieldset>
          <legend className="text-sm font-semibold mb-1.5">Modes d'envoi acceptés</legend>
          <div className="grid sm:grid-cols-2 gap-2">
            {(frais?.livraisons || []).map((l) => {
              const coche = livraisons.includes(l.id)
              return (
                <label key={l.id} className={`flex items-start gap-2.5 px-3 py-2.5 rounded-xl border-2 cursor-pointer ${coche ? 'border-ink bg-screen' : 'border-line'}`}>
                  <input type="checkbox" checked={coche} className="mt-1 accent-ink"
                    onChange={() => setLivraisons((x) => (coche ? x.filter((y) => y !== l.id) : [...x, l.id]))} />
                  <span className="text-sm">
                    <span className="block font-semibold">{l.label} <span className="font-normal text-ink-soft tabular">{l.prix ? euro(l.prix) : 'gratuit'}</span></span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>

        <div>
          <p className="text-sm font-semibold mb-1.5">Photos</p>
          <PhotosAnnonce token={token} photos={photos} onChange={setPhotos} />
        </div>

        {erreur && <p className="text-sm text-down font-semibold">{erreur}</p>}
        <div className="flex gap-3 justify-end">
          <button type="button" onClick={onClose} className="btn">Annuler</button>
          <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      </form>
    </Modal>
  )
}
