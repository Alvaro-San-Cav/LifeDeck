// Mapa · fase 2: visitas a lugares, sugerencias de sitios frecuentes y cuadrícula de calor. Lógica pura.
import type { Place } from './api'
import { clean, dist, segments, type Pt, type Stay } from './logic'

/** Margen extra al radio del lugar: el centro de una parada en interior baila unos metros. */
const SLACK_M = 30

/** Lugar guardado que contiene ese punto (el más cercano si hay varios), o null. */
export function placeFor(at: { lat: number; lon: number }, places: readonly Place[]): Place | null {
  let best: Place | null = null
  let bestD = Infinity
  for (const p of places) {
    const d = dist(at, p)
    if (d <= p.radius_m + SLACK_M && d < bestD) {
      best = p
      bestD = d
    }
  }
  return best
}

/** ¿Cae dentro de alguna zona privada? */
export function inPrivate(at: { lat: number; lon: number }, places: readonly Pick<Place, 'lat' | 'lon' | 'radius_m' | 'private'>[]): boolean {
  return places.some((p) => p.private && dist(at, p) <= p.radius_m)
}

export interface Visit {
  place: Place | null
  from: number
  to: number
  lat: number
  lon: number
}

/** Paradas del periodo, cada una con su lugar (si coincide con uno guardado). */
export function visits(points: readonly Pt[], places: readonly Place[]): Visit[] {
  return segments(clean(points))
    .filter((s): s is Stay => s.kind === 'stay')
    .map((s) => ({ place: placeFor(s, places), from: s.from, to: s.to, lat: s.lat, lon: s.lon }))
}

export interface PlaceStat {
  place: Place
  ms: number
  visits: number
  last: number | null
}

/** Tiempo, visitas y última visita por lugar guardado (los que no tienen visitas, al final). */
export function placeStats(vs: readonly Visit[], places: readonly Place[]): PlaceStat[] {
  const m = new Map<string, PlaceStat>(places.map((p) => [p.id, { place: p, ms: 0, visits: 0, last: null }]))
  for (const v of vs) {
    if (!v.place) continue
    const s = m.get(v.place.id)
    if (!s) continue
    s.ms += v.to - v.from
    s.visits++
    s.last = Math.max(s.last ?? 0, v.to)
  }
  return [...m.values()].sort((a, b) => b.ms - a.ms || a.place.name.localeCompare(b.place.name))
}

export interface Suggestion {
  lat: number
  lon: number
  ms: number
  visits: number
  last: number
}

/** Radio con el que se juntan paradas sin nombre en un mismo sitio. */
const CLUSTER_M = 150

/**
 * Sitios donde paras a menudo y aún no tienen nombre: paradas sin lugar agrupadas por cercanía.
 * Solo los que suman ≥ 2 visitas o ≥ 1 h. Los primeros, los de más tiempo.
 */
export function suggestions(vs: readonly Visit[], max = 5): Suggestion[] {
  const out: (Suggestion & { sumLat: number; sumLon: number; w: number })[] = []
  for (const v of vs) {
    if (v.place) continue
    const ms = v.to - v.from
    const c = out.find((s) => dist(s, v) <= CLUSTER_M)
    if (c) {
      const w = Math.max(1, ms)
      c.sumLat += v.lat * w
      c.sumLon += v.lon * w
      c.w += w
      c.lat = c.sumLat / c.w
      c.lon = c.sumLon / c.w
      c.ms += ms
      c.visits++
      c.last = Math.max(c.last, v.to)
    } else {
      const w = Math.max(1, ms)
      out.push({ lat: v.lat, lon: v.lon, ms, visits: 1, last: v.to, sumLat: v.lat * w, sumLon: v.lon * w, w })
    }
  }
  return out
    .filter((s) => s.visits >= 2 || s.ms >= 3600_000)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, max)
    .map(({ lat, lon, ms, visits, last }) => ({ lat, lon, ms, visits, last }))
}

export interface Cell {
  /** Esquina sur-oeste. */
  lat: number
  lon: number
  dLat: number
  dLon: number
  /** ms pasados en la celda. */
  ms: number
}

/** Un punto «vale» el tiempo hasta el siguiente, con tope (un hueco largo no es estar ahí). */
const MAX_POINT_MS = 30 * 60_000

/** Cuadrícula de calor: tiempo en cada celda de ~`cellM` metros. */
export function heatGrid(points: readonly Pt[], cellM = 100): Cell[] {
  if (!points.length) return []
  const lat0 = points[0].lat
  const dLat = cellM / 111_320
  const dLon = cellM / (111_320 * Math.max(0.2, Math.cos((lat0 * Math.PI) / 180)))
  const m = new Map<string, Cell>()
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (p.acc !== null && p.acc > 150) continue
    const next = points[i + 1]
    const ms = next ? Math.min(MAX_POINT_MS, Math.max(0, next.t - p.t)) : 60_000
    const y = Math.floor(p.lat / dLat)
    const x = Math.floor(p.lon / dLon)
    const k = `${y}:${x}`
    const c = m.get(k) ?? { lat: y * dLat, lon: x * dLon, dLat, dLon, ms: 0 }
    c.ms += ms
    m.set(k, c)
  }
  return [...m.values()]
}

/**
 * Tu zona: la celda con más tiempo y las que quedan a menos de `km` de ella. Sirve para encuadrar el mapa
 * sin que un viaje lo aleje (no se reparte por tiempo: quieto en casa Overland apenas manda puntos y
 * conduciendo manda uno por minuto, así que un trayecto «pesa» más de lo que dura).
 */
export function homeArea(cells: readonly Cell[], km = 25): Cell[] {
  if (!cells.length) return []
  const top = cells.reduce((a, c) => (c.ms > a.ms ? c : a))
  const kx = Math.cos((top.lat * Math.PI) / 180)
  const max2 = (km / 111.32) ** 2
  return cells.filter((c) => (c.lat - top.lat) ** 2 + ((c.lon - top.lon) * kx) ** 2 <= max2)
}

const placeWords = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9ñ]+/)
    .filter(Boolean)

/** Lugares guardados que llevan el nombre de pila de alguien («Casa Óscar», «Piso de Óscar» para «Óscar Pérez»). */
export function placesOf(name: string, places: readonly Place[]): Place[] {
  const first = placeWords(name)[0]
  if (!first || first.length < 3) return []
  return places.filter((p) => placeWords(p.name).includes(first))
}

/** Lugares de un contacto: los unidos a él y los que llevan su nombre sin ser de otro (a estos se pregunta «¿es suya?»). */
export function contactPlaces(contact: { id: string; name: string }, places: readonly Place[]): { linked: Place[]; maybe: Place[] } {
  const linked = places.filter((p) => p.contact_id === contact.id)
  const maybe = placesOf(contact.name, places).filter((p) => !p.contact_id)
  return { linked, maybe }
}
