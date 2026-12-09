/** Cada cuánto buscar una versión nueva mientras la app está abierta y visible. */
export const UPDATE_INTERVAL_MS = 60 * 60 * 1000
/** Mínimo entre dos comprobaciones disparadas por volver a la app (evita martillear al alternar apps). */
export const MIN_CHECK_GAP_MS = 60 * 1000

/** ¿Toca llamar a registration.update()? Sí si nunca se comprobó o pasó el margen mínimo. */
export function shouldCheckForUpdate(lastCheck: number | null, now: number, gap = MIN_CHECK_GAP_MS): boolean {
  return lastCheck === null || now - lastCheck >= gap
}

/**
 * Hay versión nueva pendiente y la app pasa a segundo plano: es el momento menos molesto
 * para recargar (el usuario no está a mitad de nada y al volver ya ve el código nuevo).
 */
export function shouldReloadOnHide(updatePending: boolean, visibility: DocumentVisibilityState): boolean {
  return updatePending && visibility === 'hidden'
}

/** Margen tras abrir la app en el que una versión nueva se aplica sin preguntar (aún no ha empezado a usarla). */
export const SILENT_RELOAD_WINDOW_MS = 4000

/** Si la versión nueva llega nada más abrir la app, recargar directamente es menos molesto que un aviso. */
export function shouldReloadSilently(msSinceLoad: number, userInteracted: boolean): boolean {
  return !userInteracted && msSinceLoad < SILENT_RELOAD_WINDOW_MS
}

/** Formatea la versión: "1.2.3" o "1.2.3 (abc1234)". vite.config.ts replica esta lógica en build. */
export function formatAppVersion(version: string, sha?: string | null): string {
  const short = (sha ?? '').trim().slice(0, 7)
  return short ? `${version} (${short})` : version
}
