// Datos en bruto de una sección para un periodo.
import type { Period } from './period.ts'
import type { Part } from './sections.ts'
import { SECTIONS } from './sections.ts'
import type { InsightsStore, Query, Row } from './store.ts'

/** Filas máximas por parte; si hay más, la parte sale en `truncated` (pedir un periodo más corto). */
export const PART_LIMIT = 10_000
/** Ids por consulta `in (...)` (la URL de PostgREST tiene límite). */
const IN_CHUNK = 150
/** Consultas `in (...)` que se lanzan a la vez. */
const IN_PARALLEL = 5

export const DEFAULT_STEP_S = 120
/** Tramo por defecto de la sección air (15 min: un año son ~35.000 filas). */
export const AIR_STEP_S = 900

/** Consulta de una parte para un periodo (exportada para tests). */
export function partQuery(part: Part, period: Period, limit = PART_LIMIT + 1): Query {
  const q: Query = { table: part.table, columns: part.columns, owner: part.owner ?? 'user_id', limit }
  if (part.time) {
    const c = part.time.column
    if (part.time.kind === 'date') {
      q.gte = { column: c, value: period.from }
      q.lte = { column: c, value: period.to }
    } else if (part.time.kind === 'month') {
      q.gte = { column: c, value: period.from.slice(0, 7) }
      q.lte = { column: c, value: period.to.slice(0, 7) }
    } else {
      q.gte = { column: c, value: period.fromIso }
      q.lt = { column: c, value: period.toIso }
    }
    q.order = c
  } else if (part.order) {
    q.order = part.order
  }
  return q
}

/**
 * Título de un entreno sin el lugar: Garmin lo pone delante («Madrid Carrera» → «Carrera»). Si el título es solo
 * el lugar, se queda sin título.
 */
export function titleWithoutPlace(title: unknown, place: unknown): unknown {
  if (typeof title !== 'string' || typeof place !== 'string' || !place.trim()) return title
  const p = place.trim()
  if (!title.trim().toLowerCase().startsWith(p.toLowerCase())) return title
  const tail = title.trim().slice(p.length)
  // «Madridejos Carrera» no empieza por el lugar «Madrid»: tiene que acabar ahí la palabra.
  if (/^[\p{L}\p{N}]/u.test(tail)) return title
  return tail.replace(/^[\s,·:–-]+/, '') || null
}

/**
 * Entreno listo para salir: sin el trazado GPS (pesa mucho y no aporta al análisis) y, sin permiso de datos
 * sensibles, sin el lugar (data.location de Garmin dice dónde estabas a esa hora), tampoco en el título.
 */
export function scrubWorkout(row: Row, allowSensitive: boolean): Row {
  const data = row.data
  if (!data || typeof data !== 'object' || Array.isArray(data)) return row
  const rest = { ...(data as Row) }
  delete rest.polyline
  if (allowSensitive) return { ...row, data: rest }
  const place = rest.location
  delete rest.location
  return { ...row, ...('title' in row ? { title: titleWithoutPlace(row.title, place) } : {}), data: rest }
}

export async function youtubeDetails(store: InsightsStore, userId: string, rows: Row[]): Promise<Row[]> {
  const ids = [...new Set(rows.map((r) => r.video_id).filter((v): v is string => typeof v === 'string' && v !== ''))]
  const byId = new Map<string, Row>()
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += IN_CHUNK) chunks.push(ids.slice(i, i + IN_CHUNK))
  // En tandas de IN_PARALLEL consultas a la vez: en serie era un viaje por cada 150 vídeos.
  for (let i = 0; i < chunks.length; i += IN_PARALLEL) {
    const found = await Promise.all(
      chunks.slice(i, i + IN_PARALLEL).map((chunk) =>
        store.select(userId, {
          table: 'youtube_videos',
          columns: 'video_id, duration_s, category_id',
          owner: 'user_id',
          limit: chunk.length,
          in: { column: 'video_id', values: chunk },
        }),
      ),
    )
    for (const v of found.flat()) if (typeof v.video_id === 'string') byId.set(v.video_id, v)
  }
  return rows.map((r) => {
    const v = typeof r.video_id === 'string' ? byId.get(r.video_id) : undefined
    return { ...r, duration_s: v?.duration_s ?? null, category_id: v?.category_id ?? null }
  })
}

export interface RawResult {
  data: Record<string, Row[]>
  truncated: string[]
}

export async function fetchSection(
  store: InsightsStore,
  userId: string,
  section: string,
  period: Period,
  opts: { stepS?: number; /** Con permiso de datos sensibles los entrenos conservan su lugar. */ allowSensitive?: boolean } = {},
): Promise<RawResult> {
  const data: Record<string, Row[]> = {}
  const truncated: string[] = []
  for (const part of SECTIONS[section].parts) {
    let rows = await store.select(userId, partQuery(part, period))
    if (rows.length > PART_LIMIT) {
      rows = rows.slice(0, PART_LIMIT)
      truncated.push(part.key)
    }
    if (part.table === 'workouts') rows = rows.map((r) => scrubWorkout(r, opts.allowSensitive === true))
    if (part.table === 'youtube_watches') rows = await youtubeDetails(store, userId, rows)
    data[part.key] = rows
  }
  if (section === 'air') {
    const readings = await store.airThin(userId, period.fromIso, period.toIso, Math.max(60, opts.stepS ?? AIR_STEP_S))
    data.readings = readings
    if (readings.length >= 50_000) truncated.push('readings')
  }
  if (section === 'location') {
    const points = await store.locationThin(userId, period.fromIso, period.toIso, opts.stepS ?? DEFAULT_STEP_S)
    data.points = points
    if (points.length >= 20_000) truncated.push('points')
  }
  return { data, truncated }
}
