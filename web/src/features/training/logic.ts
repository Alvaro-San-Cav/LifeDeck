// Lógica pura de entrenos: semana actual, racha, ritmo, volumen, agrupado e historial.
// Las semanas empiezan en lunes y se calculan en la zona horaria del dispositivo.
import { addDays, todayLocal, weekdayMon0 } from '../../lib/dates.ts'
import type { ISODate, MuscleGroup, Workout, WorkoutData, WorkoutKind } from '../../types/db'

export const KINDS: readonly WorkoutKind[] = ['strength', 'boxing', 'run', 'other']

export const KIND_LABEL: Record<WorkoutKind, string> = {
  strength: 'Fuerza',
  boxing: 'Boxeo',
  run: 'Carrera',
  other: 'Otro',
}

export const KIND_COLOR: Record<WorkoutKind, string> = {
  strength: 'var(--chart-3)',
  boxing: 'var(--chart-4)',
  run: 'var(--chart-1)',
  other: 'var(--chart-2)',
}

export const MUSCLE_GROUPS: readonly MuscleGroup[] = ['legs', 'chest', 'back', 'shoulders', 'biceps', 'triceps', 'other']

export const MUSCLE_LABEL: Record<MuscleGroup, string> = {
  legs: 'Pierna',
  biceps: 'Bíceps',
  triceps: 'Tríceps',
  shoulders: 'Hombro',
  chest: 'Pecho',
  back: 'Espalda',
  other: 'Otros',
}

/** 'Pecho · Tríceps' en el orden de MUSCLE_GROUPS. */
export function groupsLabel(groups: readonly MuscleGroup[] | null | undefined): string {
  const set = new Set(groups ?? [])
  return MUSCLE_GROUPS.filter((g) => set.has(g))
    .map((g) => MUSCLE_LABEL[g])
    .join(' · ')
}

export const FOCUS_LABEL = {
  sacos: 'Sacos',
  sparring: 'Sparring',
  tecnica: 'Técnica',
  comba: 'Comba',
  pads: 'Paos',
} as const

/** Día local (YYYY-MM-DD) de un instante ISO. */
export function localDay(iso: string, tz?: string): ISODate {
  return todayLocal(tz, new Date(iso))
}

/** Lunes de la semana de `d`. */
export function weekStartOf(d: ISODate): ISODate {
  return addDays(d, -weekdayMon0(d))
}

/** Σ reps × kg (las series sin peso cuentan 0). */
export function strengthVolume(data: WorkoutData | null | undefined): number {
  let v = 0
  for (const ex of data?.exercises ?? []) for (const s of ex.sets) v += (Number(s.reps) || 0) * (Number(s.kg) || 0)
  return Math.round(v)
}

/** Segundos por km, o null si faltan datos. */
export function paceSecPerKm(distanceKm: number | null | undefined, durationMin: number | null | undefined): number | null {
  if (!distanceKm || !durationMin || distanceKm <= 0 || durationMin <= 0) return null
  return Math.round((durationMin * 60) / distanceKm)
}

export function runPace(w: Pick<Workout, 'distance_km' | 'duration_min' | 'data'>): number | null {
  return w.data?.pace_s_km ?? paceSecPerKm(w.distance_km, w.duration_min)
}

/** 312 → "5:12". */
export function formatPace(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec <= 0) return '–:––'
  const s = Math.round(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** 45 → "45 min"; 75 → "1 h 15 min". */
export function formatDuration(min: number | null | undefined): string {
  if (!min || min <= 0) return '0 min'
  const m = Math.round(min)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} h ${String(r).padStart(2, '0')} min` : `${h} h`
}

const nf1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
const nf0 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 })

/** 6.24 → "6,2". */
export function formatKm(km: number): string {
  return nf1.format(km)
}

/** 12500 → "12.500" (agrupa también los de 4 cifras). */
export function formatInt(n: number): string {
  const s = nf0.format(Math.round(n))
  return /^\d{4}$/.test(s) ? s[0] + '.' + s.slice(1) : s
}

/** Número en es-ES con `digits` decimales fijos y punto de millar desde las 4 cifras: 1234.5 → "1.234,5". Negativos con «−», nunca «−0». */
export function formatNum(v: number, digits = 0): string {
  const s = v.toLocaleString('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'always' })
  return /[1-9]/.test(s) ? s.replace('-', '−') : s.replace('-', '')
}

/** Diferencia con signo: "+1.250", "−0,4" (U+2212), "0,0" si redondea a cero (sin «+0» ni «−0»). */
export function formatSigned(v: number, digits = 0): string {
  const f = 10 ** digits
  const r = Math.round(v * f) / f || 0
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${formatNum(Math.abs(r), digits)}`
}

export interface WeekStats {
  week: ISODate
  total: number
  byKind: Record<WorkoutKind, number>
  km: number
  minutes: number
  volume: number
  /** Lunes..domingo: tipos de las sesiones de cada día, en orden. */
  days: WorkoutKind[][]
}

export function weekStats(workouts: readonly Workout[], today: ISODate, tz?: string): WeekStats {
  const week = weekStartOf(today)
  const end = addDays(week, 7)
  const byKind: Record<WorkoutKind, number> = { strength: 0, boxing: 0, run: 0, other: 0 }
  const days: WorkoutKind[][] = Array.from({ length: 7 }, () => [])
  let km = 0
  let minutes = 0
  let volume = 0
  let total = 0
  const sorted = [...workouts].sort((a, b) => a.started_at.localeCompare(b.started_at))
  for (const w of sorted) {
    const d = localDay(w.started_at, tz)
    if (d < week || d >= end) continue
    total++
    byKind[w.kind]++
    days[weekdayMon0(d)].push(w.kind)
    if (w.kind === 'run') km += Number(w.distance_km) || 0
    minutes += Number(w.duration_min) || 0
    if (w.kind === 'strength') volume += strengthVolume(w.data)
  }
  return { week, total, byKind, km: Math.round(km * 100) / 100, minutes: Math.round(minutes), volume, days }
}

/**
 * Semanas seguidas con al menos una sesión. Si esta semana aún no hay ninguna, la racha sigue viva
 * contando desde la anterior (aún hay tiempo).
 */
export function weeklyStreak(workouts: readonly Workout[], today: ISODate, tz?: string): number {
  const weeks = new Set(workouts.map((w) => weekStartOf(localDay(w.started_at, tz))))
  let cur = weekStartOf(today)
  if (!weeks.has(cur)) cur = addDays(cur, -7)
  let n = 0
  while (weeks.has(cur)) {
    n++
    cur = addDays(cur, -7)
  }
  return n
}

export interface WeekGroup {
  week: ISODate
  items: Workout[]
}

/** Agrupa por semana (lunes), semanas y sesiones de más reciente a más antigua. */
export function groupByWeek(workouts: readonly Workout[], tz?: string): WeekGroup[] {
  const map = new Map<ISODate, Workout[]>()
  for (const w of workouts) {
    const wk = weekStartOf(localDay(w.started_at, tz))
    const list = map.get(wk)
    if (list) list.push(w)
    else map.set(wk, [w])
  }
  return [...map.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([week, items]) => ({ week, items: items.sort((a, b) => b.started_at.localeCompare(a.started_at)) }))
}

export interface WeekPoint {
  week: ISODate
  km: number
  sessions: number
  /** kg movidos en fuerza. */
  volume: number
  /** Sesiones y minutos de cada deporte. */
  kinds: Record<WorkoutKind, { sessions: number; minutes: number }>
}

/** Últimas `n` semanas (la más antigua primero) con km corridos, volumen de fuerza y sesiones y minutos por deporte. */
export function weeklySeries(workouts: readonly Workout[], today: ISODate, n = 8, tz?: string): WeekPoint[] {
  const zero = () => ({ sessions: 0, minutes: 0 })
  const first = addDays(weekStartOf(today), -7 * (n - 1))
  const pts: WeekPoint[] = Array.from({ length: n }, (_, i) => ({ week: addDays(first, 7 * i), km: 0, sessions: 0, volume: 0, kinds: { strength: zero(), boxing: zero(), run: zero(), other: zero() } }))
  const idx = new Map(pts.map((p, i) => [p.week, i]))
  for (const w of workouts) {
    const i = idx.get(weekStartOf(localDay(w.started_at, tz)))
    if (i === undefined) continue
    pts[i].sessions++
    pts[i].kinds[w.kind].sessions++
    pts[i].kinds[w.kind].minutes += Number(w.duration_min) || 0
    if (w.kind === 'strength') pts[i].volume += strengthVolume(w.data)
    if (w.kind === 'run') pts[i].km += Number(w.distance_km) || 0
  }
  for (const p of pts) p.km = Math.round(p.km * 10) / 10
  return pts
}

/** Minutos entrenados cada día de los últimos `days`; antes del primer entreno, null (no son descansos). */
export function dailyMinutes(workouts: readonly Workout[], today: ISODate, days: number, tz?: string): { date: ISODate; value: number | null; items: Workout[] }[] {
  const by = new Map<ISODate, Workout[]>()
  let first: ISODate | null = null
  for (const w of workouts) {
    const d = localDay(w.started_at, tz)
    if (!first || d < first) first = d
    by.set(d, [...(by.get(d) ?? []), w])
  }
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - days + 1)
    const items = (by.get(date) ?? []).sort((a, b) => a.started_at.localeCompare(b.started_at))
    return { date, value: first && date >= first ? items.reduce((a, w) => a + (Number(w.duration_min) || 0), 0) : null, items }
  })
}

/** Resumen de la semana de `today` contando solo hasta ese día: para comparar una semana a medias con la anterior. */
export function weekStatsUpTo(workouts: readonly Workout[], today: ISODate, tz?: string): WeekStats {
  return weekStats(
    workouts.filter((w) => localDay(w.started_at, tz) <= today),
    today,
    tz,
  )
}

/** Minutos con coma decimal: 2.5 → "2,5", 17.5 → "17,5", 3 → "3". */
export function formatMin(min: number): string {
  return min.toLocaleString('es-ES', { maximumFractionDigits: 2 })
}

/** Duración automática de boxeo: asaltos × (min/asalto + descanso). */
export function boxingDuration(rounds: number, roundMin: number, restMin: number): number {
  if (!(rounds > 0) || !(roundMin > 0)) return 0
  return Math.round(rounds * (roundMin + Math.max(0, restMin || 0)) * 10) / 10
}

/** Nombres de ejercicios ya usados, los más frecuentes primero. */
export function exerciseSuggestions(workouts: readonly Workout[]): string[] {
  const count = new Map<string, { name: string; n: number }>()
  for (const w of workouts) {
    for (const ex of w.data?.exercises ?? []) {
      const name = ex.name.trim()
      if (!name) continue
      const key = name.toLocaleLowerCase('es')
      const c = count.get(key)
      if (c) c.n++
      else count.set(key, { name, n: 1 })
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'es')).map((c) => c.name)
}

/** Métricas clave en una línea para la tarjeta del historial. */
export function workoutMetrics(w: Workout): string {
  const parts: string[] = []
  if (w.kind === 'run') {
    if (w.distance_km) parts.push(`${formatKm(Number(w.distance_km))} km`)
    const p = runPace(w)
    if (p) parts.push(`${formatPace(p)} /km`)
    if (w.avg_hr) parts.push(`${w.avg_hr} ppm`)
  } else if (w.kind === 'strength') {
    const g = groupsLabel(w.muscle_groups)
    if (g) parts.push(g)
    const n = w.data?.exercises?.length ?? 0
    if (n) parts.push(`${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}`)
    const v = strengthVolume(w.data)
    if (v) parts.push(`${formatInt(v)} kg`)
  } else if (w.kind === 'boxing') {
    if (w.data?.rounds) parts.push(`${w.data.rounds} × ${w.data.round_min != null ? formatMin(Number(w.data.round_min)) : '?'} min`)
    if (w.data?.focus) parts.push(FOCUS_LABEL[w.data.focus])
  }
  if (!parts.length || w.kind === 'other') {
    if (w.duration_min) parts.push(formatDuration(Number(w.duration_min)))
  }
  return parts.join(' · ')
}

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** "Esta semana" / "Semana pasada" / "Semana del 3 nov" (con el año si no es el actual: "Semana del 3 nov 2025"). */
export function weekLabel(week: ISODate, today: ISODate): string {
  const cur = weekStartOf(today)
  if (week === cur) return 'Esta semana'
  if (week === addDays(cur, -7)) return 'Semana pasada'
  const [y, m, d] = week.split('-').map(Number)
  const year = week.slice(0, 4) === today.slice(0, 4) ? '' : ` ${y}`
  return `Semana del ${d} ${MONTHS_SHORT[m - 1]}${year}`
}

/** "lun 10 · 18:30" en local. */
export function sessionWhen(iso: string): string {
  const d = new Date(iso)
  const wd = d.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '')
  const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false })
  return `${wd} ${d.getDate()} · ${hm}`
}

/** "hace 5 min" / "hace 3 h" / "hace 2 días". */
export function relativeAgo(iso: string | null, now: number = Date.now()): string {
  if (!iso) return 'nunca'
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000))
  if (min < 1) return 'ahora mismo'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.round(h / 24)
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`
}

/** ¿Toca sincronizar al abrir? (nunca, o hace más de 15 min). */
export function shouldAutoSync(lastSyncAt: string | null, now: number = Date.now()): boolean {
  if (!lastSyncAt) return true
  const t = Date.parse(lastSyncAt)
  return Number.isNaN(t) || now - t > 15 * 60_000
}

/** Días que le quedan a la clave de Garmin (redondeo hacia arriba; ≤ 0 = caducada). null si no se sabe. */
export function keyDaysLeft(expiresAt: string | null, now: number = Date.now()): number | null {
  if (!expiresAt) return null
  const t = Date.parse(expiresAt)
  if (Number.isNaN(t)) return null
  return Math.ceil((t - now) / 86_400_000) || 0
}

export type KeyReminder = { kind: 'expired' } | { kind: 'soon'; days: number } | null

/** Aviso de renovación: caducada (o rechazada por Garmin) o a 14 días o menos. */
export function keyReminder(
  s: { connected: boolean; key_expires_at: string | null; key_expired?: boolean } | null | undefined,
  now: number = Date.now(),
): KeyReminder {
  if (!s?.connected) return null
  const days = keyDaysLeft(s.key_expires_at, now)
  if (s.key_expired || (days !== null && days <= 0)) return { kind: 'expired' }
  if (days !== null && days <= 14) return { kind: 'soon', days }
  return null
}
