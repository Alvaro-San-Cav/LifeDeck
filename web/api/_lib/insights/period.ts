// Periodos de /api/insights: días locales del perfil → filtros exactos para columnas date, timestamptz y mes.
import { addDays, daysBetween, todayLocal, weekdayMon0 } from '../../../src/lib/dates.ts'

export const DEFAULT_DAYS = 30
/** Tramo máximo para datos en bruto. Los resúmenes admiten más (MAX_SUMMARY_DAYS). */
export const MAX_RAW_DAYS = 366
export const MAX_SUMMARY_DAYS = 1100

export const NAMED_PERIODS = ['today', 'yesterday', 'week', 'last_week', 'month', 'last_month', 'year', 'last_year'] as const
export type NamedPeriod = (typeof NAMED_PERIODS)[number]

export interface Period {
  /** Primer y último día local, ambos incluidos. */
  from: string
  to: string
  days: number
  timezone: string
  /** [inicio del primer día, inicio del día siguiente al último) en UTC, para timestamptz. */
  fromIso: string
  toIso: string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isIsoDate(v: string | null): v is string {
  if (!v || !DATE_RE.test(v)) return false
  const t = Date.parse(v + 'T00:00:00Z')
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v
}

/** Zona IANA válida o 'Europe/Madrid'. */
export function safeTimezone(tz: string | null | undefined): string {
  if (!tz) return 'Europe/Madrid'
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz
  } catch {
    return 'Europe/Madrid'
  }
}

/** Desfase (ms) de la zona respecto a UTC en el instante `t`. */
function offsetMs(t: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(t))
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(t / 1000) * 1000
}

/** Instante UTC (ISO) de las 00:00 locales de `date` en `tz` (correcto en cambios de hora). */
export function localMidnightIso(date: string, tz: string): string {
  const guess = Date.parse(date + 'T00:00:00Z')
  let t = guess - offsetMs(guess, tz)
  t = guess - offsetMs(t, tz)
  return new Date(t).toISOString()
}

function build(from: string, to: string, timezone: string): Period {
  return {
    from,
    to,
    days: daysBetween(from, to) + 1,
    timezone,
    fromIso: localMidnightIso(from, timezone),
    toIso: localMidnightIso(addDays(to, 1), timezone),
  }
}

function named(p: NamedPeriod, today: string): [string, string] {
  const monday = addDays(today, -weekdayMon0(today))
  const monthStart = today.slice(0, 8) + '01'
  const year = Number(today.slice(0, 4))
  switch (p) {
    case 'today':
      return [today, today]
    case 'yesterday':
      return [addDays(today, -1), addDays(today, -1)]
    case 'week':
      return [monday, today]
    case 'last_week':
      return [addDays(monday, -7), addDays(monday, -1)]
    case 'month':
      return [monthStart, today]
    case 'last_month': {
      const end = addDays(monthStart, -1)
      return [end.slice(0, 8) + '01', end]
    }
    case 'year':
      return [`${year}-01-01`, today]
    case 'last_year':
      return [`${year - 1}-01-01`, `${year - 1}-12-31`]
  }
}

export type PeriodResult = { ok: true; period: Period } | { ok: false; error: string }

/**
 * Periodo pedido: `from`+`to` (días locales incluidos), `period` con nombre, o `days` (N días hasta hoy).
 * `to` nunca pasa de hoy. Sin nada: últimos 30 días.
 */
export function parsePeriod(params: URLSearchParams, timezone: string, now: Date, maxDays: number): PeriodResult {
  const today = todayLocal(timezone, now)
  const fromP = params.get('from')
  const toP = params.get('to')
  const periodP = params.get('period')
  const daysP = params.get('days')
  const given = [fromP !== null || toP !== null, periodP !== null, daysP !== null].filter(Boolean).length
  if (given > 1) return { ok: false, error: 'period_conflict' }

  let from: string
  let to: string
  if (fromP !== null || toP !== null) {
    if (!isIsoDate(fromP)) return { ok: false, error: 'invalid_from' }
    if (toP !== null && !isIsoDate(toP)) return { ok: false, error: 'invalid_to' }
    from = fromP
    to = toP ?? today
  } else if (periodP !== null) {
    if (!(NAMED_PERIODS as readonly string[]).includes(periodP)) return { ok: false, error: 'invalid_period' }
    ;[from, to] = named(periodP as NamedPeriod, today)
  } else {
    let days = DEFAULT_DAYS
    if (daysP !== null) {
      if (!/^\d{1,4}$/.test(daysP) || Number(daysP) < 1) return { ok: false, error: 'invalid_days' }
      days = Number(daysP)
    }
    from = addDays(today, -(days - 1))
    to = today
  }
  if (to > today) to = today
  if (from > to) return { ok: false, error: 'from_after_to' }
  if (daysBetween(from, to) + 1 > maxDays) return { ok: false, error: 'period_too_long' }
  return { ok: true, period: build(from, to, timezone) }
}
