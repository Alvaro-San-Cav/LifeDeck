import { createContext, useContext } from 'react'
import type { Session } from '@supabase/supabase-js'

export interface AuthState {
  session: Session | null
  loading: boolean
  /** Hay sesión guardada, pero no se ha podido renovar por falta de red: no es lo mismo que no tener sesión. */
  offline?: boolean
}

export const AuthContext = createContext<AuthState>({ session: null, loading: true })

export function useSession(): AuthState {
  return useContext(AuthContext)
}
