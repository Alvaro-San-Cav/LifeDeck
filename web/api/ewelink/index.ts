// /api/ewelink?op=status|connect|disconnect|poll (Authorization: Bearer <JWT de Supabase>), op=cron (secreto de Vault) y
// op=callback: vuelta de la autorización. eWeLink vuelve a /api/ewelink/callback, que vercel.json reescribe aquí (una
// sola función: el plan Hobby admite 12).
import { configFromEnv, handleEwelinkCallback, handleEwelinkRequest } from '../_lib/handleEwelink.ts'
import { getClient, supabaseEwelinkStore } from './_store.ts'
import { rateLimited, supabaseRateStore } from '../_lib/rateLimit.ts'
import { errorMessage, jsonError } from '../_lib/serviceClient.ts'

async function handle(req: Request): Promise<Response> {
  const db = getClient()
  if (!db) return jsonError('server_misconfigured', 500)
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  const url = new URL(req.url)
  const cfg = configFromEnv(process.env, url.origin)
  try {
    if (req.method === 'GET' && url.searchParams.get('op') === 'callback') return await handleEwelinkCallback(req, supabaseEwelinkStore(db), cfg, fetch)
    return await handleEwelinkRequest(req, supabaseEwelinkStore(db), cfg, fetch)
  } catch (e) {
    console.error('ewelink error', errorMessage(e))
    return jsonError('internal', 500)
  }
}

export const GET = handle
export const POST = handle
