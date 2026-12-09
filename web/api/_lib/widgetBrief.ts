// «Parte del día», agenda y tiempo para el widget (Rainmeter / iPhone), calculados en el servidor con la misma
// lógica que la tarjeta de Inicio (today/hub/Briefing.tsx). Puro y testeable: la red y la BD van en widget.ts.
//
// En Vercel la zona del proceso es UTC: todo lo que depende del día o de la hora se calcula con la zona del
// perfil (`tz`), nunca con `new Date('YYYY-MM-DDTHH:MM')`.
import type { Workout } from '../../src/types/db.ts'
import { addDays } from '../../src/lib/dates.ts'
import { briefing, type BriefLine } from '../../src/features/today/hub/briefingLogic.ts'
import { readiness } from '../../src/features/training/readiness.ts'
import type { GarminDaily } from '../../src/features/training/health.ts'
import { withPlan } from '../../src/features/training/plan.ts'
import { loadStatus } from '../../src/features/training/performance.ts'
import { nightDurationMin } from '../../src/features/sleep/compute.ts'
import { blocksOn, dayOffReason, hasSchedule, normalizeSchedule, type WorkSchedule } from '../../src/features/calendar/work.ts'
import { due } from '../../src/features/contacts/logic.ts'
import type { Contact } from '../../src/features/contacts/types.ts'
import { nextRain, parseWeather } from '../../src/features/weather/meteo.ts'

// ── Zona horaria ─────────────────────────────────────────────────────────────

/** Desfase (ms) de `tz` respecto a UTC en el instante `t`. */
export function tzOffsetMs(tz: string, t: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(t))
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'))
  return wall - Math.floor(t / 1000) * 1000
}

/** Instante (ms) de las HH:MM `min` minutos del día `date` en `tz` (aguanta los días de cambio de hora). */
export function zonedAt(date: string, min: number, tz: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const wall = Date.UTC(y, m - 1, d) + min * 60_000
  // Dos pasadas: el desfase de la hora buscada puede no ser el de su aproximación.
  const first = wall - tzOffsetMs(tz, wall)
  return wall - tzOffsetMs(tz, first)
}

// ── Piezas ───────────────────────────────────────────────────────────────────

export interface BriefRaw {
  /** garmin_daily de los últimos 60 días (ascendente). */
  garmin: GarminDaily[]
  /** sleep_logs de hoy (bed_at, wake_at, garmin) o null. */
  night: { bed_at: string | null; wake_at: string | null; garmin: unknown } | null
  targetHours: number
  /** Entrenos de los últimos ~60 días. */
  workouts: Workout[]
  /** Fila de work_schedule y festivos del año (Nager + región) o null sin fila. */
  work: { row: Partial<WorkSchedule> | null; holidays: { date: string; name: string }[] } | null
  /** Eventos de Google Calendar de hoy (null = sin conectar o sin acceso). */
  events: { title: string; start: string; end: string; allDay: boolean }[] | null
  /** Respuesta de Open-Meteo (weatherUrl de meteo.ts) para tu última ubicación o Casa; null sin sitio. */
  weather: { json: unknown; place: string | null } | null
  contacts: Pick<Contact, 'name' | 'every_days' | 'last_contact'>[]
  /** Suplementos habituales aún sin tomar hoy (etiquetas). */
  pending: string[]
  /** Última lectura del monitor de aire (air_readings) o null sin monitor. */
  room?: { at: string; temp_c: number | null; humidity: number | null; co2: number | null } | null
}

export interface WidgetAgendaEvent {
  title: string
  /** ISO con zona; en los de todo el día, 'YYYY-MM-DD'. */
  start: string
  end: string
  allDay: boolean
}

export interface WidgetWeather {
  max: number | null
  min: number | null
  /** Temperatura ahora (la hora en curso de la previsión). */
  now: number | null
  /** ISO (UTC) de la próxima hora con lluvia probable en las próximas 18 h; null si no. */
  rainAt: string | null
  /** Probabilidad (%) de esa hora. */
  rainPct: number | null
  place: string | null
}

/** Tu habitación ahora (monitor de aire). Solo con una lectura de los últimos ROOM_FRESH_MS. */
export interface WidgetRoom {
  temp: number | null
  humidity: number | null
  co2: number | null
  at: string
}

/** Antigüedad máxima de la lectura de la habitación (el monitor guarda una por minuto). */
export const ROOM_FRESH_MS = 30 * 60_000

export interface WidgetToday {
  briefing: Pick<BriefLine, 'key' | 'text' | 'tone'>[]
  /** null = Google Calendar sin conectar. */
  agenda: { events: WidgetAgendaEvent[] } | null
  weather: WidgetWeather | null
  room: WidgetRoom | null
}

/** Lectura de la habitación si es reciente y trae algún dato. */
export function roomNow(r: BriefRaw['room'], now: number): WidgetRoom | null {
  if (!r) return null
  const at = Date.parse(r.at)
  if (!Number.isFinite(at) || now - at > ROOM_FRESH_MS) return null
  const n = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))
  const room = { temp: n(r.temp_c), humidity: n(r.humidity), co2: n(r.co2), at: new Date(at).toISOString() }
  return room.temp === null && room.humidity === null && room.co2 === null ? null : room
}

/** Recuperación de hoy (BestSlot.tsx useReadinessToday) con los datos ya cargados. */
export function readinessToday(raw: Pick<BriefRaw, 'garmin' | 'night' | 'targetHours' | 'workouts'>, today: string) {
  const night = raw.night as Parameters<typeof nightDurationMin>[0]
  const g = raw.night?.garmin as { score?: unknown } | null | undefined
  const sleep = {
    minutes: nightDurationMin(night),
    garminScore: typeof g?.score === 'number' ? g.score : null,
    targetHours: raw.targetHours,
  }
  const load = loadStatus(raw.workouts, today)
  const r = readiness(raw.garmin, today, sleep, { acute: load.acute, ratio: load.ratio })
  return r?.ok ? withPlan(r, raw.workouts, today, load) : r
}

/** Bloques de trabajo de hoy en instantes de la zona del usuario (work.ts busyOn usa la zona del proceso). */
export function workToday(work: BriefRaw['work'], today: string, tz: string): { busy: { start: number; end: number }[]; off: string | null } | null {
  if (!work) return null
  const s = normalizeSchedule(work.row)
  if (!hasSchedule(s)) return null
  return {
    busy: blocksOn(s, today, work.holidays).map((b) => ({ start: zonedAt(today, b.s, tz), end: zonedAt(today, b.e, tz) })),
    off: dayOffReason(s, today, work.holidays),
  }
}

/**
 * Tiempo de hoy. parseWeather lee las horas de Open-Meteo (zona del sitio) como hora del proceso; aquí se
 * pasan a UTC de verdad con el desfase que trae la respuesta.
 */
export function weatherToday(w: BriefRaw['weather'], today: string, now: number): WidgetWeather | null {
  if (!w) return null
  const parsed = parseWeather(w.json)
  const utcOffset = Number((w.json as { utc_offset_seconds?: unknown })?.utc_offset_seconds) || 0
  const hours = parsed.hours.map((h) => {
    const procOffset = -new Date(h.t).getTimezoneOffset() * 60_000
    return { ...h, t: h.t + procOffset - utcOffset * 1000 }
  })
  const day = parsed.days.find((d) => d.date === today)
  if (!day || day.max === null) return null
  const current = [...hours].reverse().find((h) => h.t <= now && now - h.t < 3_600_000)
  const rain = nextRain(hours, now, 18)
  return {
    max: day.max,
    min: day.min,
    now: current?.temp ?? parsed.now?.temp ?? null,
    rainAt: rain ? new Date(rain.t).toISOString() : null,
    rainPct: rain?.rainProb ?? null,
    place: w.place,
  }
}

export function buildToday(raw: BriefRaw, today: string, tz: string, now: number): WidgetToday {
  const minutes = nightDurationMin(raw.night as Parameters<typeof nightDurationMin>[0])
  const g = raw.night?.garmin as { score?: unknown } | null | undefined
  const r = readinessToday(raw, today)
  const work = workToday(raw.work, today, tz)
  const weather = weatherToday(raw.weather, today, now)
  const late = due(raw.contacts as Contact[], today)
  const timed = (raw.events ?? []).filter((e) => !e.allDay)
  const lines = briefing({
    now,
    tz,
    sleep: raw.night ? { minutes, score: typeof g?.score === 'number' ? g.score : null, targetHours: raw.targetHours } : null,
    ready: r?.ok ? { score: r.score, title: r.title, level: r.level } : null,
    pending: raw.pending,
    work,
    events: raw.events ? timed.map((e) => ({ title: e.title || 'Sin título', start: Date.parse(e.start), end: Date.parse(e.end) })) : null,
    weather: weather ? { max: weather.max, min: weather.min, rainAt: weather.rainAt ? Date.parse(weather.rainAt) : null } : null,
    contact: late[0] ? { name: late[0].contact.name, sinceDays: late[0].sinceDays, more: late.length - 1 } : null,
  })
  const agenda = raw.events
    ? {
        events: raw.events
          .filter((e) => (e.allDay ? e.start <= today && e.end > today : Date.parse(e.end) > now))
          .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start))
          .slice(0, 12)
          .map((e) => ({ title: e.title || 'Sin título', start: e.start, end: e.end, allDay: e.allDay })),
      }
    : null
  return { briefing: lines.map(({ key, text, tone }) => ({ key, text, tone })), agenda, weather, room: roomNow(raw.room, now) }
}

// ── Festivos (Nager.Date), copia de supabase/functions/nudges/logic.ts parseNagerHolidays ────────────

export function parseHolidays(json: unknown, region: string | null): { date: string; name: string }[] {
  if (!Array.isArray(json)) return []
  const out: { date: string; name: string }[] = []
  for (const h of json as Record<string, unknown>[]) {
    if (typeof h?.date !== 'string') continue
    const counties = Array.isArray(h.counties) ? (h.counties as string[]) : null
    const national = h.global === true || !counties
    if (!national && !(region && counties!.includes(region))) continue
    if (Array.isArray(h.types) && !(h.types as string[]).includes('Public')) continue
    out.push({ date: h.date, name: typeof h.localName === 'string' ? h.localName : 'Festivo' })
  }
  return out
}

/** Rango [00:00 de hoy, 00:00 de mañana) en la zona del usuario, en ISO UTC (para Google Calendar). */
export function dayRange(today: string, tz: string): { from: string; to: string } {
  return { from: new Date(zonedAt(today, 0, tz)).toISOString(), to: new Date(zonedAt(addDays(today, 1), 0, tz)).toISOString() }
}
