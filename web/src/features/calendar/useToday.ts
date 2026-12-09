// "Hoy" que no se queda viejo: la PWA de iOS puede seguir abierta en segundo plano de un día para otro.
import { useEffect, useState } from 'react'
import { todayLocal } from '../../lib/dates'
import type { ISODate } from '../../types/db'

/** Milisegundos hasta la próxima medianoche local (+1 s de margen). */
export function msToNextMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
  return Math.max(1000, next.getTime() - now.getTime())
}

/**
 * Fecha local de hoy. Se vuelve a calcular al volver a la app (visibilitychange / focus) y con
 * un temporizador a la siguiente medianoche, así la vista no se queda en el día anterior.
 */
export function useToday(): ISODate {
  const [today, setToday] = useState<ISODate>(() => todayLocal())
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      setToday(todayLocal())
      if (timer) clearTimeout(timer)
      timer = setTimeout(refresh, msToNextMidnight())
    }
    const onVisible = () => {
      if (document.visibilityState !== 'hidden') refresh()
    }
    timer = setTimeout(refresh, msToNextMidnight())
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', refresh)
    return () => {
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return today
}
