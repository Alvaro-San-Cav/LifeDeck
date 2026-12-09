// Cliente de la Steam Web API (https://partner.steamgames.com/doc/webapi). La clave vive solo en el servidor
// (STEAM_API_KEY) y nunca se registra: las URL llevan la clave, así que no se loguean.
import type { Fetch } from './gcal.ts'

const BASE = 'https://api.steampowered.com'

export class SteamError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

export interface SteamGame {
  appid: number
  name: string
  /** Minutos totales. */
  playtime_forever: number
  /** Minutos en las últimas 2 semanas (0 si nada). */
  playtime_2weeks: number
  img_icon_url: string | null
  /** ISO o null si nunca. */
  last_played: string | null
}

export interface SteamPlayer {
  steamid: string
  persona: string | null
  avatar: string | null
  profileUrl: string | null
  /** 3 = perfil público. */
  visibility: number
  nowPlaying: { appid: number; name: string } | null
}

const STEAMID_RE = /^7656119\d{10}$/

/**
 * Qué ha pegado el usuario: SteamID64, URL de perfil (/profiles/<id> o /id/<nombre>) o el nombre de la URL.
 * Devuelve el id o el nombre a resolver; null si no tiene pinta de nada.
 */
export function parseProfileInput(raw: string): { steamid: string } | { vanity: string } | null {
  const s = raw.trim()
  if (STEAMID_RE.test(s)) return { steamid: s }
  const m = /steamcommunity\.com\/(profiles|id)\/([^/?#\s]+)/i.exec(s)
  if (m) {
    if (m[1].toLowerCase() === 'profiles') return STEAMID_RE.test(m[2]) ? { steamid: m[2] } : null
    return /^[A-Za-z0-9_-]{2,32}$/.test(m[2]) ? { vanity: m[2] } : null
  }
  return /^[A-Za-z0-9_-]{2,32}$/.test(s) ? { vanity: s } : null
}

async function get(fetchFn: Fetch, path: string, params: Record<string, string>): Promise<unknown> {
  const q = new URLSearchParams(params).toString()
  const res = await fetchFn(`${BASE}${path}?${q}`, { headers: { accept: 'application/json' } })
  if (res.status === 403 || res.status === 401) throw new SteamError(503, 'bad_key')
  if (res.status === 429) throw new SteamError(429, 'rate_limited')
  if (!res.ok) throw new SteamError(502, 'steam_error')
  return readJson(res)
}

/** Cuerpo JSON de Steam; una página de error HTML (pasa con mantenimientos) es un fallo de Steam, no un 500. */
async function readJson(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown
  } catch {
    throw new SteamError(502, 'steam_error')
  }
}

export async function resolveVanity(fetchFn: Fetch, key: string, vanity: string): Promise<string | null> {
  const body = (await get(fetchFn, '/ISteamUser/ResolveVanityURL/v1/', { key, vanityurl: vanity })) as { response?: { success?: number; steamid?: string } }
  const id = body.response?.success === 1 ? body.response.steamid : undefined
  return id && STEAMID_RE.test(id) ? id : null
}

export async function playerSummary(fetchFn: Fetch, key: string, steamid: string): Promise<SteamPlayer | null> {
  const body = (await get(fetchFn, '/ISteamUser/GetPlayerSummaries/v2/', { key, steamids: steamid })) as { response?: { players?: Record<string, unknown>[] } }
  const p = body.response?.players?.[0]
  if (!p) return null
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
  const gameid = Number(p.gameid)
  const gname = str(p.gameextrainfo)
  return {
    steamid,
    persona: str(p.personaname),
    avatar: str(p.avatarfull) ?? str(p.avatarmedium),
    profileUrl: str(p.profileurl),
    visibility: Number(p.communityvisibilitystate) || 0,
    nowPlaying: Number.isFinite(gameid) && gameid > 0 && gname ? { appid: gameid, name: gname.slice(0, 200) } : null,
  }
}

/** Juegos del usuario. null si los «detalles de juegos» del perfil no son públicos (Steam devuelve vacío). */
export async function ownedGames(fetchFn: Fetch, key: string, steamid: string): Promise<SteamGame[] | null> {
  const body = (await get(fetchFn, '/IPlayerService/GetOwnedGames/v1/', {
    key,
    steamid,
    include_appinfo: '1',
    include_played_free_games: '1',
    skip_unvetted_apps: '0',
    format: 'json',
  })) as { response?: { games?: Record<string, unknown>[] } }
  const games = body.response?.games
  if (!Array.isArray(games)) return null
  return mapGames(games)
}

/**
 * Jugados en las últimas 2 semanas. Incluye los prestados por Family Sharing, que GetOwnedGames no
 * devuelve. [] si el perfil no lo deja ver.
 */
export async function recentGames(fetchFn: Fetch, key: string, steamid: string): Promise<SteamGame[]> {
  const body = (await get(fetchFn, '/IPlayerService/GetRecentlyPlayedGames/v1/', { key, steamid, count: '0', format: 'json' })) as {
    response?: { games?: Record<string, unknown>[] }
  }
  const games = body.response?.games
  return Array.isArray(games) ? mapGames(games) : []
}

/** Une propios y recientes: los recientes que no están entre los propios se añaden. */
export function mergeGames(owned: readonly SteamGame[], recent: readonly SteamGame[]): SteamGame[] {
  const ids = new Set(owned.map((g) => g.appid))
  return [...owned, ...recent.filter((g) => !ids.has(g.appid))]
}

function mapGames(games: Record<string, unknown>[]): SteamGame[] {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0)
  return games
    .filter((g) => g && typeof g === 'object' && Number.isInteger(g.appid))
    .map((g) => {
      const last = n(g.rtime_last_played)
      return {
        appid: g.appid as number,
        name: (typeof g.name === 'string' && g.name ? g.name : `App ${g.appid}`).slice(0, 200),
        playtime_forever: n(g.playtime_forever),
        playtime_2weeks: n(g.playtime_2weeks),
        img_icon_url: typeof g.img_icon_url === 'string' && /^[0-9a-f]{40}$/.test(g.img_icon_url) ? g.img_icon_url : null,
        last_played: last > 0 ? new Date(last * 1000).toISOString() : null,
      }
    })
}

export interface PlaytimeRow {
  appid: number
  /** Hora de la sync: los minutos se jugaron desde la anterior. */
  at: string
  minutes: number
}

/**
 * Minutos jugados desde la última sync, por juego: diferencia de playtime_forever con lo guardado.
 * Un juego que no estaba (comprado o añadido después) cuenta si se jugó tras la última sync.
 */
export function playtimeDiff(prev: ReadonlyMap<number, number>, games: readonly SteamGame[], lastSyncAt: string | null, now: number): PlaytimeRow[] {
  const at = new Date(now).toISOString()
  const since = lastSyncAt ? Date.parse(lastSyncAt) : NaN
  const out: PlaytimeRow[] = []
  for (const g of games) {
    const before = prev.get(g.appid)
    let minutes = 0
    if (before !== undefined) minutes = g.playtime_forever - before
    else if (Number.isFinite(since) && g.last_played && Date.parse(g.last_played) > since) minutes = Math.min(g.playtime_forever, g.playtime_2weeks || g.playtime_forever)
    // Más de lo que cabe desde la última sync es un ajuste de Steam, no juego real: se recorta.
    if (Number.isFinite(since)) minutes = Math.min(minutes, Math.ceil((now - since) / 60_000))
    if (minutes > 0) out.push({ appid: g.appid, at, minutes })
  }
  return out
}

export interface StoreHit {
  appid: number
  name: string
}

/** Busca juegos en la tienda de Steam por nombre (sin clave). */
export async function storeSearch(fetchFn: Fetch, term: string): Promise<StoreHit[]> {
  const q = new URLSearchParams({ term, l: 'spanish', cc: 'ES' }).toString()
  const res = await fetchFn(`https://store.steampowered.com/api/storesearch/?${q}`, { headers: { accept: 'application/json' } })
  if (!res.ok) throw new SteamError(502, 'steam_error')
  const body = (await readJson(res)) as { items?: unknown } | null
  const items = Array.isArray(body?.items) ? (body.items as Record<string, unknown>[]) : []
  return items
    .filter((i) => i && typeof i === 'object' && Number.isInteger(i.id) && typeof i.name === 'string')
    .slice(0, 10)
    .map((i) => ({ appid: i.id as number, name: (i.name as string).slice(0, 200) }))
}
