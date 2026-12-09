// POST /api/pc  (Authorization: Bearer <token>) — receptor del agente de Windows (agent/lifedeck-pc.ps1).
// Vercel Function, runtime Node. Usa la service role key (solo servidor). Nunca leer variables VITE_* aquí.
import type { SupabaseClient } from '@supabase/supabase-js'
import { handlePc, json, type PcStore } from './_lib/pcUsage.ts'
import { rateLimited, supabaseRateStore } from './_lib/rateLimit.ts'
import { getServiceClient } from './_lib/serviceClient.ts'

function store(db: SupabaseClient): PcStore {
  return {
    async findUserIdByTokenHash(hash) {
      const { data, error } = await db.from('pc_tokens').select('user_id').eq('token_hash', hash).is('revoked_at', null).maybeSingle()
      if (error) throw error
      return (data as { user_id: string } | null)?.user_id ?? null
    },
    async upsertSessions(rows) {
      const { error } = await db.from('pc_sessions').upsert(rows, { onConflict: 'user_id,device,kind,started_at' })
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
    return await handlePc(req, store(db))
  } catch (e) {
    console.error('pc error', e)
    return json({ error: 'server_error' }, 500)
  }
}

export async function GET(): Promise<Response> {
  return json({ error: 'method_not_allowed' }, 405)
}
