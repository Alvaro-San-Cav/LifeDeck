import { render, screen } from '@testing-library/react'
import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from './AuthProvider'
import { RequireAuth } from './RequireAuth'

const h = vi.hoisted(() => ({ error: null as unknown, emit: null as null | ((event: string, session: unknown) => void) }))

vi.mock('./syncTimezone', () => ({ syncTimezone: async () => {} }))
vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: h.error }),
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        h.emit = cb
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
    },
  },
}))

const open = () =>
  render(
    <MemoryRouter initialEntries={['/sleep']}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<p>entrar</p>} />
          <Route path="/sleep" element={<RequireAuth>mis noches</RequireAuth>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  )

describe('abrir la app sin poder renovar la sesión', () => {
  afterEach(() => {
    h.error = null
  })

  it('sin sesión va al login', async () => {
    open()
    expect(await screen.findByText('entrar')).toBeInTheDocument()
  })

  it('sin red no parece que se haya cerrado la sesión, y al volver la red sigue en la misma pantalla', async () => {
    h.error = new AuthRetryableFetchError('Failed to fetch', 0)
    open()
    expect(await screen.findByText(/Sin conexión/)).toBeInTheDocument()
    h.emit?.('INITIAL_SESSION', null)
    expect(screen.queryByText('entrar')).toBeNull()
    h.emit?.('TOKEN_REFRESHED', { user: { id: 'u' } })
    expect(await screen.findByText('mis noches')).toBeInTheDocument()
  })
})
