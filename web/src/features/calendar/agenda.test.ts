import { describe, expect, it } from 'vitest'
import type { Contact } from '../contacts/types'
import { agendaSummary, buildAgenda, contactDates, sortEntries, type Entry } from './agenda'
import type { CalEvent } from './logic'
import type { Task } from './tasks'

const T = '2026-11-16'
const task = (p: Partial<Task>): Task => ({ id: p.title ?? 't', title: 't', notes: null, date: T, time: null, done_at: null, created_at: '', ...p })
const contact = (p: Partial<Contact>): Contact => ({ id: 'c', name: 'Ana', birth_month: null, birth_day: null, birth_year: null, dates: [], ...p }) as Contact

describe('contactDates', () => {
  it('cumpleaños con edad y otras fechas con años', () => {
    const m = contactDates([contact({ birth_month: 11, birth_day: 18, birth_year: 1990, dates: [{ label: 'Aniversario', month: 11, day: 20, year: 2020 }] })], T, '2026-11-30')
    expect(m.get('2026-11-18')?.[0]).toMatchObject({ title: 'Cumpleaños de Ana', sub: 'cumple 36' })
    expect(m.get('2026-11-20')?.[0]).toMatchObject({ title: 'Aniversario · Ana', sub: '6 años' })
  })
  it('29 de febrero cae el 28 en años no bisiestos', () => {
    const c = [contact({ birth_month: 2, birth_day: 29 })]
    expect(contactDates(c, '2027-02-27', '2027-03-01').has('2027-02-28')).toBe(true)
    expect(contactDates(c, '2028-02-27', '2028-03-01').has('2028-02-28')).toBe(false)
    expect(contactDates(c, '2028-02-27', '2028-03-01').has('2028-02-29')).toBe(true)
  })
})

describe('sortEntries', () => {
  it('sin hora primero (fechas, eventos, tareas) y luego por hora', () => {
    const e = (kind: Entry['kind'], time: string | null, key: string) => ({ kind, time, key }) as Entry
    const out = sortEntries([e('task', '10:00', 'a'), e('task', null, 'b'), e('event', '09:00', 'c'), e('date', null, 'd')])
    expect(out.map((x) => x.key)).toEqual(['d', 'b', 'c', 'a'])
  })
})

describe('buildAgenda', () => {
  const ev: CalEvent = { id: 'e', title: 'Dentista', start: '2026-11-17T18:00:00', end: '2026-11-17T19:00:00', allDay: false } as CalEvent
  const a = buildAgenda({
    tasks: [
      task({ title: 'hoy' }),
      task({ title: 'hecha hoy', done_at: '2026-11-16T10:00:00Z' }),
      task({ title: 'vieja', date: '2026-11-10' }),
      task({ title: 'bandeja', date: null }),
      task({ title: 'futura hecha', date: '2026-11-18', done_at: '2026-11-15T10:00:00Z' }),
    ],
    events: [ev],
    contacts: [],
    today: T,
    days: 7,
  })
  it('separa vencidas y bandeja', () => {
    expect(a.overdue.map((t) => t.title)).toEqual(['vieja'])
    expect(a.undated.map((t) => t.title)).toEqual(['bandeja'])
  })
  it('hoy siempre, con las hechas; días futuros solo con algo pendiente', () => {
    expect(a.days.map((d) => d.date)).toEqual(['2026-11-16', '2026-11-17'])
    expect(a.days[0].entries).toHaveLength(2)
    expect(a.days[1].entries[0]).toMatchObject({ kind: 'event', time: '18:00' })
  })
})

describe('agendaSummary', () => {
  it('cuenta pendientes de hoy, vencidas y hechas hoy', () => {
    expect(agendaSummary([task({}), task({ date: '2026-11-01' }), task({ done_at: '2026-11-16T09:00:00' })], T)).toEqual({ today: 1, overdue: 1, doneToday: 1 })
  })
})
