import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { Button } from '../../components/ui'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useSession } from './context'
import { FullScreenSpinner } from './Spinner'

/** Protege rutas: spinner mientras carga, /login si no hay sesión. Sin Supabase configurado deja pasar (dev). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading, offline } = useSession()
  if (!isSupabaseConfigured) return <>{children}</>
  if (loading) return <FullScreenSpinner />
  // Sin red no se puede renovar la sesión, pero sigue guardada: mandar al login parecería que se ha cerrado.
  if (!session && offline) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-bg px-6 text-center" role="alert">
        <p className="text-[15px] text-muted">Sin conexión. Tu sesión sigue guardada: se abrirá cuando vuelva la red.</p>
        <Button onClick={() => window.location.reload()}>Reintentar</Button>
      </div>
    )
  }
  if (!session) return <Navigate to="/login" replace />
  return <>{children}</>
}
