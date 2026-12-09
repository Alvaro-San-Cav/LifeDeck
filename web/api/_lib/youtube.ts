// YouTube Data API v3 con el token OAuth de la cuenta de Google ya conectada (scope youtube.readonly).
// Solo se piden detalles públicos de vídeos (duración, categoría): el historial viene de Google Takeout,
// porque la API de YouTube no expone el historial de reproducciones.
import { GoogleError, type Fetch } from './gcal.ts'

const VIDEOS_URL = 'https://www.googleapis.com/youtube/v3/videos'
/** Máximo de ids por llamada de videos.list (1 unidad de cuota cada una). */
export const VIDEOS_PER_CALL = 50
/** Máximo de ids por petición a nuestro endpoint (4 llamadas a Google). */
export const MAX_IDS_PER_REQUEST = 200

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/

export interface VideoDetail {
  id: string
  /** null si el vídeo ya no existe o es privado. */
  duration_s: number | null
  category_id: number | null
}

/** 'PT1H2M3S' -> 3723; 'P1DT2H' -> 93600; null si no se entiende (p. ej. directos 'P0D' -> 0). */
export function parseIsoDuration(v: unknown): number | null {
  if (typeof v !== 'string') return null
  const m = v.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/)
  if (!m) return null
  const [, d, h, min, s] = m
  return Math.round(Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0))
}

/** Ids válidos y únicos, recortados a MAX_IDS_PER_REQUEST. */
export function cleanVideoIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out = new Set<string>()
  for (const v of raw) {
    if (typeof v === 'string' && VIDEO_ID_RE.test(v)) out.add(v)
    if (out.size >= MAX_IDS_PER_REQUEST) break
  }
  return [...out]
}

type GVideo = { id?: string; contentDetails?: { duration?: string }; snippet?: { categoryId?: string } }

/** Detalles de los vídeos; los que Google no devuelve salen con duration_s null (no disponibles). */
export async function fetchVideoDetails(fetchFn: Fetch, token: string, ids: readonly string[]): Promise<VideoDetail[]> {
  const found = new Map<string, VideoDetail>()
  for (let i = 0; i < ids.length; i += VIDEOS_PER_CALL) {
    const chunk = ids.slice(i, i + VIDEOS_PER_CALL)
    const q = new URLSearchParams({ part: 'contentDetails,snippet', id: chunk.join(','), maxResults: '50' })
    const res = await fetchFn(VIDEOS_URL + '?' + q.toString(), { headers: { authorization: 'Bearer ' + token } })
    const body = (await res.json().catch(() => ({}))) as { items?: GVideo[]; error?: { message?: string } }
    if (!res.ok) throw new GoogleError(res.status, body.error?.message ?? 'youtube_error')
    for (const v of body.items ?? []) {
      if (!v.id) continue
      const cat = Number(v.snippet?.categoryId)
      found.set(v.id, {
        id: v.id,
        duration_s: parseIsoDuration(v.contentDetails?.duration),
        category_id: Number.isFinite(cat) && cat > 0 ? cat : null,
      })
    }
  }
  return ids.map((id) => found.get(id) ?? { id, duration_s: null, category_id: null })
}
