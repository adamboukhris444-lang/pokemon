import { useEffect, useMemo, useState } from 'react'
import { api, euro, useToast, Empty, Choix } from './ui.jsx'
import { ArticleImage, produitKey, useFrais, commissionDe } from './market.jsx'
import PhotosAnnonce from './PhotosAnnonce.jsx'
import { EngagementVideo } from './SecuritePage.jsx'
import { DemandeProduit } from './Confiance.jsx'

export const ETAT_OPTIONS = ['Neuf scellé', 'Near Mint', 'Excellent', 'Bon état', 'Joué', 'Abîmé', 'Gradée']
export const CATEGORIES = ['Carte', 'Booster', 'ETB', 'Display', 'Coffret', 'Tin', 'Bundle', 'Accessoire']
// Catégorie d'un produit scellé d'après son nom (« ETB — Nuit Noire », « Display 151 »…).
const categorieDuNom = (nom) => {
  const t = String(nom || '').trim()
  return CATEGORIES.find((c) => c !== 'Carte' && t.toLowerCase().startsWith(c.toLowerCase()) && !/\p{L}/u.test(t[c.length] || '')) || null
}
export const LANGUES = ['Français', 'Anglais', 'Japonais', 'Allemand', 'Italien', 'Espagnol', 'Coréen', 'Chinois']

function Field({ label, hint, htmlFor, children }) {
  return (
    <div>
      <label className="block text-sm font-semibold mb-1.5" htmlFor={htmlFor}>
        {label}{hint && <span className="font-normal text-ink-soft"> {hint}</span>}
      </label>
      {children}
    </div>
  )
}

// Cote du produit à la Bourse pendant la saisie : aide le vendeur à fixer un prix réaliste.
function useCote(form) {
  const key = form.nom ? produitKey(form) : null
  const [cote, setCote] = useState(null)
  useEffect(() => {
    if (!key) { setCote(null); return }
    const t = setTimeout(() => {
      api(`/api/bourse/produit?key=${encodeURIComponent(key)}`)
        .then(({ ventes, offres }) => setCote({
          dernier: ventes.at(-1)?.prix,
          moyenne: ventes.length ? ventes.reduce((s, v) => s + Number(v.prix), 0) / ventes.length : null,
          nb: ventes.length,
          offre: offres[0]?.prix,
        }))
        .catch(() => setCote(null))
    }, 350)
    return () => clearTimeout(t)
  }, [key])
  return cote
}

export default function PublierAnnoncePage({ token, itemId, onPublished, onBack }) {
  const toast = useToast()
  const [mode, setMode] = useState('collection')
  const [items, setItems] = useState(null)
  const [itemSearch, setItemSearch] = useState('')
  // Dans « Depuis ma collection » : produits scellés et cartes séparés.
  const [genre, setGenre] = useState('scelle')
  const [item, setItem] = useState(null)
  const [form, setForm] = useState({ nom: '', categorie: '', etat: '', set_extension: '', numero_carte: '', prix: '', description: '', image_url: '', langue: 'Français', gradation_societe: '', gradation_note: '' })
  const [photos, setPhotos] = useState([])
  const [engagement, setEngagement] = useState(false)
  const [livraisons, setLivraisons] = useState(['lettre_suivie', 'point_relais', 'colissimo'])
  const frais = useFrais()
  const [extensions, setExtensions] = useState([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    api('/api/extensions').then(setExtensions).catch(() => {})
    api('/api/items', { token }).then(setItems).catch(() => setItems([]))
  }, [token])

  const cote = useCote(form)
  // Plafond des nouveaux vendeurs : affiché avant la saisie du prix plutôt qu'en erreur après.
  const [plafond, setPlafond] = useState(null)
  useEffect(() => { api('/api/vendeur/me', { token }).then((v) => setPlafond(v.plafond ? v : null)).catch(() => {}) }, [token])

  // Arrivée depuis Ma collection (« Vendre ») : l'article est présélectionné.
  useEffect(() => {
    if (!itemId || !items || item) return
    const i = items.find((x) => String(x.id) === String(itemId))
    if (i) { setMode('collection'); pick(i) }
  }, [itemId, items])

  const extensionsByBloc = useMemo(() => extensions.reduce((acc, ext) => {
    (acc[ext.bloc || 'Autre'] ||= []).push(ext)
    return acc
  }, {}), [extensions])

  const shownItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase()
    return (items || [])
      .filter((i) => (genre === 'carte') === (i.type === 'carte'))
      .filter((i) => !q || [i.nom, i.set_extension].some((f) => (f || '').toLowerCase().includes(q)))
  }, [items, itemSearch, genre])
  const nbCartes = (items || []).filter((i) => i.type === 'carte').length
  const nbScelles = (items || []).length - nbCartes
  // Collection sans produit scellé : on ouvre directement sur les cartes.
  useEffect(() => { if (items && !nbScelles && nbCartes) setGenre('carte') }, [items]) // eslint-disable-line react-hooks/exhaustive-deps

  function pick(i) {
    setItem(i)
    setForm({
      ...form,
      nom: i.nom, set_extension: i.set_extension || '', numero_carte: i.numero_carte || '',
      categorie: i.type === 'carte' ? 'Carte' : categorieDuNom(i.nom) || form.categorie, etat: i.etat || form.etat,
      image_url: i.image || '', prix: Number(i.cote_actuelle) > 0 ? Number(i.cote_actuelle).toFixed(2) : form.prix,
    })
  }

  function handleChange(e) { setForm({ ...form, [e.target.name]: e.target.value }) }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null); setSubmitting(true)
    try {
      const data = await api('/api/annonces', {
        token, method: 'POST',
        body: { ...form, livraisons, photos, engagement_video: engagement, prix: Number(String(form.prix).replace(',', '.')), item_id: mode === 'collection' ? item?.id : undefined },
      })
      toast('Annonce publiée sur la marketplace')
      onPublished(data)
    } catch (err) { setError(err.message) } finally { setSubmitting(false) }
  }

  const prix = Number(String(form.prix).replace(',', '.'))
  const pv = item && prix > 0 ? prix - Number(item.prix_achat || 0) : null
  const showForm = mode === 'libre' || item

  return (
    <div className="max-w-4xl mx-auto py-8 pb-16">
      <button onClick={onBack} className="btn btn-ghost btn-sm -ml-3 mb-3">← Retour</button>
      <h1 className="text-4xl sm:text-5xl mb-6">Publier une annonce</h1>

      <div className="inline-flex bg-surface border border-line rounded-full p-1 mb-6" role="tablist">
        {[['collection', 'Depuis ma collection'], ['libre', 'Saisie libre']].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={mode === id}
            onClick={() => { setMode(id); setItem(null) }}
            className={`px-4 py-2 rounded-full text-sm font-semibold cursor-pointer transition-colors ${mode === id ? 'bg-ink text-surface' : 'text-ink-soft hover:text-ink'}`}>
            {label}
          </button>
        ))}
      </div>

      {mode === 'collection' && !item && (
        <div className="page-in">
          {items === null ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-52" />)}</div>
          ) : items.length === 0 ? (
            <Empty title="Ta collection est vide" action={<button onClick={() => setMode('libre')} className="btn btn-primary">Passer en saisie libre</button>}>
              Ajoute des articles à ta collection pour les vendre en un clic, ou décris ton article à la main.
            </Empty>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 mb-4" role="group" aria-label="Type d'article">
                {[['scelle', '📦 Produits scellés', nbScelles], ['carte', '🃏 Cartes', nbCartes]].map(([id, label, n]) => (
                  <button key={id} type="button" onClick={() => setGenre(id)} aria-pressed={genre === id}
                    className={`flex items-center justify-center gap-2 px-4 py-3 rounded-2xl border-2 font-semibold cursor-pointer transition-colors ${
                      genre === id ? 'border-ink bg-ink text-surface' : 'border-line bg-surface hover:border-ink'}`}>
                    {label} <span className={`text-xs tabular rounded-full px-2 py-0.5 ${genre === id ? 'bg-surface/20' : 'bg-screen text-ink-soft'}`}>{n}</span>
                  </button>
                ))}
              </div>
              <label className="sr-only" htmlFor="pick-search">Chercher dans ma collection</label>
              <input id="pick-search" type="search" className="field mb-4" value={itemSearch} onChange={(e) => setItemSearch(e.target.value)}
                placeholder={genre === 'carte' ? 'Chercher une carte de ma collection' : 'Chercher un produit scellé de ma collection'} />
              {shownItems.length === 0 && (
                <p className="text-ink-soft text-center py-10">
                  {itemSearch.trim() ? 'Aucun article ne correspond à ta recherche.' : genre === 'carte' ? 'Aucune carte dans ta collection.' : 'Aucun produit scellé dans ta collection.'}
                </p>
              )}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
                {shownItems.map((i, idx) => (
                  <button key={i.id} onClick={() => pick(i)} style={{ '--i': Math.min(idx, 20) }}
                    className="rise text-left bg-surface border border-line rounded-2xl p-3 cursor-pointer hover:border-ink hover:-translate-y-0.5 transition-all">
                    <ArticleImage src={i.image} alt={i.nom} categorie={i.type === 'carte' ? 'Carte' : null} className="w-full h-32 rounded-lg bg-screen" />
                    <p className="font-semibold text-sm mt-2 line-clamp-2 leading-snug">{i.nom}</p>
                    <p className="text-xs text-ink-soft mt-0.5">{i.quantite} exemplaire{i.quantite > 1 ? 's' : ''}{Number(i.cote_actuelle) > 0 ? `, coté ${euro(i.cote_actuelle)}` : ''}</p>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="page-in grid lg:grid-cols-[1fr_300px] gap-6 items-start">
          <div className="panel p-6 flex flex-col gap-4">
            {item ? (
              <div className="flex items-center gap-4 p-3 rounded-2xl bg-screen">
                <ArticleImage src={item.image} alt="" className="w-14 h-16 rounded-lg bg-surface" />
                <div className="flex-1 min-w-0">
                  <p className="font-bold">{item.nom}</p>
                  <p className="text-sm text-ink-soft">{[item.set_extension, item.numero_carte && `n° ${item.numero_carte}`].filter(Boolean).join(', ')}</p>
                </div>
                <button type="button" onClick={() => setItem(null)} className="btn btn-sm">Changer</button>
              </div>
            ) : (
              <>
                <Field label="Nom de l'article" htmlFor="p-nom">
                  <input id="p-nom" className="field" name="nom" value={form.nom} onChange={handleChange} required placeholder="Dracaufeu ex, ETB Évolutions Prismatiques…" />
                </Field>
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Extension" hint="(facultatif)" htmlFor="p-set">
                    <Choix id="p-set" className="field" name="set_extension" value={form.set_extension} onChange={handleChange}>
                      <option value="">Aucune</option>
                      {Object.entries(extensionsByBloc).map(([bloc, exts]) => (
                        <optgroup key={bloc} label={bloc}>
                          {exts.map((x) => <option key={x.id} value={x.nom}>{x.nom}{x.code ? ` (${x.code})` : ''}</option>)}
                        </optgroup>
                      ))}
                    </Choix>
                  </Field>
                  <Field label="Numéro de carte" hint="(facultatif)" htmlFor="p-num">
                    <input id="p-num" className="field" name="numero_carte" value={form.numero_carte} onChange={handleChange} placeholder="4/102" />
                  </Field>
                </div>
                <Field label="Image du produit" hint="(adresse web, si tu n'as pas de photo)" htmlFor="p-img">
                  <input id="p-img" className="field" name="image_url" value={form.image_url} onChange={handleChange} placeholder="https://…" />
                </Field>
              </>
            )}

            <PhotosAnnonce token={token} photos={photos} onChange={setPhotos} />

            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Catégorie" htmlFor="p-cat">
                <Choix id="p-cat" className="field" name="categorie" value={form.categorie} onChange={handleChange} required>
                  <option value="">Choisir</option>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </Choix>
              </Field>
              <Field label="État" htmlFor="p-etat">
                <Choix id="p-etat" className="field" name="etat" value={form.etat} onChange={handleChange} required>
                  <option value="">Choisir</option>
                  {ETAT_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                </Choix>
              </Field>
            </div>

            {form.etat === 'Gradée' && (
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Société de gradation" htmlFor="p-societe">
                  <Choix id="p-societe" className="field" name="gradation_societe" value={form.gradation_societe} onChange={handleChange} required>
                    <option value="">Choisir</option>
                    {(frais?.societes_gradation || []).map((o) => <option key={o} value={o}>{o}</option>)}
                  </Choix>
                </Field>
                <Field label="Note du boîtier" htmlFor="p-note">
                  <input id="p-note" className="field tabular" name="gradation_note" inputMode="decimal" placeholder="10, 9,5…"
                    value={form.gradation_note} onChange={handleChange} required />
                </Field>
              </div>
            )}

            <fieldset>
              <legend className="text-sm font-semibold mb-1.5">Modes d'envoi acceptés</legend>
              <p className="text-xs text-ink-soft mb-2">L'acheteur choisit parmi ceux-ci et paie la livraison en plus du prix.</p>
              <div className="grid sm:grid-cols-2 gap-2">
                {(frais?.livraisons || []).map((l) => {
                  const coche = livraisons.includes(l.id)
                  return (
                    <label key={l.id} className={`flex items-start gap-2.5 px-3 py-2.5 rounded-xl border-2 cursor-pointer transition-colors ${coche ? 'border-ink bg-screen' : 'border-line hover:border-ink-soft'}`}>
                      <input type="checkbox" checked={coche} className="mt-1 accent-ink"
                        onChange={() => setLivraisons((x) => (coche ? x.filter((y) => y !== l.id) : [...x, l.id]))} />
                      <span className="text-sm">
                        <span className="block font-semibold">{l.label} <span className="font-normal text-ink-soft tabular">{l.prix ? euro(l.prix) : 'gratuit'}</span></span>
                        <span className="block text-xs text-ink-soft">{l.detail}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
              {livraisons.length === 0 && <p className="text-xs text-down font-semibold mt-1.5">Coche au moins un mode d'envoi.</p>}
            </fieldset>

            <Field label="Langue de la carte" htmlFor="p-langue">
              <Choix id="p-langue" className="field" name="langue" value={form.langue} onChange={handleChange}>
                {LANGUES.map((l) => <option key={l} value={l}>{l}</option>)}
              </Choix>
              {form.langue !== 'Français' && (
                <p className="text-xs text-ink-soft mt-1.5">La Bourse ne cote que les cartes françaises : cette vente n'entrera pas dans le cours.</p>
              )}
            </Field>

            <Field label="Description" hint="(facultatif)" htmlFor="p-desc">
              <textarea id="p-desc" className="field resize-none" name="description" value={form.description} onChange={handleChange} rows={3}
                placeholder="Défauts éventuels, mode d'envoi, remise en main propre…" />
            </Field>
          </div>

          <aside className="panel p-6 flex flex-col gap-4 lg:sticky lg:top-24">
            <Field label="Prix de vente" htmlFor="p-prix">
              <div className="relative">
                <input id="p-prix" className="field text-2xl font-display font-bold tabular pr-10" name="prix" inputMode="decimal"
                  value={form.prix} onChange={handleChange} required placeholder="0,00" />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-ink-soft">€</span>
              </div>
            </Field>

            {plafond && (
              <p className={`text-xs -mt-2 ${prix > plafond.plafond ? 'text-down font-semibold' : 'text-ink-soft'}`}>
                Nouveau vendeur : {euro(plafond.plafond, 0)} maximum par annonce jusqu'à ta {plafond.ventes_pour_lever_plafond}ᵉ vente finalisée.
              </p>
            )}

            <DemandeProduit nom={form.nom} set_extension={form.set_extension} langue={form.langue} />

            <div className="rounded-2xl bg-screen p-4 text-sm">
              <p className="font-bold mb-2">Cours à la Bourse</p>
              {cote?.nb ? (
                <dl className="grid grid-cols-2 gap-y-1.5 tabular">
                  <dt className="text-ink-soft">Dernière vente</dt><dd className="text-right font-semibold">{euro(cote.dernier)}</dd>
                  <dt className="text-ink-soft">Moyenne ({cote.nb})</dt><dd className="text-right font-semibold">{euro(cote.moyenne)}</dd>
                  {cote.offre && <><dt className="text-ink-soft">Moins chère en ligne</dt><dd className="text-right font-semibold">{euro(cote.offre)}</dd></>}
                </dl>
              ) : (
                <p className="text-ink-soft">{form.nom ? 'Ce produit n\'a encore jamais été vendu ici : ta vente fixera son premier cours.' : 'Choisis un article pour voir son cours.'}</p>
              )}
              {cote?.dernier && (
                <button type="button" onClick={() => setForm({ ...form, prix: Number(cote.dernier).toFixed(2) })} className="btn btn-sm w-full mt-3">
                  Aligner sur le cours
                </button>
              )}
            </div>

            {prix > 0 && frais && (
              <dl className="rounded-2xl border border-line p-4 text-sm grid grid-cols-[1fr_auto] gap-y-1.5 tabular">
                <dt className="font-semibold">Tu recevras</dt><dd className="text-right font-display font-extrabold text-lg">{euro(prix)}</dd>
                <dt className="text-ink-soft">L'acheteur paie en plus</dt><dd className="text-right text-ink-soft">{euro(commissionDe(prix, frais))} de protection</dd>
                <dt className="text-ink-soft col-span-2 text-xs">et la livraison qu'il choisit. Aucune commission n'est retenue sur ton prix.</dt>
              </dl>
            )}

            {pv !== null && Number(item.prix_achat) > 0 && (
              <p className="text-sm">
                Plus-value si vendu : <strong className={pv >= 0 ? 'text-up' : 'text-down'}>{pv >= 0 ? '+' : ''}{euro(pv)}</strong>
                <span className="text-ink-soft"> (acheté {euro(item.prix_achat)})</span>
              </p>
            )}

            {error && <p className="text-down text-sm font-semibold">{error}</p>}
            <EngagementVideo action="publier" checked={engagement} onChange={setEngagement} />
            <button type="submit" disabled={submitting || livraisons.length === 0 || !engagement} className="btn btn-primary w-full">{submitting ? 'Publication…' : 'Publier l\'annonce'}</button>
          </aside>
        </form>
      )}
    </div>
  )
}
