import { guessIcon } from './iconGuess'
import { moveItem, sortOrderPatches, withSortOrder } from './order'
import { formatSchedule, schedulePreset } from './schedule'

describe('moveItem', () => {
  const list = ['a', 'b', 'c', 'd']
  it('sube y baja', () => {
    expect(moveItem(list, 2, -1)).toEqual(['a', 'c', 'b', 'd'])
    expect(moveItem(list, 0, 1)).toEqual(['b', 'a', 'c', 'd'])
  })
  it('se queda en los extremos y no muta', () => {
    expect(moveItem(list, 0, -1)).toEqual(list)
    expect(moveItem(list, 3, 1)).toEqual(list)
    expect(list).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('sortOrder', () => {
  const rows = [
    { id: 'x', sort_order: 0 },
    { id: 'y', sort_order: 0 },
    { id: 'z', sort_order: 2 },
  ]
  it('sólo parchea las filas que cambian', () => {
    expect(sortOrderPatches(rows)).toEqual([{ id: 'y', sort_order: 1 }])
  })
  it('reasigna por posición', () => {
    expect(withSortOrder(rows).map((r) => r.sort_order)).toEqual([0, 1, 2])
    expect(withSortOrder(rows)[0]).toBe(rows[0])
  })
})

describe('schedule', () => {
  it('detecta presets', () => {
    expect(schedulePreset([6, 5, 4, 3, 2, 1, 0])).toBe('all')
    expect(schedulePreset([0, 1, 2, 3, 4])).toBe('weekdays')
    expect(schedulePreset([5, 6])).toBe('weekend')
    expect(schedulePreset([0, 2])).toBe('custom')
  })
  it('formatea', () => {
    expect(formatSchedule([0, 1, 2, 3, 4, 5, 6])).toBe('Todos los días')
    expect(formatSchedule([4, 0, 2])).toBe('L · X · V')
  })
})

describe('guessIcon', () => {
  it('sugiere icono por palabras clave, sin acentos', () => {
    expect(guessIcon('Beber agua')).toBe('water')
    expect(guessIcon('Leer 10 minutos')).toBe('read')
    expect(guessIcon('Meditación')).toBe('meditate')
    expect(guessIcon('No fumar')).toBe('no-smoke')
    expect(guessIcon('Comer fruta')).toBe('fruit')
    expect(guessIcon('Inglés')).toBe('language')
  })
  it('null si no hay coincidencia', () => {
    expect(guessIcon('')).toBeNull()
    expect(guessIcon('Xyzzy')).toBeNull()
  })
})
