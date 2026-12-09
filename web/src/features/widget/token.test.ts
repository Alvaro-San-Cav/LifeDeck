import { describe, expect, it } from 'vitest'
import { generateToken, sha256Hex, widgetUrl } from './token'

describe('widget token', () => {
  it('genera tokens base64url de 43 caracteres distintos', () => {
    const a = generateToken()
    const b = generateToken()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(a).not.toBe(b)
  })

  it('sha256Hex coincide con el vector conocido (igual que el servidor)', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('widgetUrl', () => {
    expect(widgetUrl('https://app.test', 'a_b-c')).toBe('https://app.test/api/widget?token=a_b-c')
  })
})
