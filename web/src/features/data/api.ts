// Lectura completa y restauración de los datos del usuario (RLS limita todo a auth.uid()).
import { fetchAllPages } from '../../lib/paginate'
import { supabase } from '../../lib/supabase'
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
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
import type { SleepDatabase, SleepLog, SleepSettings } from '../sleep/types'
import { EXTRA_NAMES, EXTRA_TABLES, chunk, type BackupData, type ExtraTable, type RestorePlan, type SyncedDoc } from './backup'

/**
 * Descarga todas las filas del usuario, paginando de 1000 en 1000 (orden estable): hábitos, metas,
 * diario, sueño, finanzas, entrenos, el resto de lo que rellenas tú (EXTRA_TABLES: contactos, libros, consumos…) y los
 * resúmenes que suben PersAcc / Global-Position.
 */
export async function fetchAllUserData(): Promise<BackupData> {
  const sdb = supabase as unknown as SupabaseClient<SleepDatabase>
  // Tablas que aún no están en el tipo Database (finance_hints, portfolio_snapshots).
  const anyDb = supabase as unknown as SupabaseClient
  const [
    profiles,
    habits,
    habit_logs,
    goals,
    goal_entries,
    journal_entries,
    sleep_logs,
    sleep_settings,
    finance_entries,
    workouts,
    finance_categories,
    finance_snapshots,
    finance_hints,
    portfolio_snapshots,
    extra,
  ] = await Promise.all([
    fetchAllPages<Profile>((from, to) => supabase.from('profiles').select('*').order('id').range(from, to)),
    fetchAllPages<Habit>((from, to) => supabase.from('habits').select('*').order('id').range(from, to)),
    fetchAllPages<HabitLog>((from, to) => supabase.from('habit_logs').select('*').order('id').range(from, to)),
    fetchAllPages<Goal>((from, to) => supabase.from('goals').select('*').order('id').range(from, to)),
    fetchAllPages<GoalEntry>((from, to) => supabase.from('goal_entries').select('*').order('id').range(from, to)),
    fetchAllPages<JournalEntry>((from, to) =>
      supabase.from('journal_entries').select('*').order('id').range(from, to),
    ),
    fetchAllPages<SleepLog>((from, to) => sdb.from('sleep_logs').select('*').order('id').range(from, to)),
    fetchAllPages<SleepSettings>((from, to) => sdb.from('sleep_settings').select('*').range(from, to)),
    fetchAllPages<FinanceEntry>((from, to) => supabase.from('finance_entries').select('*').order('id').range(from, to)),
    fetchAllPages<Workout>((from, to) => supabase.from('workouts').select('*').order('id').range(from, to)),
    fetchAllPages<FinanceCategory>((from, to) =>
      supabase.from('finance_categories').select('*').order('kind').order('name').range(from, to),
    ),
    fetchAllPages<FinanceSnapshot>((from, to) =>
      supabase.from('finance_snapshots').select('*').order('month').range(from, to),
    ),
    fetchAllPages<SyncedDoc>((from, to) => anyDb.from('finance_hints').select('*').range(from, to)),
    fetchAllPages<SyncedDoc>((from, to) => anyDb.from('portfolio_snapshots').select('*').range(from, to)),
    Promise.all(
      EXTRA_NAMES.map(async (t) => {
        const rows = await fetchAllPages<Record<string, unknown>>((from, to) => {
          let q = anyDb.from(t).select('*')
          for (const k of EXTRA_TABLES[t].key) q = q.order(k)
          return q.range(from, to)
        })
        return [t, rows] as const
      }),
    ),
  ])
  return {
    profiles,
    habits,
    habit_logs,
    goals,
    goal_entries,
    journal_entries,
    sleep_logs,
    sleep_settings,
    finance_entries,
    workouts,
    finance_categories,
    finance_snapshots,
    finance_hints,
    portfolio_snapshots,
    ...Object.fromEntries(extra),
  }
}

/** Sólo lo necesario para el CSV de registros. */
export async function fetchLogsForCsv(): Promise<{ habits: Habit[]; logs: HabitLog[] }> {
  const [habits, logs] = await Promise.all([
    fetchAllPages<Habit>((from, to) => supabase.from('habits').select('*').order('id').range(from, to)),
    fetchAllPages<HabitLog>((from, to) => supabase.from('habit_logs').select('*').order('id').range(from, to)),
  ])
  return { habits, logs }
}

const CHUNK = 500
// defaultToNull: false → columnas ausentes en una fila usan el DEFAULT de la tabla en vez de NULL.
const OPTS = { defaultToNull: false } as const

export type RestoreStep =
  | 'habits'
  | 'habit_logs'
  | 'goals'
  | 'goal_entries'
  | 'journal_entries'
  | 'sleep'
  | 'finance_entries'
  | 'workouts'
  | ExtraTable

export class RestoreError extends Error {
  readonly step: RestoreStep
  readonly cause: unknown
  constructor(step: RestoreStep, cause: unknown) {
    super(`Fallo restaurando ${step}`)
    this.step = step
    this.cause = cause
  }
}

async function run(step: RestoreStep, rows: unknown[], upsert: (rows: never[]) => PromiseLike<{ error: unknown }>) {
  for (const part of chunk(rows, CHUNK)) {
    const { error } = await upsert(part as never[])
    if (error) throw new RestoreError(step, error)
  }
}

/**
 * Upsert conservando ids, en orden de claves foráneas. No borra nada: lo que no está en la
 * copia se queda como está. Registros y diario usan su clave natural para no chocar con
 * filas existentes del mismo día; los entrenos importados, su id externo (Garmin/Strava).
 * Los resúmenes de PersAcc / Global-Position no se restauran (la app no puede escribirlos).
 */
export async function restoreBackup(plan: RestorePlan, onStep?: (step: RestoreStep) => void): Promise<{ notesLeftOut: number }> {
  let notesLeftOut = 0
  onStep?.('habits')
  await run('habits', plan.habits, (rows) => supabase.from('habits').upsert(rows, { ...OPTS, onConflict: 'id' }))
  onStep?.('habit_logs')
  await run('habit_logs', plan.habit_logs, (rows) =>
    supabase.from('habit_logs').upsert(rows, { ...OPTS, onConflict: 'habit_id,date' }),
  )
  onStep?.('goals')
  await run('goals', plan.goals, (rows) => supabase.from('goals').upsert(rows, { ...OPTS, onConflict: 'id' }))
  onStep?.('goal_entries')
  await run('goal_entries', plan.goal_entries, (rows) =>
    supabase.from('goal_entries').upsert(rows, { ...OPTS, onConflict: 'id' }),
  )
  onStep?.('journal_entries')
  await run('journal_entries', plan.journal_entries, (rows) =>
    supabase.from('journal_entries').upsert(rows, { ...OPTS, onConflict: 'user_id,date' }),
  )
  onStep?.('sleep')
  const sdb = supabase as unknown as SupabaseClient
  await run('sleep', plan.sleep_logs, (rows) => sdb.from('sleep_logs').upsert(rows, { ...OPTS, onConflict: 'user_id,date' }))
  await run('sleep', plan.sleep_settings, (rows) =>
    sdb.from('sleep_settings').upsert(rows, { ...OPTS, onConflict: 'user_id' }),
  )
  onStep?.('finance_entries')
  // Un apunte que en la copia estaba pendiente puede haberse importado ya en PersAcc: su estado no se toca (si es nuevo,
  // la tabla lo pone en «pending»). Si volviera a pendiente, PersAcc lo importaría otra vez y el gasto saldría doble.
  // Van en tandas aparte porque un upsert manda las mismas columnas para todas sus filas.
  const entries = plan.finance_entries ?? []
  const isPending = (r: Record<string, unknown>) => (r.status ?? 'pending') === 'pending'
  const upsertEntries = (rows: never[]) => sdb.from('finance_entries').upsert(rows, { ...OPTS, onConflict: 'id' })
  await run('finance_entries', entries.filter(isPending).map(({ status: _s, processed_at: _p, ...r }) => r), upsertEntries)
  await run('finance_entries', entries.filter((r) => !isPending(r)), upsertEntries)
  onStep?.('workouts')
  await run('workouts', plan.workouts ?? [], (rows) => sdb.from('workouts').upsert(rows, { ...OPTS, onConflict: 'id' }))
  await run('workouts', plan.imported_workouts ?? [], (rows) =>
    sdb.from('workouts').upsert(rows, { ...OPTS, onConflict: 'user_id,source,external_id' }),
  )
  for (const t of EXTRA_NAMES) {
    let rows = plan.extra[t]
    if (!rows.length) continue
    onStep?.(t)
    if (t === 'contacts') {
      // via_id apunta a otro contacto, que puede ir en una tanda posterior: primero todos sin él.
      await run(t, rows.map(({ via_id: _v, ...r }) => r), (part) => sdb.from(t).upsert(part, { ...OPTS, onConflict: 'id' }))
      rows = rows.filter((r) => r.via_id)
    }
    if (t === 'user_context_notes') ({ rows, leftOut: notesLeftOut } = await notesThatFit(sdb, rows))
    await run(t, rows, (part) => sdb.from(t).upsert(part, { ...OPTS, onConflict: EXTRA_TABLES[t].conflict }))
  }
  return { notesLeftOut }
}

/** Tope de notas de contexto por usuario (lo impone la BD: migración 0056). */
const MAX_CONTEXT_NOTES = 200

/**
 * Notas de contexto que aún no están. La BD cuenta el tope de 200 en cada INSERT, también en un upsert que solo
 * actualiza: con la lista llena, volver a mandar las que ya tienes fallaría. Si no caben todas, entran las más recientes
 * y se dice cuántas quedan fuera: que sobren notas no puede parar el resto de la copia.
 */
async function notesThatFit(db: SupabaseClient, rows: Record<string, unknown>[]): Promise<{ rows: Record<string, unknown>[]; leftOut: number }> {
  const { data, error } = await db.from('user_context_notes').select('id')
  if (error) throw new RestoreError('user_context_notes', error)
  const have = new Set((data ?? []).map((r) => r.id))
  const missing = rows.filter((r) => !have.has(r.id)).sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
  const fit = missing.slice(0, Math.max(0, MAX_CONTEXT_NOTES - have.size))
  return { rows: fit, leftOut: missing.length - fit.length }
}
