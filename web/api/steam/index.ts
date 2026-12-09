// /api/steam?op=status|connect|sync|disconnect (Authorization: Bearer <JWT de Supabase>), op=cron (secreto de Vault)
// y op=callback (vuelta del login de Steam: state firmado + cookie del navegador).
import { handleSteamRequest, keyFromEnv } from '../_lib/handleSteam.ts'
import { getClient, supabaseSteamStore } from './_store.ts'
import { rateLimited, supabaseRateStore } from '../_lib/rateLimit.ts'
import { errorMessage, jsonError } from '../_lib/serviceClient.ts'

async function handle(req: Request): Promise<Response> {
  const db = getClient()
  if (!db) return jsonError('server_misconfigured', 500)
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  try {
    return await handleSteamRequest(req, supabaseSteamStore(db), keyFromEnv(process.env), fetch, process.env.SUPABASE_SERVICE_ROLE_KEY ?? null)
  } catch (e) {
    console.error('steam error', errorMessage(e))
    return jsonError('internal', 500)
  }
}

export const GET = handle
export const POST = handle
