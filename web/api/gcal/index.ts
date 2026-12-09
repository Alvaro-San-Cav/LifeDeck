// /api/gcal?op=status|connect|disconnect|events  (Authorization: Bearer <JWT de Supabase>)
import { configFromEnv, handleGcalRequest } from '../_lib/handleGcal.ts'
import { getClient, supabaseGcalStore } from './_store.ts'
import { rateLimited, supabaseRateStore } from '../_lib/rateLimit.ts'
import { errorMessage, jsonError } from '../_lib/serviceClient.ts'

async function handle(req: Request): Promise<Response> {
  const db = getClient()
  if (!db) return jsonError('server_misconfigured', 500)
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  try {
    return await handleGcalRequest(req, supabaseGcalStore(db), configFromEnv(process.env, new URL(req.url).origin), fetch)
  } catch (e) {
    console.error('gcal error', errorMessage(e))
    return jsonError('internal', 500)
  }
}

export const GET = handle
export const POST = handle
export const PATCH = handle
export const DELETE = handle
