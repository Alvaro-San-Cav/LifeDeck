import { useEffect, useState, type ReactNode } from 'react'
import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { AuthContext, type AuthState } from './context'
import { syncTimezone } from './syncTimezone'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, loading: isSupabaseConfigured })

  useEffect(() => {
    if (!isSupabaseConfigured) return
    let active = true

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (active) setState({ session: data.session, loading: false, offline: !data.session && isAuthRetryableFetchError(error) })
      })
      .catch(() => {
        if (active) setState({ session: null, loading: false })
      })

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Al arrancar manda getSession, que sabe si no hay sesión o si no se ha podido renovar por falta de red.
      if (event === 'INITIAL_SESSION' && !session) return
      if (active) setState({ session, loading: false })
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  // Una vez por usuario con sesión: sincroniza profiles.timezone con la zona del dispositivo.
  const userId = state.session?.user.id
  useEffect(() => {
    if (userId) void syncTimezone(userId)
  }, [userId])

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>
}
