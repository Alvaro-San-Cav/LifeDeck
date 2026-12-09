import { describe, expect, it } from 'vitest'
import { errorMessage, getServiceClient, jsonError } from './serviceClient.ts'

describe('serviceClient', () => {
  it('getServiceClient: null sin URL o sin clave (no crea un cliente roto)', () => {
    expect(getServiceClient({})).toBeNull()
    expect(getServiceClient({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: '   ' })).toBeNull()
    expect(getServiceClient({ SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: 'k' })).toBeNull()
  })

  it('jsonError: JSON sin caché con el código', async () => {
    const r = jsonError('internal', 500)
    expect(r.status).toBe(500)
    expect(r.headers.get('content-type')).toContain('application/json')
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(await r.json()).toEqual({ error: 'internal' })
  })

  it('errorMessage: Error, error plano de PostgREST y basura', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom')
    expect(errorMessage({ message: 'relation missing', code: '42P01', details: 'x' })).toBe('42P01 relation missing')
    expect(errorMessage({ message: 'sin código' })).toBe('sin código')
    expect(errorMessage('texto')).toBe('unknown')
    expect(errorMessage(null)).toBe('unknown')
  })
})
