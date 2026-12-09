import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useSession } from './context'
import { FullScreenSpinner } from './Spinner'

/** Protege rutas: spinner mientras carga, /login si no hay sesión. Sin Supabase configurado deja pasar (dev). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useSession()
  if (!isSupabaseConfigured) return <>{children}</>
  if (loading) return <FullScreenSpinner />
  if (!session) return <Navigate to="/login" replace />
  return <>{children}</>
}
