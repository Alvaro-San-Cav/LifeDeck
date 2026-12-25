// Datos de Steam: /api/steam (conectar, sync, estado) + tablas steam_games y steam_playtime (0034_steam.sql).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchAllPages } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

export const steamKeys = {
  all: ['steam'] as const,
  status: ['steam', 'status'] as const,
  games: ['steam', 'games'] as const,
  playtime: (since: string) => ['steam', 'playtime', since] as const,
  sync: ['steam', 'sync'] as const,
}

export class SteamApiError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

async function call<T>(query: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new SteamApiError(401, 'unauthorized')
  const res = await fetch('/api/steam?' + query, {
    ...init,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers ?? {}) },
  })
  const body = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new SteamApiError(res.status, body.error ?? 'error')
  return body
}

export const STEAM_ERROR: Record<string, string> = {
  profile_not_found: 'Steam no devuelve ese perfil.',
  invalid: 'No se pudo comprobar el inicio de sesión en Steam (caducado o abierto en otro navegador). Prueba otra vez.',
  denied: 'Has cancelado el inicio de sesión en Steam.',
  error: 'No se pudo conectar con Steam. Inténtalo de nuevo.',
  unverified: 'Verifica tu cuenta iniciando sesión con Steam para seguir sincronizando.',
  private_profile: 'Tu perfil de Steam es privado. Ponlo público en Steam › Perfil › Editar perfil › Privacidad.',
  private_games:
    'Steam no devuelve tus juegos. La clave de la API tiene que ser de esta misma cuenta de Steam; si lo es, pon «Detalles de juegos» en «Solo amigos» o «Público» (Perfil › Editar perfil › Privacidad).',
  not_configured: 'Falta la clave de la API de Steam en el servidor (STEAM_API_KEY en Vercel).',
  bad_key: 'Steam rechaza la clave de la API. Revisa STEAM_API_KEY en Vercel.',
  rate_limited: 'Steam limita las consultas ahora mismo. Prueba en un rato.',
  already_owned: 'Ese juego ya está en tu biblioteca con sus horas reales.',
  bad_game: 'Elige un juego y pon tus horas.',
}
export const steamErrorText = (e: unknown) => (e instanceof SteamApiError && STEAM_ERROR[e.message]) || 'No se pudo hablar con Steam. Inténtalo de nuevo.'

export interface SteamStatus {
  configured: boolean
  connected: boolean
  /** Propiedad demostrada con "Iniciar sesión con Steam"; sin esto no se sincroniza. */
  verified: boolean
  persona: string | null
  avatar: string | null
  last_sync_at: string | null
  now_playing: { appid: number; name: string } | null
}

export function useSteamStatus() {
  return useQuery({
    queryKey: steamKeys.status,
    enabled: isSupabaseConfigured,
    staleTime: 60_000,
    retry: false,
    queryFn: () => call<SteamStatus>('op=status'),
  })
}

export function useConnectSteam() {
  const qc = useQueryClient()
  return useMutation({
    // Devuelve la URL del login de Steam; la vuelta (/api/steam?op=callback) vincula la cuenta y redirige a /steam.
    mutationFn: () => call<{ url: string }>('op=connect', { method: 'POST' }),
    onSuccess: ({ url }) => window.location.assign(url),
    onSettled: () => qc.invalidateQueries({ queryKey: steamKeys.all }),
  })
}

export function useSyncSteam() {
  const qc = useQueryClient()
  return useMutation({
    // Clave común: la fila de la cuenta muestra el giro también durante la sync automática al abrir.
    mutationKey: steamKeys.sync,
    mutationFn: () => call<{ minutes: number }>('op=sync', { method: 'POST' }),
    onSettled: () => qc.invalidateQueries({ queryKey: steamKeys.all }),
  })
}

export function useDisconnectSteam() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => call<{ ok: true }>('op=disconnect', { method: 'POST' }),
    onSettled: () => qc.invalidateQueries({ queryKey: steamKeys.all }),
  })
}

export interface SteamGame {
  appid: number
  name: string
  playtime_forever: number
  playtime_2weeks: number
  img_icon_url: string | null
  last_played: string | null
  /** Prestado añadido a mano (Family Sharing). */
  manual: boolean
}

export function useSteamGames(enabled = true) {
  return useQuery({
    queryKey: steamKeys.games,
    enabled: enabled && isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: () =>
      fetchAllPages<SteamGame>(
        (from, to) =>
          supabase
            .from('steam_games' as never)
            .select('appid, name, playtime_forever, playtime_2weeks, img_icon_url, last_played, manual')
            .order('playtime_forever', { ascending: false })
            .order('appid')
            .range(from, to) as unknown as PromiseLike<{ data: SteamGame[] | null; error: unknown }>,
      ),
  })
}

export interface Playtime {
  appid: number
  at: string
  minutes: number
}

/** Minutos jugados desde `since` (ISO). */
export function useSteamPlaytime(since: string, enabled = true) {
  return useQuery({
    queryKey: steamKeys.playtime(since),
    enabled: enabled && isSupabaseConfigured,
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: () =>
      fetchAllPages<Playtime>(
        (from, to) =>
          supabase
            .from('steam_playtime' as never)
            .select('appid, at, minutes')
            .gte('at', since)
            .order('at', { ascending: true })
            .order('appid')
            .range(from, to) as unknown as PromiseLike<{ data: Playtime[] | null; error: unknown }>,
      ),
  })
}

/** Icono del juego; sin él (p. ej. añadidos a mano), la cápsula pequeña de la tienda. */
export const iconUrl = (g: Pick<SteamGame, 'appid' | 'img_icon_url'>) =>
  g.img_icon_url
    ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.img_icon_url}.jpg`
    : `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.appid}/capsule_sm_120.jpg`

export interface StoreHit {
  appid: number
  name: string
}

/** Busca en la tienda de Steam (a través del servidor). */
export function useStoreSearch(q: string) {
  const term = q.trim()
  return useQuery({
    queryKey: [...steamKeys.all, 'search', term],
    enabled: term.length >= 2 && isSupabaseConfigured,
    staleTime: 10 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: async () => (await call<{ items: StoreHit[] }>('op=search&q=' + encodeURIComponent(term))).items,
  })
}

export function useAddManualGame() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (g: { appid: number; name: string; hours: number }) => call<{ ok: true }>('op=add_manual', { method: 'POST', body: JSON.stringify(g) }),
    onSettled: () => qc.invalidateQueries({ queryKey: steamKeys.games }),
  })
}

export function useDeleteManualGame() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (appid: number) => call<{ ok: true }>('op=delete_manual', { method: 'POST', body: JSON.stringify({ appid }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: steamKeys.games }),
  })
}
