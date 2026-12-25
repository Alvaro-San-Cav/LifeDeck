import { describe, expect, it } from 'vitest'
import { changeOf, changes, explain, headline, signals, windows } from './changes'
import { changeChip, fmtDiff, fmtValue, inSentence, reportText } from './factFormat'
import type { FactDay, FactVar } from './relations'

const VARS: FactVar[] = [
  { key: 'sleep_hours', label: 'Horas de sueño', unit: 'h', group: 'sueño', better: 'up' },
  { key: 'sleep_score', label: 'Puntuación de sueño', unit: '', group: 'sueño', better: 'up' },
  { key: 'rhr', label: 'Pulso en reposo', unit: 'ppm', group: 'salud', better: 'down' },
  { key: 'hrv', label: 'VFC nocturna', unit: 'ms', group: 'salud', better: 'up' },
  { key: 'steps', label: 'Pasos', unit: '', group: 'salud', better: 'up' },
  { key: 'caffeine', label: 'Cafeína', unit: 'mg', group: 'consumo', better: 'none' },
  { key: 'weight', label: 'Peso', unit: 'kg', group: 'cuerpo', better: 'none' },
]

/** `n` días seguidos; `make(i)` da los valores del día i (0 = el más antiguo). */
function days(n: number, make: (i: number) => Record<string, number | null>): FactDay[] {
  return Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), weekend: i % 7 >= 5, v: make(i) }))
}
// Vaivén determinista de ±1 alrededor de 0.
const wob = (i: number) => [0, 1, -1, 0.5, -0.5, 1, -1][i % 7]
const v = (key: string) => VARS.find((x) => x.key === key)!

describe('cambios frente a tu base', () => {
  // 35 días: 28 de base y 7 recientes. Recientes: duerme 1 h menos, pulso +5, VFC −8, pasos igual.
  const ds = days(35, (i) => {
    const rec = i >= 28
    return {
      sleep_hours: 7.5 + wob(i) * 0.4 - (rec ? 1 : 0),
      sleep_score: 80 + wob(i) * 4 - (rec ? 9 : 0),
      rhr: 52 + wob(i) * 1.5 + (rec ? 5 : 0),
      hrv: 48 + wob(i) * 3 - (rec ? 8 : 0),
      steps: 9000 + wob(i) * 1500,
      caffeine: rec ? 260 + wob(i) * 20 : 120 + wob(i) * 40,
      weight: 78 + wob(i) * 0.3 + (rec ? 0.4 : 0),
    }
  })

  it('tramos: los últimos 7 días frente a los 28 anteriores', () => {
    const w = windows(ds)
    expect(w.recent).toHaveLength(7)
    expect(w.base).toHaveLength(28)
    expect(w.base[27].date < w.recent[0].date).toBe(true)
  })

  it('detecta lo que se ha movido, con su tono, y calla lo que no', () => {
    const cs = changes(ds, VARS)
    const by = new Map(cs.map((c) => [c.key, c]))
    expect(by.get('sleep_hours')).toMatchObject({ level: 'fuerte', tone: 'bad', n: 7, nBase: 28 })
    expect(by.get('sleep_hours')!.diff).toBeCloseTo(-1, 1)
    expect(by.get('rhr')).toMatchObject({ tone: 'bad' }) // sube y lo bueno es que baje
    expect(by.get('caffeine')).toMatchObject({ tone: 'neutral', level: 'fuerte' })
    expect(by.has('steps')).toBe(false)
    expect(by.has('weight')).toBe(false) // +0,4 kg: menos de un 2 %, no es noticia
    expect(by.get('sleep_hours')!.streak).toBe(7)
  })

  it('sin datos suficientes o sin variación no hay cambio', () => {
    const few = days(35, (i) => ({ sleep_hours: i >= 33 ? 5 : 7.5 + wob(i) * 0.4 }))
    few.slice(28, 33).forEach((d) => (d.v.sleep_hours = null))
    expect(changeOf(windows(few), v('sleep_hours'))).toBeNull() // 2 días recientes
    const flat = days(35, (i) => ({ steps: i >= 28 ? 12000 : 9000 }))
    expect(changeOf(windows(flat), v('steps'))).toBeNull() // base sin variación: no hay con qué medir
    // Igual con decimales: la media de 28 veces 78,3 no sale exacta y la desviación es ~1e-14, no 0.
    const flatDec = days(35, (i) => ({ weight: i >= 28 ? 80 : 78.3 }))
    expect(changeOf(windows(flatDec), v('weight'))).toBeNull()
  })

  it('señales cuando varias se mueven a la vez', () => {
    const sig = signals(changes(ds, VARS))
    expect(sig.map((s) => s.key)).toEqual(['strain', 'sleep_debt'])
    expect(sig[0].text).toMatch(/cansancio acumulado/)
    expect(sig.map((s) => s.from)).toEqual([
      ['rhr', 'hrv'],
      ['sleep_hours', 'sleep_score'],
    ])
    expect(signals([])).toEqual([])
  })

  it('señales: `from` solo lleva las variables que se han movido en el sentido de la señal', () => {
    const c = (key: string, d: number) => ({ key, n: 7, nBase: 28, recent: 0, base: 0, diff: d, pct: null, d, p: 0.001, level: 'fuerte' as const, tone: 'neutral' as const, streak: 0 })
    const from = (cs: ReturnType<typeof c>[]) => Object.fromEntries(signals(cs).map((s) => [s.key, s.from]))
    // Carga por minutos de intensidad (el entreno no ha cambiado).
    expect(from([c('rhr', 1), c('hrv', -1), c('intensity_min', 1)]).strain).toEqual(['rhr', 'hrv', 'intensity_min'])
    // El estrés ha BAJADO: no es causa de la falta de sueño.
    expect(from([c('sleep_hours', -1), c('sleep_score', -1), c('stress', -1)]).sleep_debt).toEqual(['sleep_hours', 'sleep_score'])
    expect(from([c('sleep_hours', -1), c('stress', 1), c('bb_high', 1)]).sleep_debt).toEqual(['sleep_hours', 'stress'])
    // Más entreno y menos intensidad: solo la intensidad acompaña a la semana parada.
    expect(from([c('steps', -1), c('train_min', 1), c('intensity_min', -1)]).sedentary).toEqual(['steps', 'intensity_min'])
    expect(from([c('air_co2', 1), c('air_over_h', -1)]).stuffy).toEqual(['air_co2'])
  })

  it('posibles explicaciones: un factor que también cambió y que en tus datos va con el objetivo en ese sentido', () => {
    // 84 días en los que más cafeína la víspera va con peor puntuación; al final, más cafeína y peor puntuación.
    const coffee = Array.from({ length: 84 }, (_, i) => ((i * 37) % 11) * 30 + (i >= 77 ? 200 : 0))
    const long = days(84, (i) => ({ sleep_score: 85 - (i > 0 ? coffee[i - 1] : 0) / 15 + ((i * 7) % 3), caffeine: coffee[i] }))
    const cs = changes(long, VARS)
    expect(cs.map((c) => c.key).sort()).toEqual(['caffeine', 'sleep_score'])
    expect(explain(long, VARS, cs)).toContainEqual(expect.objectContaining({ target: 'sleep_score', driver: 'caffeine', lag: 1 }))
  })

  it('titular: primero lo bueno o malo, luego lo neutro', () => {
    const top = headline(changes(ds, VARS), 3)
    expect(top.every((c) => c.tone !== 'neutral')).toBe(true)
    expect(top).toHaveLength(3)
  })
})

describe('textos del informe', () => {
  it('valores, diferencias y relojes', () => {
    expect(fmtValue(v('steps'), 9234)).toBe('9.234') // 4 cifras también con punto de millar
    expect(fmtValue(v('steps'), 12345.6)).toBe('12.346')
    expect(fmtValue(v('steps'), 999)).toBe('999')
    expect(fmtDiff(v('steps'), -1800)).toBe('−1.800')
    expect(fmtValue(v('sleep_hours'), 6.52)).toBe('6,52 h')
    expect(fmtDiff(v('hrv'), -6.4)).toBe('−6,4 ms')
    const bed: FactVar = { key: 'sleep_bed', label: 'Hora de acostarte', unit: 'min desde 12:00', group: 'sueño', better: 'none' }
    expect(fmtValue(bed, 690)).toBe('23:30')
    expect(fmtDiff(bed, 25)).toBe('+25 min')
  })
  it('una escala 1-5 no es una unidad', () => {
    const mood: FactVar = { key: 'mood', label: 'Ánimo', unit: '1-5', group: 'ánimo', better: 'up', sensitive: true }
    expect(fmtValue(mood, 3.6)).toBe('3,6 / 5')
    expect(fmtDiff(mood, 0.4)).toBe('+0,4')
    expect(fmtDiff(mood, -0.4)).toBe('−0,4')
  })
  it('etiquetas en mitad de una frase: baja la inicial y respeta siglas y marcas', () => {
    expect(['Horas de sueño', 'Ánimo', 'Sueño REM', 'Estrés (Garmin)'].map(inSentence)).toEqual(['horas de sueño', 'ánimo', 'sueño REM', 'estrés (Garmin)'])
    expect(['CO2 de la habitación', 'VFC nocturna', 'PM2.5 de la ciudad', 'YouTube', 'Netflix', 'Body Battery máxima'].map(inSentence)).toEqual([
      'CO2 de la habitación',
      'VFC nocturna',
      'PM2.5 de la ciudad',
      'YouTube',
      'Netflix',
      'Body Battery máxima',
    ])
  })
  it('push semanal', () => {
    const c = { key: 'steps', n: 7, nBase: 28, recent: 11000, base: 9000, diff: 2000, pct: 0.22, d: 1.2, p: 0.001, level: 'fuerte' as const, tone: 'good' as const, streak: 3 }
    expect(changeChip(v('steps'), c)).toBe('Pasos 11.000 (+2.000)')
    expect(reportText([c], VARS, [])).toEqual({ title: 'Tu semana: 1 cambio', body: 'Pasos 11.000 (+2.000)' })
    expect(reportText([c], VARS, ['Tu cuerpo va forzado']).title).toBe('Tu semana: tu cuerpo va forzado')
    expect(reportText([], VARS, []).title).toBe('Tu semana: sin cambios grandes')
    // El titular trae como mucho 3 cambios; el título cuenta todos.
    expect(reportText([c], VARS, [], 9)).toEqual({ title: 'Tu semana: 9 cambios', body: 'Pasos 11.000 (+2.000)' })
    // «Semana parada» no repite «semana».
    expect(reportText([c], VARS, ['Semana parada']).title).toBe('Semana parada')
  })
})
