import { avoidPhrase, dayTitle, formatClean, formatDayShort, formatQty } from './format'

describe('formato de días', () => {
  it('formatDayShort', () => {
    expect(formatDayShort('2026-11-09')).toBe('lun 9 nov')
    expect(formatDayShort('2026-11-15')).toBe('dom 15 nov')
  })

  it('dayTitle: Hoy, Ayer o fecha corta', () => {
    expect(dayTitle('2026-11-15', '2026-11-15')).toBe('Hoy')
    expect(dayTitle('2026-11-14', '2026-11-15')).toBe('Ayer')
    expect(dayTitle('2026-11-09', '2026-11-15')).toBe('lun 9 nov')
    expect(dayTitle('2026-02-28', '2026-03-01')).toBe('Ayer')
  })
})

describe('hábitos de evitar', () => {
  it('avoidPhrase quita "sin"/"no" iniciales y pone minúscula', () => {
    expect(avoidPhrase('Fumar')).toBe('fumar')
    expect(avoidPhrase('Sin beber alcohol')).toBe('beber alcohol')
    expect(avoidPhrase('no azúcar')).toBe('azúcar')
  })

  it('formatClean', () => {
    expect(formatClean(1, 'Fumar')).toBe('1 día sin fumar')
    expect(formatClean(12, 'Beber')).toBe('12 días sin beber')
  })
})

describe('formatQty', () => {
  it('enteros y decimales cortos en es-ES', () => {
    expect(formatQty(0)).toBe('0')
    expect(formatQty(3)).toBe('3')
    expect(formatQty(2.5)).toBe('2,5')
    expect(formatQty(999)).toBe('999')
  })

  it('separador de miles también en los enteros (pasos: «8.432/10.000»)', () => {
    expect(formatQty(8432)).toBe('8.432')
    expect(formatQty(10000)).toBe('10.000')
    expect(formatQty(12345)).toBe('12.345')
    expect(formatQty(12345.5)).toBe('12.345,5')
  })
})
