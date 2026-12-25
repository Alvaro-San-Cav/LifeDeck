import { describe, expect, it } from 'vitest'
import {
  atTime,
  bacAt,
  byDay,
  caffeineActive,
  caffeineBedTone,
  caffeineCutoff,
  caffeineWindow,
  daysWithout,
  ethanolG,
  fmtAgo,
  fmtBac,
  fmtDay,
  fmtMg,
  fmtUbe,
  fromLocalInput,
  toLocalInput,
  lastTaken,
  nextBedtime,
  soberAt,
  supplementStatus,
  UNITS,
  type IntakeLog,
  type Substance,
} from './logic'

const H = 3_600_000
const day = new Date(2026, 10, 18).getTime()
let n = 0
const log = (substance: Substance, amount: number, t: number): IntakeLog => ({
  id: String(++n),
  substance,
  kind: 'x',
  amount,
  taken_at: new Date(t).toISOString(),
})

describe('catálogo', () => {
  it('gramos de alcohol puro por bebida', () => {
    expect(ethanolG(330, 5)).toBe(13)
    expect(ethanolG(50, 40)).toBe(15.8)
  })
  it('tipos únicos por sustancia', () => {
    for (const units of Object.values(UNITS)) expect(new Set(units.map((u) => u.kind)).size).toBe(units.length)
  })
})

describe('cafeína activa', () => {
  it('se reduce a la mitad cada 5 h y suma tomas', () => {
    const logs = [log('caffeine', 100, day + 8 * H)]
    expect(caffeineActive(logs, day + 8 * H)).toBe(100)
    expect(caffeineActive(logs, day + 13 * H)).toBeCloseTo(50)
    expect(caffeineActive(logs, day + 18 * H)).toBeCloseTo(25)
    expect(caffeineActive([...logs, log('caffeine', 100, day + 13 * H)], day + 13 * H)).toBeCloseTo(150)
  })
  it('ignora tomas futuras y otras sustancias', () => {
    expect(caffeineActive([log('caffeine', 100, day + 10 * H), log('alcohol', 13, day + 7 * H)], day + 9 * H)).toBe(0)
  })
  it('tono al acostarte', () => {
    expect([10, 60, 120].map(caffeineBedTone)).toEqual(['ok', 'warn', 'bad'])
  })
  it('hora límite del último café', () => {
    const bed = day + 23 * H
    // 95 mg → 50 mg tarda 5·log2(95/50) ≈ 4,63 h
    expect(caffeineCutoff([], day + 9 * H, bed)! / H).toBeCloseTo((bed - 4.63 * H) / H, 1)
    // Ya vas por encima del límite: no cabe otro.
    expect(caffeineCutoff([log('caffeine', 300, day + 20 * H)], day + 21 * H, bed)).toBeNull()
    // La hora límite ya pasó.
    expect(caffeineCutoff([], day + 22 * H, bed)).toBeNull()
    // Una dosis pequeña cabe hasta la hora de dormir.
    expect(caffeineCutoff([], day + 9 * H, bed, 5)).toBe(bed)
  })
})

describe('hora de acostarse', () => {
  it('esta noche, también pasada la medianoche', () => {
    expect(nextBedtime(day + 9 * H, '23:30')).toBe(day + 23.5 * H)
    expect(nextBedtime(day + 24.5 * H, '23:30')).toBe(day + 23.5 * H)
    expect(nextBedtime(day + 21 * H, '00:30')).toBe(day + 24.5 * H)
    expect(nextBedtime(day + 32 * H, '23:30')).toBe(day + 47.5 * H)
  })
})

describe('tramo de la curva de cafeína', () => {
  it('pasada la medianoche sigue desde las 06:00 de ayer, con el ahora y el dormir dentro', () => {
    // 00:30 con hora de acostarse 23:30 (hace una hora).
    const now = day + 24.5 * H
    const bed = nextBedtime(now, '23:30')
    const w = caffeineWindow(now, bed)
    expect(w).toEqual({ from: day + 6 * H, to: now + H })
    expect(w.from < bed && bed < now && now < w.to).toBe(true)
  })
  it('hora de acostarse de madrugada: antes de acostarte se ve lo tomado durante el día', () => {
    // 00:10 con hora de acostarse 01:00 (aún por llegar).
    const now = day + 24 * H + 10 * 60_000
    expect(caffeineWindow(now, nextBedtime(now, '01:00'))).toEqual({ from: day + 6 * H, to: day + 26 * H })
    // A las 14:00 la noche que se mide es la de hoy: desde las 06:00 de hoy.
    expect(caffeineWindow(day + 14 * H, nextBedtime(day + 14 * H, '01:00'))).toEqual({ from: day + 6 * H, to: day + 26 * H })
  })
  it('de día no cambia: 06:00 de hoy, o ahora si aún no han llegado', () => {
    expect(caffeineWindow(day + 9 * H, day + 23.5 * H)).toEqual({ from: day + 6 * H, to: day + 24.5 * H })
    expect(caffeineWindow(day + 5 * H, nextBedtime(day + 5 * H, '23:30')).from).toBe(day + 5 * H)
    // Hora de acostarse por la mañana (turno de noche): nunca empieza más tarde que las 06:00 de hoy.
    expect(caffeineWindow(day + 12.5 * H, nextBedtime(day + 12.5 * H, '08:00')).from).toBe(day + 6 * H)
  })
})

describe('alcohol estimado', () => {
  const body = { weightKg: 80, sex: 'male' as const }
  it('Widmark con eliminación constante', () => {
    const logs = [log('alcohol', 13, day + 20 * H)]
    // 13 / (80 · 0,68) ≈ 0,239 g/l
    expect(bacAt(logs, day + 20 * H, body)).toBeCloseTo(0.239, 3)
    expect(bacAt(logs, day + 21 * H, body)).toBeCloseTo(0.089, 3)
    expect(bacAt(logs, day + 23 * H, body)).toBe(0)
    expect(bacAt(logs, day + 19 * H, body)).toBe(0)
  })
  it('no «ahorra» eliminación entre tomas separadas', () => {
    const logs = [log('alcohol', 13, day + 12 * H), log('alcohol', 13, day + 20 * H)]
    expect(bacAt(logs, day + 20 * H, body)).toBeCloseTo(0.239, 3)
  })
  it('más bajo con más peso, más alto en mujer; sin peso, cero', () => {
    const logs = [log('alcohol', 20, day)]
    expect(bacAt(logs, day, { weightKg: 60, sex: 'female' })).toBeGreaterThan(bacAt(logs, day, { weightKg: 60, sex: 'male' }))
    expect(bacAt(logs, day, { weightKg: 0, sex: null })).toBe(0)
  })
  it('hora a la que llega a cero', () => {
    const logs = [log('alcohol', 13, day + 20 * H)]
    expect(soberAt(logs, day + 20 * H, body)! / H).toBeCloseTo((day + 20 * H) / H + 0.239 / 0.15, 1)
    expect(soberAt(logs, day + 23 * H, body)).toBeNull()
    // Quien lo elimina despacio tarda más: el rango se abre y puede quedar algo cuando la media ya dice cero.
    expect(soberAt(logs, day + 20 * H, body, 0.1)!).toBeGreaterThan(soberAt(logs, day + 20 * H, body, 0.2)!)
  })
})

describe('resúmenes', () => {
  const today = '2026-11-18'
  it('totales por día local', () => {
    const logs = [log('nicotine', 1, day + 9 * H), log('nicotine', 1, day + 22 * H), log('nicotine', 1, day - 2 * H), log('caffeine', 95, day + 9 * H)]
    const days = byDay(logs, 'nicotine', today, 3)
    expect(days.map((d) => [d.date, d.count])).toEqual([
      ['2026-11-16', 0],
      ['2026-11-17', 1],
      ['2026-11-18', 2],
    ])
  })
  it('días sin consumir y última toma', () => {
    expect(daysWithout([], 'alcohol', today)).toBeNull()
    expect(daysWithout([log('alcohol', 13, day - 50 * H)], 'alcohol', today)).toBe(3)
    expect(daysWithout([log('alcohol', 13, day + 1 * H)], 'alcohol', today)).toBe(0)
    expect(lastTaken([log('nicotine', 1, day), log('nicotine', 1, day + 5 * H)], 'nicotine', day + 6 * H)).toBe(day + 5 * H)
    expect(lastTaken([], 'nicotine', day)).toBeNull()
  })
  it('formato', () => {
    expect(fmtUbe(13)).toBe('1,3 UBE')
    expect(fmtBac(0.239)).toBe('0,24 g/l')
    expect(fmtAgo(day - 25 * 60_000, day)).toBe('hace 25 min')
    expect(fmtAgo(day - 3 * H, day)).toBe('hace 3 h')
    expect(fmtAgo(day - 24 * H, day)).toBe('hace 1 día')
  })
  it('nicotina del día: enteros tal cual y la media con coma decimal', () => {
    expect(fmtDay('nicotine', { amount: 3, count: 3 })).toBe('3')
    expect(fmtDay('nicotine', { amount: 0, count: 1.2 })).toBe('1,2')
  })
  it('a partir de 4 cifras, punto de millar', () => {
    expect(fmtMg(999.6)).toBe('1.000 mg')
    expect(fmtMg(950)).toBe('950 mg')
    expect(fmtDay('caffeine', { amount: 1200, count: 4 })).toBe('1.200 mg')
    expect(fmtDay('nicotine', { amount: 1000, count: 1000 })).toBe('1.000')
    expect(fmtUbe(12345)).toBe('1.234,5 UBE')
  })
  it('hora elegida a mano: nunca en el futuro', () => {
    expect(atTime(today, '08:00', day + 9 * H)).toBe(day + 8 * H)
    expect(atTime(today, '23:00', day + 9 * H)).toBe(day - 1 * H)
  })
})

describe('editar la hora', () => {
  it('ida y vuelta en hora local', () => {
    const t = day + 8.5 * H
    expect(toLocalInput(t)).toBe('2026-11-18T08:30')
    expect(fromLocalInput('2026-11-18T08:30', day + 9 * H)).toBe(t)
    expect(fromLocalInput('2026-11-17T23:15', day + 9 * H)).toBe(day - 0.75 * H)
  })
  it('rechaza vacío, basura y futuro', () => {
    expect(fromLocalInput('', day)).toBeNull()
    expect(fromLocalInput('ayer', day)).toBeNull()
    expect(fromLocalInput('2026-11-18T10:00', day + 9 * H)).toBeNull()
  })
})

describe('suplementos', () => {
  const today = '2026-11-18'
  const at = (date: string, h = 9) => new Date(`${date}T${String(h).padStart(2, '0')}:00`).toISOString()
  const supp = (kind: string, date: string): IntakeLog => ({ id: String(++n), substance: 'supplement', kind, amount: 1, taken_at: at(date) })

  it('lista los apuntados en 30 días en orden del catálogo, con hoy, racha y constancia', () => {
    const logs = [
      supp('omega3', '2026-11-17'),
      supp('omega3', '2026-11-16'),
      supp('creatine', '2026-11-18'),
      supp('creatine', '2026-11-17'),
      supp('creatine', '2026-11-17'),
      supp('creatine', '2026-11-15'),
      supp('hair', '2026-09-01'),
      log('caffeine', 95, Date.parse(at(today))),
    ]
    const s = supplementStatus(logs, today)
    expect(s.map((x) => x.kind)).toEqual(['creatine', 'omega3'])
    expect(s[0]).toMatchObject({ label: 'Creatina', today: true, streak: 2, daysTaken: 3, days: 30 })
    // Hoy aún sin tomar: la racha de ayer sigue viva.
    expect(s[1]).toMatchObject({ label: 'Omega-3', today: false, streak: 2, daysTaken: 2 })
  })

  it('sin suplementos recientes no hay lista', () => {
    expect(supplementStatus([supp('hair', '2026-01-01')], today)).toEqual([])
  })

  it('cuenta tomas por día', () => {
    expect(fmtDay('supplement', { amount: 3, count: 3 })).toBe('3')
  })
})
