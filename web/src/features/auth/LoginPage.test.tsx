import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { AuthContext } from './context'
import { LoginPage } from './LoginPage'

const signInWithPassword = vi.fn()
const signUp = vi.fn()
const signInWithOAuth = vi.fn()
const exchangeCodeForSession = vi.fn()

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      signInWithPassword: (...args: unknown[]) => signInWithPassword(...args),
      signUp: (...args: unknown[]) => signUp(...args),
      signInWithOAuth: (...args: unknown[]) => signInWithOAuth(...args),
      exchangeCodeForSession: (...args: unknown[]) => exchangeCodeForSession(...args),
    },
  },
}))

function renderLogin(session: Session | null = null) {
  return render(
    <AuthContext.Provider value={{ session, loading: false }}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<p>Inicio</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

function fill(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: password } })
}

beforeEach(() => {
  signInWithPassword.mockReset().mockResolvedValue({ data: { session: {} }, error: null })
  signUp.mockReset().mockResolvedValue({ data: { session: {} }, error: null })
  signInWithOAuth.mockReset().mockResolvedValue({ data: {}, error: null })
  exchangeCodeForSession.mockReset().mockResolvedValue({ data: { session: {} }, error: null })
  window.history.replaceState(null, '', '/login')
})

describe('LoginPage con Google (producción)', () => {
  it('solo ofrece Google: sin email ni contraseña', () => {
    renderLogin()
    expect(screen.getByRole('button', { name: 'Entrar con Google' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
  })

  it('lanza OAuth de Google volviendo a /login', async () => {
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Entrar con Google' }))
    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalled())
    const arg = signInWithOAuth.mock.calls[0][0] as { provider: string; options: { redirectTo: string } }
    expect(arg.provider).toBe('google')
    expect(arg.options.redirectTo).toBe(`${window.location.origin}/login`)
  })

  it('canjea el código de vuelta y entra', async () => {
    window.history.replaceState(null, '', '/login?code=abc')
    renderLogin()
    await screen.findByText('Inicio')
    expect(exchangeCodeForSession).toHaveBeenCalledWith('abc')
    expect(window.location.search).toBe('')
  })

  it('si el canje del código falla (sin red), avisa y reactiva el botón', async () => {
    exchangeCodeForSession.mockRejectedValue(new TypeError('Failed to fetch'))
    window.history.replaceState(null, '', '/login?code=abc')
    renderLogin()
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión')
    expect(screen.getByRole('button', { name: 'Entrar con Google' })).toBeEnabled()
  })

  it('si lanzar OAuth falla, avisa y reactiva el botón', async () => {
    signInWithOAuth.mockRejectedValue(new TypeError('Failed to fetch'))
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Entrar con Google' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión')
    expect(screen.getByRole('button', { name: 'Entrar con Google' })).toBeEnabled()
  })

  it('cuenta sin acceso: error amable', async () => {
    window.history.replaceState(null, '', '/login?error=access_denied&error_description=Signups+not+allowed+for+this+instance')
    renderLogin()
    expect(await screen.findByRole('alert')).toHaveTextContent('Esa cuenta de Google no tiene acceso')
    expect(exchangeCodeForSession).not.toHaveBeenCalled()
  })
})

describe('LoginPage con contraseña (solo local, VITE_ALLOW_PASSWORD=1)', () => {
  beforeEach(() => vi.stubEnv('VITE_ALLOW_PASSWORD', '1'))
  afterEach(() => vi.unstubAllEnvs())

  it('redirige a / si ya hay sesión', () => {
    renderLogin({ user: { email: 'a@b.c' } } as Session)
    expect(screen.getByText('Inicio')).toBeInTheDocument()
  })

  it('entra con email normalizado y contraseña', async () => {
    renderLogin()
    fill(' Yo@Ejemplo.com ', 'secreto123')
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    await screen.findByText('Inicio')
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'yo@ejemplo.com', password: 'secreto123' })
  })

  it('muestra error amable con credenciales incorrectas', async () => {
    signInWithPassword.mockResolvedValue({ data: {}, error: { code: 'invalid_credentials', message: 'Invalid login credentials' } })
    renderLogin()
    fill('yo@ejemplo.com', 'mala')
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.')
  })

  it('valida el email antes de llamar a Supabase', () => {
    renderLogin()
    fill('no-es-email', 'secreto123')
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Escribe un email válido.')
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('sin VITE_ALLOW_SIGNUP no ofrece crear cuenta (registro cerrado)', () => {
    renderLogin()
    expect(screen.queryByRole('button', { name: 'Crear cuenta nueva' })).not.toBeInTheDocument()
  })
})

describe('LoginPage con registro habilitado (VITE_ALLOW_SIGNUP=1)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_ALLOW_PASSWORD', '1')
    vi.stubEnv('VITE_ALLOW_SIGNUP', '1')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('crea cuenta y entra cuando no hace falta confirmar email', async () => {
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta nueva' }))
    fill('yo@ejemplo.com', 'secreto123')
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))
    await screen.findByText('Inicio')
    expect(signUp).toHaveBeenCalledWith({ email: 'yo@ejemplo.com', password: 'secreto123' })
  })

  it('exige contraseña mínima al registrarse', () => {
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta nueva' }))
    fill('yo@ejemplo.com', 'corta')
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))
    expect(screen.getByRole('alert')).toHaveTextContent('al menos 8 caracteres')
    expect(signUp).not.toHaveBeenCalled()
  })

  it('avisa si el registro requiere confirmar email', async () => {
    signUp.mockResolvedValue({ data: { session: null }, error: null })
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta nueva' }))
    fill('yo@ejemplo.com', 'secreto123')
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))
    await waitFor(() => expect(screen.getByText(/Revisa tu email/)).toBeInTheDocument())
  })
})
