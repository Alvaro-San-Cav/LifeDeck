// Contrato de acceso a datos de /api/insights (la implementación con Supabase está en api/insights.ts).
import { fetchPagesParallel } from '../../../src/lib/paginate.ts'

export type Row = Record<string, unknown>

/** Página de una RPC paginada con `.range()` y `count: 'exact'`. */
export type RpcPage = PromiseLike<{ data: Row[] | null; error: unknown; count: number | null }>

/**
 * Páginas de insights_location_thin que se piden a la vez: UNA. La función ordena todos los puntos crudos del
 * periodo en cada llamada (Overland manda ~1/s), así que cada página repite ese trabajo entero; con varias a la
 * vez se pasan del statement_timeout y el tramo largo acaba en 500. Es lo que le pasó a su gemela de la app
 * (location_points_thin, migración 0060). En serie tarda más, pero cada consulta va sola contra la base de datos.
 * No subirlo sin comprobar antes que la función ya salta por el índice (user_id, t) en vez de ordenar.
 */
export const LOCATION_THIN_CONCURRENCY = 1

/** Todas las páginas de insights_location_thin, en serie y en orden. `fetchPage` debe ordenar por `t`. */
export function locationThinPages(fetchPage: (from: number, to: number) => RpcPage, pageSize: number): Promise<Row[]> {
  return fetchPagesParallel<Row>(fetchPage, pageSize, LOCATION_THIN_CONCURRENCY)
}

export interface Query {
  table: string
  columns: string
  /** Columna del dueño; la implementación filtra SIEMPRE `owner = userId`. */
  owner: string
  limit: number
  gte?: { column: string; value: string }
  lt?: { column: string; value: string }
  lte?: { column: string; value: string }
  in?: { column: string; values: string[] }
  order?: string
}

/**
 * Columnas de desempate al paginar cada tabla. `order` (date, started_at, sort_order…) no es único y, con empates,
 * Postgres no garantiza el mismo orden entre dos páginas: una fila podría salir dos veces y otra ninguna.
 * Con estas columnas el orden es total (son la clave primaria o completan una clave única de la tabla).
 */
export const TIE_COLUMNS: Record<string, readonly string[]> = {
  finance_entries: ['id'],
  goal_entries: ['id'],
  habit_logs: ['id'],
  book_progress: ['book_id'],
  steam_playtime: ['id'],
  agenda_tasks: ['id'],
  contact_logs: ['id'],
  intake_logs: ['id'],
  workouts: ['id'],
  pc_sessions: ['id'],
  netflix_views: ['id'],
  netflix_events: ['id'],
  youtube_watches: ['id'],
  habits: ['id'],
  goals: ['id'],
  books: ['id'],
  contacts: ['id'],
  places: ['id'],
  finance_categories: ['kind'],
}

/** Columnas por las que ordenar una consulta paginada: `order` y, detrás, el desempate de la tabla. */
export function orderColumns(q: Pick<Query, 'table' | 'order'>): string[] {
  if (!q.order) return []
  return [q.order, ...(TIE_COLUMNS[q.table] ?? []).filter((c) => c !== q.order)]
}

export interface TokenInfo {
  userId: string
  expiresAt: string | null
  allowSensitive: boolean
}

export interface AccessEntry {
  userId: string
  request: string
  status: number
  ipHash: string | null
  at: Date
}

export interface ContextNote {
  id: string
  text: string
  source: 'user' | 'claude'
  created_at: string
  updated_at: string
}

/** Informe semanal guardado (weekly_reports). */
export interface StoredReport {
  week_start: string
  title: string
  body: string
  data: unknown
}

export interface InsightsStore {
  findToken(tokenHash: string): Promise<TokenInfo | null>
  touchToken(userId: string, now: Date): Promise<void>
  logAccess(entry: AccessEntry): Promise<void>
  timezone(userId: string): Promise<string | null>
  select(userId: string, q: Query): Promise<Row[]>
  locationThin(userId: string, fromIso: string, toIso: string, stepS: number): Promise<Row[]>
  /** Lecturas de aire resumidas por tramos de stepS segundos (≥ 60): medias, CO2 máximo, humedad mínima y n lecturas. */
  airThin(userId: string, fromIso: string, toIso: string, stepS: number): Promise<Row[]>
  /** Usuarios a los que generar el informe semanal, con su zona horaria. */
  reportUsers(): Promise<{ userId: string; timezone: string | null }[]>
  hasReport(userId: string, weekStart: string): Promise<boolean>
  /** Guarda el informe; false si ya había uno de esa semana. */
  saveReport(userId: string, report: StoredReport): Promise<boolean>
  /** ¿Es el secreto del cron de informes (Vault)? */
  reportsCronOk(secret: string): Promise<boolean>
  /** Notas de contexto (user_context_notes), de la más antigua a la más nueva. */
  listNotes(userId: string): Promise<ContextNote[]>
  /** Añade una nota con source = 'claude'. */
  addNote(userId: string, text: string, now: Date): Promise<ContextNote>
  /** Cambia el texto de una nota del usuario; null si no existe. */
  updateNote(userId: string, id: string, text: string, now: Date): Promise<ContextNote | null>
  /** Borra una nota del usuario; false si no existía. */
  deleteNote(userId: string, id: string): Promise<boolean>
}
