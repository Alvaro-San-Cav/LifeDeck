// Cuándo y qué consejo se manda por push (sin dependencias de Deno). Como mucho:
// - un resumen por la mañana, en las 2 h siguientes a tu hora de levantarte;
// - tres avisos al día mientras estás despierto (el aire «muy malo» no cuenta para el tope), sin repetir tipo.
import { type Advice, type AdviceKey, localParts } from '../_shared/advice.ts'

export { bodyFrom } from '../_shared/advice.ts'
import { inSleepWindow } from './air.ts'
import { parseTimeToMinutes } from './logic.ts'

export const BRIEF_WINDOW_MIN = 120
export const MAX_EVENT_PUSHES = 3
/** Minutos antes de la hora de acostarte en los que ya no se avisa. */
export const QUIET_BEFORE_BED_MIN = 60
/** Solo estos llegan por push; el resto se ven en la app (la habitación tiene su propio aviso). */
export const PUSH_KEYS: readonly AdviceKey[] = ['air_very_bad', 'air_bad', 'air_clear', 'pollen', 'rain']

export interface PlanSettings {
  target_wake: string
  target_bed: string
  advice_alert: boolean
  morning_brief: boolean
}

export type Phase = 'brief' | 'events'

export const adviceKind = (k: AdviceKey | 'brief') => `adv_${k}`
const wrap = (m: number) => ((m % 1440) + 1440) % 1440

/** Qué toca mirar ahora; null si estás durmiendo o lo tienes todo apagado. `sentToday`: kinds ya enviados hoy. */
export function advicePhase(settings: PlanSettings, timezone: string, now: Date, sentToday: ReadonlySet<string>): Phase | null {
  const { time } = localParts(now.getTime(), timezone)
  const minutes = parseTimeToMinutes(time)
  const wake = parseTimeToMinutes(settings.target_wake)
  const bed = parseTimeToMinutes(settings.target_bed)
  if (settings.morning_brief && !sentToday.has(adviceKind('brief')) && inSleepWindow(minutes, wake, wrap(wake + BRIEF_WINDOW_MIN))) return 'brief'
  if (!settings.advice_alert) return null
  return inSleepWindow(minutes, wrap(bed - QUIET_BEFORE_BED_MIN), wake) ? null : 'events'
}

export interface AdvicePush {
  kind: string
  /** Otros avisos que quedan dados por enviados (lo que ya cuenta el resumen no se repite). */
  also: string[]
  payload: { title: string; body: string; url: string; tag: string }
}

export function advicePush(phase: Phase, advice: readonly Advice[], brief: { title: string; body: string } | null, sentToday: ReadonlySet<string>): AdvicePush | null {
  if (phase === 'brief') {
    if (!brief) return null
    return {
      kind: adviceKind('brief'),
      also: advice.filter((a) => a.key === 'air_bad' || a.key === 'air_very_bad' || a.key === 'pollen').map((a) => adviceKind(a.key)),
      payload: { ...brief, url: '/', tag: 'advice-brief' },
    }
  }
  const events = [...sentToday].filter((k) => PUSH_KEYS.some((p) => adviceKind(p) === k)).length
  for (const a of advice) {
    if (!PUSH_KEYS.includes(a.key) || sentToday.has(adviceKind(a.key))) continue
    if (a.key === 'air_bad' && sentToday.has(adviceKind('air_very_bad'))) continue
    if (events >= MAX_EVENT_PUSHES && a.key !== 'air_very_bad') continue
    return { kind: adviceKind(a.key), also: [], payload: { title: a.title, body: a.body, url: a.url, tag: `advice-${a.key}` } }
  }
  return null
}

/** Hoy se avisó de aire malo y aún no se ha dicho que mejoró. */
export const hadBadAir = (sentToday: ReadonlySet<string>) =>
  (sentToday.has(adviceKind('air_bad')) || sentToday.has(adviceKind('air_very_bad'))) && !sentToday.has(adviceKind('air_clear'))

/** ¿Está el último punto a más de 30 km de casa? (de viaje: el aire de casa no es el tuyo). */
export function isTravelling(home: { lat: number; lon: number }, point: { lat: number; lon: number; t: string } | null, now: Date): boolean {
  if (!point || now.getTime() - Date.parse(point.t) > 24 * 3_600_000) return false
  const rad = Math.PI / 180
  const h = Math.sin(((point.lat - home.lat) * rad) / 2) ** 2 + Math.cos(home.lat * rad) * Math.cos(point.lat * rad) * Math.sin(((point.lon - home.lon) * rad) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h)) > 30_000
}
