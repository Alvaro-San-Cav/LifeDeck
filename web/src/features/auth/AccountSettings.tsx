import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { LogOut, UserRound } from 'lucide-react'
import { Group, Input, Row } from '../../components/ui'
import { cleanName, readUserName, storeUserName } from '../../lib/greeting'
import { supabase } from '../../lib/supabase'
import { Tile } from '../settings/Tile'
import { useSession } from './context'
import { removePushSubscription } from './removePushSubscription'

/** Tiempo que la fila «Confirmar cierre de sesión» espera el segundo toque. */
const CONFIRM_TIMEOUT_MS = 5000

/** Sección "Cuenta" de Ajustes (cuenta de Google, nombre del saludo, cerrar sesión). */
export function AccountSettings() {
  const { session } = useSession()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [name, setName] = useState(readUserName)
  const [savedName, setSavedName] = useState(readUserName)

  // La confirmación de cierre de sesión caduca sola: si no se vuelve a pulsar, la fila se desarma.
  useEffect(() => {
    if (!confirmSignOut || busy) return
    const t = setTimeout(() => setConfirmSignOut(false), CONFIRM_TIMEOUT_MS)
    return () => clearTimeout(t)
  }, [confirmSignOut, busy])

  // Nombre del saludo (app y widget): se guarda en el perfil al salir del campo.
  async function saveName() {
    const clean = cleanName(name)
    setName(clean)
    if (clean === savedName || !session) return
    setError(null)
    setInfo(null)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ display_name: clean || null })
        .eq('id', session.user.id)
      if (error) throw error
    } catch {
      setError('No se ha podido guardar el nombre. Inténtalo de nuevo.')
      return
    }
    storeUserName(clean)
    setSavedName(clean)
    setInfo(clean ? 'Nombre guardado.' : 'Nombre borrado.')
  }

  async function onSignOut() {
    // Primer toque: pide confirmación en la misma fila (evita cerrar sesión por accidente).
    if (!confirmSignOut) {
      // Limpia mensajes previos para que se vea la instrucción del segundo toque.
      setError(null)
      setInfo(null)
      setConfirmSignOut(true)
      return
    }
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      await removePushSubscription()
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      queryClient.clear()
    } catch {
      setError('No se ha podido cerrar sesión. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
      setConfirmSignOut(false)
    }
  }

  return (
    <Group
      title="Cuenta"
      footer={
        <div aria-live="polite">
          {error && (
            <p className="text-danger" role="alert">
              {error}
            </p>
          )}
          {!error && info && <p>{info}</p>}
          {!error && !info && confirmSignOut && <p>Pulsa otra vez para cerrar sesión en este dispositivo.</p>}
        </div>
      }
    >
      <Row
        icon={
          <Tile color="blue">
            <UserRound size={17} strokeWidth={2.25} />
          </Tile>
        }
        label={session?.user.email ?? 'Sin sesión'}
        detail={session ? 'Cuenta de Google' : undefined}
      />
      <div className="px-4 py-3">
        <Input
          label="Tu nombre"
          hint="Para el saludo de la app y del widget («Buenos días, …»)."
          value={name}
          maxLength={40}
          autoComplete="given-name"
          enterKeyHint="done"
          disabled={!session}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void saveName()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
      </div>
      <Row
        icon={
          <span className="flex h-[30px] w-[30px] items-center justify-center text-danger" aria-hidden>
            <LogOut size={18} strokeWidth={2.25} />
          </span>
        }
        label={busy ? 'Cerrando…' : confirmSignOut ? 'Confirmar cierre de sesión' : 'Cerrar sesión'}
        destructive
        disabled={busy || !session}
        onClick={() => void onSignOut()}
      />
    </Group>
  )
}
