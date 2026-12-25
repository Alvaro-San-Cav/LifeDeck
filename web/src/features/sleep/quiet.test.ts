import { describe, expect, it } from 'vitest'
import { catchUpWindowMin, inSleepQuiet } from '../../../../supabase/functions/_shared/quiet.ts'

const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

describe('silencio mientras duermes', () => {
  it('de 30 min antes de acostarte a 30 min después de levantarte, cruzando la medianoche', () => {
    const q = (t: string) => inSleepQuiet(at(t), '01:30', '09:00')
    expect(q('00:59')).toBe(false)
    expect(q('01:00')).toBe(true)
    expect(q('04:00')).toBe(true)
    expect(q('09:29')).toBe(true)
    expect(q('09:30')).toBe(false)
    expect(q('22:00')).toBe(false)
  })
  it('acostarse antes de medianoche', () => {
    const q = (t: string) => inSleepQuiet(at(t), '23:30', '07:30')
    expect(q('22:59')).toBe(false)
    expect(q('23:00')).toBe(true)
    expect(q('00:10')).toBe(true)
    expect(q('08:00')).toBe(false)
  })
  it('acepta HH:MM:SS (como lo guarda Postgres) y otro margen', () => {
    expect(inSleepQuiet(at('22:45'), '23:30:00', '07:30:00', 60)).toBe(true)
    expect(inSleepQuiet(at('08:15'), '23:30:00', '07:30:00', 60)).toBe(true)
  })
})

describe('rescate al acabar el silencio', () => {
  const w = (t: string) => catchUpWindowMin(at(t), '23:30', '07:30', 30)
  it('las primeras ejecuciones miran hasta el inicio del silencio; luego, la ventana normal', () => {
    expect(w('08:00')).toBe(9 * 60 + 1)
    expect(w('08:15')).toBe(9 * 60 + 16)
    expect(w('08:30')).toBe(30)
    expect(w('21:00')).toBe(30)
  })
  it('sin silencio (misma hora de inicio y fin) no se alarga', () => {
    expect(catchUpWindowMin(at('08:00'), '08:30', '07:30', 30)).toBe(30)
  })
})
