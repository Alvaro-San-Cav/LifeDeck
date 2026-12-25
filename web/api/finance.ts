// /api/finance?op=ping|pending|ack|categories|snapshot|hints|portfolio
// (Authorization: Bearer <token de PersAcc, o de Global-Position solo para ping/portfolio>)
// Vercel Function, runtime Node. Contrato y validación en ./_lib/finance.ts.
// Usa la service role key (solo servidor). Nunca leer variables VITE_* aquí.
import type { SupabaseClient } from '@supabase/supabase-js'
import { SCOPE_OPS, handleFinanceRequest, json, type FinanceStore, type PendingEntry, type TokenScope } from './_lib/finance.ts'
import { rateLimited, supabaseRateStore } from './_lib/rateLimit.ts'
import { getServiceClient } from './_lib/serviceClient.ts'

const TOKEN_SCOPES = Object.keys(SCOPE_OPS) as TokenScope[]

function supabaseStore(db: SupabaseClient): FinanceStore {
  return {
    async findUserIdByTokenHash(tokenHash) {
      // token_hash es único: como mucho una fila. 'portfolio' solo existe tras la migración que lo admite.
      const { data, error } = await db
        .from('api_tokens')
        .select('user_id, scope')
        .in('scope', TOKEN_SCOPES)
        .eq('token_hash', tokenHash)
        .maybeSingle()
      if (error) throw error
      const row = data as { user_id: string; scope: TokenScope } | null
      return row ? { userId: row.user_id, scope: row.scope } : null
    },
    async touchToken(userId, now, scope) {
      const { error } = await db
        .from('api_tokens')
        .update({ last_used_at: now.toISOString() })
        .eq('user_id', userId)
        .eq('scope', scope)
      if (error) throw error
    },
    async listPending(userId, limit) {
      const { data, error } = await db
        .from('finance_entries')
        .select('id, date, kind, amount, concept, category, relevance')
        .eq('user_id', userId)
        .eq('status', 'pending')
        .order('date', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(limit)
      if (error) throw error
      return (data ?? []) as PendingEntry[]
    },
    async ackEntries(userId, ids, status, now) {
      const { data, error } = await db
        .from('finance_entries')
        .update({ status, processed_at: now.toISOString() })
        .eq('user_id', userId)
        .eq('status', 'pending')
        .in('id', ids)
        .select('id')
      if (error) throw error
      return (data ?? []).length
    },
    async replaceCategories(userId, categories, now) {
      // Primero se guardan las nuevas y después se borran las que ya no vienen: si algo falla a medias sobra alguna,
      // pero el catálogo nunca se queda vacío.
      const updated_at = now.toISOString()
      if (categories.length) {
        const up = await db
          .from('finance_categories')
          .upsert(categories.map((c) => ({ user_id: userId, kind: c.kind, name: c.name, updated_at })), { onConflict: 'user_id,kind,name' })
        if (up.error) throw up.error
      }
      const del = await db.from('finance_categories').delete().eq('user_id', userId).lt('updated_at', updated_at)
      if (del.error) throw del.error
    },
    async replaceHints(userId, hints, now) {
      const { error } = await db
        .from('finance_hints')
        .upsert({ user_id: userId, data: { hints }, updated_at: now.toISOString() }, { onConflict: 'user_id' })
      if (error) throw error
    },
    async replacePortfolio(userId, data, now) {
      const { error } = await db
        .from('portfolio_snapshots')
        .upsert({ user_id: userId, data, updated_at: now.toISOString() }, { onConflict: 'user_id' })
      if (error) throw error
    },
    async upsertSnapshot(userId, month, data, now) {
      const { error } = await db
        .from('finance_snapshots')
        .upsert({ user_id: userId, month, data, updated_at: now.toISOString() }, { onConflict: 'user_id,month' })
      if (error) throw error
    },
  }
}

async function handle(req: Request): Promise<Response> {
  const db = getServiceClient()
  if (!db) return json({ error: 'server_not_configured' }, 500)
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  try {
    return await handleFinanceRequest(req, supabaseStore(db))
  } catch (e) {
    console.error('finance error', e)
    return json({ error: 'internal_error' }, 500)
  }
}

export const GET = handle
export const POST = handle
