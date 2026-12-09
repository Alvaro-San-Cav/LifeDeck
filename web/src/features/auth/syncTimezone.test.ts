import { beforeEach, describe, expect, it, vi } from 'vitest'

let stored: { timezone: string } | null = null
let failSelect = false
const upsert = vi.fn(async () => ({ error: null }))

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (failSelect) throw new Error('offline')
            return { data: stored, error: null }
          },
        }),
      }),
      upsert,
    }),
  },
}))

import { syncTimezone } from './syncTimezone'

describe('syncTimezone', () => {
  beforeEach(() => {
    upsert.mockClear()
    stored = null
    failSelect = false
  })

  it('escribe la zona si no hay perfil o es distinta', async () => {
    stored = { timezone: 'UTC' }
    await syncTimezone('u1', 'Europe/Madrid')
    expect(upsert).toHaveBeenCalledWith({ id: 'u1', timezone: 'Europe/Madrid' }, { onConflict: 'id' })
  })

  it('no escribe si ya coincide', async () => {
    stored = { timezone: 'Europe/Madrid' }
    await syncTimezone('u1', 'Europe/Madrid')
    expect(upsert).not.toHaveBeenCalled()
  })

  it('no lanza si falla la red', async () => {
    failSelect = true
    await expect(syncTimezone('u1', 'Europe/Madrid')).resolves.toBeUndefined()
  })
})
