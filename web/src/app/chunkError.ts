/**
 * Errores al cargar un trozo de código diferido (`lazy(() => import(...))`). Pasa sobre todo en la
 * PWA tras desplegar: la página abierta pide un chunk con el hash antiguo, que ya no existe.
 * Cada motor lo redacta distinto (Chrome, Safari, Firefox, Vite). El del tipo MIME sale cuando el servidor contesta
 * a ese chunk con index.html (la regla de vercel.json para las rutas de la app).
 */
const CHUNK_ERROR = /dynamically imported module|importing a module script failed|error loading dynamically imported module|failed to fetch dynamically|loading (css )?chunk [\w-]+ failed|unable to preload css|is not a valid javascript mime type/i

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  return CHUNK_ERROR.test(msg)
}

const RELOAD_KEY = 'lifedeck:chunk-reload'

/**
 * Recarga la app una sola vez por fallo de chunk (en 30 s): si al recargar sigue fallando
 * (sin conexión, por ejemplo) no entra en bucle y se muestra el aviso.
 */
export function shouldAutoReload(now: number, storage: Pick<Storage, 'getItem' | 'setItem'> | null): boolean {
  if (!storage) return false
  try {
    const last = Number(storage.getItem(RELOAD_KEY) ?? 0)
    if (Number.isFinite(last) && now - last < 30_000) return false
    storage.setItem(RELOAD_KEY, String(now))
    return true
  } catch {
    return false
  }
}
