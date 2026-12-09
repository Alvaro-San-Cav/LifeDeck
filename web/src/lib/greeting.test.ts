// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { greeting } from './greeting'

describe('greeting', () => {
  it('según la hora y con nombre', () => {
    expect(greeting('Ana', new Date(2026, 0, 1, 8))).toBe('Buenos días, Ana')
    expect(greeting('', new Date(2026, 0, 1, 15))).toBe('Buenas tardes')
    expect(greeting('Ana', new Date(2026, 0, 1, 23))).toBe('Buenas noches, Ana')
    expect(greeting('Ana', new Date(2026, 0, 1, 3))).toBe('Buenas noches, Ana')
  })
})
