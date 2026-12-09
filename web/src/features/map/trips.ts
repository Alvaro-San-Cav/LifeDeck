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
export function homeFrom(places: readonly { kind: string; lat: number; lon: number }[], points: readonly Pt[]): LatLon | null {
  const casa = places.find((p) => p.kind === 'casa')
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
  /** Dónde estuviste: la zona lejos de casa donde pasaste más tiempo (no el punto más lejano, que puede ser la carretera). */
  at: LatLon
  /** Km recorridos durante el viaje (aprox., puntos cada pocos minutos). */
  travelledKm: number
}

/** Celda de ~2 km para juntar los puntos de un viaje por zonas. */
const ZONE_DEG = 0.02

/**
 * Zona donde más tiempo pasaste del viaje, entre los puntos a más de `minKm` de casa (vienen cada ~15 min,
 * así que contar puntos es contar tiempo). Su centro, para el nombre y el tiempo que hizo.
 */
function stayedAt(pts: readonly Pt[], home: LatLon, minKm: number): LatLon | null {
  const zones = new Map<string, { n: number; lat: number; lon: number }>()
  for (const p of pts) {
    if (dist(home, p) / 1000 < minKm) continue
    const k = `${Math.round(p.lat / ZONE_DEG)}:${Math.round(p.lon / ZONE_DEG)}`
    const z = zones.get(k) ?? { n: 0, lat: 0, lon: 0 }
    z.n++
    z.lat += p.lat
    z.lon += p.lon
    zones.set(k, z)
  }
  let best: { n: number; lat: number; lon: number } | null = null
  for (const z of zones.values()) if (!best || z.n > best.n) best = z
  return best ? { lat: best.lat / best.n, lon: best.lon / best.n } : null
}

/** Agrupa días seguidos fuera en viajes, del más reciente al más antiguo. */
export function groupTrips(days: readonly TripDay[], points: readonly Pt[], home?: LatLon, minKm = TRIP_KM): Trip[] {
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
    out.push({ from, to, days: cur.length, maxKm: far.maxKm, at: (home && stayedAt(pts, home, minKm)) || far.far, travelledKm: Math.round(m / 1000) })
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
