// Escritorio (≥1024 px) desde JS, para lo que el CSS no puede resolver solo: gráficas SVG con viewBox fijo
// pensado para el móvil (~300 u). En una columna ancha se escalarían enteras (letras y trazos gordos), así que en
// escritorio se dibujan a su ancho real en píxeles. En móvil (y en los tests, sin matchMedia) todo sigue igual.
import { useLayoutEffect, useState, useSyncExternalStore } from 'react'

const DESKTOP = '(min-width: 1024px)'

function subscribe(cb: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => {}
  const mq = matchMedia(DESKTOP)
  mq.addEventListener?.('change', cb)
  return () => mq.removeEventListener?.('change', cb)
}
const snapshot = () => typeof matchMedia === 'function' && matchMedia(DESKTOP).matches

/** true en pantallas de escritorio; cambia en vivo al redimensionar la ventana. */
export function useDesktop(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false)
}

/**
 * Ancho en píxeles del elemento (ref de callback) solo en escritorio; null en móvil o antes de medir,
 * para que la gráfica use su viewBox de siempre.
 */
export function useDesktopWidth<T extends Element>(): [(el: T | null) => void, number | null] {
  const desktop = useDesktop()
  const [el, setEl] = useState<T | null>(null)
  const [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    if (!desktop || !el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width)
      if (w > 0) setWidth(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [desktop, el])
  // Al volver a móvil se ignora la última medida (sin tocar el estado dentro del efecto).
  return [setEl, desktop && el ? width : null]
}
