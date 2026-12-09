import { describe, expect, it } from 'vitest'
import { formatBytes } from './saveFile'

describe('formatBytes', () => {
  it('KB redondeados, nunca 0', () => {
    expect(formatBytes(0)).toBe('1 KB')
    expect(formatBytes(2048)).toBe('2 KB')
  })
  it('pasa a MB cuando el redondeo llega a 1024 KB', () => {
    expect(formatBytes(1_048_500)).toBe('1,0 MB')
    expect(formatBytes(1_234_567)).toBe('1,2 MB')
  })
})
