// /api/spotify?op=status|connect|disconnect|sync|top (Authorization: Bearer <JWT de Supabase>) y op=cron (secreto de Vault).
import { configFromEnv, handleSpotifyRequest } from '../_lib/handleSpotify.ts'
import { getClient, supabaseSpotifyStore } from './_store.ts'
import { rateLimited, supabaseRateStore } from '../_lib/rateLimit.ts'
import { errorMessage, jsonError } from '../_lib/serviceClient.ts'

async function handle(req: Request): Promise<Response> {
  const db = getClient()
  if (!db) return jsonError('server_misconfigured', 500)
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  try {
    return await handleSpotifyRequest(req, supabaseSpotifyStore(db), configFromEnv(process.env, new URL(req.url).origin), fetch)
  } catch (e) {
    console.error('spotify error', errorMessage(e))
    return jsonError('internal', 500)
  }
}

export const GET = handle
export const POST = handle
