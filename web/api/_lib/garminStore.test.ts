import { beforeEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseGarminStore } from '../garmin/_store.ts'
import { resetFake, state, supabase, writes } from '../../src/test/fakeSupabase.ts'

const store = supabaseGarminStore(supabase as unknown as SupabaseClient)
beforeEach(resetFake)

describe('almacén de Garmin', () => {
  it('datos diarios: no mezcla en un lote filas con columnas distintas (las ausentes irían a null)', async () => {
    await store.upsertDaily!('u', [
      { date: '2026-11-14', steps: 1, hrv_night: 40 },
      { date: '2026-11-15', steps: 2 },
      { date: '2026-11-16', steps: 3 },
    ])
    const batches = writes('garmin_daily').map((o) => o.payload as Record<string, unknown>[])
    expect(batches.map((b) => b.map((r) => r.date))).toEqual([['2026-11-14'], ['2026-11-15', '2026-11-16']])
    expect(batches[1][0]).not.toHaveProperty('hrv_night')
  })

  it('cuenta: sin la columna de la 0071 se guarda lo demás; otro error sí sale', async () => {
    state.handler = (o) => ({ data: null, error: 'daily_synced_to' in (o.payload as object) ? { message: "Could not find the 'daily_synced_to' column" } : null })
    await store.updateAccount('u', { lastSyncAt: '2026-11-16T08:00:00Z', dailySyncedTo: '2026-11-16' })
    expect(writes('garmin_accounts').at(-1)!.payload).toMatchObject({ last_sync_at: '2026-11-16T08:00:00Z' })
    await store.saveAccount('u', { apiKeyEnc: 'k', displayName: null, keyExpiresAt: null } as never)
    expect(writes('garmin_accounts').at(-1)!.payload).toMatchObject({ api_key_enc: 'k', sleep_backfill_version: 0 })
    state.handler = () => ({ data: null, error: { message: 'timeout' } })
    await expect(store.updateAccount('u', { lastSyncAt: null, dailySyncedTo: '2026-11-16' })).rejects.toMatchObject({ message: 'timeout' })
  })

  it('peso: el apuntado a mano no se pisa', async () => {
    state.handler = (o) => ({ data: o.kind === 'select' ? [{ date: '2026-11-15' }] : null, error: null })
    const w = (date: string) => ({ date, weight_kg: 80, body_fat: null })
    await store.upsertWeights!('u', [w('2026-11-14'), w('2026-11-15')] as never)
    expect((writes('body_weights')[0].payload as { date: string }[]).map((r) => r.date)).toEqual(['2026-11-14'])
    resetFake()
    state.handler = (o) => ({ data: o.kind === 'select' ? [{ date: '2026-11-15' }] : null, error: null })
    await store.upsertWeights!('u', [w('2026-11-15')] as never)
    expect(writes()).toEqual([])
  })
})
