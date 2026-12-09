import { describe, expect, it } from 'vitest'
import { isShown, trackKey, trackedSupplements, unitKey, visibleSubstances, visibleUnits } from './hidden'
import { UNITS } from './logic'

describe('hidden', () => {
  it('oculta sustancias enteras', () => {
    expect(visibleSubstances(new Set(['nicotine', 'alcohol']))).toEqual(['caffeine', 'supplement'])
  })
  it('oculta opciones sueltas', () => {
    const units = visibleUnits('caffeine', new Set([unitKey('caffeine', 'mate')]))
    expect(units.map((u) => u.kind)).not.toContain('mate')
    expect(units).toHaveLength(UNITS.caffeine.length - 1)
  })
  it('isShown mira sustancia y opción', () => {
    const h = new Set(['nicotine', unitKey('caffeine', 'mate')])
    expect(isShown('nicotine', 'cigarette', h)).toBe(false)
    expect(isShown('caffeine', 'mate', h)).toBe(false)
    expect(isShown('caffeine', 'double', h)).toBe(true)
  })
})

describe('trackedSupplements', () => {
  it('quita los suplementos que dejaste de seguir', () => {
    const list = [{ kind: 'hair' }, { kind: 'creatine' }]
    expect(trackedSupplements(list, new Set([trackKey('hair')]))).toEqual([{ kind: 'creatine' }])
  })

  it('ocultar una opción de «Apuntar» no la saca del seguimiento', () => {
    const list = [{ kind: 'hair' }]
    expect(trackedSupplements(list, new Set([unitKey('supplement', 'hair')]))).toEqual(list)
  })
})
