// Textos de las variables de la tabla diaria (valores, diferencias y la línea del informe semanal). Lógica pura:
// la usan las páginas Relaciones y Qué ha cambiado, y el servidor para el push semanal.
import type { Change } from './changes.ts'
import type { FactVar } from './relations.ts'

const hhmm = (m: number) => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`
}
const isClock = (v: FactVar) => v.key === 'sleep_bed' || v.key === 'sleep_wake'
// es-ES no agrupa los números de 4 cifras («9234»); aquí sí, como en el resto de la app («9.234»).
const num = (a: number) => a.toLocaleString('es-ES', { maximumFractionDigits: a >= 100 ? 0 : a >= 10 ? 1 : 2, useGrouping: 'always' })
/** Tope de una escala «1-5» (ánimo): no es una unidad; el valor se lee «3,6 / 5» y la diferencia va sin sufijo. */
const scaleMax = (v: FactVar) => /^1-(\d+)$/.exec(v.unit)?.[1] ?? null

const KEEP_CASE = /^(YouTube|Netflix|Body Battery)/
/**
 * Etiqueta de una variable en mitad de una frase: baja solo la inicial y respeta marcas y siglas
 * («sueño REM», «estrés (Garmin)», «CO2 de la habitación», «VFC nocturna», «YouTube»).
 */
export const inSentence = (label: string) => (KEEP_CASE.test(label) || /^.[A-ZÁÉÍÓÚÑ0-9]/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1))

/** Valor de una variable con su unidad (las horas de acostarse y levantarse, como reloj). */
export function fmtValue(v: FactVar, x: number): string {
  if (v.key === 'sleep_bed') return hhmm(x + 720)
  if (v.key === 'sleep_wake') return hhmm(x)
  const n = (x < 0 ? '−' : '') + num(Math.abs(x))
  const max = scaleMax(v)
  if (max) return `${n} / ${max}`
  return v.unit ? `${n} ${v.unit}` : n
}

/** Diferencia con signo (en minutos para las horas de reloj). */
export function fmtDiff(v: FactVar, d: number): string {
  const sign = d > 0 ? '+' : d < 0 ? '−' : ''
  const a = Math.abs(d)
  if (isClock(v)) return `${sign}${Math.round(a)} min`
  return `${sign}${num(a)}${v.unit && !scaleMax(v) ? ' ' + v.unit : ''}`
}

/** «Pasos 9.200 (+1.800)». */
export const changeChip = (v: FactVar, c: Change) => `${v.label} ${fmtValue(v, c.recent)} (${fmtDiff(v, c.diff)})`

/**
 * Título y cuerpo del push semanal a partir de los cambios que abren el informe. `total` es cuántos cambios hay en
 * total (el titular solo trae los primeros); si no se pasa, se cuentan los del titular.
 */
export function reportText(top: readonly Change[], vars: readonly FactVar[], signalTitles: readonly string[], total = top.length): { title: string; body: string } {
  const by = new Map(vars.map((v) => [v.key, v]))
  const chips = top.map((c) => (by.get(c.key) ? changeChip(by.get(c.key)!, c) : null)).filter((s): s is string => s !== null)
  if (!chips.length && !signalTitles.length) return { title: 'Tu semana: sin cambios grandes', body: 'Todo dentro de tu rango normal de las últimas 4 semanas.' }
  const n = Math.max(total, chips.length)
  const s = signalTitles[0]
  // «Semana parada» ya dice «semana»: va tal cual, sin el «Tu semana:» delante.
  const title = s ? (/^semana\b/i.test(s) ? s : `Tu semana: ${s.toLowerCase()}`) : `Tu semana: ${n} ${n === 1 ? 'cambio' : 'cambios'}`
  return { title, body: chips.join(' · ') || 'Abre el informe para ver el detalle.' }
}
