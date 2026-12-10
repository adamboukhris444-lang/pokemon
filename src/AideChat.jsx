// Bulle d'aide en bas à droite : le visiteur pose ses questions sur le
// fonctionnement du site, l'assistant répond (route /api/aide).
import { useEffect, useRef, useState } from 'react'
import { api, LogoEtoile } from './ui.jsx'

const SUGGESTIONS = [
  'Comment je vends une carte ?',
  'C\'est quoi la protection acheteur ?',
  'Par où passe mon colis ?',
  'Comment ajouter ma collection ?',
]

const ACCUEIL = 'Salut ! Je suis l\'assistant PokeStars. Pose-moi une question sur le site : acheter, vendre, ta collection, la Bourse…'

// Nom des boutons selon la page visée, quel que soit le texte du lien.
const NOMS_PAGES = {
  '/marketplace': 'Voir la marketplace',
  '/publier': 'Publier une annonce',
  '/vendeur': 'Mes ventes et achats',
  '/messages': 'Ouvrir la messagerie',
  '/items': 'Ma collection',
  '/portefeuille': 'Mon portefeuille',
  '/plus-value': 'Ma plus-value',
  '/bourse': 'Voir la Bourse',
  '/catalogue': 'Voir le catalogue',
  '/pokedex': 'Ouvrir le Pokédex',
  '/rachat': 'Rachat de collection',
  '/likes': 'Mes likes',
  '/securite': 'Règles de sécurité',
  '/compte': 'Mon compte',
  '/auth': 'Se connecter ou créer un compte',
  '/legal/cgu': 'Lire les CGU',
  '/legal/confidentialite': 'Confidentialité',
  '/legal/mentions': 'Mentions légales',
}

// Mise en forme minimale des réponses : liens internes [texte](/page),
// **gras**, listes et retours à la ligne. Aucun HTML n'est injecté.
// Les liens restent en gras dans le texte et deviennent des boutons sous la réponse.
function enLigne(texte, cle, liens) {
  const morceaux = []
  const re = /\[([^\]]+)\]\(#?(\/[^)\s]*)\)|\*\*([^*]+)\*\*/g
  let fin = 0
  let m
  while ((m = re.exec(texte))) {
    if (m.index > fin) morceaux.push(texte.slice(fin, m.index))
    if (m[1]) {
      morceaux.push(<strong key={`${cle}-${m.index}`}>{m[1]}</strong>)
      if (!liens.some((l) => l.href === m[2])) liens.push({ texte: NOMS_PAGES[m[2]] || m[1], href: m[2] })
    }
    else morceaux.push(<strong key={`${cle}-${m.index}`}>{m[3]}</strong>)
    fin = re.lastIndex
  }
  if (fin < texte.length) morceaux.push(texte.slice(fin))
  return morceaux
}

function Reponse({ texte }) {
  const lignes = texte.split(/\r?\n/)
  const blocs = []
  const liens = []
  let liste = null
  lignes.forEach((l, i) => {
    const puce = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/)
    if (puce) {
      if (!liste) { liste = []; blocs.push(<ul key={`u${i}`} className="list-disc pl-5 space-y-0.5">{liste}</ul>) }
      liste.push(<li key={i}>{enLigne(puce[1], i, liens)}</li>)
    } else {
      liste = null
      if (l.trim()) blocs.push(<p key={i}>{enLigne(l.replace(/^#+\s*/, ''), i, liens)}</p>)
    }
  })
  return (
    <div className="space-y-1.5">
      {blocs}
      {liens.length > 0 && (
        <div className="flex flex-col items-start gap-2 pt-1.5">
          {liens.map((l) => (
            <a key={l.href} href={l.href} className="inline-flex items-center gap-1.5 rounded-xl bg-[#ffcb05] text-[#0b1426] font-bold text-sm px-3.5 py-2 hover:brightness-105 hover:scale-[1.02] transition">
              <span aria-hidden="true">➜</span>{l.texte}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

export default function AideChat() {
  const [ouvert, setOuvert] = useState(false)
  const [messages, setMessages] = useState([])
  const [saisie, setSaisie] = useState('')
  const [attente, setAttente] = useState(false)
  const [erreur, setErreur] = useState('')
  const fil = useRef(null)
  const champ = useRef(null)

  useEffect(() => {
    if (fil.current) fil.current.scrollTop = fil.current.scrollHeight
  }, [messages, attente, ouvert])

  useEffect(() => {
    if (ouvert) champ.current?.focus()
    if (!ouvert) return
    const onKey = (e) => { if (e.key === 'Escape') setOuvert(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ouvert])

  async function envoyer(question) {
    const q = question.trim()
    if (!q || attente) return
    const suite = [...messages, { role: 'user', content: q }]
    setMessages(suite)
    setSaisie('')
    setErreur('')
    setAttente(true)
    try {
      const { reponse } = await api('/api/aide', { method: 'POST', body: { messages: suite.slice(-10) } })
      setMessages((m) => [...m, { role: 'assistant', content: reponse }])
    } catch (e) {
      setErreur(e.message)
      setMessages((m) => m.slice(0, -1))
      setSaisie(q)
    } finally {
      setAttente(false)
    }
  }

  return (
    <>
      {ouvert && (
        <section
          role="dialog"
          aria-label="Assistant PokeStars"
          className="fixed z-40 bottom-20 right-4 sm:right-6 w-[min(380px,calc(100vw-2rem))] h-[min(540px,calc(100vh-7rem))] flex flex-col rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden"
        >
          <header className="flex items-center gap-2.5 px-4 py-3 border-b border-line bg-surface-2">
            <LogoEtoile size={26} />
            <div className="min-w-0 flex-1">
              <p className="font-display font-extrabold leading-tight">Assistant PokeStars</p>
              <p className="text-xs text-ink-soft">Réponses sur le fonctionnement du site</p>
            </div>
            <button type="button" onClick={() => setOuvert(false)} aria-label="Fermer l'assistant" className="w-8 h-8 grid place-items-center rounded-full hover:bg-surface text-ink-soft hover:text-ink">✕</button>
          </header>

          <div ref={fil} data-lenis-prevent className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-sm">
            <div className="max-w-[88%] rounded-2xl rounded-tl-sm bg-surface-2 px-3.5 py-2.5">{ACCUEIL}</div>
            {messages.length === 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => envoyer(s)} className="text-xs px-3 py-1.5 rounded-full border border-line hover:border-[#ffcb05] hover:text-ink text-ink-soft">{s}</button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              m.role === 'user'
                ? <div key={i} className="ml-auto max-w-[85%] w-fit rounded-2xl rounded-tr-sm bg-[#ffcb05] text-[#0b1426] px-3.5 py-2.5 whitespace-pre-wrap break-words">{m.content}</div>
                : <div key={i} className="max-w-[88%] rounded-2xl rounded-tl-sm bg-surface-2 px-3.5 py-2.5 break-words"><Reponse texte={m.content} /></div>
            ))}
            {attente && (
              <div className="w-fit rounded-2xl rounded-tl-sm bg-surface-2 px-4 py-3 flex gap-1" aria-label="L'assistant écrit">
                {[0, 1, 2].map((i) => <span key={i} className="w-1.5 h-1.5 rounded-full bg-ink-soft animate-bounce" style={{ animationDelay: `${i * 150}ms` }} />)}
              </div>
            )}
            {erreur && <p className="text-xs text-down">{erreur}</p>}
          </div>

          <form onSubmit={(e) => { e.preventDefault(); envoyer(saisie) }} className="flex items-end gap-2 p-3 border-t border-line">
            <textarea
              ref={champ}
              rows={1}
              value={saisie}
              maxLength={1000}
              onChange={(e) => setSaisie(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); envoyer(saisie) } }}
              placeholder="Ta question…"
              aria-label="Ta question"
              className="flex-1 resize-none max-h-28 rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm outline-none focus:border-[#ffcb05]"
            />
            <button type="submit" disabled={attente || !saisie.trim()} className="h-9 px-4 rounded-xl bg-[#ffcb05] text-[#0b1426] font-bold text-sm disabled:opacity-40">Envoyer</button>
          </form>
          <p className="px-3 pb-2 -mt-1 text-[11px] text-ink-soft text-center">Assistant automatique : pour une commande précise, passe par la messagerie.</p>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOuvert((o) => !o)}
        aria-expanded={ouvert}
        aria-label={ouvert ? 'Fermer l\'assistant' : 'Ouvrir l\'assistant PokeStars'}
        className="fixed z-40 bottom-4 right-4 sm:right-6 h-13 pl-3 pr-4 rounded-full bg-[#ffcb05] text-[#0b1426] font-bold shadow-xl flex items-center gap-2 hover:scale-105 transition-transform py-2.5"
      >
        {ouvert
          ? <span className="w-7 h-7 grid place-items-center text-lg">✕</span>
          : <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.3 2.4c-.5.2-.8.6-.8 1.1v.5" /><path d="M12 16.5h.01" /></svg>}
        <span className="hidden sm:inline">{ouvert ? 'Fermer' : 'Une question ?'}</span>
      </button>
    </>
  )
}
