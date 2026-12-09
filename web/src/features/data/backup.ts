// Copia de seguridad JSON: formato, validación y preparación para restaurar. Puro (sin red) para testear.
import type {
  Database,
  FinanceCategory,
  FinanceEntry,
  FinanceSnapshot,
  Goal,
  GoalEntry,
  Habit,
  HabitLog,
  JournalEntry,
  Profile,
  Workout,
} from '../../types/db'
import type { SleepLog, SleepSettings } from '../sleep/types'

export const BACKUP_APP = 'lifedeck'
/** Sube este número si cambia el formato de forma incompatible; validateBackup rechaza versiones futuras. */
export const BACKUP_VERSION = 1
/** Tamaño máximo del fichero que aceptamos importar. */
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024

export type BackupData = {
  profiles: Profile[]
  habits: Habit[]
  habit_logs: HabitLog[]
  goals: Goal[]
  goal_entries: GoalEntry[]
  journal_entries: JournalEntry[]
  /** Desde la v2 del esquema; copias antiguas no lo traen (cuenta como vacío). */
  sleep_logs: SleepLog[]
  sleep_settings: SleepSettings[]
  /** Finanzas y entrenos (0009+). Copias antiguas no los traen (cuentan como vacíos). */
  finance_entries?: FinanceEntry[]
  workouts?: Workout[]
  /**
   * Documentos que suben PersAcc / Global-Position (sólo lectura para la app: RLS sin escritura).
   * Van en la copia para no perderlos, pero no se restauran: esas apps los vuelven a subir.
   */
  finance_categories?: FinanceCategory[]
  finance_snapshots?: FinanceSnapshot[]
  finance_hints?: SyncedDoc[]
  portfolio_snapshots?: SyncedDoc[]
}

/** Fila de un documento JSON por usuario (finance_hints, portfolio_snapshots). */
export type SyncedDoc = { user_id?: string; data: Record<string, unknown>; updated_at?: string }

/** Tablas que se exportan pero no se restauran (las escriben PersAcc / Global-Position). */
export const EXPORT_ONLY_TABLES = ['finance_categories', 'finance_snapshots', 'finance_hints', 'portfolio_snapshots'] as const

export type Backup = {
  app: typeof BACKUP_APP
  version: number
  exported_at: string
  data: BackupData
}

type Tables = Database['public']['Tables']
export type RestorePlan = {
  habits: Tables['habits']['Insert'][]
  habit_logs: Tables['habit_logs']['Insert'][]
  goals: Tables['goals']['Insert'][]
  goal_entries: Tables['goal_entries']['Insert'][]
  journal_entries: Tables['journal_entries']['Insert'][]
  sleep_logs: Record<string, unknown>[]
  sleep_settings: Record<string, unknown>[]
  finance_entries: Record<string, unknown>[]
  /** Manuales (sin external_id): upsert por id. */
  workouts: Record<string, unknown>[]
  /** Importados (Garmin/Strava): upsert por (user_id, source, external_id), sin id (no chocan con una re-sync). */
  imported_workouts: Record<string, unknown>[]
}

export type BackupSummary = {
  exportedAt: string | null
  habits: number
  archivedHabits: number
  habitLogs: number
  goals: number
  goalEntries: number
  journalEntries: number
  sleepLogs: number
  financeEntries: number
  workouts: number
  /** Filas de resúmenes de PersAcc / Global-Position en la copia (no se restauran). */
  exportOnly: number
  /** Filas descartadas (huérfanas o duplicadas). */
  skipped: number
}

export function buildBackup(data: BackupData, now: Date = new Date()): Backup {
  return { app: BACKUP_APP, version: BACKUP_VERSION, exported_at: now.toISOString(), data }
}

/** `lifedeck-YYYY-MM-DD.json` con la fecha local. */
export function backupFileName(date: string, ext: 'json' | 'csv' = 'json', suffix = ''): string {
  return `lifedeck${suffix ? `-${suffix}` : ''}-${date}.${ext}`
}

// ---------- Validación ----------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

type Rec = Record<string, unknown>
type Check = (row: Rec) => string | null

const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const optStr = (v: unknown) => v === undefined || v === null || typeof v === 'string'
const optNum = (v: unknown) => v === undefined || v === null || isNum(v)
const optBool = (v: unknown) => v === undefined || typeof v === 'boolean'
const optDate = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && DATE_RE.test(v))

function need(cond: boolean, field: string): string | null {
  return cond ? null : field
}

function first(...results: (string | null)[]): string | null {
  return results.find((r) => r !== null) ?? null
}

const uuid = (v: unknown) => typeof v === 'string' && UUID_RE.test(v)
/** numeric de Postgres: número o texto numérico. */
const optNumeric = (v: unknown) => optNum(v) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))
const optRec = (v: unknown) => v === undefined || v === null || isRec(v)
const FINANCE_KINDS = ['GASTO', 'INGRESO', 'INVERSION_AHORRO', 'TRASPASO_ENTRADA', 'TRASPASO_SALIDA']
const WORKOUT_KINDS = ['run', 'strength', 'boxing', 'other']

const CHECKS: Record<keyof BackupData, Check> = {
  profiles: (r) => need(optStr(r.timezone), 'timezone'),
  habits: (r) =>
    first(
      need(uuid(r.id), 'id'),
      need(typeof r.name === 'string' && r.name.trim().length > 0, 'name'),
      need(r.type === undefined || r.type === 'boolean' || r.type === 'quantity' || r.type === 'avoid', 'type'),
      need(r.target_qty === undefined || (isNum(r.target_qty) && r.target_qty > 0), 'target_qty'),
      need(
        r.days_of_week === undefined ||
          (Array.isArray(r.days_of_week) &&
            r.days_of_week.length > 0 &&
            r.days_of_week.every((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6)),
        'days_of_week',
      ),
      need(optStr(r.emoji) && optStr(r.color) && optStr(r.unit) && optStr(r.reminder_time), 'texto'),
      need(optNum(r.sort_order), 'sort_order'),
      need(optBool(r.archived), 'archived'),
    ),
  habit_logs: (r) =>
    first(
      need(uuid(r.id), 'id'),
      need(uuid(r.habit_id), 'habit_id'),
      need(typeof r.date === 'string' && DATE_RE.test(r.date), 'date'),
      need(r.value === undefined || (isNum(r.value) && r.value >= 0), 'value'),
      need(optStr(r.note), 'note'),
      need(optBool(r.skipped), 'skipped'),
    ),
  goals: (r) =>
    first(
      need(uuid(r.id), 'id'),
      need(typeof r.title === 'string' && r.title.trim().length > 0, 'title'),
      need(isNum(r.target_value), 'target_value'),
      need(optNum(r.start_value) && optNum(r.current_value), 'start_value'),
      need(optDate(r.start_date) && optDate(r.deadline), 'fechas'),
      need(optStr(r.emoji) && optStr(r.unit) && optStr(r.note) && optStr(r.completed_at) && optStr(r.category), 'texto'),
      need(optNum(r.sort_order), 'sort_order'),
      need(optBool(r.archived), 'archived'),
    ),
  goal_entries: (r) =>
    first(
      need(uuid(r.id), 'id'),
      need(uuid(r.goal_id), 'goal_id'),
      need(isNum(r.value), 'value'),
      need(optNum(r.delta), 'delta'),
      need(optDate(r.date), 'date'),
      need(optStr(r.note), 'note'),
    ),
  journal_entries: (r) =>
    first(
      need(uuid(r.id), 'id'),
      need(typeof r.date === 'string' && DATE_RE.test(r.date), 'date'),
      need(
        r.mood === undefined || r.mood === null || (Number.isInteger(r.mood) && (r.mood as number) >= 1 && (r.mood as number) <= 5),
        'mood',
      ),
      need(optStr(r.note), 'note'),
    ),
  sleep_logs: (r) =>
    first(
      need(uuid(r.id), 'id'),
      need(typeof r.date === 'string' && DATE_RE.test(r.date), 'date'),
      need(optStr(r.bed_at) && optStr(r.wake_at) && optStr(r.note), 'texto'),
      need(
        r.quality === undefined || r.quality === null || (Number.isInteger(r.quality) && (r.quality as number) >= 1 && (r.quality as number) <= 5),
        'quality',
      ),
    ),
  sleep_settings: (r) =>
    first(
      need(optStr(r.target_wake) && optStr(r.target_bed) && optStr(r.evening_summary_time), 'horas'),
      need(optNum(r.target_hours) && optNum(r.late_wake_grace_min), 'números'),
      need(optBool(r.late_wake_alert) && optBool(r.bedtime_alert) && optBool(r.evening_summary), 'avisos'),
      need(optBool(r.stand_up_alert) && optNum(r.stand_up_every_min) && optStr(r.stand_up_start) && optStr(r.stand_up_end), 'levantarse'),
      need(
        r.stand_up_days === undefined || (Array.isArray(r.stand_up_days) && r.stand_up_days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
        'días',
      ),
      need(r.stand_up_mode === undefined || r.stand_up_mode === 'timer' || r.stand_up_mode === 'auto', 'modo'),
    ),
  finance_entries: (r) =>
    first(
      need(uuid(r.id), 'id'),
      need(typeof r.date === 'string' && DATE_RE.test(r.date), 'date'),
      need(FINANCE_KINDS.includes(r.kind as string), 'kind'),
      need(optNumeric(r.amount) && Number(r.amount) > 0, 'amount'),
      need(typeof r.concept === 'string' && r.concept.trim().length > 0, 'concept'),
      need(optStr(r.category) && optStr(r.relevance) && optStr(r.status) && optStr(r.processed_at), 'texto'),
    ),
  workouts: (r) =>
    first(
      need(uuid(r.id), 'id'),
      need(WORKOUT_KINDS.includes(r.kind as string), 'kind'),
      need(typeof r.started_at === 'string' && !Number.isNaN(Date.parse(r.started_at)), 'started_at'),
      need(optStr(r.source) && optStr(r.external_id) && optStr(r.title) && optStr(r.note), 'texto'),
      need([r.duration_min, r.distance_km, r.avg_hr, r.max_hr, r.calories, r.rpe].every(optNumeric), 'números'),
      need(optRec(r.data), 'data'),
      need(r.muscle_groups === undefined || r.muscle_groups === null || Array.isArray(r.muscle_groups), 'muscle_groups'),
    ),
  finance_categories: (r) => need(typeof r.kind === 'string' && typeof r.name === 'string', 'categoría'),
  finance_snapshots: (r) => need(typeof r.month === 'string' && /^\d{4}-\d{2}$/.test(r.month) && optRec(r.data), 'month'),
  finance_hints: (r) => need(optRec(r.data), 'data'),
  portfolio_snapshots: (r) => need(optRec(r.data), 'data'),
}

const TABLE_LABELS: Record<keyof BackupData, string> = {
  profiles: 'perfil',
  habits: 'hábitos',
  habit_logs: 'registros',
  goals: 'metas',
  goal_entries: 'historial de metas',
  journal_entries: 'diario',
  sleep_logs: 'sueño',
  sleep_settings: 'ajustes de sueño',
  finance_entries: 'apuntes de finanzas',
  workouts: 'entrenos',
  finance_categories: 'categorías de finanzas',
  finance_snapshots: 'resúmenes de finanzas',
  finance_hints: 'pistas de finanzas',
  portfolio_snapshots: 'patrimonio',
}

export type ValidationResult = { ok: true; backup: Backup } | { ok: false; error: string }

/** Comprueba forma y versión de un JSON ya parseado. Tablas ausentes cuentan como vacías. */
export function validateBackup(input: unknown): ValidationResult {
  if (!isRec(input) || input.app !== BACKUP_APP) {
    return { ok: false, error: 'El archivo no es una copia de LifeDeck.' }
  }
  const version = input.version
  if (!Number.isInteger(version) || (version as number) < 1) {
    return { ok: false, error: 'La copia no indica una versión válida.' }
  }
  if ((version as number) > BACKUP_VERSION) {
    return { ok: false, error: 'La copia es de una versión más nueva de LifeDeck. Actualiza la app y vuelve a probar.' }
  }
  if (!isRec(input.data)) return { ok: false, error: 'La copia no contiene datos.' }

  const data = {} as Record<keyof BackupData, Rec[]>
  for (const table of Object.keys(CHECKS) as (keyof BackupData)[]) {
    const rows = input.data[table] ?? []
    if (!Array.isArray(rows)) return { ok: false, error: `La sección «${TABLE_LABELS[table]}» no es una lista.` }
    for (let i = 0; i < rows.length; i++) {
      const row: unknown = rows[i]
      const bad = isRec(row) ? CHECKS[table](row) : 'fila'
      if (bad) {
        return { ok: false, error: `Dato no válido en «${TABLE_LABELS[table]}» (fila ${i + 1}, campo ${bad}).` }
      }
    }
    data[table] = rows as Rec[]
  }

  return {
    ok: true,
    backup: {
      app: BACKUP_APP,
      version: version as number,
      exported_at: typeof input.exported_at === 'string' ? input.exported_at : '',
      data: data as unknown as BackupData,
    },
  }
}

/** Lee el texto de un archivo y lo valida. */
export function parseBackup(text: string): ValidationResult {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, error: 'El archivo no es un JSON válido.' }
  }
  return validateBackup(json)
}

// ---------- Preparación para restaurar ----------

const COLUMNS = {
  habits: [
    'id', 'name', 'emoji', 'color', 'type', 'target_qty', 'unit', 'days_of_week', 'reminder_time',
    'sort_order', 'archived', 'created_at',
  ],
  habit_logs: ['id', 'habit_id', 'date', 'value', 'note', 'skipped', 'updated_at'],
  goals: [
    'id', 'title', 'emoji', 'start_value', 'current_value', 'target_value', 'unit', 'start_date',
    'deadline', 'completed_at', 'sort_order', 'archived', 'note', 'category', 'created_at',
  ],
  goal_entries: ['id', 'goal_id', 'date', 'value', 'delta', 'note', 'created_at'],
  journal_entries: ['id', 'date', 'mood', 'note', 'updated_at'],
  sleep_logs: ['id', 'date', 'bed_at', 'wake_at', 'quality', 'note', 'updated_at'],
  sleep_settings: [
    'target_wake', 'target_bed', 'target_hours', 'late_wake_alert', 'late_wake_grace_min',
    'bedtime_alert', 'evening_summary', 'evening_summary_time', 'stand_up_alert', 'stand_up_every_min',
    'stand_up_start', 'stand_up_end', 'stand_up_days', 'stand_up_mode', 'updated_at',
  ],
  finance_entries: [
    'id', 'date', 'kind', 'amount', 'concept', 'category', 'relevance', 'status', 'created_at', 'processed_at',
  ],
  workouts: [
    'id', 'kind', 'source', 'external_id', 'title', 'started_at', 'duration_min', 'distance_km', 'avg_hr',
    'max_hr', 'calories', 'rpe', 'note', 'data', 'muscle_groups', 'created_at',
  ],
  imported_workouts: [
    'kind', 'source', 'external_id', 'title', 'started_at', 'duration_min', 'distance_km', 'avg_hr',
    'max_hr', 'calories', 'rpe', 'note', 'data', 'muscle_groups', 'created_at',
  ],
} as const satisfies Record<keyof RestorePlan, readonly string[]>

/** Copia sólo columnas conocidas (sin user_id: lo pone auth.uid() por defecto) y omite las ausentes. */
function pick(row: object, cols: readonly string[]): Rec {
  const src = row as Rec
  const out: Rec = {}
  for (const c of cols) if (src[c] !== undefined) out[c] = src[c]
  return out
}

/** Elimina duplicados por clave (gana la última aparición), conservando el orden. */
function dedupe<T>(rows: T[], key: (r: T) => string): T[] {
  const map = new Map<string, T>()
  for (const r of rows) {
    const k = key(r)
    map.delete(k)
    map.set(k, r)
  }
  return [...map.values()]
}

/**
 * Convierte una copia validada en filas listas para upsert, en orden de dependencias
 * (hábitos → registros, metas → historial, diario). Descarta registros cuyo hábito/meta no
 * está en la copia y duplicados que romperían el upsert.
 */
export function planRestore(backup: Backup): { plan: RestorePlan; summary: BackupSummary } {
  const d = backup.data
  const habits = dedupe(d.habits, (h) => h.id)
  const habitIds = new Set(habits.map((h) => h.id))
  const logs = dedupe(
    d.habit_logs.filter((l) => habitIds.has(l.habit_id)),
    (l) => `${l.habit_id}|${l.date}`,
  )
  const goals = dedupe(d.goals, (g) => g.id)
  const goalIds = new Set(goals.map((g) => g.id))
  const entries = dedupe(
    d.goal_entries.filter((e) => goalIds.has(e.goal_id)),
    (e) => e.id,
  )
  const journal = dedupe(d.journal_entries, (j) => j.date)
  const sleep = dedupe(d.sleep_logs ?? [], (s) => s.date)
  // Una sola fila de ajustes por usuario: la última de la copia.
  const sleepSettings = (d.sleep_settings ?? []).slice(-1)
  const finance = dedupe(d.finance_entries ?? [], (f) => f.id)
  const allWorkouts = d.workouts ?? []
  const manualWorkouts = dedupe(
    allWorkouts.filter((w) => !w.external_id),
    (w) => w.id,
  )
  const importedWorkouts = dedupe(
    allWorkouts.filter((w) => w.external_id),
    (w) => `${w.source}|${w.external_id}`,
  )
  const exportOnly = EXPORT_ONLY_TABLES.reduce((n, t) => n + (d[t] ?? []).length, 0)

  const total =
    d.habits.length + d.habit_logs.length + d.goals.length + d.goal_entries.length + d.journal_entries.length +
    (d.sleep_logs ?? []).length + (d.sleep_settings ?? []).length + (d.finance_entries ?? []).length + allWorkouts.length
  const kept =
    habits.length + logs.length + goals.length + entries.length + journal.length + sleep.length + sleepSettings.length +
    finance.length + manualWorkouts.length + importedWorkouts.length

  return {
    plan: {
      habits: habits.map((r) => pick(r, COLUMNS.habits) as Tables['habits']['Insert']),
      habit_logs: logs.map((r) => pick(r, COLUMNS.habit_logs) as Tables['habit_logs']['Insert']),
      goals: goals.map((r) => pick(r, COLUMNS.goals) as Tables['goals']['Insert']),
      goal_entries: entries.map((r) => pick(r, COLUMNS.goal_entries) as Tables['goal_entries']['Insert']),
      journal_entries: journal.map((r) => pick(r, COLUMNS.journal_entries) as Tables['journal_entries']['Insert']),
      sleep_logs: sleep.map((r) => pick(r, COLUMNS.sleep_logs)),
      sleep_settings: sleepSettings.map((r) => pick(r, COLUMNS.sleep_settings)),
      finance_entries: finance.map((r) => pick(r, COLUMNS.finance_entries)),
      workouts: manualWorkouts.map((r) => pick(r, COLUMNS.workouts)),
      imported_workouts: importedWorkouts.map((r) => pick(r, COLUMNS.imported_workouts)),
    },
    summary: {
      exportedAt: backup.exported_at || null,
      habits: habits.length,
      archivedHabits: habits.filter((h) => h.archived).length,
      habitLogs: logs.length,
      goals: goals.length,
      goalEntries: entries.length,
      journalEntries: journal.length,
      sleepLogs: sleep.length,
      financeEntries: finance.length,
      workouts: manualWorkouts.length + importedWorkouts.length,
      exportOnly,
      skipped: total - kept,
    },
  }
}

/** Parte un array en trozos de `size`. */
export function chunk<T>(rows: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size))
  return out
}

/** Traduce errores de PostgREST/Postgres al restaurar a un mensaje entendible. */
export function friendlyRestoreError(err: unknown): string {
  const e = (err ?? {}) as { code?: string; message?: string; name?: string }
  const code = e.code ?? ''
  const msg = (e.message ?? '').toLowerCase()
  if (code === '42501' || msg.includes('row-level security')) {
    return 'Parte de la copia pertenece a otra cuenta. Sólo puedes restaurar copias de tu propia cuenta.'
  }
  if (code === '23503') return 'La copia hace referencia a hábitos o metas que no existen.'
  if (code === '23514' || code === '22P02') return 'La copia contiene valores no válidos.'
  if (code === '23505') return 'La copia choca con datos que ya tienes (registros duplicados).'
  if (e.name === 'TypeError' || msg.includes('fetch') || msg.includes('network')) {
    return 'No hay conexión. Comprueba tu red e inténtalo de nuevo.'
  }
  return 'No se ha podido restaurar la copia. Inténtalo de nuevo.'
}
