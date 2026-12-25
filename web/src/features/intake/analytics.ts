// Análisis de consumo: patrones por día de la semana y por hora, comparación con el mes anterior
// y constancia de cada suplemento (rachas, hora habitual, saturación estimada de creatina). Puro.
import { addDays, localDateOf, weekdayMon0 } from '../../lib/dates.ts'
import type { IntakeLog, Substance } from './logic.ts'

/** Valor de una toma en la unidad que se suma: dosis para cafeína y alcohol; una toma para el resto. */
const valueOf = (l: IntakeLog) => (l.substance === 'caffeine' || l.substance === 'alcohol' ? l.amount : 1)

const minuteOfDay = (iso: string) => {
  const d = new Date(iso)
  return d.getHours() * 60 + d.getMinutes()
}

// ── Patrones ─────────────────────────────────────────────────────────────────

export interface Patterns {
  /** Primer día que cuenta (el más reciente entre el inicio de la ventana y el primer registro). */
  from: string
  /** Días de la ventana que cuentan (desde `from` hasta hoy). */
  span: number
  /** Media diaria por día de la semana (lunes = 0), solo con los días de ese tipo dentro del tramo. */
  weekday: (number | null)[]
  /** Total por hora de toma (0-23). */
  hours: number[]
  /** Media en los días en que hubo consumo. */
  perActiveDay: number | null
  last30: { total: number; daysWith: number }
  /** Los 30 días anteriores; null si el registro no llega tan atrás. */
  prev30: { total: number; daysWith: number } | null
}

/**
 * Patrones de una sustancia en los últimos `days` días (incluido hoy). Los días antes del primer
 * registro no cuentan como ceros: quien empieza a apuntar hoy no tiene «medias» a la baja.
 */
export function patterns(logs: readonly IntakeLog[], s: Substance, today: string, days = 90): Patterns {
  const own = logs.filter((l) => l.substance === s)
  const windowFrom = addDays(today, -(days - 1))
  const first = own.reduce<string | null>((min, l) => {
    const d = localDateOf(l.taken_at)
    return d && (!min || d < min) ? d : min
  }, null)
  const from = first && first > windowFrom ? first : windowFrom
  const byDate = new Map<string, number>()
  const hours = Array.from({ length: 24 }, () => 0)
  for (const l of own) {
    const d = localDateOf(l.taken_at)
    if (!d || d < from || d > today) continue
    byDate.set(d, (byDate.get(d) ?? 0) + valueOf(l))
    hours[Math.floor(minuteOfDay(l.taken_at) / 60)] += valueOf(l)
  }
  const sums = Array.from({ length: 7 }, () => 0)
  const counts = Array.from({ length: 7 }, () => 0)
  let span = 0
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const w = weekdayMon0(d)
    sums[w] += byDate.get(d) ?? 0
    counts[w] += 1
    span += 1
  }
  const total = [...byDate.values()].reduce((a, b) => a + b, 0)
  const range = (a: number, b: number) => {
    let t = 0
    let n = 0
    for (let i = a; i < b; i++) {
      const v = byDate.get(addDays(today, -i)) ?? 0
      t += v
      if (v > 0) n++
    }
    return { total: t, daysWith: n }
  }
  // Sin registro de hace 31-60 días la comparación no dice nada (antes de empezar a apuntar no hay ceros).
  const prevReach = first !== null && first <= addDays(today, -59)
  return {
    from,
    span,
    weekday: sums.map((v, i) => (counts[i] ? v / counts[i] : null)),
    hours,
    perActiveDay: byDate.size ? total / byDate.size : null,
    last30: range(0, 30),
    prev30: prevReach ? range(30, 60) : null,
  }
}

/** Cambio relativo (−1…∞); null si la base es 0. */
export const relChange = (now: number, before: number): number | null => (before > 0 ? (now - before) / before : null)

// ── Constancia de suplementos ────────────────────────────────────────────────

export interface Adherence {
  /** Días tomados / días posibles; null si el tramo aún no empezó. */
  rate: number | null
  taken: number
  possible: number
}

export interface SupplementDetail {
  kind: string
  /** Primer día apuntado (dentro de lo cargado). */
  since: string
  d7: Adherence
  d30: Adherence
  d90: Adherence
  /** Racha más larga dentro de lo cargado. */
  best: number
  /** Hora habitual (mediana, minutos desde las 00:00) y desviación típica alrededor de ella. */
  usualMin: number | null
  spreadMin: number | null
  /** Los últimos 30 días, antiguos primero: true = tomado, false = no, null = antes de empezar. */
  last30: (boolean | null)[]
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Constancia de un suplemento: % de días tomados en 7/30/90 días (contando solo desde el primer día
 * apuntado: empezar hoy da 100 %, no 1 %), mejor racha, hora habitual y la tira de los últimos 30 días.
 */
export function supplementDetail(logs: readonly IntakeLog[], kind: string, today: string): SupplementDetail | null {
  const own = logs.filter((l) => l.substance === 'supplement' && l.kind === kind)
  const dates = new Set<string>()
  // Primera toma de cada día: la hora habitual no se tuerce por una segunda dosis.
  const firstMin = new Map<string, number>()
  for (const l of own) {
    const d = localDateOf(l.taken_at)
    if (!d || d > today) continue
    dates.add(d)
    const m = minuteOfDay(l.taken_at)
    firstMin.set(d, Math.min(firstMin.get(d) ?? m, m))
  }
  if (!dates.size) return null
  const since = [...dates].sort()[0]
  const adherence = (days: number): Adherence => {
    const from = addDays(today, -(days - 1))
    const start = since > from ? since : from
    let possible = 0
    let taken = 0
    for (let d = start; d <= today; d = addDays(d, 1)) {
      possible++
      if (dates.has(d)) taken++
    }
    // Hoy sin tomar aún no es un fallo: el día no ha terminado.
    if (!dates.has(today) && possible > 0) possible--
    return { rate: possible ? taken / possible : null, taken, possible }
  }
  let best = 0
  let run = 0
  for (let d = since; d <= today; d = addDays(d, 1)) {
    run = dates.has(d) ? run + 1 : 0
    best = Math.max(best, run)
  }
  const mins = [...firstMin.values()]
  const usual = mins.length ? median(mins) : null
  const spread = usual !== null && mins.length >= 3 ? Math.sqrt(mins.reduce((a, m) => a + (m - usual) ** 2, 0) / mins.length) : null
  const last30: (boolean | null)[] = []
  for (let i = 29; i >= 0; i--) {
    const d = addDays(today, -i)
    last30.push(d < since ? null : dates.has(d))
  }
  return { kind, since, d7: adherence(7), d30: adherence(30), d90: adherence(90), best, usualMin: usual, spreadMin: spread, last30 }
}

// ── Creatina ─────────────────────────────────────────────────────────────────

/** Fracción que se carga por cada día con dosis de mantenimiento (3-5 g): ≈ 95 % en 4 semanas. */
export const CREATINE_LOAD = 0.1
/** Lo que se conserva por cada día sin tomarla: vuelve casi a la base en 4-6 semanas. */
export const CREATINE_KEEP = 0.95

export interface Saturation {
  /** Saturación muscular estimada (0-1) sobre el máximo alcanzable con creatina. */
  level: number
  /** Días seguidos más que harían falta para llegar al 90 %; 0 si ya se está. */
  daysTo90: number
}

/**
 * Saturación de creatina estimada día a día: cada día con dosis carga un 10 % de lo que falta,
 * cada día sin ella se pierde un 5 %. Modelo orientativo de la fase sin carga (3-5 g diarios).
 */
export function creatineSaturation(logs: readonly IntakeLog[], today: string): Saturation | null {
  const dates = new Set<string>()
  for (const l of logs) {
    if (l.substance !== 'supplement' || l.kind !== 'creatine') continue
    const d = localDateOf(l.taken_at)
    if (d && d <= today) dates.add(d)
  }
  if (!dates.size) return null
  let level = 0
  for (let d = [...dates].sort()[0]; d <= today; d = addDays(d, 1)) {
    // Hoy sin tomar aún no resta.
    if (dates.has(d)) level += (1 - level) * CREATINE_LOAD
    else if (d < today) level *= CREATINE_KEEP
  }
  const daysTo90 = level >= 0.9 ? 0 : Math.ceil(Math.log(0.1 / (1 - level)) / Math.log(1 - CREATINE_LOAD))
  return { level, daysTo90 }
}

// ── Formato ──────────────────────────────────────────────────────────────────

const p2 = (n: number) => String(n).padStart(2, '0')
/** Minutos desde las 00:00 → «08:30». */
export const fmtMinute = (m: number) => `${p2(Math.floor(Math.round(m) / 60) % 24)}:${p2(Math.round(m) % 60)}`
export const fmtPct = (r: number) => `${Math.round(r * 100)} %`

// ── Histórico por tipo ───────────────────────────────────────────────────────

export interface HistoryDay {
  date: string
  /** Dosis (mg, g) o tomas, según la sustancia. null = antes del primer registro: aún no se apuntaba, no es un cero. */
  value: number | null
  parts: { kind: string; value: number; count: number }[]
}

/** Lo tomado cada día repartido por tipo, y los tipos de más a menos en toda la ventana. */
export function kindHistory(logs: readonly IntakeLog[], s: Substance, today: string, days: number): { days: HistoryDay[]; kinds: { kind: string; value: number; count: number }[] } {
  const own = logs.flatMap((l) => {
    const date = l.substance === s ? localDateOf(l.taken_at) : null
    return date && date <= today ? [{ date, kind: l.kind, value: valueOf(l) }] : []
  })
  const first = own.reduce<string | null>((m, l) => (!m || l.date < m ? l.date : m), null)
  const from = addDays(today, -(days - 1))
  const list: HistoryDay[] = Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i)
    return { date, value: first && date >= first ? 0 : null, parts: [] }
  })
  const by = new Map(list.map((d) => [d.date, d]))
  const kinds = new Map<string, { kind: string; value: number; count: number }>()
  const add = (xs: { kind: string; value: number; count: number }[], kind: string) => {
    let x = xs.find((p) => p.kind === kind)
    if (!x) xs.push((x = { kind, value: 0, count: 0 }))
    return x
  }
  for (const l of own) {
    const d = by.get(l.date)
    if (!d) continue
    d.value = (d.value ?? 0) + l.value
    const p = add(d.parts, l.kind)
    p.value += l.value
    p.count++
    const k = kinds.get(l.kind) ?? { kind: l.kind, value: 0, count: 0 }
    k.value += l.value
    k.count++
    kinds.set(l.kind, k)
  }
  return { days: list, kinds: [...kinds.values()].sort((a, b) => b.value - a.value || a.kind.localeCompare(b.kind)) }
}
