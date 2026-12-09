import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { Button, IconButton, Input } from '../../components/ui'
import { supabase } from '../../lib/supabase'
import { APP_TAGLINE } from '../settings/tagline'
import { useSession } from './context'
import { friendlyAuthError, friendlyOAuthError } from './errors'
import { readOAuthReturn } from './oauthReturn'
import { MIN_PASSWORD } from './password'
import { FullScreenSpinner } from './Spinner'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type Mode = 'signin' | 'signup'

/**
 * App privada: el registro está cerrado en Supabase (enable_signup=false). El modo "crear cuenta"
 * solo aparece con VITE_ALLOW_SIGNUP=1 (p. ej. en local).
 */
function signupAllowed(): boolean {
  const v = import.meta.env.VITE_ALLOW_SIGNUP as string | undefined
  return v === '1' || v === 'true'
}

/** Email + contraseña solo en local (VITE_ALLOW_PASSWORD=1); en producción se entra con Google. */
function passwordAllowed(): boolean {
  const v = import.meta.env.VITE_ALLOW_PASSWORD as string | undefined
  return v === '1' || v === 'true'
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

/**
 * Login con Google (OAuth PKCE). Google vuelve a /login?code=..., que se canjea aquí por la sesión
 * (detectSessionInUrl está apagado para no chocar con otros ?code= de la app).
 */
export function LoginPage() {
  const { session, loading } = useSession()
  const navigate = useNavigate()

  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  // Vuelta de Google (/login?code=… o ?error=…): se lee una vez al montar, sin esperar a un efecto.
  const [oauth] = useState(() => readOAuthReturn(window.location.search))
  const [error, setError] = useState<string | null>(() => (oauth.error ? friendlyOAuthError(oauth.error) : null))
  /** Campo al que se refiere el error (para aria-invalid); null = error general. */
  const [errorField, setErrorField] = useState<'email' | 'password' | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [googleBusy, setGoogleBusy] = useState(() => Boolean(oauth.code))
  const exchanged = useRef(false)

  // Limpia la URL y canjea el código (una sola vez, también en StrictMode).
  useEffect(() => {
    if (exchanged.current || (!oauth.code && !oauth.error)) return
    exchanged.current = true
    window.history.replaceState(null, '', window.location.pathname)
    if (!oauth.code) return
    supabase.auth
      .exchangeCodeForSession(oauth.code)
      .then(({ error }) => {
        if (error) throw error
        navigate('/', { replace: true })
      })
      .catch((err: unknown) => {
        setError(friendlyOAuthError(err instanceof Error ? err.message : String(err ?? '')))
        setGoogleBusy(false)
      })
  }, [navigate, oauth])

  async function signInWithGoogle() {
    setError(null)
    setErrorField(null)
    setInfo(null)
    setGoogleBusy(true)
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/login`, queryParams: { prompt: 'select_account' } },
      })
      if (error) throw error
      // Sin error: el navegador sale hacia Google; el botón sigue en «Conectando…».
    } catch (err) {
      setError(friendlyOAuthError(err instanceof Error ? err.message : String(err ?? '')))
      setGoogleBusy(false)
    }
  }

  function clearError() {
    setError(null)
    setErrorField(null)
  }

  const allowPassword = passwordAllowed()
  const allowSignup = allowPassword && signupAllowed()
  const isSignup = allowSignup && mode === 'signup'

  if (loading) return <FullScreenSpinner />
  if (session) return <Navigate to="/" replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const target = email.trim().toLowerCase()
    const fail = (field: 'email' | 'password', msg: string) => {
      setErrorField(field)
      setError(msg)
    }
    if (!EMAIL_RE.test(target)) return fail('email', 'Escribe un email válido.')
    if (isSignup && password.length < MIN_PASSWORD) {
      return fail('password', `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`)
    }
    if (!password) return fail('password', 'Escribe tu contraseña.')

    setEmail(target)
    setBusy(true)
    setError(null)
    setErrorField(null)
    setInfo(null)
    try {
      if (!isSignup) {
        const { error } = await supabase.auth.signInWithPassword({ email: target, password })
        if (error) throw error
        navigate('/', { replace: true })
      } else {
        const { data, error } = await supabase.auth.signUp({ email: target, password })
        if (error) throw error
        if (data.session) navigate('/', { replace: true })
        else setInfo('Cuenta creada. Revisa tu email para confirmarla y luego entra.')
      }
    } catch (err) {
      setError(friendlyAuthError(err, isSignup ? 'signup' : 'signin'))
    } finally {
      setBusy(false)
    }
  }

  function switchMode() {
    setMode((m) => (m === 'signin' ? 'signup' : 'signin'))
    setError(null)
    setErrorField(null)
    setInfo(null)
  }

  return (
    <main className="flex min-h-dvh flex-col bg-bg px-6 pt-safe pb-safe">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-10 py-10">
        <header className="flex flex-col items-center gap-4 text-center">
          <img src="/favicon.svg" alt="" aria-hidden width={64} height={64} className="cut h-16 w-16" />
          <div>
            <h1 className="font-display text-[30px] leading-tight font-bold tracking-tight">LifeDeck</h1>
            <p className="mt-1 text-[15px] text-muted">
              {isSignup ? 'Crea tu cuenta para empezar.' : `${APP_TAGLINE}.`}
            </p>
          </div>
        </header>

        <div className="flex flex-col gap-3">
          <Button type="button" variant="secondary" onClick={() => void signInWithGoogle()} disabled={googleBusy || busy} className="min-h-12 gap-3">
            <GoogleG />
            {googleBusy ? 'Conectando con Google…' : 'Entrar con Google'}
          </Button>
          <p className="text-center text-[12px] text-subtle">Solo tu cuenta de Google tiene acceso.</p>
        </div>

        {allowPassword && (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <Input
            label="Email"
            type="email"
            name="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="tu@email.com"
            enterKeyHint="next"
            required
            aria-invalid={errorField === 'email' || undefined}
            aria-describedby={error ? 'login-message' : undefined}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              if (errorField === 'email') clearError()
            }}
          />
          <div className="relative">
            <Input
              label="Contraseña"
              type={showPassword ? 'text' : 'password'}
              name="password"
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              minLength={isSignup ? MIN_PASSWORD : undefined}
              placeholder={isSignup ? `Mínimo ${MIN_PASSWORD} caracteres` : 'Tu contraseña'}
              enterKeyHint="go"
              required
              aria-invalid={errorField === 'password' || undefined}
              aria-describedby={error ? 'login-message' : undefined}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                if (errorField === 'password') clearError()
              }}
              className="pr-12"
            />
            <IconButton
              variant="plain"
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-1 bottom-1"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </IconButton>
          </div>
          <Button type="submit" disabled={busy || !email.trim() || !password} className="mt-2 min-h-12">
            {busy ? (isSignup ? 'Creando…' : 'Entrando…') : isSignup ? 'Crear cuenta' : 'Entrar'}
          </Button>
          {allowSignup && (
            <Button type="button" variant="ghost" onClick={switchMode} disabled={busy} className="text-muted">
              {isSignup ? 'Ya tengo cuenta' : 'Crear cuenta nueva'}
            </Button>
          )}
        </form>
        )}

        <div id="login-message" className="-mt-4 min-h-6 text-center text-sm">
          {error && (
            <p className="text-danger" role="alert">
              {error}
            </p>
          )}
          {!error && info && (
            <p className="text-muted" role="status">
              {info}
            </p>
          )}
        </div>
      </div>
    </main>
  )
}
