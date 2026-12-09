// Lógica pura del calendario: rejilla del mes, días que ocupa un evento, formulario <-> API.
import { addDays, daysBetween, weekdayMon0 } from '../../lib/dates'
import type { ISODate } from '../../types/db'

/** Evento tal como lo devuelve /api/gcal (ver api/_lib/gcal.ts). */
export interface CalEvent {
  id: string
  title: string
  /** 'YYYY-MM-DD' (día entero, end exclusivo) o ISO con zona. */
  start: string
  end: string
  allDay: boolean
  location: string | null
  description: string | null
  link: string | null
  recurring: boolean
  colorId: string | null
}

export interface CalEventInput {
  title: string
  start: string
  end: string
  allDay: boolean
  location: string | null
  description: string | null
  colorId: string | null
}

/** Paleta de eventos de Google Calendar (colorId -> nombre y hex), en tono neón para el HUD. */
export const EVENT_COLORS: readonly { id: string; name: string; hex: string }[] = [
  { id: '7', name: 'Pavo real', hex: '#00b4ff' },
  { id: '9', name: 'Arándano', hex: '#5b6cff' },
  { id: '1', name: 'Lavanda', hex: '#9fa8ff' },
  { id: '3', name: 'Uva', hex: '#c13cff' },
  { id: '4', name: 'Flamenco', hex: '#ff6f91' },
  { id: '11', name: 'Tomate', hex: '#ff2a3d' },
  { id: '6', name: 'Mandarina', hex: '#ff7a1f' },
  { id: '5', name: 'Plátano', hex: '#fcee0a' },
  { id: '2', name: 'Salvia', hex: '#3ddc97' },
  { id: '10', name: 'Albahaca', hex: '#00b36b' },
  { id: '8', name: 'Grafito', hex: '#8a94a6' },
]

/** Color CSS de un evento: el suyo de Google o el acento de la app. */
export function eventColor(e: Pick<CalEvent, 'colorId'>): string {
  return EVENT_COLORS.find((c) => c.id === e.colorId)?.hex ?? 'var(--color-accent)'
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Fecha local (del dispositivo) de un Date. */
export function localDate(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` as ISODate
}

export function localTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Días de la rejilla de un mes (lunes primero, semanas completas). month0: 0-11. */
export function monthGrid(year: number, month0: number): ISODate[] {
  const first = `${year}-${pad(month0 + 1)}-01` as ISODate
  const days = new Date(year, month0 + 1, 0).getDate()
  const start = addDays(first, -weekdayMon0(first))
  const cells = Math.ceil((weekdayMon0(first) + days) / 7) * 7
  return Array.from({ length: cells }, (_, i) => addDays(start, i))
}

/** Rango [from, to) en ISO UTC para pedir los eventos de una rejilla. */
export function gridRange(grid: ISODate[]): { from: string; to: string } {
  const [y1, m1, d1] = grid[0].split('-').map(Number)
  const [y2, m2, d2] = addDays(grid[grid.length - 1], 1).split('-').map(Number)
  return { from: new Date(y1, m1 - 1, d1).toISOString(), to: new Date(y2, m2 - 1, d2).toISOString() }
}

/** Primer y último día local (incluido) de un evento (los de día entero excluyen su `end`). */
export function eventSpan(e: CalEvent): { first: ISODate; last: ISODate } {
  let first: ISODate
  let last: ISODate
  if (e.allDay) {
    first = e.start as ISODate
    last = addDays(e.end as ISODate, -1)
  } else {
    const s = new Date(e.start)
    const en = new Date(e.end)
    first = localDate(s)
    // Un evento que acaba justo a medianoche no ocupa el día siguiente.
    last = en > s ? localDate(new Date(en.getTime() - 1)) : first
  }
  return { first, last: last < first ? first : last }
}

/** Rango de días (incluido) al que recortar: p. ej. la rejilla visible del mes. */
export interface DayClip {
  from: ISODate
  to: ISODate
}

/** Sin recorte, tope de seguridad para eventos larguísimos (días). */
const MAX_UNCLIPPED_DAYS = 731

/**
 * Días locales que ocupa un evento. Con `clip` solo devuelve los que caen dentro del rango
 * (así un evento de meses sigue apareciendo en los meses posteriores a su inicio).
 */
export function eventDays(e: CalEvent, clip?: DayClip): ISODate[] {
  const { first, last } = eventSpan(e)
  const from = clip && clip.from > first ? clip.from : first
  let to = clip && clip.to < last ? clip.to : last
  if (!clip && daysBetween(from, to) >= MAX_UNCLIPPED_DAYS) to = addDays(from, MAX_UNCLIPPED_DAYS - 1)
  const out: ISODate[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  if (out.length || clip) return out
  return [first]
}

/** Nº total de días de un evento (sin recortes). */
export function eventDayCount(e: CalEvent): number {
  const { first, last } = eventSpan(e)
  return daysBetween(first, last) + 1
}

/** Eventos agrupados por día; dentro de cada día, primero los de día entero y luego por hora. */
export function eventsByDay(events: CalEvent[], clip?: DayClip): Map<ISODate, CalEvent[]> {
  const m = new Map<ISODate, CalEvent[]>()
  for (const e of events) {
    for (const d of eventDays(e, clip)) {
      const list = m.get(d)
      if (list) list.push(e)
      else m.set(d, [e])
    }
  }
  for (const list of m.values()) {
    list.sort((a, b) => Number(b.allDay) - Number(a.allDay) || Date.parse(a.start) - Date.parse(b.start))
  }
  return m
}

/** 'YYYY-MM-DDTHH:MM:00+01:00' con la zona del dispositivo en esa fecha (respeta horario de verano). */
export function localIso(date: ISODate, time: string): string {
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const dt = new Date(y, mo - 1, d, h, mi)
  const off = -dt.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  return `${date}T${pad(h)}:${pad(mi)}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

export interface EventForm {
  title: string
  allDay: boolean
  date: ISODate
  /** Último día (incluido) para eventos de día entero; día de fin para los de hora. */
  endDate: ISODate
  startTime: string
  endTime: string
  location: string
  description: string
  colorId: string | null
}

export function emptyForm(date: ISODate, now = new Date()): EventForm {
  const h = Math.min(22, now.getHours() + 1)
  return {
    title: '',
    allDay: false,
    date,
    endDate: date,
    startTime: `${pad(h)}:00`,
    endTime: `${pad(h + 1)}:00`,
    location: '',
    description: '',
    colorId: null,
  }
}

export function formFromEvent(e: CalEvent): EventForm {
  if (e.allDay) {
    return {
      title: e.title,
      allDay: true,
      date: e.start as ISODate,
      endDate: addDays(e.end as ISODate, -1),
      startTime: '09:00',
      endTime: '10:00',
      location: e.location ?? '',
      description: e.description ?? '',
      colorId: e.colorId ?? null,
    }
  }
  const s = new Date(e.start)
  const en = new Date(e.end)
  return {
    title: e.title,
    allDay: false,
    date: localDate(s),
    endDate: localDate(en),
    startTime: localTime(s),
    endTime: localTime(en),
    location: e.location ?? '',
    description: e.description ?? '',
    colorId: e.colorId ?? null,
  }
}

/** Convierte el formulario en la entrada de la API, o devuelve un mensaje de error. */
export function formToInput(f: EventForm): CalEventInput | string {
  const title = f.title.trim()
  if (!title) return 'Ponle un título.'
  const base = {
    title,
    location: f.location.trim() || null,
    description: f.description.trim() || null,
    colorId: f.colorId,
  }
  if (f.allDay) {
    if (f.endDate < f.date) return 'El último día no puede ser antes del primero.'
    return { ...base, allDay: true, start: f.date, end: addDays(f.endDate, 1) }
  }
  if (f.endDate < f.date) return 'El día de fin no puede ser antes del de inicio.'
  const start = localIso(f.date, f.startTime)
  const end = localIso(f.endDate, f.endTime)
  if (Date.parse(end) < Date.parse(start)) return 'La hora de fin es anterior al inicio.'
  return { ...base, allDay: false, start, end }
}

/** Nº de días del formulario (1 = un solo día). */
export function formSpanDays(f: Pick<EventForm, 'date' | 'endDate'>): number {
  return Math.max(1, daysBetween(f.date, f.endDate) + 1)
}

/**
 * Cambia la hora de inicio manteniendo la duración (como Google/iOS Calendar): el fin
 * se mueve con ella y, si cruza la medianoche, también su día.
 */
export function shiftStart(f: EventForm, time: string): EventForm {
  if (!/^\d{1,2}:\d{2}$/.test(time)) return { ...f, startTime: time }
  const oldS = Date.parse(localIso(f.date, f.startTime))
  const oldE = Date.parse(localIso(f.endDate, f.endTime))
  const dur = Number.isFinite(oldS) && Number.isFinite(oldE) && oldE >= oldS ? oldE - oldS : 3_600_000
  const end = new Date(Date.parse(localIso(f.date, time)) + dur)
  return { ...f, startTime: time, endDate: localDate(end), endTime: localTime(end) }
}

/** Minutos de reloj (0-1440) de un instante dentro de `day`; antes del día = 0, después = 1440. */
function wallMinutes(iso: string, day: ISODate): number {
  const d = new Date(iso)
  const ld = localDate(d)
  if (ld < day) return 0
  if (ld > day) return 1440
  return d.getHours() * 60 + d.getMinutes()
}

export interface TimelineBlock {
  e: CalEvent
  /** Minuto de inicio y fin en el día (hora de reloj, respeta los cambios de hora). */
  s: number
  en: number
  /** Columna dentro de su grupo de solapes y nº de columnas de ese grupo. */
  col: number
  cols: number
}

/** Altura mínima de un bloque en la línea de tiempo (minutos). */
const MIN_BLOCK_MIN = 20

/**
 * Coloca los eventos con hora de un día en la línea de tiempo. Usa la hora de reloj (no los
 * milisegundos desde medianoche) para cuadrar con la rejilla en días de cambio de hora, y reparte
 * columnas solo dentro de cada grupo de eventos que se solapan.
 */
export function layoutDay(events: CalEvent[], day: ISODate): TimelineBlock[] {
  const items = events
    .map((e) => {
      const s = Math.min(wallMinutes(e.start, day), 1440 - MIN_BLOCK_MIN)
      const en = Math.min(1440, Math.max(wallMinutes(e.end, day), s + MIN_BLOCK_MIN))
      return { e, s, en }
    })
    .sort((a, b) => a.s - b.s || b.en - a.en)
  const out: TimelineBlock[] = []
  let cluster: TimelineBlock[] = []
  let cols: number[] = []
  let clusterEnd = -1
  const flush = () => {
    for (const b of cluster) b.cols = Math.max(1, cols.length)
    out.push(...cluster)
    cluster = []
    cols = []
  }
  for (const it of items) {
    if (it.s >= clusterEnd) flush()
    let c = cols.findIndex((endAt) => endAt <= it.s)
    if (c < 0) c = cols.push(0) - 1
    cols[c] = it.en
    clusterEnd = Math.max(clusterEnd, it.en)
    cluster.push({ ...it, col: c, cols: 1 })
  }
  flush()
  return out
}

/** El evento ocupa el día entero `day` (de día entero, o con hora y `day` es un día intermedio). */
export function coversWholeDay(e: CalEvent, day: ISODate): boolean {
  if (e.allDay) return true
  const { first, last } = eventSpan(e)
  return day > first && day < last
}

/** Fin exactamente a las 00:00 del día siguiente a `day`. */
function endsAtNextMidnight(en: Date, day: ISODate): boolean {
  return en.getHours() === 0 && en.getMinutes() === 0 && localDate(en) === addDays(day, 1)
}

/** "10:00 – 11:30", "Todo el día", "Día 2/3" o "10:00 →" para la lista de un día. */
export function timeLabel(e: CalEvent, day: ISODate): string {
  const { first, last } = eventSpan(e)
  const total = daysBetween(first, last) + 1
  if (total > 1) {
    const n = `Día ${daysBetween(first, day) + 1}/${total}`
    if (e.allDay) return n
    const s = new Date(e.start)
    const en = new Date(e.end)
    if (localDate(s) === day) return `${n} · ${localTime(s)} →`
    if (last === day) return `${n} · → ${localTime(en)}`
    return n
  }
  if (e.allDay) return 'Todo el día'
  const s = new Date(e.start)
  const en = new Date(e.end)
  const sameStart = localDate(s) === day
  const sameEnd = localDate(en) === day || endsAtNextMidnight(en, day)
  if (sameStart && sameEnd) return `${localTime(s)} – ${localTime(en)}`
  if (sameStart) return `${localTime(s)} →`
  if (sameEnd) return `→ ${localTime(en)}`
  return 'Todo el día'
}

// ---------- Entrada rápida ("mañana 18:00 dentista") ----------

const WEEKDAYS: Record<string, number> = {
  lunes: 0, martes: 1, miercoles: 2, miércoles: 2, jueves: 3, viernes: 4, sabado: 5, sábado: 5, domingo: 6,
}

const DATE_RE = /^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/
const RANGE_RE = /^[\d.:h]+-[\d.:h]+$/

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

function parseTime(tok: string): string | null {
  const m = /^(\d{1,2})(?:[:.h](\d{2})?)?h?$/.exec(tok)
  if (!m) return null
  const h = Number(m[1])
  const mi = m[2] ? Number(m[2]) : 0
  if (h > 23 || mi > 59) return null
  return `${pad(h)}:${pad(mi)}`
}

/** Token que indica cuándo (hora, rango, día de la semana o dd/mm): lo que sigue a "a las", "el"… */
function isWhenToken(t: string): boolean {
  const w = t.replace(/[,;]$/, '')
  return Boolean(parseTime(w)) || w in WEEKDAYS || DATE_RE.test(w) || RANGE_RE.test(w)
}

/**
 * Interpreta texto libre: día (hoy, mañana, pasado mañana, lunes…, 24/12), hora o rango
 * (18, 18:30, 18-20, 9.30-11h), "todo el día". El resto es el título. Sin título devuelve null.
 * `base` es el día al que se refiere si no se dice ninguno.
 */
export function parseQuick(text: string, base: ISODate, today: ISODate): EventForm | null {
  const words = text.trim().split(/\s+/).filter(Boolean)
  let date: ISODate | null = null
  let start: string | null = null
  let end: string | null = null
  let allDay = false
  const rest: string[] = []
  for (let i = 0; i < words.length; i++) {
    const w = norm(words[i]).replace(/[,;]$/, '')
    const next = norm(words[i + 1] ?? '')
    if (!date && w === 'hoy') date = today
    else if (!date && w === 'pasado' && next === 'manana') {
      date = addDays(today, 2)
      i++
    } else if (!date && w === 'manana') date = addDays(today, 1)
    else if (!date && w in WEEKDAYS) {
      const diff = (WEEKDAYS[w] - weekdayMon0(today) + 7) % 7 || 7
      date = addDays(today, diff)
    } else if (!date && DATE_RE.test(w)) {
      const [d, m, y] = w.split('/').map(Number)
      let year = y ? (y < 100 ? 2000 + y : y) : Number(today.slice(0, 4))
      let cand = `${year}-${pad(m)}-${pad(d)}` as ISODate
      if (!y && cand < today) cand = `${++year}-${pad(m)}-${pad(d)}` as ISODate
      // Fecha real (descarta 31/2, 31/4…), comprobada en el año que se usará.
      if (m >= 1 && m <= 12 && d >= 1 && new Date(year, m - 1, d).getDate() === d) date = cand
      else rest.push(words[i])
    } else if (w === 'todo' && next === 'el' && norm(words[i + 2] ?? '') === 'dia') {
      allDay = true
      i += 2
    } else if (!start && RANGE_RE.test(w)) {
      const [a, b] = w.split('-')
      const ta = parseTime(a)
      const tb = parseTime(b)
      if (ta && tb) {
        start = ta
        end = tb
      } else rest.push(words[i])
    } else if (!start && parseTime(w) && (/[:.h]/.test(w) || /^(a|las|sobre)$/.test(norm(words[i - 1] ?? '')))) {
      start = parseTime(w)
    } else if (
      (w === 'a' && next === 'las' && isWhenToken(norm(words[i + 2] ?? ''))) ||
      (/^(a|las|el|sobre)$/.test(w) && isWhenToken(next))
    ) {
      // relleno: "a las 18", "el lunes", "el 24/12", "a las 9.30-11h"
    } else rest.push(words[i])
  }
  const title = rest.join(' ').trim()
  if (!title) return null
  const day = date ?? base
  const s0 = start ?? '09:00'
  let e0 = end
  if (!e0) {
    const [h, m] = s0.split(':').map(Number)
    e0 = `${pad(Math.min(23, h + 1))}:${pad(h >= 23 ? 59 : m)}`
  }
  const isAllDay = allDay || !start
  // "22-1 fiesta": un rango que acaba antes de empezar termina al día siguiente.
  const endDate = !isAllDay && e0 < s0 ? addDays(day, 1) : day
  return {
    title: title.charAt(0).toUpperCase() + title.slice(1),
    allDay: isAllDay,
    date: day,
    endDate,
    startTime: s0,
    endTime: e0,
    location: '',
    description: '',
    colorId: null,
  }
}
