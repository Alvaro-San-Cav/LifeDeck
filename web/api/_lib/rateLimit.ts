// Rate limit de /api/*: N peticiones por IP y ventana fija, contadas en Postgres (rate_hit, 0043).
// La IP se guarda solo como hash. Si el contador falla, se deja pasar (fail-open): esto frena abuso y
// fuerza bruta, la autenticación la hace cada handler igualmente.
import { createHash } from 'node:crypto'

export const RATE_LIMIT = 60
export const RATE_WINDOW_S = 60

export interface RateStore {
  /** true si la petición entra en el límite; false si lo supera. */
  hit(key: string, limit: number, windowS: number): Promise<boolean>
}

type Rpc = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> }

export function supabaseRateStore(db: Rpc): RateStore {
  return {
    async hit(key, limit, windowS) {
      const { data, error } = await db.rpc('rate_hit', { p_key: key, p_limit: limit, p_window_s: windowS })
      if (error) throw error
      return data === true
    },
  }
}

/** IP del cliente según Vercel (la primera de la cadena de proxies). */
export function clientIp(req: Request): string {
  const h = req.headers
  const raw = h.get('x-vercel-forwarded-for') ?? h.get('x-real-ip') ?? h.get('x-forwarded-for') ?? ''
  return raw.split(',')[0].trim() || 'unknown'
}

export const rateKey = (ip: string) => createHash('sha256').update('lifedeck-rl:' + ip, 'utf8').digest('hex')

/** Respuesta 429 si la IP ha superado el límite; null si puede seguir. */
export async function rateLimited(req: Request, store: RateStore, limit = RATE_LIMIT, windowS = RATE_WINDOW_S): Promise<Response | null> {
  let ok = true
  try {
    ok = await store.hit(rateKey(clientIp(req)), limit, windowS)
  } catch (e) {
    console.error('rate limit', e instanceof Error ? e.message : 'unknown')
  }
  if (ok) return null
  return new Response(JSON.stringify({ error: 'rate_limited' }), {
    status: 429,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'retry-after': String(windowS) },
  })
}
