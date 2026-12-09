// Avisos globales de la PWA (versión nueva, sin conexión). Se monta desde main.tsx envolviendo <App />.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { WifiOff, X } from 'lucide-react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { checkForUpdate } from './checkUpdate'
import {
  UPDATE_INTERVAL_MS,
  shouldCheckForUpdate,
  shouldReloadOnHide,
  shouldReloadSilently,
} from './updateLogic'
import { useOnline } from './useOnline'

export function PwaShell({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      {/* Ancho limitado: los chips de las esquinas (‹ HOY, Ajustes) siguen libres y pulsables. */}
      <div
        className="pointer-events-none fixed left-1/2 z-[45] flex w-max max-w-[calc(100%-7rem)] -translate-x-1/2 flex-col items-center gap-2"
        style={{ top: 'calc(env(safe-area-inset-top) + 6px)' }}
      >
        <OfflineBanner />
        <UpdateBanner />
      </div>
    </>
  )
}

function OfflineBanner() {
  const online = useOnline()
  // role=status siempre montado para que el lector de pantalla anuncie el cambio.
  return (
    <div role="status" aria-live="polite" className="contents">
      {!online && (
        <div className="animate-fade-in panel cut-sm hud pointer-events-auto flex min-h-9 items-center gap-2 px-3 text-[11px] text-text">
          <span aria-hidden className="text-danger">&gt;</span>
          <WifiOff size={14} className="shrink-0 text-danger" aria-hidden />
          Sin conexión
        </div>
      )}
    </div>
  )
}

function reload() {
  window.location.reload()
}

/**
 * Detecta versión nueva. Con registerType 'autoUpdate' el service worker nuevo se activa solo y
 * `onNeedReload` avisa de que esta pestaña sigue con el código viejo. En vez de recargar a traición
 * (podría perderse un formulario a medias) mostramos un aviso; si la app pasa a segundo plano con el
 * aviso pendiente, recargamos entonces. iOS en modo standalone apenas re-comprueba sw.js por sí solo,
 * así que forzamos registration.update() al volver a la app y cada hora.
 */
function UpdateBanner() {
  const [pending, setPending] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const interacted = useRef(false)
  const lastCheck = useRef<number | null>(null)

  useRegisterSW({
    onNeedReload() {
      if (shouldReloadSilently(performance.now(), interacted.current)) reload()
      else setPending(true)
    },
    onRegisterError(e: unknown) {
      console.warn('[pwa] registro del service worker fallido', e)
    },
  })

  const check = useCallback(() => {
    const now = Date.now()
    if (!shouldCheckForUpdate(lastCheck.current, now)) return
    lastCheck.current = now
    checkForUpdate().catch(() => undefined) // sin red: ya se comprobará luego
  }, [])

  useEffect(() => {
    const mark = () => {
      interacted.current = true
    }
    window.addEventListener('pointerdown', mark, { once: true })
    window.addEventListener('keydown', mark, { once: true })
    return () => {
      window.removeEventListener('pointerdown', mark)
      window.removeEventListener('keydown', mark)
    }
  }, [])

  useEffect(() => {
    const onVisibility = () => {
      if (shouldReloadOnHide(pending, document.visibilityState)) reload()
      else if (document.visibilityState === 'visible') check()
    }
    const onOnline = () => check()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onOnline)
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') check()
    }, UPDATE_INTERVAL_MS)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', onOnline)
      window.clearInterval(id)
    }
  }, [pending, check])

  return (
    <div role="status" aria-live="polite" className="contents">
      {pending && !dismissed && (
        <div className="animate-fade-in panel cut-sm hud pointer-events-auto flex min-h-9 items-center gap-1.5 pl-3 text-[10.5px] tracking-[0.06em] text-text">
          <span aria-hidden className="text-accent">&gt;</span>
          <span className="min-w-0 truncate">Nueva versión</span>
          {/* Zona táctil ampliada a 44 px con ::after sin agrandar el aviso. */}
          <button
            type="button"
            onClick={reload}
            className="press relative min-h-9 shrink-0 px-2 font-semibold text-accent after:absolute after:-inset-1 after:content-[''] active:opacity-60"
          >
            Actualizar
          </button>
          <button
            type="button"
            aria-label="Ahora no"
            onClick={() => setDismissed(true)}
            className="press relative flex h-9 w-9 shrink-0 items-center justify-center text-muted after:absolute after:-inset-1 after:content-[''] active:bg-surface-2"
          >
            <X size={14} aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
