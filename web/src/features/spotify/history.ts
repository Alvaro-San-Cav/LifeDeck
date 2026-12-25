// Parser de la exportación de datos de Spotify (spotify.com › Cuenta › Privacidad › Descargar tus datos).
// Corre en el navegador. Dos formatos:
//  - Historial ampliado (Streaming_History_Audio_*.json, antes endsong_*.json): {ts, ms_played,
//    master_metadata_track_name, master_metadata_album_artist_name, master_metadata_album_album_name,
//    spotify_track_uri}. `ts` es cuándo TERMINÓ la reproducción (UTC).
//  - Datos de la cuenta (StreamingHistory_music_*.json): {endTime 'YYYY-MM-DD HH:MM' UTC, artistName,
//    trackName, msPlayed}. Solo el último año.
// Se descartan podcasts/vídeos (sin canción) y reproducciones de menos de 5 s (saltos).
import type { Play } from './types'

export type ParseResult =
  | { ok: true; plays: Play[]; skipped: number; kind: 'extended' | 'account' }
  | { ok: false; error: 'json' | 'format' | 'empty' }

const MAX_STR = 300
const MIN_MS = 5000

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, MAX_STR) : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null)

function isoFrom(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** 'YYYY-MM-DD HH:MM' (UTC) → ISO. */
function isoFromEndTime(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/)
  if (!m) return isoFrom(v)
  const t = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4] ?? '00'}Z`)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

function trackIdFromUri(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const m = v.match(/^spotify:track:([A-Za-z0-9]{10,40})$/)
  return m ? m[1] : null
}

function dedupe(plays: Play[]): Play[] {
  const by = new Map<string, Play>()
  for (const p of plays) if (!by.has(p.played_at)) by.set(p.played_at, p)
  return [...by.values()].sort((a, b) => a.played_at.localeCompare(b.played_at))
}

/** Lee un archivo JSON de la exportación de Spotify. */
export function parseSpotifyExport(text: string): ParseResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'json' }
  }
  if (!Array.isArray(data)) return { ok: false, error: 'format' }
  if (!data.length) return { ok: false, error: 'empty' }
  const sample = data.find(isObj)
  if (!sample) return { ok: false, error: 'format' }
  const extended = 'ts' in sample || 'master_metadata_track_name' in sample
  const account = 'endTime' in sample || 'trackName' in sample
  if (!extended && !account) return { ok: false, error: 'format' }

  const plays: Play[] = []
  let skipped = 0
  for (const it of data) {
    if (!isObj(it)) {
      skipped++
      continue
    }
    if (extended) {
      const track = str(it.master_metadata_track_name)
      const artist = str(it.master_metadata_album_artist_name)
      const ms = num(it.ms_played)
      const at = isoFrom(it.ts)
      if (!track || !artist || !at || ms === null || ms < MIN_MS) {
        skipped++
        continue
      }
      plays.push({
        played_at: at,
        track_id: trackIdFromUri(it.spotify_track_uri),
        track,
        artist,
        album: str(it.master_metadata_album_album_name),
        duration_ms: null,
        ms_played: ms,
        context: null,
        source: 'import',
      })
    } else {
      const track = str(it.trackName)
      const artist = str(it.artistName)
      const ms = num(it.msPlayed)
      const at = isoFromEndTime(it.endTime)
      if (!track || !artist || !at || ms === null || ms < MIN_MS) {
        skipped++
        continue
      }
      plays.push({ played_at: at, track_id: null, track, artist, album: null, duration_ms: null, ms_played: ms, context: null, source: 'import' })
    }
  }
  const unique = dedupe(plays)
  skipped += plays.length - unique.length
  if (!unique.length) return { ok: false, error: 'empty' }
  return { ok: true, plays: unique, skipped, kind: extended ? 'extended' : 'account' }
}

/**
 * Margen entre el played_at de la sync (con milisegundos) y el de la exportación: `ts` va al segundo
 * y el `endTime` de «Datos de la cuenta» al minuto.
 */
export const TWIN_MS = 90_000

/**
 * Filas de la sync que la exportación ya trae: misma canción (id o título) y final a menos de TWIN_MS.
 * Como played_at no coincide al milisegundo, la unicidad (user_id, played_at) no las junta y la misma
 * escucha contaría dos veces. Gana la exportación, que sabe lo escuchado de verdad (ms_played).
 * Si played_at es idéntico no hay gemela: el upsert ignoró la importada y la de la sync es la única fila.
 */
export function syncTwins<T extends Pick<Play, 'played_at' | 'track_id' | 'track'>>(synced: readonly T[], imported: readonly Pick<Play, 'played_at' | 'track_id' | 'track'>[]): T[] {
  if (!synced.length) return []
  let lo = Infinity
  let hi = -Infinity
  for (const s of synced) {
    const t = Date.parse(s.played_at)
    if (t < lo) lo = t
    if (t > hi) hi = t
  }
  const byKey = new Map<string, number[]>()
  const add = (k: string, t: number) => {
    const a = byKey.get(k)
    if (a) a.push(t)
    else byKey.set(k, [t])
  }
  for (const p of imported) {
    const t = Date.parse(p.played_at)
    if (t < lo - TWIN_MS || t > hi + TWIN_MS) continue
    if (p.track_id) add('id:' + p.track_id, t)
    add('n:' + p.track.toLowerCase(), t)
  }
  return synced.filter((s) => {
    const t = Date.parse(s.played_at)
    const near = (k: string) => byKey.get(k)?.some((x) => x !== t && Math.abs(x - t) <= TWIN_MS) ?? false
    return (s.track_id !== null && near('id:' + s.track_id)) || near('n:' + s.track.toLowerCase())
  })
}

/** Lo que la fila de la sync sabe y la exportación puede no traer. */
type TwinData = Pick<Play, 'played_at' | 'track_id' | 'track' | 'album' | 'duration_ms' | 'context'>

/**
 * Antes de borrar las gemelas de la sync, cada importada hereda de la suya lo que le falte: id, álbum,
 * duración y contexto. «Datos de la cuenta» no trae ni id ni álbum (y ninguna exportación trae duración
 * ni contexto): sin esto, al borrar la gemela ese tramo se quedaría sin álbumes y sus canciones se
 * agruparían por título, separadas de las de la sync (que van por id). Mismo criterio que syncTwins;
 * con varias candidatas, la más cercana en el tiempo. Lo que la exportación ya trae no se toca.
 */
export function inheritFromTwins(imported: readonly Play[], synced: readonly TwinData[]): Play[] {
  if (!synced.length) return [...imported]
  const byKey = new Map<string, { t: number; row: TwinData }[]>()
  const add = (k: string, t: number, row: TwinData) => {
    const a = byKey.get(k)
    if (a) a.push({ t, row })
    else byKey.set(k, [{ t, row }])
  }
  for (const s of synced) {
    const t = Date.parse(s.played_at)
    if (s.track_id) add('id:' + s.track_id, t, s)
    add('n:' + s.track.toLowerCase(), t, s)
  }
  /** Gemela más cercana (misma canción, final a menos de TWIN_MS y no idéntico). */
  const nearest = (p: Play): TwinData | null => {
    const t = Date.parse(p.played_at)
    const keys = p.track_id ? ['id:' + p.track_id, 'n:' + p.track.toLowerCase()] : ['n:' + p.track.toLowerCase()]
    let twin: TwinData | null = null
    let best = Infinity
    for (const k of keys) {
      for (const c of byKey.get(k) ?? []) {
        const d = Math.abs(c.t - t)
        if (d !== 0 && d <= TWIN_MS && d < best) {
          best = d
          twin = c.row
        }
      }
    }
    return twin
  }
  return imported.map((p) => {
    if (p.track_id !== null && p.album !== null && p.duration_ms !== null && p.context !== null) return p
    const twin = nearest(p)
    if (!twin) return p
    return {
      ...p,
      track_id: p.track_id ?? twin.track_id,
      album: p.album ?? twin.album,
      duration_ms: p.duration_ms ?? (twin.duration_ms === null ? null : Number(twin.duration_ms)),
      context: p.context ?? twin.context,
    }
  })
}

/** ¿Hora exacta al minuto? Así vienen los «Datos de la cuenta»; el historial ampliado va al segundo. */
export const minuteOnly = (p: Pick<Play, 'played_at'>) => Date.parse(p.played_at) % 60_000 === 0

/**
 * Entre los dos formatos la misma escucha lleva horas distintas (18:23:00 y 18:23:41) y contaría dos veces. Gana la del
 * historial ampliado. `incoming` = lo que se importa; `saved` = lo ya importado antes de esas fechas.
 * - `plays`: lo que hay que guardar (sin las de «Datos de la cuenta» que ya están en el ampliado guardado).
 * - `replaced`: filas guardadas de «Datos de la cuenta» que el ampliado que llega sustituye.
 */
export function crossFormat<T extends Pick<Play, 'played_at' | 'track_id' | 'track'>>(incoming: readonly Play[], saved: readonly T[]): { plays: Play[]; replaced: T[] } {
  const isAccount = (p: Play) => p.track_id === null && minuteOnly(p)
  const precise = saved.filter((r) => !minuteOnly(r))
  const known = new Set(syncTwins(incoming.filter(isAccount), precise as readonly Pick<Play, 'played_at' | 'track_id' | 'track'>[]))
  const times = new Set(incoming.map((p) => Date.parse(p.played_at)))
  return {
    plays: incoming.filter((p) => !known.has(p)),
    // Una guardada con la misma hora que otra que llega no se toca: el upsert ignora la nueva y es la única fila.
    replaced: syncTwins(saved.filter((r) => minuteOnly(r) && !times.has(Date.parse(r.played_at))), incoming.filter((p) => !isAccount(p))),
  }
}

/** Junta varios archivos (un año por archivo en el historial ampliado), sin duplicados y en orden. */
export function mergeFiles(results: ParseResult[]): Play[] {
  const of = (kind: 'extended' | 'account') => dedupe(results.flatMap((r) => (r.ok && r.kind === kind ? r.plays : [])))
  const extended = of('extended')
  const account = of('account')
  const twins = new Set(syncTwins(account, extended))
  return dedupe([...extended, ...account.filter((p) => !twins.has(p))])
}
