import { describe, expect, it } from 'vitest'
import { eveningFacts, sleepFactors, type FactorInput } from './factors'
import type { SleepLog } from './types'

/** Noche que acaba en `date`; `bed` antes de mediodía = ya de madrugada de ese día. */
const log = (date: string, asleepH: number, bed = '23:00'): SleepLog => {
  const bedDay = Number(bed.slice(0, 2)) < 12 ? date : new Date(new Date(`${date}T12:00`).getTime() - 86_400_000).toISOString().slice(0, 10)
  return {
    id: date,
    user_id: 'u',
    date,
    bed_at: new Date(`${bedDay}T${bed}`).toISOString(),
    wake_at: null,
    quality: null,
    note: null,
    garmin: { score: Math.round(asleepH * 10), total_s: asleepH * 3600, deep_s: null, light_s: null, rem_s: null, awake_s: null },
    updated_at: '',
  }
}

const at = (local: string) => new Date(local).toISOString()

// 12 noches del 2 al 13 de noviembre: las tardes pares entrenas (y duermes 8 h), las impares no (6,5 h).
const dates = Array.from({ length: 12 }, (_, i) => `2026-11-${String(i + 2).padStart(2, '0')}`)
const base: FactorInput = {
  logs: dates.map((d, i) => log(d, i % 2 ? 6.5 : 8)),
  workouts: dates.filter((_, i) => i % 2 === 0).map((d) => {
    const prev = new Date(`${d}T18:00`).getTime() - 86_400_000
    return { started_at: new Date(prev).toISOString() }
  }),
  daily: [],
  screens: null,
  nightTemp: new Map(),
  targetBed: '23:30',
}

describe('qué cambia tu sueño', () => {
  it('entrenar la tarde anterior: +90 min y +15 de puntuación', () => {
    const f = sleepFactors(base)
    const t = f.find((x) => x.id === 'trained')!
    expect(t).toMatchObject({ withMin: 480, withoutMin: 390, deltaMin: 90, deltaScore: 15, nWith: 6, nWithout: 6 })
    // Entrenos a las 18 h: ninguno tarde → sin noches "con", no sale.
    expect(f.find((x) => x.id === 'trainedLate')).toBeUndefined()
  })
  it('pantalla de madrugada cuenta para la tarde anterior', () => {
    // El segundo instante deja la tarde del 5 dentro del rango que cubre el historial importado.
    const facts = eveningFacts({ ...base, screens: [at('2026-11-05T01:30'), at('2026-11-07T20:00')] })
    expect(facts.get('2026-11-04')?.screenLate).toBe(true)
    expect(facts.get('2026-11-05')?.screenLate).toBe(false)
  })
  it('fuera del rango del historial importado no se sabe si hubo pantalla (hueco, no «sin»)', () => {
    const facts = eveningFacts({ ...base, screens: [at('2026-11-03T20:00'), at('2026-11-05T01:30'), at('2026-11-07T20:00')] })
    expect(facts.get('2026-11-02')?.screenLate).toBeUndefined() // anterior al primer instante importado
    expect(facts.get('2026-11-03')?.screenLate).toBe(false)
    expect(facts.get('2026-11-04')?.screenLate).toBe(true)
    expect(facts.get('2026-11-06')?.screenLate).toBe(false)
    expect(facts.get('2026-11-07')?.screenLate).toBeUndefined() // la exportación corta la tarde del último día
    expect(facts.get('2026-11-10')?.screenLate).toBeUndefined()
    // Fuente conectada pero sin ningún instante: no hay rango, no se juzga ninguna noche.
    expect(eveningFacts({ ...base, screens: [] }).get('2026-11-04')?.screenLate).toBeUndefined()
  })
  it('las noches posteriores a la importación no cuentan como «sin pantalla»', () => {
    // Pantalla tarde las tardes del 1, 3, 5 y 7 (noches de 8 h); el historial acaba el día 9.
    const screens = [...['01', '03', '05', '07'].map((d) => at(`2026-11-${d}T23:30`)), at('2026-11-09T20:00')]
    const s = sleepFactors({ ...base, workouts: [], screens }).find((x) => x.id === 'screen')!
    // «Sin» son solo las tardes del 2, 4, 6 y 8 (6,5 h): las del 9 al 12 no tienen dato.
    expect(s).toMatchObject({ withMin: 480, withoutMin: 390, nWith: 4, nWithout: 4 })
  })
  it('sin fuente de pantallas no se juzga', () => {
    expect(eveningFacts(base).get('2026-11-04')?.screenLate).toBeUndefined()
  })
  it('acostarse tarde respecto al objetivo, pasando medianoche', () => {
    const facts = eveningFacts({ ...base, logs: [log('2026-11-10', 7, '00:30'), log('2026-11-11', 7, '23:15')] })
    expect(facts.get('2026-11-09')?.bedLate).toBe(true)
    expect(facts.get('2026-11-10')?.bedLate).toBe(false)
  })
  it('efectos pequeños o con pocas noches no salen', () => {
    expect(sleepFactors({ ...base, logs: base.logs.slice(0, 5) })).toEqual([])
  })
})
