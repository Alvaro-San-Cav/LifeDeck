import { describe, expect, it } from 'vitest'
import { briefing, type BriefInput } from './briefingLogic'

const day = new Date(2026, 10, 18).getTime()
const H = 3600_000
const empty: BriefInput = { now: day + 9 * H, sleep: null, ready: null, work: null, events: null, weather: null, contact: null }

describe('parte del día', () => {
  it('sin datos, nada', () => {
    expect(briefing(empty)).toEqual([])
  })
  it('sueño frente al objetivo', () => {
    const [l] = briefing({ ...empty, sleep: { minutes: 400, score: 71, targetHours: 8 } })
    expect(l).toMatchObject({ key: 'sleep', tone: 'bad', text: 'Dormiste 6 h 40 (−1 h 20 de tu objetivo) · nota 71' })
    expect(briefing({ ...empty, sleep: { minutes: 485, score: null, targetHours: 8 } })[0].text).toBe('Dormiste 8 h 05 (justo tu objetivo)')
  })
  it('agenda: solo lo que queda, el próximo primero', () => {
    const events = [
      { title: 'Daily', start: day + 8 * H, end: day + 8.5 * H },
      { title: 'Comida con Ana', start: day + 14 * H, end: day + 15 * H },
      { title: 'Revisión', start: day + 11 * H, end: day + 12 * H },
    ]
    expect(briefing({ ...empty, events })[0].text).toBe('2 eventos · a las 11:00 «Revisión»')
    expect(briefing({ ...empty, events: [] })[0].text).toBe('Agenda libre el resto del día')
  })
  it('tiempo y contacto, sin hueco para salir', () => {
    const lines = briefing({
      ...empty,
      ready: { score: 30, title: 'Descansa', level: 'rest' },
      weather: { max: 14.4, min: 6, rainAt: day + 18 * H },
      contact: { name: 'Ana', sinceDays: 40, more: 2 },
    })
    expect(lines.map((l) => l.key)).toEqual(['ready', 'weather', 'contact'])
    expect(lines[1].text).toBe('14° / 6° · lluvia a las 18 h')
    expect(lines[2].text).toBe('Escribe a Ana (hace 40 días) y 2 más')
  })
  it('suplementos pendientes: solo si falta alguno, tras recuperación', () => {
    expect(briefing({ ...empty, pending: [] })).toEqual([])
    expect(briefing({ ...empty, pending: ['Creatina'] })[0]).toMatchObject({ key: 'pending', tone: 'warn', to: '/consumo', text: 'Te falta tomar creatina' })
    const lines = briefing({ ...empty, ready: { score: 60, title: 'Normal', level: 'normal' }, pending: ['Creatina', 'Omega-3', 'Vitamina D'] })
    expect(lines.map((l) => l.key)).toEqual(['ready', 'pending'])
    expect(lines[1].text).toBe('Te falta tomar creatina, omega-3 y vitamina D')
  })
  it('contacto: singular y sin apuntar', () => {
    expect(briefing({ ...empty, contact: { name: 'Luis', sinceDays: 1, more: 0 } })[0].text).toBe('Escribe a Luis (hace 1 día)')
    expect(briefing({ ...empty, contact: { name: 'Luis', sinceDays: null, more: 0 } })[0].text).toBe('Escribe a Luis (sin apuntar)')
  })
  it('trabajo: dentro, festivo y terminado', () => {
    const busy = [
      { start: day + 9 * H, end: day + 14 * H },
      { start: day + 15 * H, end: day + 18 * H },
    ]
    expect(briefing({ ...empty, now: day + 16 * H, work: { busy, off: null } })[0].text).toBe('Trabajando · acabas a las 18:00 (quedan 2 h 00)')
    expect(briefing({ ...empty, now: day + 14.5 * H, work: { busy, off: null } })[0].text).toBe('Trabajo a las 15:00 · hasta las 18:00')
    expect(briefing({ ...empty, now: day + 19 * H, work: { busy, off: null } })[0].text).toBe('Jornada terminada a las 18:00')
    expect(briefing({ ...empty, work: { busy: [], off: 'Festivo · San Isidro' } })[0].text).toBe('Festivo · San Isidro: hoy no trabajas')
  })
})

describe('briefing · zona', () => {
  it('pinta las horas en la zona pedida (el widget corre en UTC)', () => {
    const end = Date.parse('2026-12-01T16:00:00Z') // 17:00 en Madrid
    const lines = briefing({
      now: end + 3_600_000,
      tz: 'Europe/Madrid',
      sleep: null,
      ready: null,
      work: { busy: [{ start: end - 8 * 3_600_000, end }], off: null },
      events: null,
      weather: { max: 11, min: 2, rainAt: Date.parse('2026-12-01T19:00:00Z') },
      contact: null,
    })
    expect(lines.find((l) => l.key === 'work')?.text).toBe('Jornada terminada a las 17:00')
    expect(lines.find((l) => l.key === 'weather')?.text).toBe('11° / 2° · lluvia a las 20 h')
  })
})
