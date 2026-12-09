// Estado y colores comunes de los módulos del hub (sin componentes, para que Fast Refresh funcione en Module.tsx).

/** Mismos colores que SleepCard para la desviación respecto a la hora objetivo. */
export const TONE = { success: 'text-success', warning: 'text-warning', danger: 'text-danger', muted: 'text-muted' } as const

export type ModuleState = 'loading' | 'error' | 'ready'

export type Q = { isPending: boolean; isError: boolean; data?: unknown; refetch: () => unknown }

/** Estado de una consulta para el módulo: con datos (aunque estén refrescando) ya se pinta. */
export function stateOf(...qs: Q[]): ModuleState {
  if (qs.some((q) => q.isError && q.data === undefined)) return 'error'
  if (qs.some((q) => q.isPending)) return 'loading'
  return 'ready'
}
