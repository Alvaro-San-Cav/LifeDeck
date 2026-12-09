import { describe, expect, it } from 'vitest'
import { addedMessage, ago, fmtDay, localMidnightISO, minusMinutes, syncErrorMessage } from './format'

describe('format', () => {
  it('syncErrorMessage traduce códigos conocidos y cae a un genérico', () => {
    expect(syncErrorMessage(new Error('rate_limited'))).toMatch(/esperar/)
    expect(syncErrorMessage(new Error('boom'))).toBe('No se pudo sincronizar.')
    expect(syncErrorMessage(null)).toBe('No se pudo sincronizar.')
  })

  it('addedMessage concuerda en número', () => {
    expect(addedMessage(0)).toBe('Nada nuevo.')
    expect(addedMessage(1)).toBe('1 canción nueva.')
    expect(addedMessage(3)).toBe('3 canciones nuevas.')
  })

  it('ago es relativo al now dado', () => {
    const now = Date.parse('2026-11-19T12:00:00Z')
    expect(ago('2026-11-19T11:59:40Z', now)).toBe('ahora')
    expect(ago('2026-11-19T11:15:00Z', now)).toBe('hace 45 min')
    expect(ago('2026-11-19T09:00:00Z', now)).toBe('hace 3 h')
    expect(ago('2026-11-16T12:00:00Z', now)).toBe('hace 3 días')
    expect(ago('nope', now)).toBe('hace un rato')
  })

  it('localMidnightISO avanza días de calendario, no 24 h fijas', () => {
    const next = new Date(localMidnightISO('2026-10-24', 1))
    expect([next.getFullYear(), next.getMonth(), next.getDate(), next.getHours()]).toEqual([2026, 9, 25, 0])
    const afterDst = new Date(localMidnightISO('2026-10-25', 1))
    expect([afterDst.getDate(), afterDst.getHours()]).toEqual([26, 0])
  })

  it('fmtDay y minusMinutes', () => {
    expect(fmtDay('2026-11-09')).toBe('09/11/2026')
    expect(minusMinutes('23:30', 30)).toBe('23:00')
    expect(minusMinutes('00:15:00', 30)).toBe('23:45')
    expect(minusMinutes('xx', 30)).toBe('xx')
  })
})
