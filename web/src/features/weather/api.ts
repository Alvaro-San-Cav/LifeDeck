// Tiempo de Open-Meteo para el último sitio conocido (Overland) o un punto del día.
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { airUrl, holidaysUrl, nearbyFromNominatim, nominatimPointUrl, overpassQuery, parseAir, parseHolidays, parseNearby, placeNameFrom, placeNameUrl, regionFrom, regionUrl, type Air, type Holiday, type Nearby } from './extras'
import { useLastLocation, usePlaces } from '../map/api'
import { placeFor } from '../map/places'
import { blend, doubtful, modelsUrl, parseModels } from './sources'
import { parseWeather, roundCoords, weatherUrl, type Coords, type Weather } from './meteo'

export function useWeather(coords: Coords | null, start: string, end: string, today: string) {
  const c = coords ? roundCoords(coords) : null
  return useQuery({
    queryKey: ['weather', c?.lat, c?.lon, start, end],
    enabled: c !== null,
    // Lo pasado no cambia; lo de hoy se refresca cada 30 min.
    staleTime: end < today ? Infinity : 30 * 60_000,
    gcTime: 6 * 3600_000,
    retry: 1,
    queryFn: async ({ signal }): Promise<Weather> => {
      // Previsión: se cruza con otros modelos a la vez; si esa consulta falla, queda la del modelo principal.
      const ahead = end >= today ? Math.min(16, Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000) + 1) : 0
      const [res, models] = await Promise.all([
        fetch(weatherUrl(c!, start, end, today), { signal }),
        ahead
          ? fetch(modelsUrl(c!, ahead), { signal })
              .then((r) => (r.ok ? r.json() : null))
              .then((j) => (j ? parseModels(j) : null))
              .catch(() => null)
          : Promise.resolve(null),
      ])
      if (!res.ok) throw new Error(`open-meteo ${res.status}`)
      const w = parseWeather(await res.json())
      if (!models) return w
      return { ...blend(w, models), doubtful: w.days.map((d) => d.date).filter((d) => doubtful(models, d)) }
    },
  })
}

/** Coordenadas del último punto recibido (o null si no hay Overland). */
export function useHereCoords(): Coords | null {
  const last = useLastLocation()
  const p = last.data
  return p ? { lat: p.lat, lon: p.lon } : null
}

const NAME_KEY = 'ld.herename'
function cachedName(key: string): string | null | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(NAME_KEY) ?? 'null') as { key: string; name: string | null } | null
    return v?.key === key ? v.name : undefined
  } catch {
    return undefined
  }
}

/**
 * Desde dónde se mira el tiempo: el lugar guardado en Mapa si estás en uno («Casa»); si no, barrio y ciudad
 * (Nominatim, una vez por zona de ~100 m). `at` = hora del último punto, para avisar si es viejo.
 */
export function useHereName(): { name: string | null; saved: boolean; at: number | null } {
  const p = useLastLocation().data
  const places = usePlaces().data
  const saved = p ? placeFor(p, places ?? []) : null
  const key = p && !saved ? `${p.lat.toFixed(3)},${p.lon.toFixed(3)}` : ''
  const q = useQuery({
    queryKey: ['herename', key],
    enabled: Boolean(key),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    initialData: key ? cachedName(key) : undefined,
    queryFn: async ({ signal }): Promise<string | null> => {
      const res = await fetch(placeNameUrl(p!), { signal, headers: { 'Accept-Language': 'es' } })
      if (!res.ok) throw new Error(`nominatim ${res.status}`)
      const name = placeNameFrom(await res.json())
      try {
        localStorage.setItem(NAME_KEY, JSON.stringify({ key, name }))
      } catch {
        /* sin almacenamiento: se volverá a preguntar */
      }
      return name
    },
  })
  return { name: saved ? saved.name : (q.data ?? null), saved: Boolean(saved), at: p?.t ?? null }
}

// ── Aire, festivos y sitios cercanos ──

export function useAir(coords: Coords | null, start: string, end: string, today: string) {
  const c = coords ? roundCoords(coords) : null
  const live = end >= today
  return useQuery({
    queryKey: ['air', c?.lat, c?.lon, start, end],
    enabled: c !== null,
    staleTime: live ? 30 * 60_000 : Infinity,
    gcTime: 6 * 3600_000,
    retry: 1,
    queryFn: async ({ signal }): Promise<Air> => {
      const res = await fetch(airUrl(c!, start, end, live), { signal })
      if (!res.ok) throw new Error(`air ${res.status}`)
      return parseAir(await res.json())
    },
  })
}

const REGION_KEY = 'ld.region'
function cachedRegion(key: string): string | null | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(REGION_KEY) ?? 'null') as { key: string; region: string | null } | null
    return v?.key === key ? v.region : undefined
  } catch {
    return undefined
  }
}

/** Comunidad autónoma (ES-MD…) del último sitio conocido; se pregunta a Nominatim una vez por zona. */
export function useRegion(coords: Coords | null) {
  const key = coords ? `${coords.lat.toFixed(1)},${coords.lon.toFixed(1)}` : ''
  const cached = key ? cachedRegion(key) : undefined
  return useQuery({
    queryKey: ['region', key],
    enabled: Boolean(key),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    initialData: cached,
    queryFn: async ({ signal }): Promise<string | null> => {
      const res = await fetch(regionUrl(coords!), { signal, headers: { 'Accept-Language': 'es' } })
      if (!res.ok) throw new Error(`nominatim ${res.status}`)
      const region = regionFrom(await res.json())
      try {
        localStorage.setItem(REGION_KEY, JSON.stringify({ key, region }))
      } catch {
        /* sin almacenamiento: se volverá a preguntar */
      }
      return region
    },
  })
}

export function useHolidays(year: number, region: string | null | undefined) {
  return useQuery({
    queryKey: ['holidays', year],
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    queryFn: async ({ signal }) => {
      const res = await fetch(holidaysUrl(year), { signal })
      if (!res.ok) throw new Error(`holidays ${res.status}`)
      return (await res.json()) as unknown
    },
    select: (raw): Holiday[] => parseHolidays(raw, region ?? null),
  })
}

/** Festivos (nacionales + de tu comunidad) para los años que toquen. */
export function useHolidaysFor(dates: readonly string[]) {
  const here = useHereCoords()
  const region = useRegion(here).data
  // Año de respaldo (lista vacía): se fija al montar, no en cada render.
  const [thisYear] = useState(() => new Date().getFullYear())
  const years = [...new Set(dates.map((d) => Number(d.slice(0, 4))))]
  const a = useHolidays(years[0] ?? thisYear, region)
  const b = useHolidays(years[1] ?? years[0] ?? thisYear, region)
  return [...(a.data ?? []), ...(years[1] ? (b.data ?? []) : [])]
}

/** Sitios con nombre alrededor de un punto (solo se llama al pulsar «Sugerir»). */
export function useNearby() {
  return useMutation({
    mutationFn: async (at: Coords): Promise<Nearby[]> => {
      // Overpass da varios sitios pero se satura a menudo: 2 intentos y, si no, Nominatim (uno solo).
      for (let i = 0; i < 2; i++) {
        try {
          const res = await fetch('https://overpass-api.de/api/interpreter', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ data: overpassQuery(at) }),
            signal: AbortSignal.timeout(12_000),
          })
          if (res.ok) return parseNearby(await res.json(), at)
        } catch {
          /* siguiente intento */
        }
        if (i === 0) await new Promise((r) => setTimeout(r, 1500))
      }
      const res = await fetch(nominatimPointUrl(at), { headers: { 'Accept-Language': 'es' } })
      if (!res.ok) throw new Error(`nominatim ${res.status}`)
      return nearbyFromNominatim(await res.json(), at)
    },
  })
}

