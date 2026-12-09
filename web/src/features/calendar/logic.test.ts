import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ISODate } from '../../types/db'
import {
  coversWholeDay,
  eventDays,
  eventsByDay,
  formFromEvent,
  formSpanDays,
  formToInput,
  layoutDay,
  localIso,
  monthGrid,
  parseQuick,
  shiftStart,
  timeLabel,
  type CalEvent,
  type EventForm,
} from './logic'

const ev = (over: Partial<CalEvent>): CalEvent => ({
  id: 'e',
  title: 'X',
  start: '2026-11-20',
  end: '2026-11-21',
  allDay: true,
  location: null,
  description: null,
  link: null,
  recurring: false,
  colorId: null,
  ...over,
})

describe('monthGrid', () => {
  it('noviembre 2026 (empieza en domingo): desde el lunes 26-oct, 6 semanas', () => {
    const g = monthGrid(2026, 10)
    expect(g[0]).toBe('2026-10-26')
    expect(g).toHaveLength(42)
    expect(g[g.length - 1]).toBe('2026-12-06')
  })
  it('febrero 2027 que empieza en lunes', () => {
    const g = monthGrid(2027, 1)
    expect(g[0]).toBe('2027-02-01')
    expect(g).toHaveLength(28)
  })
})

describe('eventDays', () => {
  it('día entero: end exclusivo', () => {
    expect(eventDays(ev({ start: '2026-11-20', end: '2026-11-23' }))).toEqual(['2026-11-20', '2026-11-21', '2026-11-22'])
  })
  it('con hora que acaba a medianoche no ocupa el día siguiente', () => {
    const s = localIso('2026-11-20' as ISODate, '22:00')
    const e = localIso('2026-11-21' as ISODate, '00:00')
    expect(eventDays(ev({ allDay: false, start: s, end: e }))).toEqual(['2026-11-20'])
  })
})

describe('eventsByDay', () => {
  it('día entero primero y luego por hora', () => {
    const a = ev({ id: 'a', allDay: false, start: localIso('2026-11-20' as ISODate, '18:00'), end: localIso('2026-11-20' as ISODate, '19:00') })
    const b = ev({ id: 'b', allDay: false, start: localIso('2026-11-20' as ISODate, '09:00'), end: localIso('2026-11-20' as ISODate, '10:00') })
    const c = ev({ id: 'c' })
    expect(eventsByDay([a, b, c]).get('2026-11-20' as ISODate)?.map((e) => e.id)).toEqual(['c', 'b', 'a'])
  })
})

describe('formulario', () => {
  it('ida y vuelta de un evento con hora', () => {
    const e = ev({ allDay: false, start: localIso('2026-11-20' as ISODate, '10:30'), end: localIso('2026-11-20' as ISODate, '12:00') })
    const f = formFromEvent(e)
    expect(f).toMatchObject({ date: '2026-11-20', startTime: '10:30', endTime: '12:00', allDay: false })
    expect(formToInput(f)).toMatchObject({ allDay: false, start: e.start, end: e.end })
  })
  it('día entero: el último día incluido pasa a end exclusivo', () => {
    const f = formFromEvent(ev({ start: '2026-11-20', end: '2026-11-22' }))
    expect(f.endDate).toBe('2026-11-21')
    expect(formToInput(f)).toMatchObject({ start: '2026-11-20', end: '2026-11-22' })
  })
  it('errores: sin título, fin antes que inicio', () => {
    const base = formFromEvent(ev({ allDay: false, start: localIso('2026-11-20' as ISODate, '10:00'), end: localIso('2026-11-20' as ISODate, '11:00') }))
    expect(typeof formToInput({ ...base, title: ' ' })).toBe('string')
    expect(typeof formToInput({ ...base, endTime: '09:00' })).toBe('string')
    expect(typeof formToInput({ ...base, endDate: '2026-11-19' as ISODate })).toBe('string')
  })
  it('evento con hora de varios días: fin otro día y etiqueta Día n/N', () => {
    const base = formFromEvent(ev({ allDay: false, start: localIso('2026-11-20' as ISODate, '10:00'), end: localIso('2026-11-20' as ISODate, '11:00') }))
    const input = formToInput({ ...base, endDate: '2026-11-22' as ISODate, endTime: '18:00' })
    expect(input).toMatchObject({ allDay: false, start: localIso('2026-11-20' as ISODate, '10:00'), end: localIso('2026-11-22' as ISODate, '18:00') })
    const e = ev({ allDay: false, ...(input as { start: string; end: string }) })
    expect(eventDays(e)).toEqual(['2026-11-20', '2026-11-21', '2026-11-22'])
    expect(timeLabel(e, '2026-11-20' as ISODate)).toBe('Día 1/3 · 10:00 →')
    expect(timeLabel(e, '2026-11-21' as ISODate)).toBe('Día 2/3')
    expect(timeLabel(e, '2026-11-22' as ISODate)).toBe('Día 3/3 · → 18:00')
    expect(timeLabel(ev({ start: '2026-11-20', end: '2026-11-22' }), '2026-11-21' as ISODate)).toBe('Día 2/2')
  })
  it('timeLabel', () => {
    const e = ev({ allDay: false, start: localIso('2026-11-20' as ISODate, '10:00'), end: localIso('2026-11-20' as ISODate, '11:30') })
    expect(timeLabel(e, '2026-11-20' as ISODate)).toBe('10:00 – 11:30')
    expect(timeLabel(ev({}), '2026-11-20' as ISODate)).toBe('Todo el día')
  })
})

describe('parseQuick', () => {
  const today = '2026-11-15' as ISODate // domingo
  it('mañana 18:00 dentista', () => {
    expect(parseQuick('mañana 18:00 dentista', today, today)).toMatchObject({
      title: 'Dentista', date: '2026-11-16', allDay: false, startTime: '18:00', endTime: '19:00',
    })
  })
  it('rango y día de la semana', () => {
    expect(parseQuick('el viernes 9.30-11h reunión equipo', today, today)).toMatchObject({
      title: 'Reunión equipo', date: '2026-11-20', startTime: '09:30', endTime: '11:00',
    })
  })
  it('"a las 7" y pasado mañana', () => {
    expect(parseQuick('cena con Ana pasado mañana a las 21', today, today)).toMatchObject({
      title: 'Cena con Ana', date: '2026-11-17', startTime: '21:00',
    })
  })
  it('sin hora = todo el día en el día base; fecha dd/mm', () => {
    expect(parseQuick('cumple de Lucía 24/12', today, today)).toMatchObject({ title: 'Cumple de Lucía', date: '2026-12-24', allDay: true })
    expect(parseQuick('vacaciones', '2026-11-20' as ISODate, today)).toMatchObject({ date: '2026-11-20', allDay: true })
  })
  it('números sueltos se quedan en el título', () => {
    expect(parseQuick('comprar 3 libros', today, today)?.title).toBe('Comprar 3 libros')
  })
  it('sin título devuelve null', () => {
    expect(parseQuick('mañana 18:00', today, today)).toBeNull()
  })
})

describe('parseQuick: casos límite', () => {
  const today = '2026-11-15' as ISODate
  it('rango que cruza la medianoche acaba al día siguiente', () => {
    const f = parseQuick('mañana 22-1 fiesta', today, today)
    expect(f).toMatchObject({ title: 'Fiesta', date: '2026-11-16', endDate: '2026-11-17', startTime: '22:00', endTime: '01:00' })
    expect(typeof formToInput(f as EventForm)).toBe('object')
  })
  it('"el 24/12" y "a las 9.30-11h" no dejan relleno en el título', () => {
    expect(parseQuick('el 24/12 cena', today, today)).toMatchObject({ title: 'Cena', date: '2026-12-24', allDay: true })
    expect(parseQuick('reunión a las 9.30-11h', today, today)).toMatchObject({ title: 'Reunión', startTime: '09:30', endTime: '11:00' })
  })
  it('fechas imposibles se quedan en el título', () => {
    expect(parseQuick('31/2 algo', today, today)).toMatchObject({ title: '31/2 algo', date: today })
    expect(parseQuick('29/2/28 bisiesto', today, today)).toMatchObject({ date: '2028-02-29' })
  })
})

describe('eventos largos y días intermedios', () => {
  const long = ev({ start: '2026-09-01', end: '2027-01-01' }) // 1-sep a 31-dic
  it('un evento de meses aparece en los meses posteriores (recorte a la rejilla)', () => {
    const grid = monthGrid(2026, 10)
    const clip = { from: grid[0], to: grid[grid.length - 1] }
    const days = eventDays(long, clip)
    expect(days[0]).toBe('2026-10-26')
    expect(days).toHaveLength(42)
    const m = eventsByDay([long], clip)
    expect(m.get('2026-11-30' as ISODate)?.[0].id).toBe('e')
    expect(timeLabel(long, '2026-11-30' as ISODate)).toBe('Día 91/122')
  })
  it('fuera del recorte no devuelve días', () => {
    expect(eventDays(ev({}), { from: '2026-12-01' as ISODate, to: '2026-12-31' as ISODate })).toEqual([])
  })
  it('coversWholeDay: solo los días intermedios de un evento con hora', () => {
    const two = ev({ allDay: false, start: localIso('2026-11-20' as ISODate, '20:00'), end: localIso('2026-11-21' as ISODate, '10:00') })
    expect(coversWholeDay(two, '2026-11-20' as ISODate)).toBe(false)
    expect(coversWholeDay(two, '2026-11-21' as ISODate)).toBe(false)
    const three = ev({ allDay: false, start: localIso('2026-11-20' as ISODate, '20:00'), end: localIso('2026-11-22' as ISODate, '10:00') })
    expect(coversWholeDay(three, '2026-11-20' as ISODate)).toBe(false)
    expect(coversWholeDay(three, '2026-11-21' as ISODate)).toBe(true)
    expect(coversWholeDay(three, '2026-11-22' as ISODate)).toBe(false)
    expect(coversWholeDay(ev({}), '2026-11-20' as ISODate)).toBe(true)
  })
  it('formSpanDays', () => {
    expect(formSpanDays({ date: '2026-11-20' as ISODate, endDate: '2026-11-20' as ISODate })).toBe(1)
    expect(formSpanDays({ date: '2026-11-20' as ISODate, endDate: '2026-11-26' as ISODate })).toBe(7)
    expect(formSpanDays({ date: '2026-11-20' as ISODate, endDate: '2026-11-19' as ISODate })).toBe(1)
  })
  it('timeLabel: un evento que acaba a medianoche es de un solo día', () => {
    const e = ev({ allDay: false, start: localIso('2026-11-20' as ISODate, '22:00'), end: localIso('2026-11-21' as ISODate, '00:00') })
    expect(timeLabel(e, '2026-11-20' as ISODate)).toBe('22:00 – 00:00')
  })
})

describe('shiftStart', () => {
  const base: EventForm = {
    title: 'X', allDay: false, date: '2026-11-20' as ISODate, endDate: '2026-11-20' as ISODate,
    startTime: '10:00', endTime: '11:00', location: '', description: '', colorId: null,
  }
  it('mantiene la duración al mover el inicio', () => {
    expect(shiftStart(base, '15:00')).toMatchObject({ startTime: '15:00', endTime: '16:00', endDate: '2026-11-20' })
    expect(shiftStart({ ...base, endTime: '11:30' }, '09:15')).toMatchObject({ endTime: '10:45' })
  })
  it('si cruza la medianoche, el fin pasa al día siguiente', () => {
    expect(shiftStart(base, '23:30')).toMatchObject({ endDate: '2026-11-21', endTime: '00:30' })
  })
  it('con un fin inválido usa una hora', () => {
    expect(shiftStart({ ...base, endTime: '09:00' }, '12:00')).toMatchObject({ endTime: '13:00' })
  })
})

describe('layoutDay', () => {
  const day = '2026-11-20' as ISODate
  const at = (id: string, s: string, e: string) => ev({ id, allDay: false, start: localIso(day, s), end: localIso(day, e) })
  it('solo los eventos que se solapan comparten columnas', () => {
    const blocks = layoutDay([at('a', '09:00', '10:00'), at('b', '09:30', '10:30'), at('c', '15:00', '16:00')], day)
    const by = Object.fromEntries(blocks.map((b) => [b.e.id, b]))
    expect(by.a).toMatchObject({ s: 540, en: 600, col: 0, cols: 2 })
    expect(by.b).toMatchObject({ s: 570, en: 630, col: 1, cols: 2 })
    expect(by.c).toMatchObject({ s: 900, en: 960, col: 0, cols: 1 })
  })
  it('reutiliza columnas dentro del grupo', () => {
    const blocks = layoutDay([at('a', '09:00', '12:00'), at('b', '09:30', '10:00'), at('c', '10:00', '11:00')], day)
    const by = Object.fromEntries(blocks.map((b) => [b.e.id, b]))
    expect(by.c.col).toBe(1)
    expect(blocks.every((b) => b.cols === 2)).toBe(true)
  })
  it('recorta eventos que empiezan antes o acaban después del día', () => {
    const e = ev({ id: 'x', allDay: false, start: localIso('2026-11-19' as ISODate, '22:00'), end: localIso('2026-11-21' as ISODate, '02:00') })
    expect(layoutDay([e], day)[0]).toMatchObject({ s: 0, en: 1440 })
    const late = ev({ id: 'y', allDay: false, start: localIso(day, '23:50'), end: localIso('2026-11-21' as ISODate, '00:00') })
    expect(layoutDay([late], day)[0]).toMatchObject({ s: 1420, en: 1440 })
  })
})

describe('cambio de hora (Europe/Madrid)', () => {
  // Node relee TZ al cambiarla; el tsconfig de la app no incluye los tipos de Node.
  const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
  const prevTz = env.TZ
  beforeAll(() => {
    env.TZ = 'Europe/Madrid'
  })
  afterAll(() => {
    if (prevTz === undefined) delete env.TZ
    else env.TZ = prevTz
  })
  it('localIso usa el desfase de esa fecha', () => {
    expect(localIso('2026-10-24' as ISODate, '10:00')).toBe('2026-10-24T10:00:00+02:00')
    expect(localIso('2026-10-25' as ISODate, '10:00')).toBe('2026-10-25T10:00:00+01:00')
  })
  it('la línea de tiempo usa la hora de reloj en el día de 25 h', () => {
    const day = '2026-10-25' as ISODate
    const e = ev({ allDay: false, start: localIso(day, '10:00'), end: localIso(day, '11:00') })
    expect(layoutDay([e], day)[0]).toMatchObject({ s: 600, en: 660 })
  })
})
