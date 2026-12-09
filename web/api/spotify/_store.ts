// Almacén de Spotify en Supabase (service role). Archivo con _ : Vercel no lo expone como ruta.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getServiceClient } from '../_lib/serviceClient.ts'
import type { SpotifyStore } from '../_lib/handleSpotify.ts'

/** Cliente con service role, compartido por todas las rutas (ver _lib/serviceClient.ts). */
export const getClient = () => getServiceClient()

type Row = { refresh_token_enc: string; display_name: string | null; cursor_ms: number | string | null; last_sync_at: string | null }

export function supabaseSpotifyStore(db: SupabaseClient): SpotifyStore {
  return {
    async userFromJwt(jwt) {
      const { data, error } = await db.auth.getUser(jwt)
      if (error) return null
      return data.user?.id ?? null
    },
    async getAccount(userId) {
      const { data, error } = await db
        .from('spotify_accounts')
        .select('refresh_token_enc, display_name, cursor_ms, last_sync_at')
        .eq('user_id', userId)
        .maybeSingle()
      if (error) throw error
      const r = data as Row | null
      return r
        ? { refreshTokenEnc: r.refresh_token_enc, displayName: r.display_name, cursorMs: r.cursor_ms === null ? null : Number(r.cursor_ms), lastSyncAt: r.last_sync_at }
        : null
    },
    async saveAccount(userId, acc) {
      const { error } = await db.from('spotify_accounts').upsert(
        {
          user_id: userId,
          spotify_id: acc.spotifyId,
          display_name: acc.displayName,
          refresh_token_enc: acc.refreshTokenEnc,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      )
      if (error) throw error
    },
    async updateAccount(userId, patch) {
      const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (patch.refreshTokenEnc !== undefined) row.refresh_token_enc = patch.refreshTokenEnc
      if (patch.cursorMs !== undefined) row.cursor_ms = patch.cursorMs
      if (patch.lastSyncAt !== undefined) row.last_sync_at = patch.lastSyncAt
      const { error } = await db.from('spotify_accounts').update(row).eq('user_id', userId)
      if (error) throw error
    },
    async deleteAccount(userId) {
      const { error } = await db.from('spotify_accounts').delete().eq('user_id', userId)
      if (error) throw error
    },
    async insertPlays(userId, rows) {
      const { data, error } = await db
        .from('spotify_plays')
        .upsert(
          rows.map((r) => ({ ...r, user_id: userId })),
          { onConflict: 'user_id,played_at', ignoreDuplicates: true },
        )
        .select('id')
      if (error) throw error
      return (data ?? []).length
    },
    async accountUsers() {
      const { data, error } = await db.from('spotify_accounts').select('user_id')
      if (error) throw error
      return ((data ?? []) as { user_id: string }[]).map((r) => r.user_id)
    },
    async cronOk(secret) {
      const { data, error } = await db.rpc('spotify_cron_ok', { p: secret })
      if (error) {
        console.error('spotify cron check', error.message)
        return false
      }
      return data === true
    },
  }
}
