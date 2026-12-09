import { afterEach, describe, expect, it, vi } from 'vitest'

const eq = vi.fn(async () => ({ error: null }))
const del = vi.fn(() => ({ eq }))

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { from: () => ({ delete: del }) },
}))

import { removePushSubscription } from './removePushSubscription'

function mockServiceWorker(getRegistration: () => Promise<unknown>) {
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration } })
}

describe('removePushSubscription', () => {
  afterEach(() => {
    eq.mockClear()
    del.mockClear()
    vi.useRealTimers()
    Reflect.deleteProperty(navigator, 'serviceWorker')
  })

  it('borra la fila por endpoint y cancela la suscripción', async () => {
    const unsubscribe = vi.fn(async () => true)
    const sub = { endpoint: 'https://push.example/abc', unsubscribe }
    mockServiceWorker(async () => ({ pushManager: { getSubscription: async () => sub } }))
    await removePushSubscription()
    expect(eq).toHaveBeenCalledWith('endpoint', sub.endpoint)
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('sin suscripción no hace nada', async () => {
    mockServiceWorker(async () => ({ pushManager: { getSubscription: async () => null } }))
    await removePushSubscription()
    expect(del).not.toHaveBeenCalled()
  })

  it('no lanza si algo falla', async () => {
    mockServiceWorker(async () => {
      throw new Error('boom')
    })
    await expect(removePushSubscription()).resolves.toBeUndefined()
  })

  it('no bloquea más del tope de tiempo', async () => {
    vi.useFakeTimers()
    mockServiceWorker(() => new Promise(() => {}))
    const p = removePushSubscription(2000)
    await vi.advanceTimersByTimeAsync(2000)
    await expect(p).resolves.toBeUndefined()
  })
})
