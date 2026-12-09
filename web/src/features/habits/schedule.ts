import { WEEKDAY_SHORT } from '../../lib/dates.ts'

/** Días de la semana: 0 = lunes … 6 = domingo. */
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
export const WEEKDAYS = [0, 1, 2, 3, 4]
export const WEEKEND = [5, 6]

export const WEEKDAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const

export type SchedulePreset = 'all' | 'weekdays' | 'weekend' | 'custom'

export const PRESET_DAYS: Record<Exclude<SchedulePreset, 'custom'>, number[]> = {
  all: ALL_DAYS,
  weekdays: WEEKDAYS,
  weekend: WEEKEND,
}

function sameDays(a: readonly number[], b: readonly number[]) {
  return a.length === b.length && a.every((d) => b.includes(d))
}

/** Preset que corresponde a una selección de días (o 'custom'). */
export function schedulePreset(days: readonly number[]): SchedulePreset {
  if (sameDays(days, ALL_DAYS)) return 'all'
  if (sameDays(days, WEEKDAYS)) return 'weekdays'
  if (sameDays(days, WEEKEND)) return 'weekend'
  return 'custom'
}

/** "Todos los días", "Laborables", "Fines de semana" o "L · X · V". */
export function formatSchedule(days: readonly number[]): string {
  switch (schedulePreset(days)) {
    case 'all':
      return 'Todos los días'
    case 'weekdays':
      return 'Laborables'
    case 'weekend':
      return 'Fines de semana'
    default:
      return [...days]
        .sort((a, b) => a - b)
        .map((d) => WEEKDAY_SHORT[d])
        .join(' · ')
  }
}
