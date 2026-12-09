import { motionReduced } from '../../lib/theme'
import { todayLocal } from '../../lib/dates'
import type { ISODate } from '../../types/db'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'

/**
 * Fecha de hoy que se actualiza al volver a la app y cada minuto (p. ej. pasada la medianoche).
 * Compartido por Hoy, Metas y Progreso.
 */
export function useToday(): ISODate {
  const [today, setToday] = useState(() => todayLocal())
  useEffect(() => {
    const refresh = () => setToday(todayLocal())
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    const t = setInterval(refresh, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      clearInterval(t)
    }
  }, [])
  return today
}

/** Tiempo (ms) que se muestra el aviso "Deshacer". */
export const UNDO_MS = 4000

export interface UndoState {
  id: number
  message: string
  undo: () => void
}

/** Estado de un aviso "Deshacer" que se oculta solo pasados `ms`. */
export function useUndo(ms = UNDO_MS) {
  const [state, setState] = useState<UndoState | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const dismiss = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setState(null)
  }, [])

  const show = useCallback(
    (message: string, undo: () => void) => {
      if (timer.current) clearTimeout(timer.current)
      setState({ id: Date.now(), message, undo })
      timer.current = setTimeout(() => {
        timer.current = null
        setState(null)
      }, ms)
    },
    [ms],
  )

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  return { state, show, dismiss }
}

const LONG_PRESS_MS = 500

/** Respeta el ajuste de animaciones de la app (Ajustes › Apariencia) en las animaciones WAAPI. */
export function prefersReducedMotion(): boolean {
  return motionReduced()
}
const MOVE_TOLERANCE_PX = 10

/**
 * Tap + long-press sobre el mismo elemento (compartido por Hoy y Metas).
 * - Tap: onClick normal (también teclado / lectores de pantalla).
 * - Long-press (≈500 ms sin mover el dedo): llama a onLongPress y se suprime el click siguiente.
 */
export function useLongPress(onTap: () => void, onLongPress?: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fired = useRef(false)
  const start = useRef<{ x: number; y: number } | null>(null)

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    start.current = null
  }, [])

  return {
    onPointerDown: (e: PointerEvent) => {
      fired.current = false
      if (!onLongPress || (e.pointerType === 'mouse' && e.button !== 0)) return
      start.current = { x: e.clientX, y: e.clientY }
      timer.current = setTimeout(() => {
        fired.current = true
        timer.current = null
        onLongPress()
      }, LONG_PRESS_MS)
    },
    onPointerMove: (e: PointerEvent) => {
      const s = start.current
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE_PX) clear()
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    // Clic derecho (escritorio) o menú contextual de Android: también es "mantener pulsado", una sola vez.
    onContextMenu: (e: { preventDefault: () => void }) => {
      if (!onLongPress) return
      e.preventDefault()
      clear()
      if (!fired.current) {
        fired.current = true
        onLongPress()
      }
    },
    onClick: () => {
      if (fired.current) {
        fired.current = false
        return
      }
      onTap()
    },
  }
}

/**
 * Animación FLIP: cuando cambia el orden de la lista, cada fila se desliza
 * suavemente desde su posición anterior. Usa offsetTop (inmune al scroll).
 */
export function useFlip(orderKey: string) {
  const els = useRef(new Map<string, HTMLElement>())
  const prev = useRef(new Map<string, number>())

  useLayoutEffect(() => {
    const animate = !prefersReducedMotion()
    const next = new Map<string, number>()
    els.current.forEach((el, key) => {
      const top = el.offsetTop
      next.set(key, top)
      const old = prev.current.get(key)
      if (animate && old !== undefined && old !== top && typeof el.animate === 'function') {
        el.animate([{ transform: `translateY(${old - top}px)` }, { transform: 'translateY(0)' }], {
          duration: 300,
          easing: 'cubic-bezier(0.2, 0, 0, 1)',
        })
      }
    })
    prev.current = next
  }, [orderKey])

  return useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) els.current.set(key, el)
      else els.current.delete(key)
    },
    [],
  )
}

/** Pequeño "pop" de escala como feedback táctil (iOS web no tiene haptics). */
export function pop(el: HTMLElement | null) {
  if (!el || typeof el.animate !== 'function' || prefersReducedMotion()) return
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.96)' }, { transform: 'scale(1)' }], {
    duration: 180,
    easing: 'ease-out',
  })
}
