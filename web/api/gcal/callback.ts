// GET /api/gcal/callback?code&state — vuelta del consentimiento de Google.
import { configFromEnv, handleGcalCallback } from '../_lib/handleGcal.ts'
import { getClient, supabaseGcalStore } from './_store.ts'
import { rateLimited, supabaseRateStore } from '../_lib/rateLimit.ts'

export async function GET(req: Request): Promise<Response> {
  const db = getClient()
  if (!db) return new Response('Servidor sin configurar', { status: 500 })
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  return handleGcalCallback(req, supabaseGcalStore(db), configFromEnv(process.env, new URL(req.url).origin), fetch)
}
