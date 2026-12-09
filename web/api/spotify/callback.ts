// GET /api/spotify/callback?code&state — vuelta del consentimiento de Spotify.
import { configFromEnv, handleSpotifyCallback } from '../_lib/handleSpotify.ts'
import { getClient, supabaseSpotifyStore } from './_store.ts'
import { rateLimited, supabaseRateStore } from '../_lib/rateLimit.ts'

export async function GET(req: Request): Promise<Response> {
  const db = getClient()
  if (!db) return new Response('Servidor sin configurar', { status: 500 })
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  return handleSpotifyCallback(req, supabaseSpotifyStore(db), configFromEnv(process.env, new URL(req.url).origin), fetch)
}
