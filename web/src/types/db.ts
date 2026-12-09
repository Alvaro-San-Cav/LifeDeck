/**
 * Contrato de datos. Refleja supabase/migrations/0001_init.sql + 0003_v2.sql.
 * Si cambias el schema, actualiza este archivo a la vez.
 *
 * Reglas de dominio (implementadas en src/lib/domain.ts):
 * - Hábito COMPLETADO un día  <=> log.value >= habit.target_qty
 * - Día PROGRAMADO            <=> weekdayMon0(date) ∈ habit.days_of_week   (0 = lunes ... 6 = domingo)
 * - RACHA (features/habits/streaks.ts): días programados consecutivos completados hacia atrás
 *   desde hoy. Hoy sin completar NO rompe la racha (día en curso). Días no programados se saltan.
 * - RITMO META (features/goals/pace.ts): (target - current) / días restantes.
 *   "en camino" si progreso% >= tiempo transcurrido%.
 * - Fechas de logs: string 'YYYY-MM-DD' en la zona horaria del usuario (src/lib/dates.ts).
 */

/** 'YYYY-MM-DD' */
export type ISODate = string
/** 'HH:MM' o 'HH:MM:SS' */
export type ISOTime = string

/** 'avoid' = hábito a evitar (días sin X); ver 0004_habits.sql y lib/domain.ts. */
export type HabitType = 'boolean' | 'quantity' | 'avoid'

export type Profile = {
  id: string
  timezone: string
  /** Acento de la interfaz (migración 0007); null = por defecto. */
  accent?: string | null
  /** Nombre para el saludo (0017); null = sin nombre. */
  display_name?: string | null
  /** Días que se guarda el historial de ubicación (0031); null = para siempre. */
  location_keep_days?: number | null
  created_at: string
}

export type Habit = {
  id: string
  user_id: string
  name: string
  emoji: string | null
  color: string | null
  type: HabitType
  /** 1 para boolean */
  target_qty: number
  unit: string | null
  /** 0 = lunes ... 6 = domingo */
  days_of_week: number[]
  reminder_time: ISOTime | null
  sort_order: number
  archived: boolean
  created_at: string
  /** Regla para marcarse solo (features/habits/auto.ts; 0050). */
  auto?: string | null
  auto_param?: string | null
}

export type HabitLog = {
  id: string
  habit_id: string
  user_id: string
  date: ISODate
  value: number
  /** Nota libre del día (≤500). */
  note: string | null
  /** Día marcado como "no aplica": no cuenta como fallo ni rompe la racha (como un día no programado). */
  skipped: boolean
  updated_at: string
  /** La escribió una regla automática (0050). */
  auto?: boolean
}

export type Goal = {
  id: string
  user_id: string
  title: string
  emoji: string | null
  start_value: number
  current_value: number
  target_value: number
  unit: string | null
  start_date: ISODate
  deadline: ISODate | null
  completed_at: string | null
  sort_order: number
  archived: boolean
  note: string | null
  /** Apartado de mejora personal (salud, mente, finanzas…); ver features/goals/category.ts. 0006_goals.sql */
  category: string | null
  created_at: string
  /** Fuente con la que se rellena sola (features/goals/auto.ts; 0050). */
  auto?: string | null
}

/** Historial de progreso de una meta: value = valor tras el cambio, delta = cambio aplicado. */
export type GoalEntry = {
  id: string
  goal_id: string
  user_id: string
  date: ISODate
  value: number
  delta: number
  note: string | null
  created_at: string
}

/** Diario: ánimo (1-5) y nota por día. */
export type JournalEntry = {
  id: string
  user_id: string
  date: ISODate
  mood: number | null
  note: string | null
  updated_at: string
}

export type PushSubscriptionRow = {
  id: string
  user_id: string
  endpoint: string
  p256dh: string
  auth: string
  created_at: string
}

export type ReminderSend = {
  habit_id: string
  date: ISODate
  sent_at: string
}

export type WidgetToken = {
  user_id: string
  token_hash: string
  created_at: string
  /** Revocado (0042): el endpoint lo rechaza hasta generar uno nuevo. */
  revoked_at: string | null
}

// ---------- Finanzas (0009) ----------
export type FinanceKind = 'GASTO' | 'INGRESO' | 'INVERSION_AHORRO' | 'TRASPASO_ENTRADA' | 'TRASPASO_SALIDA'
/** Relevancia de un gasto en PersAcc: Necesario, Me gusta, Superfluo, Tontería. */
export type FinanceRelevance = 'NE' | 'LI' | 'SUP' | 'TON'
export type FinanceStatus = 'pending' | 'imported' | 'discarded'

/** Apunte rápido hecho en LifeDeck; PersAcc lo importa (bandeja). */
export type FinanceEntry = {
  id: string
  user_id: string
  date: ISODate
  kind: FinanceKind
  /** numeric(12,2) > 0; PostgREST lo devuelve como number */
  amount: number
  concept: string
  category: string | null
  relevance: FinanceRelevance | null
  status: FinanceStatus
  created_at: string
  processed_at: string | null
}

/** Catálogo de categorías que sube PersAcc (solo lectura para el cliente). */
export type FinanceCategory = {
  user_id: string
  kind: string
  name: string
  updated_at: string
}

/** Resumen de un mes fiscal que sube PersAcc. `data` es JSON libre (ver api/_lib/finance.ts). */
export type FinanceSnapshot = {
  user_id: string
  /** 'YYYY-MM' */
  month: string
  data: Record<string, unknown>
  updated_at: string
}

export type ApiToken = {
  user_id: string
  scope: 'finance' | 'portfolio'
  token_hash: string
  created_at: string
  last_used_at: string | null
}

// ---------- Entrenamientos (0009) ----------
export type WorkoutKind = 'run' | 'strength' | 'boxing' | 'other'
export type WorkoutSource = 'manual' | 'strava' | 'garmin'

export type StrengthSet = { reps: number; kg: number | null }
export type StrengthExercise = { name: string; sets: StrengthSet[] }
export type BoxingFocus = 'sacos' | 'sparring' | 'tecnica' | 'comba' | 'pads'

/** data según kind: strength {exercises}, boxing {rounds, round_min, rest_min, focus}, run {pace_s_km, elev_m, sport, polyline}. */
export type WorkoutData = {
  exercises?: StrengthExercise[]
  rounds?: number
  round_min?: number
  rest_min?: number
  focus?: BoxingFocus
  pace_s_km?: number
  elev_m?: number
  sport?: string
  polyline?: string
  /** Métricas extra de Garmin (api/_lib/garmin.ts METRIC_KEYS): vo2max, cadence, stride_cm, gct_ms, best_5k… */
  m?: Record<string, number>
  /** Segundos en zonas de FC 1..5 (Garmin). */
  zones?: number[]
  te_label?: string
  location?: string
  pr?: boolean
}

/** Grupos musculares trabajados (fuerza). */
export type MuscleGroup = 'legs' | 'biceps' | 'triceps' | 'shoulders' | 'chest' | 'back' | 'other'

export type Workout = {
  id: string
  user_id: string
  kind: WorkoutKind
  source: WorkoutSource
  external_id: string | null
  title: string | null
  /** ISO con zona */
  started_at: string
  duration_min: number | null
  distance_km: number | null
  avg_hr: number | null
  max_hr: number | null
  calories: number | null
  /** Esfuerzo percibido 1-10 */
  rpe: number | null
  note: string | null
  data: WorkoutData
  /** Grupos trabajados (columna aparte: la sync de Garmin no la toca). */
  muscle_groups?: MuscleGroup[]
  created_at: string
}

// ---------- Tipado para supabase-js ----------
type Table<Row, Required extends keyof Row, Defaulted extends keyof Row> = {
  Row: Row
  Insert: Pick<Row, Required> & Partial<Pick<Row, Defaulted>>
  Update: Partial<Row>
  Relationships: []
}

export type Database = {
  public: {
    Tables: {
      profiles: Table<Profile, 'id', 'timezone' | 'accent' | 'display_name' | 'location_keep_days' | 'created_at'>
      habits: Table<
        Habit,
        'name',
        | 'id' | 'user_id' | 'emoji' | 'color' | 'type' | 'target_qty' | 'unit'
        | 'days_of_week' | 'reminder_time' | 'sort_order' | 'archived' | 'created_at' | 'auto' | 'auto_param'
      >
      habit_logs: Table<HabitLog, 'habit_id' | 'date', 'id' | 'user_id' | 'value' | 'note' | 'skipped' | 'updated_at' | 'auto'>
      goals: Table<
        Goal,
        'title' | 'target_value',
        | 'id' | 'user_id' | 'emoji' | 'start_value' | 'current_value' | 'unit'
        | 'start_date' | 'deadline' | 'completed_at' | 'sort_order' | 'archived' | 'note' | 'category' | 'created_at' | 'auto'
      >
      goal_entries: Table<GoalEntry, 'goal_id' | 'value', 'id' | 'user_id' | 'date' | 'delta' | 'note' | 'created_at'>
      journal_entries: Table<JournalEntry, 'date', 'id' | 'user_id' | 'mood' | 'note' | 'updated_at'>
      push_subscriptions: Table<PushSubscriptionRow, 'endpoint' | 'p256dh' | 'auth', 'id' | 'user_id' | 'created_at'>
      reminder_sends: Table<ReminderSend, 'habit_id' | 'date', 'sent_at'>
      widget_tokens: Table<WidgetToken, 'token_hash', 'user_id' | 'created_at' | 'revoked_at'>
      finance_entries: Table<
        FinanceEntry,
        'date' | 'kind' | 'amount' | 'concept',
        'id' | 'user_id' | 'category' | 'relevance' | 'status' | 'created_at' | 'processed_at'
      >
      finance_categories: Table<FinanceCategory, 'kind' | 'name', 'user_id' | 'updated_at'>
      finance_snapshots: Table<FinanceSnapshot, 'month', 'user_id' | 'data' | 'updated_at'>
      api_tokens: Table<ApiToken, 'scope' | 'token_hash', 'user_id' | 'created_at' | 'last_used_at'>
      workouts: Table<
        Workout,
        'kind' | 'started_at',
        | 'id' | 'user_id' | 'source' | 'external_id' | 'title' | 'duration_min' | 'distance_km'
        | 'avg_hr' | 'max_hr' | 'calories' | 'rpe' | 'note' | 'data' | 'muscle_groups' | 'created_at'
      >
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
