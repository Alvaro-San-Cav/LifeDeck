// Receptor de Overland (https://github.com/aaronpk/Overland-iOS): lotes de puntos GeoJSON por POST.
// Overland borra el lote del móvil solo si la respuesta es {"result":"ok"}; si fallamos, lo reintenta.
import { createHash } from 'node:crypto'

export interface LocationRow {
  user_id: string
  t: string
  lat: number
  lon: number
  acc: number | null
  alt: number | null
  speed: number | null
  motion: string | null
  battery: number | null
}

export interface LocationStore {
  findUserIdByTokenHash(hash: string): Promise<string | null>
  /** Inserta ignorando duplicados (user_id, t): Overland puede reenviar un lote. */
  insertPoints(rows: LocationRow[]): Promise<void>
  /** Zonas privadas del usuario (places.private): ningún punto dentro se guarda. */
  loadPrivateZones(userId: string): Promise<PrivateZone[]>
  /** Lugares con aviso al pasar cerca (places.notify). Opcional: sin él no hay avisos. */
  loadAlertPlaces?(userId: string): Promise<AlertPlace[]>
  /** De esos lugares, los que ya avisaron desde `sinceIso`. */
  recentAlerts?(userId: string, placeIds: string[], sinceIso: string): Promise<string[]>
  /** Crea los avisos (el trigger de place_alerts manda el push). */
  addAlerts?(userId: string, placeIds: string[]): Promise<void>
}

export interface AlertPlace {
  id: string
  lat: number
  lon: number
  radius_m: number
}

/** Distancia a la que se avisa (o el radio del lugar, si es mayor): «estás cerca», no «has llegado». */
export const NEAR_M = 250
/** Solo cuenta un punto reciente: un lote atrasado de Overland no debe avisar de algo de hace horas. */
export const ALERT_FRESH_MS = 15 * 60_000
/** Un aviso por lugar cada tanto, aunque sigas por la zona. */
export const ALERT_COOLDOWN_MS = 12 * 3600_000
/** Peor precisión que esto no basta para decir que estás cerca. */
const ALERT_MAX_ACC_M = 150

/** Lugares cerca del punto más reciente y fiable del lote (vacío si es viejo o impreciso). */
export function nearPlaces(rows: readonly LocationRow[], places: readonly AlertPlace[], now = Date.now()): string[] {
  if (!places.length) return []
  let last: LocationRow | null = null
  for (const r of rows) {
    if (r.acc !== null && r.acc > ALERT_MAX_ACC_M) continue
    if (!last || r.t > last.t) last = r
  }
  if (!last || now - Date.parse(last.t) > ALERT_FRESH_MS) return []
  const at = last
  return places.filter((p) => distM(at, p) <= Math.max(NEAR_M, p.radius_m)).map((p) => p.id)
}

export interface PrivateZone {
  lat: number
  lon: number
  radius_m: number
}

/** Distancia en metros (haversine). */
export function distM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6_371_000
  const toR = Math.PI / 180
  const dLat = (b.lat - a.lat) * toR
  const dLon = (b.lon - a.lon) * toR
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Quita los puntos que caen dentro de alguna zona privada. */
export function dropPrivate(rows: LocationRow[], zones: readonly PrivateZone[]): LocationRow[] {
  if (!zones.length) return rows
  return rows.filter((r) => !zones.some((z) => distM(r, z) <= z.radius_m))
}

/** Parado basta un punto cada 10 s. Con 30 s, o contando también los puntos sin `motion`, el Mapa cambiaba paradas en 1 de cada 4 días. */
export const STILL_STEP_MS = 10_000
/** Más lejos que esto del último guardado ya no es estar quieto en el mismo sitio. */
export const STILL_M = 5
const STILL_SPEED = 0.5

// Sin motion no se sabe si estabas quieto: se guarda.
const isStill = (r: LocationRow) => r.motion === 'stationary' && (r.speed === null || r.speed < STILL_SPEED)

/**
 * Quita los puntos repetidos de estar quieto. Overland manda uno por segundo también en reposo (el 90 % de las filas):
 * unos 15 MB al día contra los 500 MB del plan gratuito. Los de movimiento se guardan todos, y también el primero y el
 * último de cada lote. La misma regla, en SQL, está en thin_location_points (0072) para lo que ya había guardado.
 */
export function thinStill(rows: readonly LocationRow[]): LocationRow[] {
  const sorted = [...rows].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0))
  const out: LocationRow[] = []
  for (const [i, r] of sorted.entries()) {
    const last = out[out.length - 1]
    const repeated = last && i < sorted.length - 1 && isStill(r) && Date.parse(r.t) - Date.parse(last.t) < STILL_STEP_MS && distM(last, r) <= STILL_M
    if (!repeated) out.push(r)
  }
  return out
}

/** Más puntos por petición se rechazan (Overland envía lotes de 50–1000 según su ajuste). */
export const MAX_POINTS = 5000
/** Puntos con peor precisión que esto no sirven para el mapa (wifi/antena lejana). */
export const MAX_ACC_M = 500

const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' }
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS })

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex')
}

/** Solo Authorization: Bearer … (campo «Access Token» de Overland). En la URL acabaría en logs. */
export function extractToken(req: Request): string | null {
  const h = req.headers.get('authorization') ?? ''
  const m = /^Bearer\s+(.+)$/i.exec(h)
  return m ? m[1].trim() : null
}

const looksLikeToken = (t: string) => /^[A-Za-z0-9_-]{32,128}$/.test(t)

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Convierte las features del lote en filas válidas (descarta las que no tengan hora o coordenadas). */
export function parseOverland(body: unknown, userId: string, now = Date.now()): LocationRow[] {
  const list = (body as { locations?: unknown })?.locations
  if (!Array.isArray(list)) return []
  const out = new Map<string, LocationRow>()
  for (const f of list.slice(0, MAX_POINTS)) {
    const g = (f as { geometry?: { type?: string; coordinates?: unknown } })?.geometry
    const p = ((f as { properties?: Record<string, unknown> })?.properties ?? {}) as Record<string, unknown>
    if (g?.type !== 'Point' || !Array.isArray(g.coordinates)) continue
    const lon = num(g.coordinates[0])
    const lat = num(g.coordinates[1])
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue
    const ts = typeof p.timestamp === 'string' ? Date.parse(p.timestamp) : NaN
    // Fechas imposibles: antes de 2007 (primer iPhone) o más de un día en el futuro.
    if (!Number.isFinite(ts) || ts < Date.UTC(2007, 0, 1) || ts > now + 86_400_000) continue
    const acc = num(p.horizontal_accuracy)
    if (acc !== null && (acc < 0 || acc > MAX_ACC_M)) continue
    const speed = num(p.speed)
    const motion = Array.isArray(p.motion) && typeof p.motion[0] === 'string' ? p.motion[0].slice(0, 40) : null
    const battery = num(p.battery_level)
    const t = new Date(ts).toISOString()
    out.set(t, {
      user_id: userId,
      t,
      lat: Math.round(lat * 1e6) / 1e6,
      lon: Math.round(lon * 1e6) / 1e6,
      acc,
      alt: num(p.altitude),
      speed: speed !== null && speed >= 0 ? speed : null,
      motion,
      battery: battery !== null && battery >= 0 && battery <= 1 ? battery : null,
    })
  }
  return [...out.values()]
}

async function alertNear(store: LocationStore, userId: string, rows: readonly LocationRow[]): Promise<void> {
  if (!rows.length || !store.loadAlertPlaces || !store.recentAlerts || !store.addAlerts) return
  const now = Date.now()
  const near = nearPlaces(rows, await store.loadAlertPlaces(userId), now)
  if (!near.length) return
  const done = new Set(await store.recentAlerts(userId, near, new Date(now - ALERT_COOLDOWN_MS).toISOString()))
  const due = near.filter((id) => !done.has(id))
  if (due.length) await store.addAlerts(userId, due)
}

export async function handleLocation(req: Request, store: LocationStore): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const token = extractToken(req)
  if (!token || !looksLikeToken(token)) return json({ error: 'unauthorized' }, 401)
  const userId = await store.findUserIdByTokenHash(sha256Hex(token))
  if (!userId) return json({ error: 'unauthorized' }, 401)
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  const parsed = parseOverland(body, userId)
  const rows = parsed.length ? dropPrivate(parsed, await store.loadPrivateZones(userId)) : parsed
  const keep = thinStill(rows)
  for (let i = 0; i < keep.length; i += 1000) await store.insertPoints(keep.slice(i, i + 1000))
  // Avisos de cercanía: con los puntos del lote, incluidos los de zonas privadas (no se guardan, pero estar cerca de
  // casa de alguien no depende de eso). Un fallo aquí no debe hacer que Overland reenvíe el lote.
  try {
    await alertNear(store, userId, parsed)
  } catch (e) {
    console.error('place alerts', e instanceof Error ? e.message : String(e))
  }
  // Aunque se hayan descartado puntos malos, el lote está procesado: Overland puede borrarlo.
  return json({ result: 'ok', saved: keep.length, private: parsed.length - rows.length })
}
