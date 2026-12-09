// Token de lectura para Claude (api_tokens, ámbito 'insights') y su registro de accesos — 0055_insights_token.sql.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { generateToken, sha256Hex } from '../widget/token'

// Columnas y tablas sin tipar en el cliente generado.
const db = { from: (t: 'api_tokens' | 'api_token_access') => supabase.from(t as never) }

export const TOKEN_PREFIX = 'ldi_'
export const EXPIRY_DAYS = [1, 7, 30, 90] as const
export type ExpiryDays = (typeof EXPIRY_DAYS)[number]

/** "caduca en 5 días", "caduca en 3 h", "caducado". */
export function expiryLabel(iso: string, now: Date): string {
  const ms = Date.parse(iso) - now.getTime()
  if (!Number.isFinite(ms) || ms <= 0) return 'caducado'
  const h = Math.floor(ms / 3_600_000)
  if (h < 1) return 'caduca en menos de 1 h'
  if (h < 48) return `caduca en ${h} h`
  return `caduca en ${Math.floor(h / 24)} días`
}

export const insightsKeys = {
  all: ['insights'] as const,
  token: ['insights', 'token'] as const,
  access: ['insights', 'access'] as const,
}

export interface InsightsToken {
  created_at: string
  last_used_at: string | null
  expires_at: string
  allow_sensitive: boolean
}

export interface AccessRow {
  id: number
  at: string
  request: string
  status: number
}

export function useInsightsToken() {
  return useQuery({
    queryKey: insightsKeys.token,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<InsightsToken | null> => {
      const { data, error } = await db
        .from('api_tokens')
        .select('created_at, last_used_at, expires_at, allow_sensitive')
        .eq('scope', 'insights')
        .maybeSingle()
      if (error) throw error
      return (data as InsightsToken | null) ?? null
    },
  })
}

export function useInsightsAccess(enabled: boolean) {
  return useQuery({
    queryKey: insightsKeys.access,
    enabled: isSupabaseConfigured && enabled,
    queryFn: async (): Promise<AccessRow[]> => {
      const { data, error } = await db
        .from('api_token_access')
        .select('id, at, request, status')
        .eq('scope', 'insights')
        .order('at', { ascending: false })
        .limit(10)
      if (error) throw error
      return (data ?? []) as AccessRow[]
    },
  })
}

/** Genera (o rota) el token: guarda solo el sha256 y devuelve el token en claro una única vez. */
export function useCreateInsightsToken() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ days, sensitive }: { days: ExpiryDays; sensitive: boolean }): Promise<string> => {
      const token = TOKEN_PREFIX + generateToken()
      const token_hash = await sha256Hex(token)
      // created_at lo fija la BD; la caducidad se comprueba allí (máx. 90 días).
      const expires_at = new Date(Date.now() + days * 86_400_000 - 60_000).toISOString()
      const { error } = await db
        .from('api_tokens')
        .upsert(
          { scope: 'insights', token_hash, last_used_at: null, expires_at, allow_sensitive: sensitive } as never,
          { onConflict: 'user_id,scope' },
        )
      if (error) throw error
      return token
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: insightsKeys.all }),
  })
}

/** Cambia el permiso de datos sensibles del token en vigor (sin rotarlo). */
export function useSetInsightsSensitive() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (sensitive: boolean) => {
      const { error } = await db
        .from('api_tokens')
        .update({ allow_sensitive: sensitive } as never)
        .eq('scope', 'insights')
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: insightsKeys.token }),
  })
}

/** Revoca el token: deja de funcionar al momento. */
export function useRevokeInsightsToken() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { error } = await db.from('api_tokens').delete().eq('scope', 'insights')
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: insightsKeys.all }),
  })
}

export function useClearInsightsAccess() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { error } = await db.from('api_token_access').delete().eq('scope', 'insights')
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: insightsKeys.access }),
  })
}
