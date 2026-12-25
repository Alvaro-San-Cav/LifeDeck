import { describe, expect, it } from 'vitest'
import { creatineSaturation, fmtMinute, kindHistory, patterns, relChange, supplementDetail } from './analytics'
import { addDays } from '../../lib/dates'
import { quickPicks, type IntakeLog, type Substance } from './logic'

const today = '2026-11-18' // miércoles
let n = 0
const at = (date: string, hhmm = '09:00') => new Date(`${date}T${hhmm}`).toISOString()
const row = (substance: Substance, kind: string, date: string, hhmm = '09:00', amount = 1): IntakeLog => ({
  id: String(++n),
  substance,
  kind,
  amount,
  taken_at: at(date, hhmm),
})

describe('patterns', () => {
  it('no cuenta como ceros los días antes del primer registro', () => {
    const logs = [row('caffeine', 'coffee', today, '08:00', 95), row('caffeine', 'coffee', addDays(today, -1), '16:30', 95)]
    const p = patterns(logs, 'caffeine', today)
    expect(p.span).toBe(2)
    expect(p.from).toBe(addDays(today, -1))
    expect(p.weekday[2]).toBe(95) // miércoles
    expect(p.weekday[1]).toBe(95) // martes
    expect(p.weekday[0]).toBeNull()
    expect(p.hours[8]).toBe(95)
    expect(p.hours[16]).toBe(95)
    expect(p.perActiveDay).toBe(95)
    expect(p.last30).toEqual({ total: 190, daysWith: 2 })
    expect(p.prev30).toBeNull()
  })

  it('compara con los 30 días anteriores cuando el registro llega', () => {
    const logs = [row('nicotine', 'cigarette', today), row('nicotine', 'cigarette', addDays(today, -40)), row('nicotine', 'cigarette', addDays(today, -45)), row('nicotine', 'cigarette', addDays(today, -70))]
    const p = patterns(logs, 'nicotine', today)
    expect(p.last30).toEqual({ total: 1, daysWith: 1 })
    expect(p.prev30).toEqual({ total: 2, daysWith: 2 })
    expect(relChange(p.last30.total, p.prev30!.total)).toBe(-0.5)
    expect(relChange(3, 0)).toBeNull()
  })
})

describe('supplementDetail', () => {
  it('constancia desde el primer día, hoy pendiente no es fallo, rachas y hora habitual', () => {
    const logs = [
      row('supplement', 'creatine', addDays(today, -4), '08:00'),
      row('supplement', 'creatine', addDays(today, -3), '09:00'),
      row('supplement', 'creatine', addDays(today, -3), '21:00'), // segunda del día: no tuerce la hora
      row('supplement', 'creatine', addDays(today, -1), '10:00'),
    ]
    const d = supplementDetail(logs, 'creatine', today)!
    expect(d.since).toBe(addDays(today, -4))
    expect(d.d7).toEqual({ rate: 3 / 4, taken: 3, possible: 4 })
    expect(d.best).toBe(2)
    expect(fmtMinute(d.usualMin!)).toBe('09:00')
    expect(Math.round(d.spreadMin!)).toBe(49)
    expect(d.last30.slice(-5)).toEqual([true, true, false, true, false])
    expect(d.last30[0]).toBeNull()
    expect(supplementDetail(logs, 'omega3', today)).toBeNull()
  })
})

describe('creatineSaturation', () => {
  it('sube con la toma diaria y baja sin ella', () => {
    const daily = Array.from({ length: 28 }, (_, i) => row('supplement', 'creatine', addDays(today, -i)))
    const full = creatineSaturation(daily, today)!
    expect(full.level).toBeGreaterThan(0.9)
    expect(full.daysTo90).toBe(0)
    const start = creatineSaturation([row('supplement', 'creatine', today)], today)!
    expect(start.level).toBeCloseTo(0.1)
    expect(start.daysTo90).toBe(21)
    const lapsed = creatineSaturation(daily.slice(10), today)!
    expect(lapsed.level).toBeLessThan(full.level)
    expect(creatineSaturation([], today)).toBeNull()
  })
})

describe('quickPicks', () => {
  it('suplementos pendientes primero, luego lo más frecuente, y los ya tomados al final', () => {
    const logs = [
      row('caffeine', 'coffee', today, '08:00', 95),
      row('caffeine', 'coffee', addDays(today, -1), '08:00', 95),
      row('caffeine', 'espresso', addDays(today, -2), '08:00', 65),
      row('supplement', 'omega3', addDays(today, -1)),
      row('supplement', 'creatine', today),
      row('alcohol', 'beer_m', addDays(today, -40), '21:00', 13),
      row('caffeine', 'inventado', today),
    ]
    const p = quickPicks(logs, today)
    expect(p.map((x) => x.kind)).toEqual(['omega3', 'coffee', 'espresso', 'creatine'])
    expect(p[3].doneToday).toBe(true)
    expect(p[0].doneToday).toBe(false)
    expect(quickPicks(logs, today, 2)).toHaveLength(2)
  })
})

describe('kindHistory', () => {
  it('reparte cada día por tipo y distingue «nada» de «aún no lo apuntabas»', () => {
    const logs = [
      row('caffeine', 'coffee', today, '08:00', 95),
      row('caffeine', 'coffee', today, '12:00', 95),
      row('caffeine', 'tea', today, '17:00', 40),
      row('caffeine', 'tea', addDays(today, -2), '23:30', 40), // cuenta en su día local
      row('alcohol', 'beer_m', today, '20:00', 13),
    ]
    const h = kindHistory(logs, 'caffeine', today, 5)
    expect(h.days.map((d) => d.value)).toEqual([null, null, 40, 0, 230])
    expect(h.days[4].parts).toEqual([
      { kind: 'coffee', value: 190, count: 2 },
      { kind: 'tea', value: 40, count: 1 },
    ])
    expect(h.kinds.map((k) => [k.kind, k.count])).toEqual([
      ['coffee', 2],
      ['tea', 2],
    ])
  })
})
