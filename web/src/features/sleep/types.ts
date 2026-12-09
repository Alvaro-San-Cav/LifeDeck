/**
 * Tipos de sueño. Reflejan supabase/migrations/0005_sleep.sql.
 * Se declaran aquí (no en types/db.ts) y se usan con un cliente supabase tipado aparte (api.ts).
 */

/** Una noche. `date` = día en que te levantas; `bed_at` = la noche anterior. */
/** Métricas de la noche importadas de Garmin Connect (segundos; score 0-100). */
export type GarminSleepStats = {
  score: number | null
  total_s: number | null
  deep_s: number | null
  light_s: number | null
  rem_s: number | null
  awake_s: number | null
}

export type SleepLog = {
  id: string
  user_id: string
  /** 'YYYY-MM-DD' */
  date: string
  bed_at: string | null
  wake_at: string | null
  /** 1-5 */
  quality: number | null
  note: string | null
  /** 'garmin' si las horas las rellenó la sync de Garmin; 'manual' si las has puesto tú. */
  source?: 'manual' | 'garmin'
  garmin?: GarminSleepStats | null
  updated_at: string
}

export type SleepSettings = {
  user_id: string
  /** 'HH:MM[:SS]' */
  target_wake: string
  target_bed: string
  target_hours: number
  late_wake_alert: boolean
  late_wake_grace_min: number
  bedtime_alert: boolean
  evening_summary: boolean
  evening_summary_time: string
  /** Aviso "levántate de la mesa" (0043_stand_up_nudge.sql). */
  stand_up_alert: boolean
  stand_up_every_min: number
  /** 'HH:MM[:SS]' */
  stand_up_start: string
  stand_up_end: string
  /** 0 = lunes ... 6 = domingo */
  stand_up_days: number[]
  /** 'timer' = horario fijo; 'auto' = cuando Overland detecta que llevas el intervalo quieto (0045). */
  stand_up_mode: 'timer' | 'auto'
  /** Avisos del aire de la habitación: CO2 alto y ventilar antes de dormir (0059). */
  air_alert: boolean
  /** Push del informe semanal «Qué ha cambiado» (0061). */
  weekly_report: boolean
  /** Avisos push de aire, polen y lluvia, y resumen de la mañana (0063). */
  advice_alert: boolean
  morning_brief: boolean
  updated_at: string
}

export type SleepSettingsPatch = Partial<Omit<SleepSettings, 'user_id' | 'updated_at'>>

export type SleepLogPatch = Partial<Pick<SleepLog, 'bed_at' | 'wake_at' | 'quality' | 'note' | 'source'>>

export const DEFAULT_SLEEP_SETTINGS: Omit<SleepSettings, 'user_id' | 'updated_at'> = {
  target_wake: '07:30',
  target_bed: '23:30',
  target_hours: 8,
  late_wake_alert: true,
  late_wake_grace_min: 30,
  bedtime_alert: true,
  evening_summary: true,
  evening_summary_time: '21:30',
  stand_up_alert: false,
  stand_up_every_min: 60,
  stand_up_start: '09:00',
  stand_up_end: '19:00',
  stand_up_days: [0, 1, 2, 3, 4],
  stand_up_mode: 'timer',
  air_alert: true,
  weekly_report: true,
  advice_alert: true,
  morning_brief: true,
}

type Table<Row, Required extends keyof Row, Defaulted extends keyof Row> = {
  Row: Row
  Insert: Pick<Row, Required> & Partial<Pick<Row, Defaulted>>
  Update: Partial<Row>
  Relationships: []
}

/** Esquema mínimo para tipar supabase-js en este feature. */
export type SleepDatabase = {
  public: {
    Tables: {
      sleep_logs: Table<SleepLog, 'date', 'id' | 'user_id' | 'bed_at' | 'wake_at' | 'quality' | 'note' | 'source' | 'garmin' | 'updated_at'>
      sleep_settings: Table<SleepSettings, never, Exclude<keyof SleepSettings, never>>
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
