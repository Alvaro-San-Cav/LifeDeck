// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  daysLeft,
  expiryStage,
  garminNoticeDue,
  garminPayload,
  isDaytime,
} from '../../../supabase/functions/nudges/garmin.ts'

const now = new Date('2026-11-15T12:00:00Z')
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString()
const row = (exp: string | null, stage = 0, forExp: string | null = null) => ({
  user_id: 'u',
  key_expires_at: exp,
  expiry_notified_stage: stage,
  expiry_notified_for: forExp,
})

describe('aviso de caducidad de la clave de Garmin', () => {
  it('cuenta días y etapas', () => {
    expect(daysLeft(inDays(30), now)).toBe(30)
    expect(expiryStage(inDays(30), now)).toBe(0)
    expect(expiryStage(inDays(7), now)).toBe(1)
    expect(expiryStage(inDays(0.5), now)).toBe(1)
    expect(expiryStage(inDays(-1), now)).toBe(2)
  })

  it('avisa una vez por etapa y por clave', () => {
    const exp = inDays(5)
    expect(garminNoticeDue(row(exp), now)).toBe(1)
    expect(garminNoticeDue(row(exp, 1, exp), now)).toBeNull()
    expect(garminNoticeDue(row(inDays(-1), 1, inDays(-1)), now)).toBe(2)
    expect(garminNoticeDue(row(inDays(-1), 2, inDays(-1)), now)).toBeNull()
    expect(garminNoticeDue(row(inDays(200)), now)).toBeNull()
    expect(garminNoticeDue(row(null), now)).toBeNull()
  })

  it('al renovar la clave (otra fecha) se reinicia', () => {
    expect(garminNoticeDue(row(inDays(3), 2, inDays(-400)), now)).toBe(1)
  })

  it('compara instantes aunque cambie el formato', () => {
    const exp = '2026-11-20T12:00:00+00:00'
    expect(garminNoticeDue(row(exp, 1, '2026-11-20T12:00:00.000Z'), now)).toBeNull()
  })

  it('solo de día en la zona del usuario', () => {
    expect(isDaytime('Europe/Madrid', new Date('2026-11-15T12:00:00Z'))).toBe(true)
    expect(isDaytime('Europe/Madrid', new Date('2026-11-15T03:00:00Z'))).toBe(false)
  })

  it('textos', () => {
    expect(garminPayload(1, inDays(1), now).body).toContain('1 día')
    expect(garminPayload(2, inDays(-1), now).title).toContain('caducada')
  })
})
