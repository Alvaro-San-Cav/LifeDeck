// Catálogo de datos en bruto de /api/insights: qué tablas, qué columnas y cómo se filtran por periodo.
// Columnas siempre explícitas: nunca user_id, tokens, credenciales ni suscripciones push.
// Sensibles (solo con allow_sensitive en el token): ubicación, sitios, contactos y diario.

export type TimeKind = 'date' | 'ts' | 'month'

export interface Part {
  key: string
  table: string
  columns: string
  /** Columna del dueño (por defecto user_id; profiles usa id). */
  owner?: string
  /** Columna de tiempo para filtrar por el periodo. Sin ella: la tabla entera (ajustes, catálogos). */
  time?: { column: string; kind: TimeKind }
  /** Orden estable cuando no hay columna de tiempo (para paginar sin saltos). */
  order?: string
}

export interface Section {
  about: string
  sensitive?: boolean
  parts: Part[]
  /** Tramo máximo propio (días) si es más corto que el general (p. ej. ubicación). */
  maxDays?: number
}

const d = (column: string) => ({ column, kind: 'date' as const })
const ts = (column: string) => ({ column, kind: 'ts' as const })

export const SECTIONS: Record<string, Section> = {
  profile: {
    about: 'Perfil: zona horaria, nombre del saludo, color, retención de ubicación y alta.',
    parts: [
      { key: 'profile', table: 'profiles', owner: 'id', columns: 'timezone, display_name, accent, location_keep_days, created_at' },
      { key: 'work_schedule', table: 'work_schedule', columns: 'blocks, use_holidays, local, days_off, region, updated_at' },
    ],
  },
  sleep: {
    about: 'Sueño: acostarse/levantarse, calidad, fases y puntuación de Garmin, nota; objetivos y avisos.',
    parts: [
      { key: 'sleep_logs', table: 'sleep_logs', columns: 'date, bed_at, wake_at, quality, source, garmin, note, updated_at', time: d('date') },
      {
        key: 'sleep_settings',
        table: 'sleep_settings',
        columns:
          'target_wake, target_bed, target_hours, late_wake_alert, late_wake_grace_min, bedtime_alert, evening_summary, evening_summary_time, stand_up_alert, stand_up_every_min, stand_up_start, stand_up_end, stand_up_days, stand_up_mode',
      },
    ],
  },
  health: {
    about: 'Salud diaria de Garmin (pasos, pulso en reposo, estrés, Body Battery, HRV, SpO2, kcal), VO2max y edad fitness, peso y perfil de atleta.',
    parts: [
      {
        key: 'garmin_daily',
        table: 'garmin_daily',
        columns:
          'date, steps, step_goal, distance_m, rhr, rhr_7d, hr_min, hr_max, stress_avg, stress_max, bb_high, bb_low, bb_charged, bb_drained, intensity_moderate, intensity_vigorous, floors, kcal_active, kcal_total, hrv_night, hrv_week, hrv_status, spo2_avg, updated_at',
        time: d('date'),
      },
      { key: 'garmin_metrics', table: 'garmin_metrics', columns: 'date, vo2max, vo2max_cycling, fitness_age', time: d('date') },
      { key: 'body_weights', table: 'body_weights', columns: 'date, weight_kg, body_fat, source', time: d('date') },
      { key: 'athlete_profile', table: 'athlete_profile', columns: 'sex, birth_date, height_cm, weight_kg, max_hr, vo2max_running, vo2max_cycling, lthr, garmin_synced_at' },
    ],
  },
  heart: {
    about: 'Pulso continuo de Garmin (t = segundos epoch UTC, bpm; ~700 valores/día) y pasos en vivo de hoy.',
    maxDays: 31,
    parts: [
      { key: 'garmin_hr', table: 'garmin_hr', columns: 'date, t, bpm', time: d('date') },
      { key: 'garmin_steps_live', table: 'garmin_steps_live', columns: 't, steps, data_until', time: ts('t') },
    ],
  },
  training: {
    about: 'Entrenamientos (carrera, fuerza, boxeo…): duración, distancia, pulso, kcal, RPE, grupos musculares y ejercicios (sin trazado GPS; el lugar solo con permiso de datos sensibles).',
    parts: [
      {
        key: 'workouts',
        table: 'workouts',
        columns: 'kind, source, title, started_at, duration_min, distance_km, avg_hr, max_hr, calories, rpe, note, data, muscle_groups',
        time: ts('started_at'),
      },
    ],
  },
  habits: {
    about: 'Hábitos (incluidos archivados) y su registro diario.',
    parts: [
      {
        key: 'habits',
        table: 'habits',
        columns: 'id, name, emoji, color, type, target_qty, unit, days_of_week, reminder_time, sort_order, archived, auto, auto_param, created_at',
        order: 'sort_order',
      },
      { key: 'habit_logs', table: 'habit_logs', columns: 'habit_id, date, value, skipped, note, auto', time: d('date') },
    ],
  },
  goals: {
    about: 'Metas (incluidas archivadas y completadas) y sus apuntes de progreso.',
    parts: [
      {
        key: 'goals',
        table: 'goals',
        columns:
          'id, title, emoji, category, start_value, current_value, target_value, unit, start_date, deadline, completed_at, archived, note, auto, sort_order, created_at',
        order: 'sort_order',
      },
      { key: 'goal_entries', table: 'goal_entries', columns: 'goal_id, date, value, delta, note', time: d('date') },
    ],
  },
  journal: {
    about: 'Diario: ánimo (1-5) y nota de cada día.',
    sensitive: true,
    parts: [{ key: 'journal_entries', table: 'journal_entries', columns: 'date, mood, note', time: d('date') }],
  },
  intake: {
    about: 'Consumo registrado (café, alcohol…) con cantidad y hora.',
    parts: [{ key: 'intake_logs', table: 'intake_logs', columns: 'substance, kind, amount, taken_at', time: ts('taken_at') }],
  },
  pc: {
    about: 'Uso del ordenador en tramos: active (teclado/ratón), media (viendo/escuchando), on (encendido).',
    parts: [{ key: 'pc_sessions', table: 'pc_sessions', columns: 'device, kind, started_at, ended_at', time: ts('started_at') }],
  },
  finance: {
    about: 'Apuntes de gastos/ingresos, categorías, resúmenes mensuales y sugerencias de PersAcc, y patrimonio de Global-Position.',
    parts: [
      { key: 'finance_entries', table: 'finance_entries', columns: 'date, kind, amount, concept, category, relevance, status, processed_at', time: d('date') },
      { key: 'finance_snapshots', table: 'finance_snapshots', columns: 'month, data, updated_at', time: { column: 'month', kind: 'month' } },
      { key: 'finance_categories', table: 'finance_categories', columns: 'kind, name', order: 'name' },
      { key: 'finance_hints', table: 'finance_hints', columns: 'data, updated_at' },
      { key: 'portfolio', table: 'portfolio_snapshots', columns: 'data, updated_at' },
    ],
  },
  youtube: {
    about: 'Vídeos de YouTube vistos, con canal, duración y categoría del vídeo cuando se conoce.',
    parts: [{ key: 'youtube_watches', table: 'youtube_watches', columns: 'watched_at, video_id, title, channel, music', time: ts('watched_at') }],
  },
  netflix: {
    about: 'Visionados de Netflix (perfil propio) con duración, y eventos: búsquedas, valoraciones, lista, reproducción.',
    parts: [
      {
        key: 'netflix_views',
        table: 'netflix_views',
        columns: 'started_at, timed, duration_s, bookmark_s, title, show, device, country',
        time: ts('started_at'),
      },
      { key: 'netflix_events', table: 'netflix_events', columns: 'kind, at, title, data', time: ts('at') },
    ],
  },
  spotify: {
    about: 'Canciones escuchadas en Spotify con tiempo reproducido y contexto.',
    parts: [
      {
        key: 'spotify_plays',
        table: 'spotify_plays',
        columns: 'played_at, track_id, track, artist, album, duration_ms, ms_played, context, source',
        time: ts('played_at'),
      },
    ],
  },
  steam: {
    about: 'Tiempo de juego en Steam (muestras por juego) y biblioteca.',
    parts: [
      { key: 'steam_playtime', table: 'steam_playtime', columns: 'appid, at, minutes', time: ts('at') },
      { key: 'steam_games', table: 'steam_games', columns: 'appid, name, playtime_forever, playtime_2weeks, last_played, manual', order: 'appid' },
    ],
  },
  books: {
    about: 'Libros, progreso de lectura por día y objetivo anual.',
    parts: [
      {
        key: 'books',
        table: 'books',
        columns: 'id, title, author, pages, status, current_page, started_on, finished_on, rating, note, created_at',
        order: 'created_at',
      },
      { key: 'book_progress', table: 'book_progress', columns: 'book_id, date, page', time: d('date') },
      { key: 'book_goals', table: 'book_goals', columns: 'year, target', order: 'year' },
    ],
  },
  agenda: {
    about: 'Tareas de la agenda con fecha en el periodo (título, notas, fecha, hora, hecha). Las de la bandeja sin fecha no salen.',
    parts: [{ key: 'agenda_tasks', table: 'agenda_tasks', columns: 'title, notes, date, time, done_at, created_at', time: d('date') }],
  },
  contacts: {
    about: 'Contactos (relación, cumpleaños, gustos, regalos, cada cuánto hablar) y registro de contactos por fecha.',
    sensitive: true,
    parts: [
      {
        key: 'contacts',
        table: 'contacts',
        columns:
          'id, name, relation, circle, tags, birth_month, birth_day, birth_year, phone, email, likes, dislikes, gifts, dates, notes, every_days, last_contact, via_id, via_label, work, study, partner, kids, pets, topics, created_at',
        order: 'name',
      },
      { key: 'contact_logs', table: 'contact_logs', columns: 'contact_id, date, note', time: d('date') },
    ],
  },
  air: {
    about:
      'Monitor de aire de la habitación (SONOFF AirGuard vía eWeLink, ~1 lectura/min): `readings` resumidas por tramos de `step` s ' +
      '(60-3600, por defecto 900) con co2 medio y máximo (ppm), temp_c, humidity media y mínima, pm25/pm10 y `n` lecturas del tramo. ' +
      'Estando en casa (lugar «Casa» del Mapa) la persona está en esa habitación: cruza con `location` para saber qué aire respiraba. ' +
      'Tramos sin filas = monitor sin wifi o sin medir: faltan datos, no es aire bueno. Referencias: CO2 < 800 bueno, ≥ 1000 cargado; ' +
      'humedad 40-60 %; 16-20 °C para dormir.',
    maxDays: 366,
    parts: [],
  },
  outdoor: {
    about:
      'Tiempo y calidad del aire de fuera, hora a hora, en el lugar «Casa» (Open-Meteo; aire estimado por el modelo CAMS ' +
      '~10 km, no una estación): temp_c, humidity, dew_point, wind_kmh, precip_mm, pressure_hpa, cloud_cover, aqi (índice ' +
      'europeo: >60 malo), pm25, pm10, o3, no2 (µg/m³) y pollen (granos/m³ por tipo). Para comparar con `air` (la habitación) ' +
      'y con el sueño. Horas sin fila = faltan datos.',
    parts: [
      {
        key: 'outdoor_hourly',
        table: 'outdoor_hourly',
        columns: 'at, temp_c, humidity, dew_point, wind_kmh, precip_mm, pressure_hpa, cloud_cover, aqi, pm25, pm10, o3, no2, pollen',
        time: ts('at'),
      },
    ],
  },
  location: {
    about: 'Ubicación: sitios guardados y puntos GPS aligerados (uno cada `step` s, 10-3600, por defecto 120; máx. 31 días).',
    sensitive: true,
    maxDays: 31,
    parts: [{ key: 'places', table: 'places', columns: 'id, name, kind, lat, lon, radius_m, private, created_at', order: 'name' }],
  },
}

export const SENSITIVE_SECTIONS = Object.entries(SECTIONS)
  .filter(([, s]) => s.sensitive)
  .map(([k]) => k)
