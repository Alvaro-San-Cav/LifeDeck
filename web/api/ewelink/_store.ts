// Almacén de eWeLink en Supabase (service role). Archivo con _ : Vercel no lo expone como ruta.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getServiceClient } from '../_lib/serviceClient.ts'
import type { AccountPatch, EwelinkAccount, EwelinkStore } from '../_lib/handleEwelink.ts'
import type { DeviceInfo, Region } from '../_lib/ewelink.ts'
import type { Home } from '../_lib/outdoor.ts'

/** Cliente con service role, compartido por todas las rutas (ver _lib/serviceClient.ts). */
export const getClient = () => getServiceClient()

type Row = {
  region: Region
  access_token_enc: string
  refresh_token_enc: string
  at_expires_at: string | null
  rt_expires_at: string | null
  last_poll_at: string | null
  last_ok_at: string | null
  last_error: string | null
  quota_month: string | null
  quota_used: number | null
  devices: DeviceInfo[] | null
}

const COLS = 'region, access_token_enc, refresh_token_enc, at_expires_at, rt_expires_at, last_poll_at, last_ok_at, last_error, quota_month, quota_used, devices'

const COLUMN: Record<keyof AccountPatch, string> = {
  accessTokenEnc: 'access_token_enc',
  refreshTokenEnc: 'refresh_token_enc',
  atExpiresAt: 'at_expires_at',
  rtExpiresAt: 'rt_expires_at',
  lastPollAt: 'last_poll_at',
  lastOkAt: 'last_ok_at',
  lastError: 'last_error',
  quotaMonth: 'quota_month',
  quotaUsed: 'quota_used',
  devices: 'devices',
}

export function supabaseEwelinkStore(db: SupabaseClient): EwelinkStore {
  return {
    async userFromJwt(jwt) {
      const { data, error } = await db.auth.getUser(jwt)
      if (error) return null
      return data.user?.id ?? null
    },
    async getAccount(userId) {
      const { data, error } = await db.from('ewelink_accounts').select(COLS).eq('user_id', userId).maybeSingle()
      if (error) throw error
      const r = data as Row | null
      if (!r) return null
      const acc: EwelinkAccount = {
        region: r.region,
        accessTokenEnc: r.access_token_enc,
        refreshTokenEnc: r.refresh_token_enc,
        atExpiresAt: r.at_expires_at,
        rtExpiresAt: r.rt_expires_at,
        lastPollAt: r.last_poll_at,
        lastOkAt: r.last_ok_at,
        lastError: r.last_error,
        quotaMonth: r.quota_month,
        quotaUsed: Number(r.quota_used ?? 0),
        devices: Array.isArray(r.devices) ? r.devices : [],
      }
      return acc
    },
    async saveAccount(userId, acc) {
      const { error } = await db.from('ewelink_accounts').upsert(
        {
          user_id: userId,
          region: acc.region,
          access_token_enc: acc.accessTokenEnc,
          refresh_token_enc: acc.refreshTokenEnc,
          at_expires_at: acc.atExpiresAt,
          rt_expires_at: acc.rtExpiresAt,
          last_error: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      )
      if (error) throw error
    },
    async updateAccount(userId, patch) {
      const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) row[COLUMN[k as keyof AccountPatch]] = v
      const { error } = await db.from('ewelink_accounts').update(row).eq('user_id', userId)
      if (error) throw error
    },
    async deleteAccount(userId) {
      const { error } = await db.from('ewelink_accounts').delete().eq('user_id', userId)
      if (error) throw error
    },
    async insertReadings(userId, at, rows) {
      const { data, error } = await db
        .from('air_readings')
        .upsert(
          rows.map((r) => ({ ...r, user_id: userId, at })),
          { onConflict: 'user_id,device_id,at', ignoreDuplicates: true },
        )
        .select('id')
      if (error) throw error
      return (data ?? []).length
    },
    async accountUsers() {
      const { data, error } = await db.from('ewelink_accounts').select('user_id')
      if (error) throw error
      return ((data ?? []) as { user_id: string }[]).map((r) => r.user_id)
    },
    async homes() {
      const { data, error } = await db.from('places').select('user_id, lat, lon, created_at').eq('kind', 'casa').is('contact_id', null).order('created_at', { ascending: true })
      if (error) throw error
      const out = new Map<string, Home>()
      for (const r of (data ?? []) as { user_id: string; lat: number; lon: number }[]) {
        if (!out.has(r.user_id) && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon))) out.set(r.user_id, { userId: r.user_id, lat: Number(r.lat), lon: Number(r.lon) })
      }
      return [...out.values()]
    },
    async lastOutdoorAt(userId) {
      const { data, error } = await db.from('outdoor_hourly').select('at').eq('user_id', userId).order('at', { ascending: false }).limit(1).maybeSingle()
      if (error) throw error
      return (data as { at: string } | null)?.at ?? null
    },
    async upsertOutdoor(userId, rows) {
      let n = 0
      // Lotes de 1000 (la primera vez son ~2.200 horas). Las filas pueden venir sin las columnas de un servicio
      // caído (ver syncOutdoor): el upsert solo actualiza las columnas enviadas y conserva las demás.
      for (let i = 0; i < rows.length; i += 1000) {
        const chunk = rows.slice(i, i + 1000).map((r) => ({ ...r, user_id: userId }))
        const { error } = await db.from('outdoor_hourly').upsert(chunk, { onConflict: 'user_id,at' })
        if (error) throw error
        n += chunk.length
      }
      return n
    },
    async cronOk(secret) {
      const { data, error } = await db.rpc('ewelink_cron_ok', { p: secret })
      if (error) {
        console.error('ewelink cron check', error.message)
        return false
      }
      return data === true
    },
  }
}
