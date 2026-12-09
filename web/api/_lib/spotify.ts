// Spotify Web API: OAuth (authorization code, servidor), recently-played y top. Lógica pura con fetch inyectado.
// El refresh token se guarda cifrado (mismas claves derivadas que Google: encryptToken/decryptToken de gcal.ts)
// en public.spotify_accounts (sin políticas RLS: solo service role).
// Docs: developer.spotify.com/documentation/web-api — /authorize, /api/token, /v1/me,
// /v1/me/player/recently-played (máx. 50, cursor `after` en ms), /v1/me/top/{artists|tracks}.
import type { Fetch } from './gcal.ts'

export const SPOTIFY_SCOPES = 'user-read-recently-played user-top-read'
const AUTH_URL = 'https://accounts.spotify.com/authorize'
const TOKEN_URL = 'https://accounts.spotify.com/api/token'
const API = 'https://api.spotify.com/v1'

export interface SpotifyConfig {
  clientId: string
  clientSecret: string
  redirectUri: string
  /** Material secreto del servidor (service role key) del que se derivan las claves. */
  secret: string
}

export class SpotifyError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max = 300): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null)

export function authUrl(cfg: SpotifyConfig, state: string): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    scope: SPOTIFY_SCOPES,
    redirect_uri: cfg.redirectUri,
    state,
  })
  return `${AUTH_URL}?${q}`
}

async function tokenRequest(cfg: SpotifyConfig, body: Record<string, string>, fetchFn: Fetch): Promise<Obj> {
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      authorization: 'Basic ' + Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64'),
    },
    body: new URLSearchParams(body).toString(),
  })
  const data = (await res.json().catch(() => null)) as unknown
  if (!res.ok || !isObj(data)) {
    const err = isObj(data) && typeof data.error === 'string' ? data.error : 'token_error'
    // invalid_grant: el usuario revocó el acceso o el token caducó → hay que reconectar.
    throw new SpotifyError(res.status, err === 'invalid_grant' ? 'spotify_revoked' : err)
  }
  return data
}

/** code → refresh token (+ access token para leer el perfil al momento). */
export async function exchangeCode(cfg: SpotifyConfig, code: string, fetchFn: Fetch): Promise<{ refreshToken: string; accessToken: string }> {
  const d = await tokenRequest(cfg, { grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri }, fetchFn)
  const refreshToken = str(d.refresh_token, 2000)
  const accessToken = str(d.access_token, 2000)
  if (!refreshToken || !accessToken) throw new SpotifyError(502, 'no_refresh_token')
  return { refreshToken, accessToken }
}

/** refresh → access token. Spotify puede devolver un refresh token nuevo: hay que guardarlo. */
export async function refreshAccess(cfg: SpotifyConfig, refreshToken: string, fetchFn: Fetch): Promise<{ accessToken: string; newRefreshToken: string | null }> {
  const d = await tokenRequest(cfg, { grant_type: 'refresh_token', refresh_token: refreshToken }, fetchFn)
  const accessToken = str(d.access_token, 2000)
  if (!accessToken) throw new SpotifyError(502, 'no_access_token')
  return { accessToken, newRefreshToken: str(d.refresh_token, 2000) }
}

async function apiGet(fetchFn: Fetch, token: string, path: string): Promise<unknown> {
  const res = await fetchFn(API + path, { headers: { authorization: 'Bearer ' + token, accept: 'application/json' } })
  if (res.status === 401) throw new SpotifyError(401, 'spotify_revoked')
  if (res.status === 403) throw new SpotifyError(403, 'spotify_forbidden')
  if (res.status === 429) throw new SpotifyError(429, 'rate_limited')
  if (!res.ok) throw new SpotifyError(502, 'spotify_error')
  return res.json().catch(() => null)
}

export async function me(fetchFn: Fetch, token: string): Promise<{ id: string | null; name: string | null }> {
  const d = await apiGet(fetchFn, token, '/me')
  return isObj(d) ? { id: str(d.id, 120), name: str(d.display_name, 120) ?? str(d.id, 120) } : { id: null, name: null }
}

export interface PlayRow {
  played_at: string
  track_id: string | null
  track: string
  artist: string
  album: string | null
  duration_ms: number | null
  ms_played: number | null
  context: string | null
  source: 'api'
}

const artistsOf = (v: unknown): string | null => {
  if (!Array.isArray(v)) return null
  const names = v.map((a) => (isObj(a) ? str(a.name, 120) : null)).filter((x): x is string => !!x)
  return names.length ? names.join(', ').slice(0, 300) : null
}

/** items de recently-played → filas (sin podcasts ni elementos rotos). */
export function mapRecentlyPlayed(body: unknown): PlayRow[] {
  const items = isObj(body) && Array.isArray(body.items) ? body.items : []
  const out: PlayRow[] = []
  for (const it of items) {
    if (!isObj(it) || !isObj(it.track)) continue
    const t = it.track
    const playedAt = typeof it.played_at === 'string' && !Number.isNaN(Date.parse(it.played_at)) ? new Date(it.played_at).toISOString() : null
    const track = str(t.name)
    const artist = artistsOf(t.artists)
    if (!playedAt || !track || !artist) continue
    out.push({
      played_at: playedAt,
      track_id: str(t.id, 64),
      track,
      artist,
      album: isObj(t.album) ? str(t.album.name) : null,
      duration_ms: int(t.duration_ms),
      // recently-played no dice cuánto escuchaste: se toma la duración (cota superior).
      ms_played: null,
      context: isObj(it.context) ? str(it.context.type, 40) : null,
      source: 'api',
    })
  }
  return out
}

/** Últimas reproducciones después de `afterMs` (máx. 50: es lo que permite la API). */
export async function recentlyPlayed(fetchFn: Fetch, token: string, afterMs: number | null): Promise<PlayRow[]> {
  const q = new URLSearchParams({ limit: '50' })
  if (afterMs) q.set('after', String(afterMs))
  return mapRecentlyPlayed(await apiGet(fetchFn, token, `/me/player/recently-played?${q}`))
}

export type TopRange = 'short_term' | 'medium_term' | 'long_term'
export const TOP_RANGES: readonly TopRange[] = ['short_term', 'medium_term', 'long_term']

const imageOf = (v: unknown): string | null => {
  if (!Array.isArray(v) || !v.length) return null
  // La más pequeña que mida al menos 64 px (o la última).
  const imgs = v.filter(isObj).sort((a, b) => (int(a.width) ?? 0) - (int(b.width) ?? 0))
  const pick = imgs.find((i) => (int(i.width) ?? 0) >= 64) ?? imgs[imgs.length - 1]
  const url = pick ? str(pick.url, 500) : null
  return url && url.startsWith('https://') ? url : null
}

export interface TopResult {
  artists: { name: string; image: string | null; genres: string[] }[]
  tracks: { name: string; artist: string; image: string | null }[]
}

export function mapTop(artistsBody: unknown, tracksBody: unknown): TopResult {
  const a = isObj(artistsBody) && Array.isArray(artistsBody.items) ? artistsBody.items : []
  const t = isObj(tracksBody) && Array.isArray(tracksBody.items) ? tracksBody.items : []
  return {
    artists: a.filter(isObj).flatMap((x) => {
      const name = str(x.name, 120)
      if (!name) return []
      const genres = Array.isArray(x.genres) ? x.genres.map((g) => str(g, 60)).filter((g): g is string => !!g).slice(0, 3) : []
      return [{ name, image: imageOf(x.images), genres }]
    }),
    tracks: t.filter(isObj).flatMap((x) => {
      const name = str(x.name)
      const artist = artistsOf(x.artists)
      if (!name || !artist) return []
      return [{ name, artist, image: isObj(x.album) ? imageOf(x.album.images) : null }]
    }),
  }
}

export async function top(fetchFn: Fetch, token: string, range: TopRange): Promise<TopResult> {
  const [a, t] = await Promise.all([
    apiGet(fetchFn, token, `/me/top/artists?time_range=${range}&limit=20`),
    apiGet(fetchFn, token, `/me/top/tracks?time_range=${range}&limit=20`),
  ])
  return mapTop(a, t)
}
