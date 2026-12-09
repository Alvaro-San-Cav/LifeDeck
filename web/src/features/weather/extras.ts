// Aire y polen (Open-Meteo), festivos (Nager.Date) y sitios cercanos (OpenStreetMap). Lógica pura.
import type { PlaceKind } from '../map/api'
import { roundCoords, type Coords } from './meteo'

// ── Aire y polen ────────────────────────────────────────────────────────────

export const POLLENS = ['grass', 'birch', 'alder', 'olive', 'mugwort', 'ragweed'] as const
export type Pollen = (typeof POLLENS)[number]
export const POLLEN_LABEL: Record<Pollen, string> = {
  grass: 'gramíneas',
  birch: 'abedul',
  alder: 'aliso',
  olive: 'olivo',
  mugwort: 'artemisa',
  ragweed: 'ambrosía',
}
/** Granos/m³ a partir de los que es moderado y alto (aprox. umbrales europeos). */
const POLLEN_STEPS: Record<Pollen, [number, number]> = {
  grass: [20, 50],
  birch: [10, 50],
  alder: [10, 50],
  olive: [20, 100],
  mugwort: [10, 30],
  ragweed: [5, 20],
}

export interface AirDay {
  date: string
  aqiMax: number | null
  aqiAvg: number | null
  pollen: Partial<Record<Pollen, number>>
}
/** Contaminantes en µg/m³. */
export const POLLUTANTS = ['pm2_5', 'pm10', 'ozone', 'nitrogen_dioxide'] as const
export type Pollutant = (typeof POLLUTANTS)[number]
export const POLLUTANT_LABEL: Record<Pollutant, string> = { pm2_5: 'PM2.5', pm10: 'PM10', ozone: 'O₃', nitrogen_dioxide: 'NO₂' }

export interface Air {
  now: { aqi: number | null; pollen: Partial<Record<Pollen, number>>; gases?: Partial<Record<Pollutant, number>> } | null
  days: AirDay[]
  /** AQI hora a hora. */
  hours?: { t: number; aqi: number }[]
}

export function airUrl(c: Coords, start: string, end: string, current: boolean): string {
  const { lat, lon } = roundCoords(c)
  const pollen = POLLENS.map((p) => `${p}_pollen`).join(',')
  const p = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    timezone: 'auto',
    start_date: start,
    end_date: end,
    hourly: `european_aqi,${pollen}`,
  })
  if (current) p.set('current', `european_aqi,${pollen},${POLLUTANTS.join(',')}`)
  return `https://air-quality-api.open-meteo.com/v1/air-quality?${p}`
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const list = (o: unknown, k: string): unknown[] => {
  const v = o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined
  return Array.isArray(v) ? v : []
}
const pollenOf = (get: (k: string) => unknown) => {
  const out: Partial<Record<Pollen, number>> = {}
  for (const p of POLLENS) {
    const v = num(get(`${p}_pollen`))
    if (v !== null) out[p] = v
  }
  return out
}

const gasesOf = (cur: Record<string, unknown>) => {
  const out: Partial<Record<Pollutant, number>> = {}
  for (const g of POLLUTANTS) {
    const v = num(cur[g])
    if (v !== null) out[g] = v
  }
  return out
}

export function parseAir(json: unknown): Air {
  const o = (json ?? {}) as Record<string, unknown>
  const cur = o.current as Record<string, unknown> | undefined
  const h = o.hourly
  const byDay = new Map<string, { aqi: number[]; pollen: Partial<Record<Pollen, number>> }>()
  const hours: { t: number; aqi: number }[] = []
  list(h, 'time').forEach((t, i) => {
    if (typeof t !== 'string') return
    const d = t.slice(0, 10)
    const e = byDay.get(d) ?? { aqi: [], pollen: {} }
    const a = num(list(h, 'european_aqi')[i])
    if (a !== null) {
      e.aqi.push(a)
      hours.push({ t: new Date(t).getTime(), aqi: a })
    }
    for (const p of POLLENS) {
      const v = num(list(h, `${p}_pollen`)[i])
      if (v !== null) e.pollen[p] = Math.max(e.pollen[p] ?? 0, v)
    }
    byDay.set(d, e)
  })
  return {
    now: cur ? { aqi: num(cur.european_aqi), pollen: pollenOf((k) => cur[k]), gases: gasesOf(cur) } : null,
    hours,
    days: [...byDay].map(([date, e]) => ({
      date,
      aqiMax: e.aqi.length ? Math.max(...e.aqi) : null,
      aqiAvg: e.aqi.length ? Math.round(e.aqi.reduce((a, b) => a + b, 0) / e.aqi.length) : null,
      pollen: e.pollen,
    })),
  }
}

/** Índice europeo (EAQI) en palabras. */
export function aqiLabel(v: number | null): string | null {
  if (v === null) return null
  return v <= 20 ? 'bueno' : v <= 40 ? 'aceptable' : v <= 60 ? 'moderado' : v <= 80 ? 'malo' : v <= 100 ? 'muy malo' : 'extremo'
}
export const aqiBad = (v: number | null) => v !== null && v > 60

export type PollenLevel = 'moderado' | 'alto'
/** Polen más fuerte por encima de «bajo» (null si todo bajo o sin datos). */
export function topPollen(p: Partial<Record<Pollen, number>>): { kind: Pollen; level: PollenLevel; value: number } | null {
  let best: { kind: Pollen; level: PollenLevel; value: number; score: number } | null = null
  for (const k of POLLENS) {
    const v = p[k]
    if (v === undefined) continue
    const [mod, high] = POLLEN_STEPS[k]
    if (v < mod) continue
    const score = v / high
    if (!best || score > best.score) best = { kind: k, level: v >= high ? 'alto' : 'moderado', value: v, score }
  }
  return best ? { kind: best.kind, level: best.level, value: best.value } : null
}

// ── Festivos ────────────────────────────────────────────────────────────────

export interface Holiday {
  date: string
  name: string
  /** true = nacional; false = solo de tu comunidad. */
  national: boolean
}

export const holidaysUrl = (year: number, country = 'ES') => `https://date.nager.at/api/v3/PublicHolidays/${year}/${country}`

/** Nacionales + los de tu comunidad (código ISO 3166-2, p. ej. ES-MD). */
export function parseHolidays(json: unknown, region: string | null): Holiday[] {
  if (!Array.isArray(json)) return []
  const out: Holiday[] = []
  for (const h of json as Record<string, unknown>[]) {
    if (typeof h?.date !== 'string') continue
    const counties = Array.isArray(h.counties) ? (h.counties as string[]) : null
    const national = h.global === true || !counties
    if (!national && !(region && counties!.includes(region))) continue
    if (Array.isArray(h.types) && !(h.types as string[]).includes('Public')) continue
    out.push({ date: h.date, name: String(h.localName ?? h.name ?? 'Festivo'), national })
  }
  return out
}

export const holidayOn = (list: readonly Holiday[], date: string) => list.find((h) => h.date === date) ?? null

/** Región (ES-MD…) desde la respuesta de Nominatim reverse. */
export function regionFrom(json: unknown): string | null {
  const a = (json as { address?: Record<string, unknown> } | null)?.address
  const v = a?.['ISO3166-2-lvl4'] ?? a?.['ISO3166-2-lvl6']
  return typeof v === 'string' ? v : null
}

/** Para saber la comunidad basta con ~10 km: se manda la coordenada a 1 decimal. */
export function regionUrl(c: Coords): string {
  const p = new URLSearchParams({ format: 'jsonv2', lat: c.lat.toFixed(1), lon: c.lon.toFixed(1), zoom: '5', addressdetails: '1' })
  return `https://nominatim.openstreetmap.org/reverse?${p}`
}

/** Barrio y ciudad de un punto, para decir desde dónde se mira el tiempo. ~100 m de precisión bastan. */
export function placeNameUrl(c: Coords): string {
  const p = new URLSearchParams({ format: 'jsonv2', lat: c.lat.toFixed(3), lon: c.lon.toFixed(3), zoom: '14', addressdetails: '1' })
  return `https://nominatim.openstreetmap.org/reverse?${p}`
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** «Chamberí, Madrid»; solo la ciudad si no hay barrio, o el nombre que dé Nominatim. */
export function placeNameFrom(json: unknown): string | null {
  const o = json as { name?: unknown; address?: Record<string, unknown> } | null
  const a = o?.address ?? {}
  const town = str(a.city) ?? str(a.town) ?? str(a.village) ?? str(a.municipality) ?? str(a.county)
  const area = str(a.suburb) ?? str(a.neighbourhood) ?? str(a.quarter) ?? str(a.city_district) ?? str(a.hamlet)
  if (town && area && area !== town) return `${area}, ${town}`
  return town ?? area ?? str(o?.name)
}

/** «Chamberí, Madrid», y cuánto hace del punto si pasa de 2 h (la ubicación puede llevar rato sin llegar). */
export function whereLabel(name: string | null, at: number | null, now: number): string | null {
  if (!name) return null
  const h = at === null ? 0 : (now - at) / 3600_000
  if (h < 2) return name
  return `${name} · hace ${h < 48 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} días`}`
}

// ── Sitios cercanos (para nombrar un lugar) ────────────────────────────────

export interface Nearby {
  name: string
  kind: PlaceKind
  what: string
  distM: number
}

export function overpassQuery(c: Coords, radiusM = 80): string {
  const at = `${c.lat.toFixed(6)},${c.lon.toFixed(6)}`
  return `[out:json][timeout:10];nwr(around:${radiusM},${at})[name][~"^(amenity|leisure|shop|office|tourism|sport|club|healthcare)$"~"."];out tags center 40;`
}

const KIND_RULES: [RegExp, PlaceKind][] = [
  [/^leisure=(fitness_centre|sports_centre|sports_hall|stadium|swimming_pool|pitch|track)|^sport=|^amenity=dojo/, 'gimnasio'],
  [/^amenity=(restaurant|cafe|fast_food|bar|pub|food_court|ice_cream|biergarten)|^shop=(bakery|pastry|deli)/, 'comida'],
  [/^office=|^amenity=(coworking_space|university|college|school)|^building=office/, 'trabajo'],
  [/^amenity=(cinema|theatre|nightclub|arts_centre|casino)|^leisure=(park|garden|playground|bowling_alley|escape_game|amusement_arcade)|^tourism=/, 'ocio'],
]

export function kindFromTags(tags: Record<string, string>): { kind: PlaceKind; what: string } {
  const pairs = Object.entries(tags)
    .filter(([k]) => ['amenity', 'leisure', 'shop', 'office', 'tourism', 'sport', 'club', 'healthcare', 'building'].includes(k))
    .map(([k, v]) => `${k}=${v}`)
  for (const [re, kind] of KIND_RULES) {
    const hit = pairs.find((p) => re.test(p))
    if (hit) return { kind, what: hit.split('=')[1].replace(/_/g, ' ') }
  }
  return { kind: 'otro', what: (pairs[0]?.split('=')[1] ?? '').replace(/_/g, ' ') }
}

function distM(a: Coords, b: Coords): number {
  const R = 6371000
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLon = ((b.lon - a.lon) * Math.PI) / 180
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}

/** Sitios con nombre más cercanos primero, sin repetir nombre. */
export function parseNearby(json: unknown, at: Coords, max = 6): Nearby[] {
  const els = (json as { elements?: unknown[] } | null)?.elements
  if (!Array.isArray(els)) return []
  const seen = new Set<string>()
  return els
    .map((e) => {
      const o = e as { lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }
      const pos = o.center ?? (typeof o.lat === 'number' && typeof o.lon === 'number' ? { lat: o.lat, lon: o.lon } : null)
      const name = o.tags?.name?.trim()
      if (!pos || !name || !o.tags) return null
      return { name, ...kindFromTags(o.tags), distM: Math.round(distM(at, pos)) }
    })
    .filter((x): x is Nearby => x !== null)
    .sort((a, b) => a.distM - b.distM)
    .filter((x) => (seen.has(x.name.toLowerCase()) ? false : (seen.add(x.name.toLowerCase()), true)))
    .slice(0, max)
}

/** Respaldo con Nominatim reverse (zoom 18): el sitio con nombre más cercano, si lo hay. */
export function nearbyFromNominatim(json: unknown, at: Coords): Nearby[] {
  const o = json as { name?: string; category?: string; type?: string; lat?: string; lon?: string } | null
  const name = o?.name?.trim()
  if (!name || !o?.category || !o.type) return []
  const pos = { lat: Number(o.lat), lon: Number(o.lon) }
  const d = Number.isFinite(pos.lat) && Number.isFinite(pos.lon) ? Math.round(distM(at, pos)) : 0
  return [{ name, ...kindFromTags({ [o.category]: o.type }), distM: d }]
}

export function nominatimPointUrl(c: Coords): string {
  const p = new URLSearchParams({ format: 'jsonv2', lat: c.lat.toFixed(6), lon: c.lon.toFixed(6), zoom: '18' })
  return `https://nominatim.openstreetmap.org/reverse?${p}`
}
