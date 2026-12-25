// Modo viaje: días en los que el GPS te sitúa a más de 100 km de casa, agrupados en viajes. Sirve para
// enseñarlos aparte (tiempo allí, distancia) y para sacarlos de las medias normales. Lógica pura.
import { dist, type Pt } from './logic'

export const TRIP_KM = 100

export interface LatLon {
  lat: number
  lon: number
}

const dayOf = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const nextDay = (d: string) => {
  const x = new Date(`${d}T12:00`)
  x.setDate(x.getDate() + 1)
  return dayOf(x.getTime())
}

/** Casa: el sitio marcado como casa o, si no hay, dónde sueles estar de madrugada (2–5 h). */
export function homeFrom(places: readonly { kind: string; lat: number; lon: number; contact_id?: string | null }[], points: readonly Pt[]): LatLon | null {
  const casa = places.find((p) => p.kind === 'casa' && !p.contact_id)
  if (casa) return { lat: casa.lat, lon: casa.lon }
  const night = points.filter((p) => {
    const h = new Date(p.t).getHours()
    return h >= 2 && h < 5
  })
  if (night.length < 10) return null
  const mid = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]
  return { lat: mid(night.map((p) => p.lat)), lon: mid(night.map((p) => p.lon)) }
}

export interface TripDay {
  date: string
  maxKm: number
  /** Punto más lejano de casa ese día. */
  far: LatLon
}

/** Días con algún punto a más de `minKm` de casa. */
export function tripDays(points: readonly Pt[], home: LatLon, minKm = TRIP_KM): TripDay[] {
  const by = new Map<string, TripDay>()
  for (const p of points) {
    if (p.acc !== null && p.acc > 1000) continue
    const km = dist(home, p) / 1000
    if (km < minKm) continue
    const d = dayOf(p.t)
    const cur = by.get(d)
    if (!cur || km > cur.maxKm) by.set(d, { date: d, maxKm: Math.round(km), far: { lat: p.lat, lon: p.lon } })
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export interface Trip {
  from: string
  to: string
  days: number
  maxKm: number
  /** Dónde estuviste: la zona lejos de casa con más horas despierto (no el punto más lejano, que puede ser la carretera). */
  at: LatLon
  /** Zonas con más horas despierto, para nombrar el viaje por la población donde más estuviste. */
  zones: Zone[]
  /** Km recorridos durante el viaje (aprox., puntos cada pocos minutos). */
  travelledKm: number
}

/** Celda de ~1 km para juntar los puntos de un viaje por zonas (luego se suman por población al ponerles nombre). */
const ZONE_DEG = 0.01
/** Hasta este salto entre dos puntos seguidos se entiende que seguías en el sitio (iOS calla si estás quieto). */
const SAME_ZONE_M = 2000
/** Con el siguiente punto lejos, un punto vale como mucho esto (ibas de camino). */
const MAX_POINT_MS = 30 * 60_000
/** Zonas que se guardan por viaje para nombrarlo. */
const MAX_ZONES = 6

export interface Span {
  from: number
  to: number
}

export interface Zone extends LatLon {
  /** Tiempo despierto en la zona. */
  ms: number
}

const overlap = (a: number, b: number, spans: readonly Span[]) => spans.reduce((s, x) => s + Math.max(0, Math.min(b, x.to) - Math.max(a, x.from)), 0)

/**
 * Horas despierto por zona de ~1 km, entre los puntos a más de `minKm` de casa, de más a menos. Cada punto vale
 * el tiempo hasta el siguiente si sigue cerca (quieto, iOS apenas manda puntos) y como mucho 30 min si no;
 * se resta lo que caiga dentro de `sleep`, para que no gane el hotel sino donde pasaste el día.
 */
export function awakeZones(pts: readonly Pt[], home: LatLon, minKm: number, sleep: readonly Span[]): Zone[] {
  const zones = new Map<string, { ms: number; lat: number; lon: number; n: number }>()
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    if (dist(home, p) / 1000 < minKm) continue
    const nx = pts[i + 1]
    const end = !nx ? p.t + 60_000 : dist(p, nx) <= SAME_ZONE_M ? nx.t : Math.min(nx.t, p.t + MAX_POINT_MS)
    const ms = Math.max(0, end - p.t - overlap(p.t, end, sleep))
    const k = `${Math.round(p.lat / ZONE_DEG)}:${Math.round(p.lon / ZONE_DEG)}`
    const z = zones.get(k) ?? { ms: 0, lat: 0, lon: 0, n: 0 }
    z.ms += ms
    z.lat += p.lat
    z.lon += p.lon
    z.n++
    zones.set(k, z)
  }
  return [...zones.values()]
    .filter((z) => z.ms > 0)
    .map((z) => ({ lat: z.lat / z.n, lon: z.lon / z.n, ms: z.ms }))
    .sort((a, b) => b.ms - a.ms)
}

/**
 * Horas de sueño de las noches que tocan el viaje: las registradas y, si falta alguna noche, de 0:30 a 8:30.
 * `nights` = [cama, despertar] en ms; `from`/`to` = fechas del viaje.
 */
export function sleepSpans(nights: readonly Span[], from: string, to: string): Span[] {
  const out = [...nights]
  for (let d = from; d <= nextDay(to); d = nextDay(d)) {
    const def = { from: new Date(`${d}T00:30`).getTime(), to: new Date(`${d}T08:30`).getTime() }
    if (!nights.some((n) => n.from < def.to && n.to > def.from)) out.push(def)
  }
  return out
}

/** Agrupa días seguidos fuera en viajes, del más reciente al más antiguo. */
export function groupTrips(days: readonly TripDay[], points: readonly Pt[], home?: LatLon, nights: readonly Span[] = [], minKm = TRIP_KM): Trip[] {
  const out: Trip[] = []
  let cur: TripDay[] = []
  const flush = () => {
    if (!cur.length) return
    const far = cur.reduce((a, b) => (b.maxKm > a.maxKm ? b : a))
    const from = cur[0].date
    const to = cur[cur.length - 1].date
    const pts = points.filter((p) => {
      const d = dayOf(p.t)
      return d >= from && d <= to && (p.acc === null || p.acc <= 1000)
    })
    let m = 0
    for (let i = 1; i < pts.length; i++) m += dist(pts[i - 1], pts[i])
    const zones = home ? awakeZones(pts, home, minKm, sleepSpans(nights, from, to)).slice(0, MAX_ZONES) : []
    out.push({ from, to, days: cur.length, maxKm: far.maxKm, at: zones[0] ?? far.far, zones, travelledKm: Math.round(m / 1000) })
    cur = []
  }
  for (const d of days) {
    if (cur.length && nextDay(cur[cur.length - 1].date) !== d.date) flush()
    cur.push(d)
  }
  flush()
  return out.reverse()
}

/** ¿Sigues fuera? La última posición fiable (`points` en orden) está a más de `minKm` de casa. */
export function awayNow(points: readonly Pt[], home: LatLon, minKm = TRIP_KM): boolean {
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i]
    if (p.acc !== null && p.acc > 1000) continue
    return dist(home, p) / 1000 >= minKm
  }
  return false
}

/** Fechas de viaje, para excluirlas de las medias. */
export function tripDates(trips: readonly Trip[]): Set<string> {
  const s = new Set<string>()
  for (const t of trips) for (let d = t.from; d <= t.to; d = nextDay(d)) s.add(d)
  return s
}

/** Nombre corto del sitio desde la respuesta de Nominatim («Valencia», «Oporto · Portugal»). */
export function placeName(json: unknown): string | null {
  const a = (json as { address?: Record<string, string> } | null)?.address
  if (!a) return null
  const city = a.city ?? a.town ?? a.village ?? a.municipality ?? a.county ?? a.province ?? a.state ?? null
  if (!city) return a.country ?? null
  return a.country_code && a.country_code !== 'es' && a.country ? `${city} · ${a.country}` : city
}

/** ¿La respuesta de Nominatim nombra algo más concreto que el país? */
export function hasLocality(json: unknown): boolean {
  const a = (json as { address?: Record<string, string> } | null)?.address
  return Boolean(a && (a.city ?? a.town ?? a.village ?? a.municipality ?? a.county ?? a.province ?? a.state))
}
