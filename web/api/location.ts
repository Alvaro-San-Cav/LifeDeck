// POST /api/location  (Authorization: Bearer <token>, el «Access Token» de Overland) — receptor de Overland.
// Vercel Function, runtime Node. Usa la service role key (solo servidor).
import type { SupabaseClient } from '@supabase/supabase-js'
import { handleLocation, json, type AlertPlace, type LocationStore } from './_lib/overland.ts'
import { rateLimited, supabaseRateStore } from './_lib/rateLimit.ts'
import { getServiceClient } from './_lib/serviceClient.ts'

function store(db: SupabaseClient): LocationStore {
  return {
    async findUserIdByTokenHash(hash) {
      const { data, error } = await db.from('location_tokens').select('user_id').eq('token_hash', hash).is('revoked_at', null).maybeSingle()
      if (error) throw error
      return (data as { user_id: string } | null)?.user_id ?? null
    },
    async insertPoints(rows) {
      const { error } = await db.from('location_points').upsert(rows, { onConflict: 'user_id,t', ignoreDuplicates: true })
      if (error) throw error
    },
    async loadPrivateZones(userId) {
      const { data, error } = await db.from('places').select('lat, lon, radius_m').eq('user_id', userId).eq('private', true).limit(500)
      if (error) throw error
      return (data ?? []) as { lat: number; lon: number; radius_m: number }[]
    },
    async loadAlertPlaces(userId) {
      const { data, error } = await db.from('places').select('id, lat, lon, radius_m').eq('user_id', userId).eq('notify', true).limit(500)
      if (error) throw error
      return (data ?? []) as AlertPlace[]
    },
    async recentAlerts(userId, placeIds, sinceIso) {
      const { data, error } = await db.from('place_alerts').select('place_id').eq('user_id', userId).in('place_id', placeIds).gte('at', sinceIso)
      if (error) throw error
      return ((data ?? []) as { place_id: string }[]).map((r) => r.place_id)
    },
    async addAlerts(userId, placeIds) {
      const { error } = await db.from('place_alerts').insert(placeIds.map((place_id) => ({ user_id: userId, place_id })))
      if (error) throw error
    },
  }
}

export async function POST(req: Request): Promise<Response> {
  const db = getServiceClient()
  if (!db) return json({ error: 'not_configured' }, 500)
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  try {
    return await handleLocation(req, store(db))
  } catch (e) {
    console.error('location error', e)
    return json({ error: 'server_error' }, 500)
  }
}

export async function GET(): Promise<Response> {
  return json({ error: 'method_not_allowed' }, 405)
}
