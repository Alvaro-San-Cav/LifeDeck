import { useEffect, useState } from 'react'

/** Hora actual en ms, refrescada cada `ms` y al volver a la app (la PWA puede quedarse abierta horas). */
export function useClock(ms = 60_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const onVisible = () => {
      if (document.visibilityState !== 'hidden') tick()
    }
    const id = window.setInterval(tick, ms)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ms])
  return now
}
