// /api/garmin?op=status|connect|disconnect|sync  (Authorization: Bearer <JWT de Supabase>)
import { getClient } from '../gcal/_store.ts'
import { garminConfigFromEnv, handleGarminRequest } from '../_lib/handleGarmin.ts'
import { supabaseGarminStore } from './_store.ts'
import { rateLimited, supabaseRateStore } from '../_lib/rateLimit.ts'
import { errorMessage, jsonError } from '../_lib/serviceClient.ts'

async function handle(req: Request): Promise<Response> {
  const db = getClient()
  if (!db) return jsonError('server_misconfigured', 500)
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  try {
    return await handleGarminRequest(req, supabaseGarminStore(db), garminConfigFromEnv(process.env), fetch)
  } catch (e) {
    // Solo el mensaje: nunca la clave ni el token.
    console.error('garmin error', errorMessage(e))
    return jsonError('internal', 500)
  }
}

export const GET = handle
export const POST = handle
