// Almacén de cuentas de Google en Supabase (service role). Archivo con _ : Vercel no lo expone como ruta.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getServiceClient } from '../_lib/serviceClient.ts'
import type { GcalStore } from '../_lib/handleGcal.ts'

/** Cliente con service role, compartido por todas las rutas (ver _lib/serviceClient.ts). */
export const getClient = () => getServiceClient()

export function supabaseGcalStore(db: SupabaseClient): GcalStore {
  return {
    async userFromJwt(jwt) {
      const { data, error } = await db.auth.getUser(jwt)
      if (error) return null
      return data.user?.id ?? null
    },
    async getAccount(userId) {
      const { data, error } = await db
        .from('google_accounts')
        .select('email, refresh_token_enc')
        .eq('user_id', userId)
        .maybeSingle()
      if (error) throw error
      const row = data as { email: string | null; refresh_token_enc: string } | null
      return row ? { email: row.email, refreshTokenEnc: row.refresh_token_enc } : null
    },
    async saveAccount(userId, email, refreshTokenEnc) {
      const { error } = await db
        .from('google_accounts')
        .upsert(
          { user_id: userId, email, refresh_token_enc: refreshTokenEnc, updated_at: new Date().toISOString() },
          { onConflict: 'user_id' },
        )
      if (error) throw error
    },
    async deleteAccount(userId) {
      const { error } = await db.from('google_accounts').delete().eq('user_id', userId)
      if (error) throw error
    },
  }
}
