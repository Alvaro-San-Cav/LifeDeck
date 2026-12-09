import type { CalEvent } from '../../calendar/logic'
import { compactDuration, dayTag, eventsOn, monthTag, nextEvent, rateTag, shares, signalLabel, staleTag, statusClock, weekRange } from './logic'

function ev(over: Partial<CalEvent>): CalEvent {
  return {
    id: 'e',
    title: 'Evento',
    start: '',
    end: '',
    allDay: false,
    location: null,
    description: null,
    link: null,
    recurring: false,
    colorId: null,
    ...over,
  }
}

/** ISO de una hora local del día dado. */
const at = (date: string, hh: number, mm = 0) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, hh, mm).toISOString()
}

describe('hub/logic', () => {
  it('staleTag: hoy sin sufijo, ayer y hace N días (no «ayer» para todo)', () => {
    expect(staleTag('2026-11-19', '2026-11-19')).toBe('')
    expect(staleTag('2026-11-18', '2026-11-19')).toBe(' · AYER')
    expect(staleTag('2026-11-15', '2026-11-19')).toBe(' · HACE 4 D')
  })
  it('signalLabel: «AHORA EN» solo con señal reciente; la vieja va como última señal y fechada', () => {
    expect(signalLabel('Casa', true, '2026-11-19', '2026-11-19')).toBe('AHORA EN CASA')
    expect(signalLabel(null, true, '2026-11-19', '2026-11-19')).toBe('ÚLTIMA SEÑAL')
    // Overland dejó de enviar hace 3 días: no es «ahora».
    expect(signalLabel('Casa', false, '2026-11-16', '2026-11-19')).toBe('ÚLTIMA SEÑAL EN CASA · HACE 3 D')
    expect(signalLabel('Casa', false, '2026-11-18', '2026-11-19')).toBe('ÚLTIMA SEÑAL EN CASA · AYER')
    // De hoy pero de hace más de 6 h: sin fecha, basta la hora.
    expect(signalLabel('Casa', false, '2026-11-19', '2026-11-19')).toBe('ÚLTIMA SEÑAL EN CASA')
    expect(signalLabel(null, false, '2026-11-16', '2026-11-19')).toBe('ÚLTIMA SEÑAL · HACE 3 D')
  })
  it('rateTag: porcentaje es-ES con espacio y «−» tipográfico', () => {
    expect(rateTag(0.25)).toBe('25 %')
    expect(rateTag(-0.12)).toBe('−12 %')
    expect(rateTag(0)).toBe('0 %')
    expect(rateTag(null)).toBe('—')
  })
  it('weekRange de 1 día: medianoche a medianoche local', () => {
    const r = weekRange('2026-03-29', 1)
    expect(new Date(r.from).getDate()).toBe(29)
    expect(new Date(r.to).getDate()).toBe(30)
    expect(new Date(r.to).getHours()).toBe(0)
  })
  it('statusClock: dd.mm.yy HH:MM local', () => {
    expect(statusClock(new Date(2026, 10, 16, 14, 32))).toBe('16.11.26 14:32')
    expect(statusClock(new Date(2027, 0, 5, 9, 3))).toBe('05.01.27 09:03')
  })

  it('dayTag y monthTag', () => {
    expect(dayTag('2026-11-16', '2026-11-16')).toBe('HOY')
    expect(dayTag('2026-11-17', '2026-11-16')).toBe('MAÑ')
    expect(dayTag('2026-11-19', '2026-11-16')).toBe('JUE')
    expect(monthTag('2026-11')).toBe('NOV')
  })

  it('weekRange cubre 7 días desde la medianoche local', () => {
    const r = weekRange('2026-11-16')
    expect(new Date(r.from).getDate()).toBe(16)
    expect(new Date(r.from).getHours()).toBe(0)
    expect(new Date(r.to).getDate()).toBe(23)
  })

  it('nextEvent: el próximo, con "+N hoy"', () => {
    const today = '2026-11-16'
    const now = new Date(2026, 10, 16, 9, 0)
    const events = [
      ev({ id: 'past', title: 'Pasado', start: at(today, 7), end: at(today, 8) }),
      ev({ id: 'b', title: 'Reunión', start: at(today, 10), end: at(today, 11) }),
      ev({ id: 'c', title: 'Cena', start: at(today, 21), end: at(today, 22) }),
    ]
    const n = nextEvent(events, now, today)
    expect(n?.event.id).toBe('b')
    expect(n?.when).toBe('HOY 10:00')
    // Hoy hay 3 (incluido el pasado); se muestra uno → +2.
    expect(n?.moreToday).toBe(2)
    expect(eventsOn(events, today)).toBe(3)
  })

  it('nextEvent: en curso = AHORA; día entero futuro = TODO EL DÍA; sin eventos = null', () => {
    const today = '2026-11-16'
    const now = new Date(2026, 10, 16, 10, 30)
    expect(nextEvent([ev({ start: at(today, 10), end: at(today, 11) })], now, today)?.when).toBe('HOY AHORA')
    expect(nextEvent([ev({ allDay: true, start: '2026-11-19', end: '2026-11-20' })], now, today)?.when).toBe('JUE TODO EL DÍA')
    expect(nextEvent([ev({ start: at('2026-11-17', 9, 30), end: at('2026-11-17', 10) })], now, today)?.when).toBe('MAÑ 09:30')
    expect(nextEvent([], now, today)).toBeNull()
  })

  it('compactDuration y shares', () => {
    expect(compactDuration(452)).toBe('7h32')
    expect(compactDuration(45)).toBe('0h45')
    expect(compactDuration(null)).toBe('--')
    expect(shares([1, 1, 2])).toEqual([0.25, 0.25, 0.5])
    expect(shares([0, 0])).toEqual([0, 0])
  })
})
