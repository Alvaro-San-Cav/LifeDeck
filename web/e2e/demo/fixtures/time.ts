// Utilidades de fecha para fixtures: todo relativo a "hoy" para que los gráficos parezcan vivos.
export const DEMO_USER = { id: '00000000-0000-4000-8000-00000000d3e0', email: 'demo@lifedeck.app', name: 'Lucía' }
export const UID = DEMO_USER.id

const pad = (n: number) => String(n).padStart(2, '0')

/** 'YYYY-MM-DD' local de hoy + offset (días; negativo = pasado). */
export function day(offset = 0): string {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Instante ISO (UTC) de hoy + offset días a la hora local hh:mm. */
export function at(offset: number, hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date()
  d.setDate(d.getDate() + offset)
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}

/** 'YYYY-MM' de este mes + offset meses. */
export function month(offset = 0): string {
  const d = new Date()
  d.setDate(15)
  d.setMonth(d.getMonth() + offset)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

/** 0 = lunes … 6 = domingo, del día con offset. */
export function weekdayMon0(offset = 0): number {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return (d.getDay() + 6) % 7
}

/** Pseudo-aleatorio determinista (mismas capturas en cada ejecución). */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

export const range = (n: number) => Array.from({ length: n }, (_, i) => i)

let idn = 0
/** uuid falso pero con forma válida. */
export function uuid(prefix = 'a'): string {
  idn++
  const hex = (prefix.charCodeAt(0).toString(16) + idn.toString(16)).padStart(12, '0').slice(-12)
  return `00000000-0000-4000-8000-${hex}`
}
