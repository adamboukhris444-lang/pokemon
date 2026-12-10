import { useEffect, useRef, useState } from 'react'
import { API } from './api.js'

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID

// Google n'accepte la connexion que depuis une adresse en https ou depuis
// localhost : ouvert par l'adresse réseau de l'ordinateur (http://192.168…,
// depuis un téléphone), il répond par une page d'erreur 403. On ne propose
// alors pas le bouton, pour orienter tout de suite vers l'e-mail.
const GOOGLE_POSSIBLE = typeof window !== 'undefined' && (
  window.location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname))

export default function AuthPage({ onLogin }) {
  const [mode, setMode] = useState('login')
  const [form, setForm] = useState({ email: '', password: '', pseudo: '', cgu: false })
  const [lienEnvoye, setLienEnvoye] = useState(false)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const callbackRef = useRef(null)
  const googleBtnRef = useRef(null)

  callbackRef.current = async function handleGoogleResponse({ credential }) {
    setError(null)
    setLoading(true)
    try {
      const res = await fetch(`${API}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ credential }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erreur Google.')
      localStorage.setItem('token', data.token)
      onLogin(data.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const [googleLoaded, setGoogleLoaded] = useState(false)
  const [googleBlocked, setGoogleBlocked] = useState(false)

  function initGoogle() {
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: (res) => callbackRef.current(res),
    })
    if (googleBtnRef.current) {
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: googleBtnRef.current.offsetWidth || 340,
        text: 'signin_with',
        shape: 'pill',
      })
    }
    setGoogleLoaded(true)
  }

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_POSSIBLE) return
    if (window.google?.accounts?.id) { initGoogle(); return }
    const timeout = setTimeout(() => setGoogleBlocked(true), 8000)
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => { clearTimeout(timeout); initGoogle() }
    script.onerror = () => { clearTimeout(timeout); setGoogleBlocked(true) }
    document.head.appendChild(script)
    return () => clearTimeout(timeout)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Retour de « Mot de passe oublié » : le bouton Google est à redessiner.
  useEffect(() => {
    if (mode !== 'oubli' && googleLoaded && googleBtnRef.current && !googleBtnRef.current.childElementCount) initGoogle()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  function handleChange(e) { setForm({ ...form, [e.target.name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }) }
  const changerMode = (m) => { setMode(m); setError(null); setLienEnvoye(false) }

  async function demanderLien(e) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await fetch(`${API}/api/auth/mot-de-passe-oublie`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.email }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Erreur.')
      setLienEnvoye(true)
    } catch (err) { setError(err.message) } finally { setLoading(false) }
  }

  if (mode === 'oubli') {
    return (
      <div className="max-w-md mx-auto py-12">
        <h1 className="text-4xl sm:text-5xl text-center">Mot de passe oublié</h1>
        <p className="text-center text-ink-soft mt-2 mb-7">Indique ton e-mail : tu recevras un lien pour en choisir un nouveau.</p>
        {lienEnvoye ? (
          <div className="panel p-6 text-center">
            <p>Si un compte existe avec <strong>{form.email}</strong>, un e-mail vient de partir. Le lien est valable une heure. Pense à regarder dans les indésirables.</p>
            <button className="btn mt-4" onClick={() => changerMode('login')}>Retour à la connexion</button>
          </div>
        ) : (
          <form onSubmit={demanderLien} className="panel p-6 flex flex-col gap-4">
            <div>
              <label className="block text-sm font-semibold mb-1.5" htmlFor="o-email">Email</label>
              <input id="o-email" className="field" type="email" name="email" autoComplete="email" value={form.email} onChange={handleChange} required autoFocus />
            </div>
            {error && <p className="text-down text-sm font-semibold">{error}</p>}
            <button type="submit" disabled={loading} className="btn btn-primary">{loading ? 'Un instant…' : 'Recevoir le lien'}</button>
            <button type="button" className="text-sm underline text-ink-soft" onClick={() => changerMode('login')}>Retour à la connexion</button>
          </form>
        )}
      </div>
    )
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register'
      const res = await fetch(`${API}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erreur.')
      localStorage.setItem('token', data.token)
      onLogin(data.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="max-w-md mx-auto py-12">
      <h1 className="text-4xl sm:text-5xl text-center">{mode === 'login' ? 'Bon retour' : 'Créer un compte'}</h1>
      <p className="text-center text-ink-soft mt-2 mb-7">
        {mode === 'login' ? 'Pas encore de compte ?' : 'Déjà un compte ?'}{' '}
        <button className="font-semibold text-ink underline underline-offset-2 cursor-pointer"
          onClick={() => changerMode(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'Créer un compte' : 'Se connecter'}
        </button>
      </p>

      <form onSubmit={handleSubmit} className="panel p-6 sm:p-7 flex flex-col gap-4 shadow-[0_20px_50px_-30px_rgba(20,33,61,.5)]">
        {mode === 'register' && (
          <div>
            <label className="block text-sm font-semibold mb-1.5" htmlFor="a-pseudo">Pseudo <span className="font-normal text-ink-soft">(facultatif)</span></label>
            <input id="a-pseudo" className="field" name="pseudo" value={form.pseudo} onChange={handleChange} placeholder="Dresseur42" />
          </div>
        )}
        <div>
          <label className="block text-sm font-semibold mb-1.5" htmlFor="a-email">Email</label>
          <input id="a-email" className="field" type="email" name="email" autoComplete="email" value={form.email} onChange={handleChange} required />
        </div>
        <div>
          <label className="block text-sm font-semibold mb-1.5" htmlFor="a-pw">Mot de passe</label>
          <input id="a-pw" className="field" type="password" name="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={form.password} onChange={handleChange} required minLength={mode === 'register' ? 8 : undefined} />
          {mode === 'register' && <p className="text-xs text-ink-soft mt-1.5">8 caractères minimum.</p>}
          {mode === 'login' && (
            <button type="button" className="text-xs underline text-ink-soft mt-1.5 cursor-pointer" onClick={() => changerMode('oubli')}>Mot de passe oublié ?</button>
          )}
        </div>
        {mode === 'register' && (
          <label className="flex items-start gap-2.5 text-sm cursor-pointer">
            <input type="checkbox" name="cgu" checked={form.cgu} onChange={handleChange} required className="accent-ink w-4 h-4 mt-0.5" />
            <span>J'accepte les <a href="/legal/cgu" target="_blank" rel="noreferrer" className="underline">conditions générales</a> et la <a href="/legal/confidentialite" target="_blank" rel="noreferrer" className="underline">politique de confidentialité</a>.</span>
          </label>
        )}

        {error && <p className="text-down text-sm font-semibold">{error}</p>}

        <button type="submit" disabled={loading} className="btn btn-primary mt-1">
          {loading ? 'Un instant…' : (mode === 'login' ? 'Se connecter' : 'Créer mon compte')}
        </button>

        {GOOGLE_CLIENT_ID && (
          <>
            <div className="flex items-center gap-3 my-1">
              <div className="flex-1 h-px bg-line" />
              <span className="text-xs text-ink-soft">ou</span>
              <div className="flex-1 h-px bg-line" />
            </div>
            {!GOOGLE_POSSIBLE ? (
              <p className="text-sm text-center text-ink-soft">
                Connexion Google indisponible sur cette adresse ({window.location.host}) : Google ne l'accepte que sur le site en https ou sur localhost.
                Connecte-toi avec ton e-mail et ton mot de passe.
              </p>
            ) : googleBlocked ? (
              <p className="text-sm text-center text-ink-soft">La connexion Google ne répond pas. Utilise ton email et ton mot de passe.</p>
            ) : (
              <>
              <div className="flex justify-center min-h-[44px] items-center">
                {!googleLoaded && <span className="w-4 h-4 border-2 border-line border-t-ink rounded-full animate-spin" />}
                <div ref={googleBtnRef} className={googleLoaded ? '' : 'hidden'} />
              </div>
              <p className="text-xs text-center text-ink-soft">En continuant avec Google, tu acceptes les <a href="/legal/cgu" className="underline">conditions générales</a> et la <a href="/legal/confidentialite" className="underline">politique de confidentialité</a>.</p>
              </>
            )}
          </>
        )}
      </form>
    </div>
  )
}
