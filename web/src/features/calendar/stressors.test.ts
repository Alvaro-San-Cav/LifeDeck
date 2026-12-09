import { describe, expect, it } from 'vitest'
import { eventKey, eventsHr, tensionPeak, topStressors, type HrSample, type Span } from './stressors'

const at = (d: string, hm: string) => new Date(`${d}T${hm}`).getTime()

/** Un día de pulso a 60 con tramos a otras pulsaciones cada 2 min. */
function day(d: string, bumps: { from: string; to: string; bpm: number }[] = []): HrSample[] {
  const out: HrSample[] = []
  for (let t = at(d, '07:00'); t < at(d, '23:00'); t += 2 * 60_000) {
    const b = bumps.find((x) => t >= at(d, x.from) && t < at(d, x.to))
    out.push({ t, bpm: b?.bpm ?? 60 })
  }
  return out
}

describe('estresores de la agenda', () => {
  it('agrupa títulos parecidos', () => {
    expect(eventKey('Daily 12/11')).toBe('daily')
    expect(eventKey('Revisión  con Jefe!')).toBe('revision con jefe')
  })

  it('mide cada evento contra el pulso tranquilo del día', () => {
    const hr = day('2026-11-16', [{ from: '10:00', to: '11:00', bpm: 78 }])
    const ev: Span[] = [
      { title: 'Revisión trimestral', start: at('2026-11-16', '10:00'), end: at('2026-11-16', '11:00') },
      { title: 'Café', start: at('2026-11-16', '16:00'), end: at('2026-11-16', '16:30') },
    ]
    const r = eventsHr(hr, ev, [])
    expect(r.map((e) => [e.title, e.delta])).toEqual([
      ['Revisión trimestral', 18],
      ['Café', 0],
    ])
  })

  it('ignora entrenos, la media hora siguiente y eventos sin datos', () => {
    const hr = day('2026-11-16', [{ from: '18:00', to: '19:30', bpm: 150 }]).filter((s) => s.t < at('2026-11-16', '20:00') || s.t > at('2026-11-16', '21:00'))
    const ev: Span[] = [
      { title: 'Cena', start: at('2026-11-16', '19:00'), end: at('2026-11-16', '19:30') },
      { title: 'Sin reloj', start: at('2026-11-16', '20:00'), end: at('2026-11-16', '21:00') },
    ]
    const w: Span[] = [{ title: 'run', start: at('2026-11-16', '18:00'), end: at('2026-11-16', '19:00') }]
    expect(eventsHr(hr, ev, w)).toEqual([])
  })

  it('ordena tipos de evento por cuánto suben el pulso', () => {
    const r = topStressors([
      { title: 'Daily', start: 1, end: 2, avg: 70, peak: 80, delta: 8 },
      { title: 'Daily 2', start: 3, end: 4, avg: 72, peak: 85, delta: 12 },
      { title: '1:1 jefe', start: 5, end: 6, avg: 90, peak: 104, delta: 25 },
      { title: 'Comida', start: 7, end: 8, avg: 61, peak: 66, delta: 1 },
    ])
    expect(r.map((s) => [s.title, s.count, s.delta, s.peak])).toEqual([
      ['1:1 jefe', 1, 25, 104],
      ['Daily 2', 2, 10, 85],
    ])
  })

  it('pico de tensión de la semana con el evento en curso', () => {
    const hr = [
      ...day('2026-11-16', [{ from: '12:00', to: '12:20', bpm: 95 }]),
      ...day('2026-11-17', [{ from: '09:00', to: '09:30', bpm: 80 }]),
    ]
    const ev: Span[] = [{ title: 'Presentación', start: at('2026-11-16', '11:55'), end: at('2026-11-16', '12:30') }]
    const p = tensionPeak(hr, ev, [])!
    expect(p.event).toBe('Presentación')
    expect(p.delta).toBe(35)
    expect(new Date(p.start).getHours()).toBe(12)
  })

  it('sin pico claro no dice nada', () => {
    expect(tensionPeak(day('2026-11-16', [{ from: '12:00', to: '12:20', bpm: 66 }]), [], [])).toBeNull()
  })
})
