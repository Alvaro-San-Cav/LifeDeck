// Vista Agenda: une tareas propias, eventos de Google y fechas de Contactos en una lista por día.
import { addDays } from '../../lib/dates'
import type { ISODate } from '../../types/db'
import type { Contact } from '../contacts/types'
import { coversWholeDay, eventsByDay, localDate, localTime, type CalEvent } from './logic'
import type { Task } from './tasks'

export type Entry =
  | { kind: 'task'; key: string; time: string | null; task: Task }
  | { kind: 'event'; key: string; time: string | null; event: CalEvent }
  | { kind: 'date'; key: string; time: null; contactId: string; title: string; sub: string | null }

export interface AgendaDay {
  date: ISODate
  entries: Entry[]
}

export interface Agenda {
  /** Pendientes con fecha anterior a hoy, de la más antigua a la más reciente. */
  overdue: Task[]
  /** Pendientes sin fecha (bandeja). */
  undated: Task[]
  /** Hoy siempre; el resto solo si tiene algo. */
  days: AgendaDay[]
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** Cumpleaños y otras fechas de contactos que caen entre `from` y `to` (incluidos). */
export function contactDates(contacts: readonly Contact[], from: ISODate, to: ISODate): Map<ISODate, Entry[]> {
  const out = new Map<ISODate, Entry[]>()
  if (from > to || !contacts.length) return out
  const push = (d: ISODate, e: Entry) => out.set(d, [...(out.get(d) ?? []), e])
  for (let d = from, n = 0; d <= to && n < 400; d = addDays(d, 1), n++) {
    const y = Number(d.slice(0, 4))
    const m = Number(d.slice(5, 7))
    const day = Number(d.slice(8, 10))
    // 29/2 se celebra el 28/2 en años no bisiestos.
    const hits = (mm: number, dd: number) => (mm === m && dd === day) || (mm === 2 && dd === 29 && !isLeap(y) && m === 2 && day === 28)
    for (const c of contacts) {
      if (c.birth_month && c.birth_day && hits(c.birth_month, c.birth_day)) {
        const age = c.birth_year ? y - c.birth_year : null
        push(d, { kind: 'date', key: `b-${c.id}-${d}`, time: null, contactId: c.id, title: `Cumpleaños de ${c.name}`, sub: age && age > 0 ? `cumple ${age}` : null })
      }
      for (const x of c.dates ?? []) {
        if (!hits(x.month, x.day)) continue
        const years = x.year ? y - x.year : null
        push(d, { kind: 'date', key: `d-${c.id}-${x.label}-${d}`, time: null, contactId: c.id, title: `${x.label} · ${c.name}`, sub: years && years > 0 ? `${years} ${years === 1 ? 'año' : 'años'}` : null })
      }
    }
  }
  return out
}

/** Hora con la que se ordena un evento ese día (null si ocupa el día entero o viene de antes). */
export function eventTimeOn(e: CalEvent, day: ISODate): string | null {
  if (e.allDay || coversWholeDay(e, day)) return null
  const s = new Date(e.start)
  return localDate(s) === day ? localTime(s) : null
}

/** Sin hora primero (todo el día, cumpleaños, tareas sin hora); luego por hora. */
export function sortEntries(list: Entry[]): Entry[] {
  const rank = (e: Entry) => (e.kind === 'date' ? 0 : e.kind === 'event' ? 1 : 2)
  return [...list].sort((a, b) => {
    if (a.time === null && b.time === null) return rank(a) - rank(b)
    if (a.time === null) return -1
    if (b.time === null) return 1
    return a.time.localeCompare(b.time) || rank(a) - rank(b)
  })
}

/** Tareas por día (solo con fecha), incluidas las hechas. */
export function tasksByDay(tasks: readonly Task[]): Map<ISODate, Task[]> {
  const m = new Map<ISODate, Task[]>()
  for (const t of tasks) if (t.date) m.set(t.date, [...(m.get(t.date) ?? []), t])
  return m
}

/** Entradas de un día concreto (vista mes y día). Las tareas hechas se quedan, tachadas. */
export function dayEntries(day: ISODate, tasks: readonly Task[], events: readonly CalEvent[], dates: Map<ISODate, Entry[]>): Entry[] {
  const evs = eventsByDay([...events], { from: day, to: day }).get(day) ?? []
  return sortEntries([
    ...(dates.get(day) ?? []),
    ...evs.map((e): Entry => ({ kind: 'event', key: `e-${e.id}-${day}`, time: eventTimeOn(e, day), event: e })),
    ...tasks.filter((t) => t.date === day).map((t): Entry => ({ kind: 'task', key: `t-${t.id}`, time: t.time, task: t })),
  ])
}

/**
 * Agenda de `days` días desde hoy. Las tareas hechas solo se muestran hoy (para ver lo hecho);
 * en días futuros solo cuentan las pendientes.
 */
export function buildAgenda(opts: {
  tasks: readonly Task[]
  events: readonly CalEvent[]
  contacts: readonly Contact[]
  today: ISODate
  days: number
}): Agenda {
  const { tasks, events, contacts, today, days } = opts
  const last = addDays(today, days - 1)
  const pending = tasks.filter((t) => !t.done_at)
  const overdue = pending
    .filter((t) => t.date !== null && t.date < today)
    .sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : (a.time ?? '').localeCompare(b.time ?? '')))
  const undated = pending.filter((t) => t.date === null)
  const dates = contactDates(contacts, today, last)
  const evByDay = eventsByDay([...events], { from: today, to: last })
  const out: AgendaDay[] = []
  for (let d = today; d <= last; d = addDays(d, 1)) {
    const dayTasks = tasks.filter((t) => t.date === d && (d === today || !t.done_at))
    const entries = sortEntries([
      ...(dates.get(d) ?? []),
      ...(evByDay.get(d) ?? []).map((e): Entry => ({ kind: 'event', key: `e-${e.id}-${d}`, time: eventTimeOn(e, d), event: e })),
      ...dayTasks.map((t): Entry => ({ kind: 'task', key: `t-${t.id}`, time: t.time, task: t })),
    ])
    if (entries.length || d === today) out.push({ date: d, entries })
  }
  return { overdue, undated, days: out }
}

/** Resumen corto para la cabecera: "3 pendientes hoy · 1 vencida". */
export function agendaSummary(tasks: readonly Task[], today: ISODate): { today: number; overdue: number; doneToday: number } {
  let t = 0
  let o = 0
  let done = 0
  for (const x of tasks) {
    if (x.done_at) {
      if (x.date === today || localDate(new Date(x.done_at)) === today) done++
    } else if (x.date === today) t++
    else if (x.date && x.date < today) o++
  }
  return { today: t, overdue: o, doneToday: done }
}
