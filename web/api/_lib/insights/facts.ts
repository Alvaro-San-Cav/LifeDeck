// Tabla diaria de hechos: una fila por día con las variables de todas las fuentes (sueño, salud, entreno, hábitos,
// consumo, ordenador, aire, clima, gasto, ocio, lectura, agenda y, con permiso, ánimo y contactos).
// Sale del resumen por días (summary.ts), así que usa las mismas cuentas que el resto de /api/insights.
// Regla de huecos: un día sin dato vale null, nunca 0. Para las variables que son recuentos (minutos de YouTube,
// gasto, cafés…) un 0 solo es un dato si ese día la fuente estaba «cubierta» (ver `covered`).
import { localDateOf, weekdayMon0 } from '../../../src/lib/dates.ts'
import { relations, type FactDay, type FactVar, type RelationsResult } from '../../../src/lib/relations.ts'
import type { Period } from './period.ts'
import type { InsightsStore } from './store.ts'
import { buildSummary, type Coverage } from './summary.ts'

type Bucket = Record<string, unknown>

/**
 * Cuándo un 0 cuenta como dato:
 * - 'value': la variable es una media o medida; sin dato ya viene null.
 * - 'strict': entre el primer y el último día con datos, fuera de los huecos largos (dumps, agente apagado).
 * - 'range': desde el primer día con datos hasta el final del periodo (no entrenar una semana es un 0 de verdad).
 */
type Mode = 'value' | 'strict' | 'range'

interface VarDef extends FactVar {
  /** Clave de `coverage` del resumen. */
  source: string
  mode: Mode
  get: (b: Bucket) => number | null
}

const N = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const at = (b: Bucket, group: string, key: string): number | null => N((b[group] as Record<string, unknown> | undefined)?.[key])
/** 'HH:MM' → minutos desde las 12:00 (para que acostarse a las 23:30 y a las 00:30 queden seguidos). */
const afterNoon = (v: unknown): number | null => {
  if (typeof v !== 'string') return null
  const [h, m] = v.split(':').map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? (h * 60 + m - 720 + 1440) % 1440 : null
}
const clock = (v: unknown): number | null => {
  if (typeof v !== 'string') return null
  const [h, m] = v.split(':').map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null
}
const intake = (b: Bucket, s: string) => N(((b.intake as Record<string, { amount?: unknown }> | undefined)?.[s] ?? { amount: 0 }).amount)

const def = (key: string, label: string, unit: string, group: string, better: FactVar['better'], source: string, mode: Mode, get: VarDef['get'], sensitive = false): VarDef => ({
  key,
  label,
  unit,
  group,
  better,
  source,
  mode,
  get,
  ...(sensitive ? { sensitive } : {}),
})

/** Variables de la tabla. El sueño de un día es el de la noche anterior (se apunta el día en que te levantas). */
export const FACT_VARS: readonly VarDef[] = [
  def('sleep_hours', 'Horas de sueño', 'h', 'sueño', 'up', 'sleep', 'value', (b) => at(b, 'sleep', 'avg_hours')),
  def('sleep_score', 'Puntuación de sueño', '', 'sueño', 'up', 'sleep', 'value', (b) => at(b, 'sleep', 'avg_garmin_score')),
  def('sleep_deep_h', 'Sueño profundo', 'h', 'sueño', 'up', 'sleep', 'value', (b) => at(b, 'sleep', 'avg_deep_h')),
  def('sleep_rem_h', 'Sueño REM', 'h', 'sueño', 'up', 'sleep', 'value', (b) => at(b, 'sleep', 'avg_rem_h')),
  def('sleep_quality', 'Calidad de sueño (tuya)', '', 'sueño', 'up', 'sleep', 'value', (b) => at(b, 'sleep', 'avg_quality')),
  def('sleep_bed', 'Hora de acostarte', 'min desde 12:00', 'sueño', 'none', 'sleep', 'value', (b) => afterNoon((b.sleep as Bucket | undefined)?.avg_bed)),
  def('sleep_wake', 'Hora de levantarte', 'min del día', 'sueño', 'none', 'sleep', 'value', (b) => clock((b.sleep as Bucket | undefined)?.avg_wake)),

  def('steps', 'Pasos', '', 'salud', 'up', 'daily', 'value', (b) => at(b, 'health', 'avg_steps')),
  def('rhr', 'Pulso en reposo', 'ppm', 'salud', 'down', 'daily', 'value', (b) => at(b, 'health', 'avg_rhr')),
  def('hrv', 'VFC nocturna', 'ms', 'salud', 'up', 'daily', 'value', (b) => at(b, 'health', 'avg_hrv_night')),
  def('stress', 'Estrés (Garmin)', '', 'salud', 'down', 'daily', 'value', (b) => at(b, 'health', 'avg_stress')),
  def('bb_high', 'Body Battery máxima', '', 'salud', 'up', 'daily', 'value', (b) => at(b, 'health', 'avg_body_battery_high')),
  def('bb_low', 'Body Battery mínima', '', 'salud', 'up', 'daily', 'value', (b) => at(b, 'health', 'avg_body_battery_low')),
  def('intensity_min', 'Minutos de intensidad', 'min', 'salud', 'up', 'daily', 'value', (b) => at(b, 'health', 'intensity_min')),
  def('weight', 'Peso', 'kg', 'cuerpo', 'none', 'weight', 'value', (b) => at(b, 'health', 'avg_weight_kg')),

  def('train_min', 'Entreno', 'min', 'entreno', 'up', 'workouts', 'range', (b) => at(b, 'training', 'minutes')),
  def('train_km', 'Kilómetros', 'km', 'entreno', 'up', 'workouts', 'range', (b) => at(b, 'training', 'km')),
  def('train_rpe', 'Esfuerzo percibido', '', 'entreno', 'none', 'workouts', 'value', (b) => at(b, 'training', 'avg_rpe')),

  def('habit_rate', 'Hábitos cumplidos', '%', 'hábitos', 'up', 'habitLogs', 'strict', (b) => {
    const r = at(b, 'habits', 'rate')
    return r === null ? null : Math.round(r * 100)
  }),
  def('relapses', 'Recaídas', '', 'hábitos', 'down', 'habitLogs', 'strict', (b) => at(b, 'habits', 'relapses')),

  def('caffeine', 'Cafeína', 'mg', 'consumo', 'none', 'intake', 'strict', (b) => intake(b, 'caffeine')),
  def('alcohol', 'Alcohol', 'g', 'consumo', 'down', 'intake', 'strict', (b) => intake(b, 'alcohol')),
  def('nicotine', 'Nicotina', 'mg', 'consumo', 'down', 'intake', 'strict', (b) => intake(b, 'nicotine')),
  // Una toma = una dosis del día de cualquier suplemento (creatina, omega-3…).
  def('supplements', 'Suplementos', 'tomas', 'consumo', 'none', 'intake', 'strict', (b) => intake(b, 'supplement')),

  def('pc_active_h', 'Ordenador en uso', 'h', 'ordenador', 'none', 'pc_use', 'strict', (b) => at(b, 'pc_hours', 'active')),
  def('pc_media_h', 'Ordenador viendo u oyendo', 'h', 'ordenador', 'none', 'pc_use', 'strict', (b) => at(b, 'pc_hours', 'media')),

  def('air_co2', 'CO2 de la habitación', 'ppm', 'aire', 'down', 'air', 'value', (b) => at(b, 'air', 'avg_co2')),
  // Un día sin lecturas de CO2 no es «0 horas sobre 1000 ppm»: no se midió (avg_co2 es null justo esos días).
  def('air_over_h', 'Horas sobre 1000 ppm', 'h', 'aire', 'down', 'air', 'value', (b) => (at(b, 'air', 'avg_co2') === null ? null : at(b, 'air', 'hours_over_1000'))),
  def('air_temp', 'Temperatura de la habitación', '°C', 'aire', 'none', 'air', 'value', (b) => at(b, 'air', 'avg_temp_c')),
  def('air_hum', 'Humedad de la habitación', '%', 'aire', 'none', 'air', 'value', (b) => at(b, 'air', 'avg_humidity')),

  def('out_temp', 'Temperatura de fuera', '°C', 'clima', 'none', 'outdoor', 'value', (b) => at(b, 'outdoor', 'avg_temp_c')),
  def('out_temp_max', 'Máxima de fuera', '°C', 'clima', 'none', 'outdoor', 'value', (b) => at(b, 'outdoor', 'max_temp_c')),
  // Igual con la lluvia: sin ninguna hora de tiempo guardada ese día, falta el dato (no son 0 mm).
  def('out_rain', 'Lluvia', 'mm', 'clima', 'none', 'outdoor', 'value', (b) => (at(b, 'outdoor', 'hours') ? at(b, 'outdoor', 'rain_mm') : null)),
  def('out_aqi', 'Aire de la ciudad (índice)', '', 'clima', 'down', 'outdoor', 'value', (b) => at(b, 'outdoor', 'avg_aqi')),
  def('out_pm25', 'PM2.5 de la ciudad', 'µg/m³', 'clima', 'down', 'outdoor', 'value', (b) => at(b, 'outdoor', 'avg_pm25')),

  def('spend', 'Gasto', '€', 'dinero', 'down', 'finance', 'range', (b) => at(b, 'finance', 'expense')),

  def('youtube_min', 'YouTube', 'min', 'ocio', 'none', 'youtube', 'strict', (b) => at(b, 'media', 'youtube_min')),
  def('netflix_min', 'Netflix', 'min', 'ocio', 'none', 'netflix', 'strict', (b) => at(b, 'media', 'netflix_min')),
  def('spotify_min', 'Música', 'min', 'ocio', 'none', 'spotify', 'strict', (b) => at(b, 'media', 'spotify_min')),
  def('steam_min', 'Juegos', 'min', 'ocio', 'none', 'steam', 'strict', (b) => at(b, 'media', 'steam_min')),

  def('pages', 'Páginas leídas', '', 'lectura', 'up', 'bookProgress', 'range', (b) => at(b, 'reading', 'pages')),
  def('tasks_done', 'Tareas hechas', '', 'agenda', 'up', 'tasks', 'range', (b) => at(b, 'agenda', 'tasks_done')),

  def('mood', 'Ánimo', '1-5', 'ánimo', 'up', 'journal', 'value', (b) => at(b, 'mood', 'avg'), true),
  def('contacts', 'Contactos apuntados', '', 'social', 'up', 'contactLogs', 'range', (b) => at(b, 'contacts', 'logged'), true),
]

/** ¿Tiene la fuente datos «de verdad» ese día? (para decidir si un 0 es un dato o un hueco). */
export function covered(date: string, c: Coverage | undefined, mode: Mode, periodTo: string): boolean {
  if (mode === 'value') return true
  if (!c || !c.first || !c.last) return false
  if (mode === 'range') return date >= c.first && date <= periodTo
  return date >= c.first && date <= c.last && !c.gaps.some((g) => date >= g.from && date <= g.to)
}

export interface FactsResult {
  variables: FactVar[]
  days: FactDay[]
  /** Días con dato de cada variable. */
  counts: Record<string, number>
  coverage: Record<string, Coverage>
  truncated: string[]
}

/** Máximo de días de la tabla (un año largo). */
export const MAX_FACT_DAYS = 400

export async function buildFacts(store: InsightsStore, userId: string, period: Period, opts: { allowSensitive: boolean; now: Date }): Promise<FactsResult> {
  const s = await buildSummary(store, userId, period, 'day', { ...opts, extras: false })
  // Los entrenos solo llegan al sincronizar Garmin, que lo hace la app al abrirla: después de la última sync, un día sin
  // entrenos no es «no entrenaste», es que aún no se sabe. Sin cuenta de Garmin todo es a mano y no hay nada que esperar.
  const [garmin] = await store.select(userId, { table: 'garmin_accounts', columns: 'last_sync_at', owner: 'user_id', limit: 1 })
  const synced = typeof garmin?.last_sync_at === 'string' ? localDateOf(garmin.last_sync_at, period.timezone) : null
  const lastWorkout = s.coverage.workouts?.last ?? ''
  const workoutsTo = synced === null ? period.to : [synced, lastWorkout].sort()[1]
  const endOf = (d: VarDef) => (d.source === 'workouts' && workoutsTo < period.to ? workoutsTo : period.to)
  const vars = FACT_VARS.filter((v) => opts.allowSensitive || !v.sensitive)
  const counts: Record<string, number> = Object.fromEntries(vars.map((v) => [v.key, 0]))
  const days: FactDay[] = s.buckets.map((b) => {
    const v: Record<string, number | null> = {}
    for (const d of vars) {
      const raw = covered(b.key, s.coverage[d.source], d.mode, endOf(d)) ? d.get(b) : null
      v[d.key] = raw
      if (raw !== null) counts[d.key]++
    }
    return { date: b.key, weekend: weekdayMon0(b.key) >= 5, v }
  })
  return {
    variables: vars.map(({ key, label, unit, group, better, sensitive }) => ({ key, label, unit, group, better, ...(sensitive ? { sensitive } : {}) })),
    days,
    counts,
    coverage: s.coverage,
    truncated: s.truncated,
  }
}

/** Relaciones de un objetivo con el resto de variables (mismo motor que la página Relaciones). */
export function factRelations(facts: FactsResult, target: string): (RelationsResult & { labels: Record<string, string> }) | null {
  if (!facts.variables.some((v) => v.key === target)) return null
  return { ...relations(facts.days, facts.variables, target), labels: Object.fromEntries(facts.variables.map((v) => [v.key, v.label])) }
}
