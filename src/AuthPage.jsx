import { useEffect, useRef, useState } from 'react'
import { API } from './api.js'

const inputClass = 'px-3 py-2.5 rounded-lg border-2 border-gray-300 text-base focus:border-poke-dark outline-none w-full transition-colors'
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID

export default function AuthPage({ onLogin }) {
  const [mode, setMode] = useState('login')
  const [form, setForm] = useState({ email: '', password: '', pseudo: '' })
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
    if (!GOOGLE_CLIENT_ID) return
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

  function handleChange(e) { setForm({ ...form, [e.target.name]: e.target.value }) }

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
    <div className="max-w-sm mx-auto py-10">
      <h1 className="text-center text-3xl font-bold mb-2">
        {mode === 'login' ? '🔑 Connexion' : '📝 Inscription'}
      </h1>
      <p className="text-center text-gray-500 text-sm mb-6">
        {mode === 'login' ? 'Pas encore de compte ?' : 'Déjà un compte ?'}
        {' '}
        <button
          className="text-poke-dark font-semibold underline cursor-pointer"
          onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null) }}
        >
          {mode === 'login' ? "S'inscrire" : 'Se connecter'}
        </button>
      </p>

      <form onSubmit={handleSubmit} className="bg-white border-2 border-poke-dark rounded-2xl p-6 flex flex-col gap-4">
        {mode === 'register' && (
          <label className="flex flex-col gap-1.5 font-semibold text-sm">
            Pseudo (optionnel)
            <input className={inputClass} name="pseudo" value={form.pseudo} onChange={handleChange} placeholder="ex: Dresseur42" />
          </label>
        )}
        <label className="flex flex-col gap-1.5 font-semibold text-sm">
          Email
          <input className={inputClass} type="email" name="email" value={form.email} onChange={handleChange} required placeholder="votre@email.com" />
        </label>
        <label className="flex flex-col gap-1.5 font-semibold text-sm">
          Mot de passe
          <input className={inputClass} type="password" name="password" value={form.password} onChange={handleChange} required placeholder={mode === 'register' ? '6 caractères minimum' : ''} />
        </label>

        {error && <p className="text-red-700 text-sm text-center">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="py-3 rounded-full border-2 border-poke-dark bg-poke-yellow font-bold cursor-pointer disabled:opacity-60 hover:bg-yellow-300 transition-colors"
        >
          {loading ? '...' : (mode === 'login' ? 'Se connecter' : "S'inscrire")}
        </button>

        {GOOGLE_CLIENT_ID && (
          <>
            <div className="flex items-center gap-3 my-1">
              <div className="flex-1 h-px bg-gray-200" />
              <span className="text-xs text-gray-400">ou</span>
              <div className="flex-1 h-px bg-gray-200" />
            </div>
            {googleBlocked ? (
              <p className="text-xs text-center text-amber-600 font-medium">
                Google indisponible pour l'instant — utilise ton email et mot de passe.
              </p>
            ) : (
              <div className="flex justify-center min-h-[44px] items-center">
                {!googleLoaded && (
                  <span className="w-4 h-4 border-2 border-gray-300 border-t-gray-600 rounded-full animate-spin" />
                )}
                <div ref={googleBtnRef} className={googleLoaded ? '' : 'hidden'} />
              </div>
            )}
          </>
        )}
      </form>
    </div>
  )
}
