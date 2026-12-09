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
import { chunk, type BackupData, type RestorePlan, type SyncedDoc } from './backup'

/**
 * Descarga todas las filas del usuario, paginando de 1000 en 1000 (orden estable): hábitos, metas,
 * diario, sueño, finanzas, entrenos y los resúmenes que suben PersAcc / Global-Position.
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
export async function restoreBackup(plan: RestorePlan, onStep?: (step: RestoreStep) => void): Promise<void> {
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
  await run('finance_entries', plan.finance_entries ?? [], (rows) =>
    sdb.from('finance_entries').upsert(rows, { ...OPTS, onConflict: 'id' }),
  )
  onStep?.('workouts')
  await run('workouts', plan.workouts ?? [], (rows) => sdb.from('workouts').upsert(rows, { ...OPTS, onConflict: 'id' }))
  await run('workouts', plan.imported_workouts ?? [], (rows) =>
    sdb.from('workouts').upsert(rows, { ...OPTS, onConflict: 'user_id,source,external_id' }),
  )
}
