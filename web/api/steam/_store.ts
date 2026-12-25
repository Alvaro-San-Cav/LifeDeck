// Almacén de Steam en Supabase (service role). Archivo con _ : Vercel no lo expone como ruta.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getServiceClient } from '../_lib/serviceClient.ts'
import type { SteamStore } from '../_lib/handleSteam.ts'

/** Cliente con service role, compartido por todas las rutas (ver _lib/serviceClient.ts). */
export const getClient = () => getServiceClient()

type AccRow = { steam_id: string; persona: string | null; avatar_url: string | null; last_sync_at: string | null; now_playing_appid: number | null; now_playing: string | null; verified_at: string | null }

const ok = (r: { error: unknown }) => {
  if (r.error) throw r.error
}

export function supabaseSteamStore(db: SupabaseClient): SteamStore {
  return {
    async userFromJwt(jwt) {
      const { data, error } = await db.auth.getUser(jwt)
      if (error) return null
      return data.user?.id ?? null
    },
    async getAccount(userId) {
      const { data, error } = await db
        .from('steam_accounts')
        .select('steam_id, persona, avatar_url, last_sync_at, now_playing_appid, now_playing, verified_at')
        .eq('user_id', userId)
        .maybeSingle()
      if (error) throw error
      const r = data as AccRow | null
      if (!r) return null
      return {
        steamid: r.steam_id,
        verified: Boolean(r.verified_at),
        persona: r.persona,
        avatar: r.avatar_url,
        lastSyncAt: r.last_sync_at,
        nowPlaying: r.now_playing_appid && r.now_playing ? { appid: r.now_playing_appid, name: r.now_playing } : null,
      }
    },
    async saveAccount(userId, p) {
      // Solo se llama tras verificar la propiedad con OpenID (handleSteam.ts linkSteam).
      ok(await db.from('steam_accounts').upsert({ user_id: userId, steam_id: p.steamid, persona: p.persona, avatar_url: p.avatar, verified_at: new Date().toISOString() }, { onConflict: 'user_id' }))
    },
    async updateAccount(userId, patch) {
      const row: Record<string, unknown> = {
        now_playing_appid: patch.nowPlaying?.appid ?? null,
        now_playing: patch.nowPlaying?.name ?? null,
      }
      if (patch.persona !== undefined) row.persona = patch.persona
      if (patch.avatar !== undefined) row.avatar_url = patch.avatar
      ok(await db.from('steam_accounts').update(row).eq('user_id', userId))
    },
    async deleteAll(userId) {
      ok(await db.from('steam_playtime').delete().eq('user_id', userId))
      ok(await db.from('steam_games').delete().eq('user_id', userId))
      ok(await db.from('steam_accounts').delete().eq('user_id', userId))
    },
    async getTotals(userId) {
      const { data, error } = await db.from('steam_games').select('appid, playtime_forever').eq('user_id', userId).eq('manual', false).limit(20000)
      if (error) throw error
      return new Map(((data ?? []) as { appid: number; playtime_forever: number }[]).map((r) => [r.appid, r.playtime_forever]))
    },
    async applySync(userId, { prevSyncAt, at, games, rows }) {
      // Una sola transacción en la BD (0070): ver steam_apply_sync.
      const { data, error } = await db.rpc('steam_apply_sync', { p_user: userId, p_prev: prevSyncAt, p_at: at, p_games: games, p_rows: rows })
      if (error) throw error
      return data === true
    },
    async addManual(userId, g) {
      ok(
        await db
          .from('steam_games')
          .upsert(
            { user_id: userId, appid: g.appid, name: g.name, playtime_forever: g.playtime_forever, playtime_2weeks: 0, manual: true, updated_at: new Date().toISOString() },
            { onConflict: 'user_id,appid' },
          ),
      )
    },
    async deleteManual(userId, appid) {
      ok(await db.from('steam_games').delete().eq('user_id', userId).eq('appid', appid).eq('manual', true))
    },
    async accountUsers() {
      const { data, error } = await db.from('steam_accounts').select('user_id').not('verified_at', 'is', null)
      if (error) throw error
      return ((data ?? []) as { user_id: string }[]).map((r) => r.user_id)
    },
    async cronOk(secret) {
      const { data, error } = await db.rpc('steam_cron_ok', { p: secret })
      if (error) {
        console.error('steam cron check', error.message)
        return false
      }
      return data === true
    },
  }
}
