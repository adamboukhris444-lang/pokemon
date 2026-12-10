import { useEffect, useState } from 'react'
import { API } from './api.js'
import { PageHeader, Segmented, Empty, euro, Choix } from './ui.jsx'
import { ArticleImage } from './market.jsx'

export const ETAT_OPTIONS = ['Near Mint', 'Excellent', 'Bon état', 'Joué', 'Abîmé', 'Gradée']
const GRADE_NOTES = ['10', '9.5', '9', '8.5', '8', '7', '6', '5 et moins']

const initialForm = {
  type: 'scelle',
  nom: '', prix_achat: '', cote_actuelle: '', image: '', quantite: '1',
  etat: '', grading_company: '', grade_note: '', bloc: '', set_extension: '', numero_carte: '',
}

function Field({ label, optional, children }) {
  return (
    <label className="flex flex-col gap-1.5 font-semibold text-sm">
      <span>{label}{optional && <span className="font-normal text-ink-soft"> {optional}</span>}</span>
      {children}
    </label>
  )
}

const inputCls = 'field'

export default function AddItemPage({ token, user, onItemAdded, onLogin }) {
  const [form, setForm] = useState(initialForm)
  const [success, setSuccess] = useState(null)
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [extensions, setExtensions] = useState([])
  const [gradingCompanies, setGradingCompanies] = useState([])

  const blocs = [...new Set(extensions.map((e) => e.bloc).filter(Boolean))]
  const extensionsForBloc = extensions.filter((e) => e.bloc === form.bloc)

  useEffect(() => {
    fetch(`${API}/api/extensions`).then((r) => r.json()).then(setExtensions).catch(() => {})
    fetch(`${API}/api/societes-gradation`).then((r) => r.json()).then(setGradingCompanies).catch(() => {})
  }, [])

  function handleChange(e) { setForm({ ...form, [e.target.name]: e.target.value }) }
  function handleBlocChange(e) { setForm({ ...form, bloc: e.target.value, set_extension: '' }) }
  function setType(type) { setForm({ ...form, type }) }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    setSubmitting(true)
    try {
      const res = await fetch(`${API}/api/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          type: form.type,
          nom: form.nom,
          prix_achat: Number(form.prix_achat),
          cote_actuelle: form.cote_actuelle ? Number(form.cote_actuelle) : Number(form.prix_achat),
          image: form.image || null,
          quantite: Number(form.quantite) || 1,
          etat: form.type === 'carte'
            ? (form.etat === 'Gradée' && form.grading_company
                ? `Gradée — ${form.grading_company}${form.grade_note ? ` ${form.grade_note}` : ''}`
                : form.etat || null)
            : null,
          set_extension: form.type === 'carte' ? (form.set_extension || null) : null,
          numero_carte: form.type === 'carte' ? (form.numero_carte || null) : null,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Échec de l\'enregistrement.')
      setSuccess(data.nom)
      setForm({ ...initialForm, type: form.type })
      onItemAdded?.(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (!user) {
    return (
      <Empty title="Connecte-toi pour ajouter un achat" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>
        Tes achats alimentent ta collection et le calcul de ta plus-value.
      </Empty>
    )
  }

  return (
    <div className="pb-16">
      <PageHeader title="Ajouter un achat">Enregistre un produit scellé ou une carte achetée : son prix sert au calcul de ta plus-value.</PageHeader>

      {success && (
        <div className="pop mb-5 px-4 py-3 rounded-2xl bg-[#e1f5ea] text-[#0f6b41] text-sm font-semibold">
          « {success} » est ajouté à ta collection.
        </div>
      )}

      <div className="mb-5">
        <Segmented label="Type d'article" value={form.type} onChange={setType}
          options={[{ value: 'scelle', label: 'Produit scellé' }, { value: 'carte', label: 'Carte' }]} />
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
      <form className="panel p-6 flex flex-col gap-4 page-in" onSubmit={handleSubmit}>
        <Field label={form.type === 'carte' ? 'Nom de la carte' : "Nom de l'item"}>
          <input
            className={inputCls} type="text" name="nom" value={form.nom} onChange={handleChange} required
            placeholder={form.type === 'carte' ? 'ex: Pikachu Illustrator' : 'ex: ETB Évolutions Prismatiques'}
          />
        </Field>

        {form.type === 'carte' && (
          <>
            <Field label="Bloc" optional="(facultatif)">
              <Choix className={inputCls} name="bloc" value={form.bloc} onChange={handleBlocChange}>
                <option value="">Choisir</option>
                {blocs.map((b) => <option key={b} value={b}>{b}</option>)}
              </Choix>
            </Field>

            <Field label="Série" optional="(facultatif)">
              <Choix className={inputCls} name="set_extension" value={form.set_extension} onChange={handleChange} disabled={!form.bloc}>
                <option value="">{form.bloc ? '— Sélectionner —' : 'Choisissez d\'abord un bloc'}</option>
                {extensionsForBloc.map((e) => (
                  <option key={e.id} value={e.nom}>{e.nom}{e.code ? ` (${e.code})` : ''}</option>
                ))}
              </Choix>
            </Field>

            <Field label="Numéro de carte" optional="(facultatif)">
              <input className={inputCls} type="text" name="numero_carte" value={form.numero_carte} onChange={handleChange} placeholder="ex: 25/198" />
            </Field>

            <Field label="État / Gradation" optional="(facultatif)">
              <Choix className={inputCls} name="etat" value={form.etat} onChange={handleChange}>
                <option value="">Choisir</option>
                {ETAT_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </Choix>
            </Field>

            {form.etat === 'Gradée' && (
              <>
                <Field label="Société de gradation" optional="(facultatif)">
                  <Choix className={inputCls} name="grading_company" value={form.grading_company} onChange={handleChange}>
                    <option value="">Choisir</option>
                    {gradingCompanies.map((c) => <option key={c.id} value={c.nom}>{c.nom}</option>)}
                  </Choix>
                </Field>
                <Field label="Note" optional="(facultatif)">
                  <Choix className={inputCls} name="grade_note" value={form.grade_note} onChange={handleChange}>
                    <option value="">Choisir</option>
                    {GRADE_NOTES.map((n) => <option key={n} value={n}>{n}</option>)}
                  </Choix>
                </Field>
              </>
            )}
          </>
        )}

        <Field label="Prix d'achat (€)">
          <input className={inputCls} type="number" name="prix_achat" value={form.prix_achat} onChange={handleChange} step="0.01" min="0" required />
        </Field>

        <Field label="Quantité">
          <input className={inputCls} type="number" name="quantite" value={form.quantite} onChange={handleChange} min="1" step="1" required />
        </Field>

        <Field label="Cote actuelle (€)" optional="(facultatif, par défaut le prix d'achat)">
          <input className={inputCls} type="number" name="cote_actuelle" value={form.cote_actuelle} onChange={handleChange} step="0.01" min="0" />
        </Field>

        <Field label="Image (URL)" optional="(facultatif)">
          <input className={inputCls} type="text" name="image" value={form.image} onChange={handleChange} placeholder="https://..." />
        </Field>

        {error && <p className="text-down text-sm font-semibold">{error}</p>}

        <button type="submit" disabled={submitting} className="btn btn-primary mt-1">
          {submitting ? 'Enregistrement…' : 'Ajouter à ma collection'}
        </button>
      </form>

      {/* Aperçu en direct de ce qui sera enregistré */}
      <aside className="panel p-5 lg:sticky lg:top-28 rise">
        <p className="text-sm text-ink-soft mb-3">Aperçu</p>
        <ArticleImage src={form.image || null} alt="" categorie={form.type === 'carte' ? 'Carte' : null}
          className={`w-full rounded-xl bg-screen ${form.type === 'carte' ? 'aspect-[63/88]' : 'aspect-square'}`} />
        <p className="font-display font-bold text-lg mt-3 leading-snug">{form.nom || (form.type === 'carte' ? 'Nom de la carte' : 'Nom du produit')}</p>
        {form.type === 'carte' && (form.set_extension || form.numero_carte) && (
          <p className="text-sm text-ink-soft">{[form.set_extension, form.numero_carte && `n° ${form.numero_carte}`].filter(Boolean).join(', ')}</p>
        )}
        <dl className="grid grid-cols-2 gap-y-1.5 mt-4 text-sm tabular">
          <dt className="text-ink-soft">Investi</dt>
          <dd className="text-right font-bold">{euro(Number(form.prix_achat || 0) * Number(form.quantite || 1))}</dd>
          <dt className="text-ink-soft">Valeur</dt>
          <dd className="text-right font-bold">{euro(Number(form.cote_actuelle || form.prix_achat || 0) * Number(form.quantite || 1))}</dd>
        </dl>
      </aside>
      </div>
    </div>
  )
}
