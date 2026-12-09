// Hora de acostarse de esta noche en la app: el mismo plan que usa el aviso push (supabase/functions/_shared/bedtime.ts).
import { planBedtime, minutesToHHMM, type BedPlan } from '../../../../supabase/functions/_shared/bedtime.ts'
import { addDays } from '../../lib/dates'
import { useWorkouts } from '../training/api'
import { localDay } from '../training/logic'
import { isHard } from '../training/plan'
import { useSleepLogs, useSleepSettings } from './api'
import { DEFAULT_SLEEP_SETTINGS } from './types'

export { minutesToHHMM }
export type { BedPlan }

/** Día de la tarde de «esta noche»: de madrugada todavía es la noche de ayer. */
export const eveningDay = (now: Date, today: string) => (now.getHours() < 12 ? addDays(today, -1) : today)

/** Plan de esta noche, o null mientras cargan las noches. */
export function useTonightBed(now: Date, today: string): BedPlan | null {
  const day = eveningDay(now, today)
  const logs = useSleepLogs({ from: addDays(day, -6), to: day })
  const settings = useSleepSettings().data ?? DEFAULT_SLEEP_SETTINGS
  const workouts = useWorkouts().data
  if (!logs.data) return null
  const nights = logs.data
    .filter((l) => l.date >= addDays(day, -6) && l.date <= day)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((l) => ({ bed_at: l.bed_at, wake_at: l.wake_at, total_s: l.garmin?.total_s ?? null, awake_s: l.garmin?.awake_s ?? null }))
  const hard = (workouts ?? []).some((w) => localDay(w.started_at) === day && isHard(w))
  return planBedtime(nights, settings.target_bed, settings.target_hours, hard)
}
