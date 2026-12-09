// Horario de trabajo: bloques por día de la semana, festivos (nacionales, de tu comunidad y locales de
// Madrid capital) y días libres (vacaciones, puentes). Lo usan la agenda, el hueco para salir, el parte del
// día y el aviso de levantarse. Lógica pura.
import { addDays, weekdayMon0 } from '../../lib/dates.ts'

/** 'HH:MM' de inicio y fin. */
export type Block = [string, string]

export interface DayOff {
  from: string
  to: string
  label: string
}

export interface WorkSchedule {
  /** Clave '0' (lunes) … '6' (domingo) → bloques del día. Sin clave o vacío = no trabajas. */
  blocks: Partial<Record<string, Block[]>>
  /** Festivos oficiales cuentan como libres. */
  use_holidays: boolean
  /** Festivos locales del municipio. */
  local: 'madrid' | null
  days_off: DayOff[]
  /** Comunidad (ES-MD…) para que el servidor sepa qué festivos regionales aplicar. */
  region: string | null
}

export const EMPTY_SCHEDULE: WorkSchedule = { blocks: {}, use_holidays: true, local: null, days_off: [], region: null }

export const PRESET: WorkSchedule['blocks'] = Object.fromEntries(
  [0, 1, 2, 3, 4].map((d) => [String(d), [['09:00', '14:00'], ['15:00', '18:00']] as Block[]]),
)

export const hasSchedule = (s: WorkSchedule | null | undefined) => !!s && Object.values(s.blocks).some((b) => b && b.length > 0)

/** Festivos locales de Madrid capital: San Isidro (15 may) y Almudena (9 nov). */
export function localHolidays(local: WorkSchedule['local'], year: number): { date: string; name: string }[] {
  if (local !== 'madrid') return []
  return [
    { date: `${year}-05-15`, name: 'San Isidro' },
    { date: `${year}-11-09`, name: 'Nuestra Señora de la Almudena' },
  ]
}

/** Por qué un día no se trabaja (festivo o día libre) o null si es laborable según el calendario. */
export function dayOffReason(s: WorkSchedule, date: string, holidays: readonly { date: string; name: string }[]): string | null {
  const off = s.days_off.find((d) => date >= d.from && date <= d.to)
  if (off) return off.label || 'Día libre'
  if (!s.use_holidays) return null
  const h = holidays.find((x) => x.date === date) ?? localHolidays(s.local, Number(date.slice(0, 4))).find((x) => x.date === date)
  return h ? `Festivo · ${h.name}` : null
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

/** Bloques de trabajo de una fecha en minutos del día (vacío si no se trabaja). */
export function blocksOn(s: WorkSchedule, date: string, holidays: readonly { date: string; name: string }[]): { s: number; e: number }[] {
  if (dayOffReason(s, date, holidays)) return []
  return (s.blocks[String(weekdayMon0(date))] ?? []).map(([a, b]) => ({ s: toMin(a), e: toMin(b) })).filter((x) => x.e > x.s)
}

/** Lo mismo en instantes (ms) para cruzar con la agenda. */
export function busyOn(s: WorkSchedule, date: string, holidays: readonly { date: string; name: string }[]): { start: number; end: number }[] {
  const base = new Date(`${date}T00:00`).getTime()
  return blocksOn(s, date, holidays).map((b) => ({ start: base + b.s * 60_000, end: base + b.e * 60_000 }))
}

/** Próximos días no laborables (festivos o libres) que caerían en un día de trabajo, para avisar. */
export function upcomingOff(s: WorkSchedule, today: string, holidays: readonly { date: string; name: string }[], days = 45): { date: string; reason: string }[] {
  const out: { date: string; reason: string }[] = []
  for (let i = 0; i < days; i++) {
    const d = addDays(today, i)
    if (!(s.blocks[String(weekdayMon0(d))]?.length)) continue
    const r = dayOffReason(s, d, holidays)
    if (r) out.push({ date: d, reason: r })
  }
  return out
}

export const fmtBlocks = (bs: readonly { s: number; e: number }[]) =>
  bs.map((b) => `${String(Math.floor(b.s / 60)).padStart(2, '0')}:${String(b.s % 60).padStart(2, '0')}–${String(Math.floor(b.e / 60)).padStart(2, '0')}:${String(b.e % 60).padStart(2, '0')}`).join(' · ')

export function normalizeSchedule(row: Partial<WorkSchedule> | null | undefined): WorkSchedule {
  return {
    blocks: row?.blocks && typeof row.blocks === 'object' ? row.blocks : {},
    use_holidays: row?.use_holidays ?? true,
    local: row?.local === 'madrid' ? 'madrid' : null,
    days_off: Array.isArray(row?.days_off) ? row.days_off : [],
    region: row?.region ?? null,
  }
}
