// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  COLORS,
  DEFAULT_ICON,
  ICONS,
  colorFromText,
  colorHex,
  encodeIconField,
  isColorKey,
  parseIconField,
  resolveVisual,
  sfSymbol,
} from './iconCatalog'

describe('catálogo', () => {
  it('claves únicas y hex válidos', () => {
    expect(new Set(ICONS.map((i) => i.key)).size).toBe(ICONS.length)
    expect(new Set(COLORS.map((c) => c.key)).size).toBe(COLORS.length)
    for (const c of COLORS) expect(c.hex).toMatch(/^#[0-9a-f]{6}$/)
    for (const i of ICONS) expect(i.sf).toMatch(/^[a-z0-9.]+$/)
  })
})

describe('parseIconField', () => {
  it('vacío o null', () => {
    expect(parseIconField(null)).toEqual({ icon: null, color: null })
    expect(parseIconField('  ')).toEqual({ icon: null, color: null })
  })

  it('clave de icono sola (hábitos)', () => {
    expect(parseIconField('read')).toEqual({ icon: 'read', color: null })
  })

  it('"icono:color" (metas)', () => {
    expect(parseIconField('money:green')).toEqual({ icon: 'money', color: 'green' })
    expect(parseIconField('money:nope')).toEqual({ icon: 'money', color: null })
  })

  it('emojis antiguos, con selector de variación o tono de piel', () => {
    expect(parseIconField('💧').icon).toBe('water')
    expect(parseIconField('❤️').icon).toBe('heart')
    expect(parseIconField('🏃🏽').icon).toBe('walk')
    expect(parseIconField('🏃‍♀️').icon).toBe('walk')
  })

  it('valores desconocidos', () => {
    expect(parseIconField('🦄').icon).toBeNull()
    expect(parseIconField('inventado').icon).toBeNull()
  })
})

describe('encodeIconField', () => {
  it('codifica y es inverso de parse', () => {
    expect(encodeIconField(null)).toBeNull()
    expect(encodeIconField('read')).toBe('read')
    expect(encodeIconField('read', 'blue')).toBe('read:blue')
    expect(parseIconField(encodeIconField('sleep', 'indigo'))).toEqual({ icon: 'sleep', color: 'indigo' })
  })
})

describe('colores y símbolos', () => {
  it('colorHex con fallback a gris', () => {
    expect(colorHex('blue')).toBe('#2f8cff')
    expect(colorHex('nope')).toBe(COLORS[0].hex)
    expect(colorHex(null)).toBe(COLORS[0].hex)
  })

  it('isColorKey', () => {
    expect(isColorKey('teal')).toBe(true)
    expect(isColorKey('nope')).toBe(false)
    expect(isColorKey(null)).toBe(false)
  })

  it('sfSymbol con fallback al icono por defecto', () => {
    expect(sfSymbol('water')).toBe('drop.fill')
    expect(sfSymbol(null)).toBe(sfSymbol(DEFAULT_ICON))
    expect(sfSymbol('nope')).toBe(sfSymbol(DEFAULT_ICON))
  })

  it('colorFromText es estable y nunca gris', () => {
    expect(colorFromText('Leer')).toBe(colorFromText('Leer'))
    for (const t of ['a', 'Leer', 'Agua', 'Meditar', '']) expect(colorFromText(t)).not.toBe('slate')
  })
})

describe('resolveVisual', () => {
  it('hábito: icono de emoji, color de la columna color', () => {
    expect(resolveVisual({ emoji: 'read', color: 'pink', name: 'Leer' })).toEqual({ icon: 'read', color: 'pink' })
  })

  it('meta: color dentro del campo emoji', () => {
    expect(resolveVisual({ emoji: 'trophy:amber', title: 'Maratón' })).toEqual({ icon: 'trophy', color: 'amber' })
  })

  it('la columna color tiene prioridad sobre el color embebido', () => {
    expect(resolveVisual({ emoji: 'trophy:amber', color: 'red' }).color).toBe('red')
  })

  it('sin color: derivado del nombre/título', () => {
    expect(resolveVisual({ emoji: '📖', color: null, name: 'Leer' })).toEqual({
      icon: 'read',
      color: colorFromText('Leer'),
    })
    expect(resolveVisual({ emoji: null, title: 'Meta' })).toEqual({ icon: null, color: colorFromText('Meta') })
  })
})
