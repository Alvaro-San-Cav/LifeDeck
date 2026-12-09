// Mapa, tiempo y aire: GPS inventado entre sitios públicos del centro de Madrid (los nombres son genéricos:
// «Casa» está en el Retiro, «Oficina» en la Puerta del Sol…), dos escapadas, la previsión de Open-Meteo,
// la calidad del aire, el monitor de CO2 del dormitorio (eWeLink) y el tiempo de fuera hora a hora.
// Todo determinista (rng con semilla) y relativo a «ahora».
import type { ApiHandler, Row, TableSource } from './index'
import { UID, rng, weekdayMon0 } from './time'

const M = 60_000
const H = 3_600_000
const pad = (n: number) => String(n).padStart(2, '0')

type LL = readonly [number, number]

// ---------- Sitios (coordenadas de lugares públicos) ----------

const CASA: LL = [40.4146, -3.6862] // jardines del Retiro
const OFICINA: LL = [40.4169, -3.70345] // Puerta del Sol
const COMIDA: LL = [40.41552, -3.70739] // Plaza Mayor
const GIMNASIO: LL = [40.424, -3.7177] // junto al Templo de Debod
const CINE: LL = [40.4201, -3.7058] // Callao
const CAFE: LL = [40.4147, -3.7012] // Plaza de Santa Ana

const PLACE_ROWS: Row[] = [
  { id: '00000000-0000-4000-8000-0000000c1a01', name: 'Casa', kind: 'casa', lat: CASA[0], lon: CASA[1], radius_m: 90, private: true, contact_id: null, notify: false, created_at: '2026-03-02T10:00:00Z' },
  { id: '00000000-0000-4000-8000-0000000c1a02', name: 'Oficina', kind: 'trabajo', lat: OFICINA[0], lon: OFICINA[1], radius_m: 80, private: false, contact_id: null, notify: false, created_at: '2026-03-02T10:05:00Z' },
  { id: '00000000-0000-4000-8000-0000000c1a03', name: 'Gimnasio', kind: 'gimnasio', lat: GIMNASIO[0], lon: GIMNASIO[1], radius_m: 70, private: false, contact_id: null, notify: false, created_at: '2026-03-04T19:00:00Z' },
  { id: '00000000-0000-4000-8000-0000000c1a04', name: 'Bar de tapas', kind: 'comida', lat: COMIDA[0], lon: COMIDA[1], radius_m: 60, private: false, contact_id: null, notify: false, created_at: '2026-04-11T14:30:00Z' },
  { id: '00000000-0000-4000-8000-0000000c1a05', name: 'Cine', kind: 'ocio', lat: CINE[0], lon: CINE[1], radius_m: 60, private: false, contact_id: null, notify: false, created_at: '2026-05-22T21:00:00Z' },
  { id: '00000000-0000-4000-8000-0000000c1a06', name: 'Café de siempre', kind: 'comida', lat: CAFE[0], lon: CAFE[1], radius_m: 50, private: false, contact_id: null, notify: false, created_at: '2026-06-03T18:20:00Z' },
].map((p) => ({ ...p, user_id: UID }))

// Rutas a pie (por calles reales, aproximadas).
const R_CASA_OFICINA: LL[] = [CASA, [40.4152, -3.6885], [40.4155, -3.6902], [40.4152, -3.6926], [40.4158, -3.6948], [40.4163, -3.6967], [40.4166, -3.6988], [40.4168, -3.7008], OFICINA]
const R_OFICINA_COMIDA: LL[] = [OFICINA, [40.4166, -3.7046], [40.4162, -3.7058], [40.4158, -3.7067], COMIDA]
const R_OFICINA_GIMNASIO: LL[] = [OFICINA, [40.4176, -3.7044], [40.4185, -3.7055], [40.42, -3.706], [40.4207, -3.7075], [40.4215, -3.709], [40.4226, -3.7108], [40.4234, -3.7122], [40.4238, -3.7155], GIMNASIO]
const R_OFICINA_CAFE: LL[] = [OFICINA, [40.4163, -3.7025], [40.4155, -3.7018], CAFE]
const R_CAFE_CASA: LL[] = [CAFE, [40.4152, -3.6995], [40.4158, -3.6965], [40.4158, -3.6948], [40.4152, -3.6926], [40.4155, -3.6902], [40.4152, -3.6885], CASA]
const R_CASA_CINE: LL[] = [CASA, [40.4172, -3.6872], [40.4199, -3.6887], [40.4193, -3.693], [40.419, -3.6975], [40.4196, -3.7], [40.42, -3.702], [40.4201, -3.704], CINE]
const R_CINE_COMIDA: LL[] = [CINE, [40.4185, -3.7055], [40.4172, -3.7045], [40.4166, -3.7046], [40.4162, -3.7058], COMIDA]
const R_RETIRO_LOOP: LL[] = [CASA, [40.4162, -3.6848], [40.4183, -3.683], [40.4176, -3.6805], [40.4152, -3.6801], [40.4137, -3.6826], [40.4128, -3.6845], CASA]
const R_GIM_METRO: LL[] = [GIMNASIO, [40.4238, -3.7155], [40.4234, -3.7122]]
const R_METRO: LL[] = [[40.4234, -3.7122], [40.4189, -3.6958], [40.4206, -3.6866]]
const R_METRO_CASA: LL[] = [[40.4206, -3.6866], [40.4185, -3.6868], [40.4165, -3.6866], CASA]

// Escapadas (> 100 km): la estación y unos cuantos sitios céntricos.
const ATOCHA: LL = [40.4066, -3.6895]
const R_CASA_ATOCHA: LL[] = [CASA, [40.4125, -3.6878], [40.4095, -3.6886], ATOCHA]
const TRIPS = [
  { name: 'valencia', station: [39.4597, -0.3832] as LL, hotel: [39.4699, -0.3763] as LL, sights: [[39.4745, -0.3785], [39.4545, -0.3505], [39.4699, -0.3763]] as LL[] },
  { name: 'barcelona', station: [41.3792, 2.1402] as LL, hotel: [41.387, 2.17] as LL, sights: [[41.3839, 2.1763], [41.4036, 2.1744], [41.387, 2.17]] as LL[] },
]

// ---------- Generador de puntos ----------

interface P {
  t: number
  lat: number
  lon: number
  acc: number
  speed: number | null
  motion: string | null
}

const R_EARTH = 6_371_000
function distM(a: LL, b: LL): number {
  const r = (d: number) => (d * Math.PI) / 180
  const dLat = r(b[0] - a[0])
  const dLon = r(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLon / 2) ** 2
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)))
}

function dayStart(offset: number): number {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + offset)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

class Day {
  t: number
  constructor(
    public out: P[],
    public home: [number, number][],
    public r: () => number,
    start: number,
  ) {
    this.t = start
  }
  private jit(at: LL, m: number): LL {
    const a = this.r() * Math.PI * 2
    const d = this.r() * m
    return [at[0] + (Math.cos(a) * d) / 111_320, at[1] + (Math.sin(a) * d) / (111_320 * Math.cos((at[0] * Math.PI) / 180))]
  }
  /** Parado en un sitio hasta `until`: un punto cada 3-5 min. */
  stay(at: LL, until: number, isHome = false) {
    if (until <= this.t) return
    if (isHome) this.home.push([this.t, until])
    while (this.t < until) {
      const [lat, lon] = this.jit(at, 12)
      this.out.push({ t: this.t, lat, lon, acc: Math.round(8 + this.r() * 18), speed: 0, motion: null })
      this.t += (180 + this.r() * 120) * 1000
    }
    this.t = until
  }
  /** Recorre una ruta a `speed` m/s con un punto cada `every` s. */
  move(route: readonly LL[], speed: number, every: number, motion: string, acc: [number, number] = [5, 11], jitterM = 3) {
    const seg: number[] = []
    let total = 0
    for (let i = 1; i < route.length; i++) {
      const d = distM(route[i - 1], route[i])
      seg.push(d)
      total += d
    }
    let s = 0
    while (s < total) {
      let k = 0
      let acc0 = s
      while (k < seg.length - 1 && acc0 > seg[k]) {
        acc0 -= seg[k]
        k++
      }
      const f = seg[k] ? Math.min(1, acc0 / seg[k]) : 0
      const a = route[k]
      const b = route[k + 1]
      const [lat, lon] = this.jit([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], jitterM)
      const v = speed * (0.85 + this.r() * 0.3)
      this.out.push({ t: this.t, lat, lon, acc: Math.round(acc[0] + this.r() * (acc[1] - acc[0])), speed: Math.round(v * 10) / 10, motion })
      const dt = every * (0.8 + this.r() * 0.4)
      this.t += dt * 1000
      s += v * dt
    }
    const end = route[route.length - 1]
    this.out.push({ t: this.t, lat: end[0], lon: end[1], acc: 8, speed: 0, motion })
    this.t += 20_000
  }
  walk(route: readonly LL[]) {
    this.move(route, 1.35, 14, 'walking')
  }
}

const rev = (r: readonly LL[]) => [...r].reverse()

interface World {
  points: P[]
  home: [number, number][]
  /** Dormido (de acostarse a levantarse), estando o no en casa. */
  sleep: [number, number][]
}

let world: World | null = null

/** Los 121 días de puntos (hasta ahora), las estancias en casa y las noches. */
function getWorld(): World {
  if (world) return world
  const points: P[] = []
  const home: [number, number][] = []
  const sleep: [number, number][] = []
  const now = Date.now()
  // Escapadas: un viernes hace ~3-4 semanas (Valencia) y otro hace ~10 semanas (Barcelona).
  const fri = (lo: number) => {
    for (let o = lo; o > lo - 7; o--) if (weekdayMon0(o) === 4) return o
    return lo
  }
  const tripStart = new Map<number, (typeof TRIPS)[number]>([
    [fri(-21), TRIPS[0]],
    [fri(-70), TRIPS[1]],
  ])
  let trip: { t: (typeof TRIPS)[number]; day: number } | null = null

  for (let o = -120; o <= 0; o++) {
    const r = rng(7919 * (o + 500))
    const d0 = dayStart(o)
    const hm = (h: number, m = 0, jitterMin = 0) => d0 + (h * 60 + m + Math.round((r() - 0.5) * 2 * jitterMin)) * M
    const day = new Day(points, home, r, d0)
    const wd = weekdayMon0(o)
    const startsTrip = tripStart.get(o)
    if (startsTrip) trip = { t: startsTrip, day: 0 }

    // Noche: de acostarse (este día) a levantarse (el siguiente).
    const weekendNext = wd === 4 || wd === 5
    const bed = weekendNext ? hm(24, 35, 25) : hm(23, 40, 25)
    const wakeNext = dayStart(o + 1) + ((weekendNext ? 9 * 60 + 5 : 7 * 60 + 12) + Math.round((r() - 0.5) * 30)) * M
    sleep.push([bed, wakeNext])

    if (trip) {
      const t = trip.t
      if (trip.day === 0) {
        // Ida: a pie a Chamberí, tren y al hotel.
        day.stay(CASA, hm(8, 35, 10), true)
        day.walk(R_CASA_ATOCHA)
        day.stay(ATOCHA, day.t + 18 * M)
        day.move([ATOCHA, t.station], 62, 150, 'automotive', [10, 30], 40)
        day.walk([t.station, t.hotel])
        day.stay(t.hotel, hm(13, 30))
        day.walk([t.hotel, t.sights[0]])
        day.stay(t.sights[0], hm(17, 0, 15))
        day.walk([t.sights[0], t.hotel])
        day.stay(t.hotel, d0 + 24 * H)
      } else if (trip.day === 1) {
        day.stay(t.hotel, hm(10, 15, 15))
        day.walk([t.hotel, t.sights[1]])
        day.stay(t.sights[1], hm(14, 0, 15))
        day.walk([t.sights[1], t.sights[2]])
        day.stay(t.sights[2], hm(18, 30, 15))
        day.walk([t.sights[2], t.hotel])
        day.stay(t.hotel, d0 + 24 * H)
      } else {
        // Vuelta.
        day.stay(t.hotel, hm(11, 0, 10))
        day.walk([t.hotel, t.station])
        day.stay(t.station, day.t + 15 * M)
        day.move([t.station, ATOCHA], 62, 150, 'automotive', [10, 30], 40)
        day.walk(rev(R_CASA_ATOCHA))
        day.stay(CASA, d0 + 24 * H, true)
      }
      trip.day++
      if (trip.day > 2) trip = null
      continue
    }

    if (wd <= 4) {
      // Laborable: a pie a la oficina, comida en la Plaza Mayor y lo de cada tarde.
      day.stay(CASA, hm(8, 12, 12), true)
      day.walk(R_CASA_OFICINA)
      day.stay(OFICINA, hm(14, 5, 10))
      day.walk(R_OFICINA_COMIDA)
      day.stay(COMIDA, hm(14, 55, 8))
      day.walk(rev(R_OFICINA_COMIDA))
      if (o === 0) {
        // Hoy: salida pronto, café de camino y a casa (la captura sale con la vuelta entera y «en casa»).
        day.stay(OFICINA, hm(16, 25, 5))
        day.walk(R_OFICINA_CAFE)
        day.stay(CAFE, hm(17, 0, 3))
        day.walk(R_CAFE_CASA)
      } else if (wd === 4) {
        day.stay(OFICINA, hm(16, 0, 10))
        day.walk(rev(R_CASA_OFICINA))
        day.stay(CASA, hm(20, 15, 10), true)
        day.walk(R_CASA_CINE)
        day.stay(CINE, hm(22, 50, 10))
        day.walk(rev(R_CASA_CINE))
      } else if (wd === 0 || wd === 3) {
        day.stay(OFICINA, hm(18, 25, 10))
        day.walk(R_OFICINA_GIMNASIO)
        day.stay(GIMNASIO, hm(20, 0, 8))
        day.walk(R_GIM_METRO)
        day.stay(R_METRO[0], day.t + 3 * M)
        day.move(R_METRO, 9, 240, 'automotive', [65, 90], 20)
        day.walk(R_METRO_CASA)
      } else if (wd === 2) {
        day.stay(OFICINA, hm(18, 5, 8))
        day.walk(R_OFICINA_CAFE)
        day.stay(CAFE, hm(19, 10, 10))
        day.walk(R_CAFE_CASA)
      } else {
        day.stay(OFICINA, hm(18, 40, 10))
        day.walk(rev(R_CASA_OFICINA))
      }
      day.stay(CASA, d0 + 24 * H, true)
    } else if (wd === 5) {
      // Sábado: vuelta por el Retiro, cine y cena por el centro.
      day.stay(CASA, hm(10, 30, 20), true)
      day.walk(R_RETIRO_LOOP)
      day.stay(CASA, hm(17, 0, 20), true)
      day.walk(R_CASA_CINE)
      day.stay(CINE, hm(19, 40, 10))
      day.walk(R_CINE_COMIDA)
      day.stay(COMIDA, hm(22, 0, 15))
      day.walk(rev(R_OFICINA_COMIDA))
      day.walk(rev(R_CASA_OFICINA))
      day.stay(CASA, d0 + 24 * H, true)
    } else {
      // Domingo: casa, paseo largo por el Retiro y café.
      day.stay(CASA, hm(11, 30, 20), true)
      day.walk(R_RETIRO_LOOP)
      day.walk(R_RETIRO_LOOP)
      day.stay(CASA, hm(17, 30, 20), true)
      day.walk(rev(R_CAFE_CASA))
      day.stay(CAFE, hm(19, 0, 10))
      day.walk(R_CAFE_CASA)
      day.stay(CASA, d0 + 24 * H, true)
    }
  }
  // Nada del futuro: se corta en «ahora» (la última estancia en casa también).
  const cut = points.filter((p) => p.t <= now)
  const homeCut = home.filter(([a]) => a <= now).map(([a, b]) => [a, Math.min(b, now)] as [number, number])
  world = { points: cut, home: homeCut, sleep }
  return world
}

const toRow = (p: P) => ({ t: new Date(p.t).toISOString(), lat: p.lat, lon: p.lon, acc: p.acc, speed: p.speed, motion: p.motion })

function pointsBetween(args: Record<string, unknown>): P[] {
  const from = Date.parse(String(args.p_from))
  const to = Date.parse(String(args.p_to))
  return getWorld().points.filter((p) => p.t >= from && p.t < to)
}

const thinCache = new Map<string, Row[]>()
/** Como location_points_thin: el primero y, desde cada uno, el siguiente al menos p_step_s después. */
function locationThin(args: Record<string, unknown>): Row[] {
  const key = `${args.p_from}|${args.p_to}|${args.p_step_s}`
  const hit = thinCache.get(key)
  if (hit) return hit
  const step = Math.max(1, Number(args.p_step_s) || 1) * 1000
  const out: Row[] = []
  let last = -Infinity
  for (const p of pointsBetween(args)) {
    if (p.t - last < step) continue
    last = p.t
    out.push({ t: new Date(p.t).toISOString(), lat: p.lat, lon: p.lon, acc: p.acc, motion: p.motion })
  }
  thinCache.set(key, out)
  return out
}

// ---------- Tiempo (un modelo para todo: previsión, archivo, fuera hora a hora) ----------

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

const localDate = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const localHour = (t: number) => {
  const d = new Date(t)
  return `${localDate(t)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const dateMs = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}
const offsetOf = (iso: string) => Math.round((dateMs(iso) - dayStart(0)) / 86_400_000)

interface WxDay {
  code: number
  max: number
  min: number
  /** Horas con lluvia [desde, hasta) y mm totales. */
  rain: [number, number, number] | null
  wind: number
  dir: number
  fog: boolean
}

/** Previsión de los próximos días (diciembre en Madrid: frío seco, un frente con lluvia y una mañana de niebla). */
const FORECAST: Record<number, WxDay> = {
  0: { code: 2, max: 11.4, min: 3.2, rain: null, wind: 11, dir: 250, fog: false },
  1: { code: 61, max: 9.6, min: 5.1, rain: [3, 14, 4.2], wind: 19, dir: 235, fog: false },
  2: { code: 80, max: 10.2, min: 4.4, rain: [12, 18, 1.6], wind: 24, dir: 280, fog: false },
  3: { code: 1, max: 8.7, min: 0.6, rain: null, wind: 13, dir: 20, fog: false },
  4: { code: 0, max: 9.5, min: -0.4, rain: null, wind: 8, dir: 40, fog: false },
  5: { code: 45, max: 10.1, min: 1.2, rain: null, wind: 5, dir: 90, fog: true },
  6: { code: 2, max: 12.3, min: 3.8, rain: null, wind: 9, dir: 210, fog: false },
}

function wxDay(iso: string): WxDay {
  const o = offsetOf(iso)
  if (FORECAST[o]) return FORECAST[o]
  const r = rng(hash(iso))
  // Otoño → invierno: más templado cuanto más atrás.
  const warm = Math.max(0, -o) * 0.11
  const roll = r()
  const code = roll < 0.3 ? 1 : roll < 0.5 ? 2 : roll < 0.68 ? 3 : roll < 0.8 ? 61 : roll < 0.88 ? 80 : roll < 0.94 ? 45 : 0
  const rainy = code === 61 || code === 80
  const max = Math.round((11 + warm + (r() - 0.5) * 5 - (rainy ? 2 : 0)) * 10) / 10
  const min = Math.round((3 + warm * 0.8 + (r() - 0.5) * 4) * 10) / 10
  return {
    code,
    max,
    min: Math.min(min, max - 4),
    rain: rainy ? [Math.floor(6 + r() * 6), Math.floor(14 + r() * 6), Math.round((1 + r() * 8) * 10) / 10] : null,
    wind: Math.round(6 + r() * 18),
    dir: Math.round(r() * 360),
    fog: code === 45,
  }
}

const SUNRISE_MIN = 8 * 60 + 29
const SUNSET_MIN = 17 * 60 + 50

interface WxHour {
  temp: number
  code: number
  rainMm: number
  rainProb: number
  hum: number
  wind: number
  uv: number
  dew: number
}

function wxHour(t: number): WxHour {
  const d = new Date(t)
  const iso = localDate(t)
  const day = wxDay(iso)
  const h = d.getHours() + d.getMinutes() / 60
  // Mínima a las 7, máxima a las 15; por la noche baja hacia la mínima del día siguiente.
  let temp: number
  if (h < 7) {
    const prev = wxDay(localDate(t - 86_400_000))
    const f = (h + 9) / 16
    temp = prev.max + (day.min - prev.max) * (0.5 - 0.5 * Math.cos(Math.PI * f))
  } else if (h < 15) {
    const f = (h - 7) / 8
    temp = day.min + (day.max - day.min) * (0.5 - 0.5 * Math.cos(Math.PI * f))
  } else {
    const next = wxDay(localDate(t + 86_400_000))
    const f = (h - 15) / 16
    temp = day.max + (next.min - day.max) * (0.5 - 0.5 * Math.cos(Math.PI * f))
  }
  const r = rng(hash(localHour(t)))
  temp += (r() - 0.5) * 0.6
  const raining = day.rain !== null && h >= day.rain[0] && h < day.rain[1]
  const rainMm = raining ? Math.round(((day.rain![2] / (day.rain![1] - day.rain![0])) * (0.6 + r() * 0.8)) * 10) / 10 : 0
  const near = day.rain !== null && h >= day.rain[0] - 2 && h < day.rain[1] + 1
  const rainProb = raining ? Math.round(70 + r() * 25) : near ? Math.round(35 + r() * 20) : Math.round(r() * 12)
  const dayLight = h * 60 >= SUNRISE_MIN && h * 60 < SUNSET_MIN
  let code = day.code
  if (day.fog) code = h < 12 ? 45 : 2
  else if (day.rain) code = raining ? day.code : near ? 3 : 2
  else if (!dayLight && code === 2) code = 1
  const hum = Math.round(Math.min(98, (raining ? 90 : day.fog && h < 12 ? 96 : 62) + (15 - Math.abs(h - 6)) * 1.2 + r() * 6))
  const dew = Math.round((temp - (100 - hum) / 5) * 10) / 10
  const uv = dayLight && !raining ? Math.round(Math.max(0, Math.sin(((h * 60 - SUNRISE_MIN) / (SUNSET_MIN - SUNRISE_MIN)) * Math.PI) * (code <= 1 ? 2.2 : 1.4)) * 10) / 10 : 0
  return { temp: Math.round(temp * 10) / 10, code, rainMm, rainProb, hum, wind: Math.round(day.wind * (0.6 + r() * 0.8)), uv, dew }
}

function datesBetween(start: string, end: string): string[] {
  const out: string[] = []
  const [y, m, d] = start.split('-').map(Number)
  for (let i = 0; i < 400; i++) {
    const iso = localDate(new Date(y, m - 1, d + i).getTime())
    if (iso > end) break
    out.push(iso)
  }
  return out
}

function hoursOf(dates: string[]): number[] {
  const out: number[] = []
  for (const d of dates) {
    const [y, m, dd] = d.split('-').map(Number)
    for (let h = 0; h < 24; h++) out.push(new Date(y, m - 1, dd, h).getTime())
  }
  return out
}

function dateRange(url: URL): string[] {
  const today = localDate(Date.now())
  const start = url.searchParams.get('start_date')
  const end = url.searchParams.get('end_date')
  if (start && end) return datesBetween(start, end)
  const n = Number(url.searchParams.get('forecast_days') ?? 7)
  return datesBetween(today, localDate(Date.now() + (n - 1) * 86_400_000 + 2 * H))
}

const forecast: ApiHandler = (url) => {
  const dates = dateRange(url)
  const hours = hoursOf(dates)
  const hw = hours.map(wxHour)
  if (url.searchParams.get('models')) {
    // Cruce de modelos: cada servicio, la misma previsión con su pequeño sesgo.
    const models = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'meteofrance_seamless', 'ukmo_seamless', 'jma_seamless']
    const bias = [0, 0.6, -0.4, 0.3, -0.7, 0.9]
    const daily: Record<string, unknown> = { time: dates }
    const hourly: Record<string, unknown> = { time: hours.map(localHour) }
    models.forEach((m, k) => {
      daily[`weather_code_${m}`] = dates.map((d) => wxDay(d).code)
      daily[`temperature_2m_max_${m}`] = dates.map((d) => Math.round((wxDay(d).max + bias[k]) * 10) / 10)
      daily[`temperature_2m_min_${m}`] = dates.map((d) => Math.round((wxDay(d).min + bias[k] * 0.5) * 10) / 10)
      daily[`precipitation_sum_${m}`] = dates.map((d) => (wxDay(d).rain ? Math.max(0, wxDay(d).rain![2] + bias[k]) : 0))
      hourly[`temperature_2m_${m}`] = hw.map((h) => Math.round((h.temp + bias[k] * 0.6) * 10) / 10)
      hourly[`weather_code_${m}`] = hw.map((h) => h.code)
      hourly[`precipitation_${m}`] = hw.map((h) => h.rainMm)
    })
    return { latitude: Number(url.searchParams.get('latitude')), longitude: Number(url.searchParams.get('longitude')), timezone: 'Europe/Madrid', daily, hourly }
  }
  const days = dates.map(wxDay)
  const now = Date.now()
  const cur = wxHour(now)
  const nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes()
  const d0 = wxDay(localDate(now))
  const body: Record<string, unknown> = {
    latitude: Number(url.searchParams.get('latitude')),
    longitude: Number(url.searchParams.get('longitude')),
    timezone: 'Europe/Madrid',
    hourly: {
      time: hours.map(localHour),
      temperature_2m: hw.map((h) => h.temp),
      weather_code: hw.map((h) => h.code),
      precipitation: hw.map((h) => h.rainMm),
      precipitation_probability: hw.map((h) => h.rainProb),
      uv_index: hw.map((h) => h.uv),
      wind_speed_10m: hw.map((h) => h.wind),
      relative_humidity_2m: hw.map((h) => h.hum),
    },
    daily: {
      time: dates,
      weather_code: days.map((d) => d.code),
      temperature_2m_max: days.map((d) => d.max),
      temperature_2m_min: days.map((d) => d.min),
      precipitation_sum: days.map((d) => (d.rain ? d.rain[2] : 0)),
      precipitation_probability_max: days.map((d) => (d.rain ? 85 : d.code === 3 ? 20 : 5)),
      sunrise: dates.map((d) => `${d}T${pad(Math.floor(SUNRISE_MIN / 60))}:${pad(SUNRISE_MIN % 60)}`),
      sunset: dates.map((d) => `${d}T${pad(Math.floor(SUNSET_MIN / 60))}:${pad(SUNSET_MIN % 60)}`),
      uv_index_max: days.map((d) => (d.rain ? 0.9 : d.code <= 1 ? 2.2 : 1.6)),
      wind_speed_10m_max: days.map((d) => d.wind),
      wind_gusts_10m_max: days.map((d) => Math.round(d.wind * 2.1)),
      wind_direction_10m_dominant: days.map((d) => d.dir),
      daylight_duration: dates.map(() => (SUNSET_MIN - SUNRISE_MIN) * 60),
    },
  }
  if (url.hostname === 'api.open-meteo.com') {
    body.current = {
      time: localHour(now),
      temperature_2m: cur.temp,
      apparent_temperature: Math.round((cur.temp - 1.8 - cur.wind / 15) * 10) / 10,
      weather_code: cur.code,
      relative_humidity_2m: cur.hum,
      dew_point_2m: cur.dew,
      wind_speed_10m: cur.wind,
      wind_gusts_10m: Math.round(cur.wind * 2),
      wind_direction_10m: d0.dir,
      uv_index: cur.uv,
      pressure_msl: 1021.4,
      cloud_cover: d0.code <= 1 ? 10 : d0.code === 2 ? 45 : 90,
      visibility: d0.fog ? 900 : 24_140,
      is_day: nowMin >= SUNRISE_MIN && nowMin < SUNSET_MIN ? 1 : 0,
    }
  }
  return body
}

// ---------- Calidad del aire de fuera ----------

interface AirHour {
  aqi: number
  pm25: number
  pm10: number
  o3: number
  no2: number
  pollen: Record<string, number>
}

function airHour(t: number): AirHour {
  const d = new Date(t)
  const h = d.getHours()
  const day = wxDay(localDate(t))
  const r = rng(hash('aq' + localHour(t)))
  const wash = day.rain ? 0.6 : 1
  const windy = day.wind > 18 ? 0.75 : 1
  // Picos de tráfico a las 9 y a las 20; sábados y domingos, menos.
  const weekend = d.getDay() === 0 || d.getDay() === 6 ? 0.75 : 1
  const traffic = Math.exp(-((h - 9) ** 2) / 6) + 1.2 * Math.exp(-((h - 20) ** 2) / 8)
  const no2 = Math.round((14 + 34 * traffic * weekend) * wash * windy + r() * 6)
  const pm25 = Math.round(((5 + 9 * traffic * weekend) * wash * windy + r() * 3) * 10) / 10
  const pm10 = Math.round((pm25 * 1.7 + r() * 4) * 10) / 10
  const o3 = Math.round(Math.max(8, 22 + 30 * Math.sin(((h - 8) / 12) * Math.PI) - no2 * 0.3 + r() * 6))
  const aqi = Math.round(Math.max(pm25 * 2.2, no2 * 0.55, o3 * 0.35, pm10 * 1.0) + r() * 3)
  return { aqi, pm25, pm10, o3, no2, pollen: { alder: Math.round(r() * 6 * 10) / 10, birch: 0, grass: Math.round(r() * 2 * 10) / 10, olive: 0, mugwort: 0, ragweed: 0 } }
}

const POLLEN_KEYS = ['grass', 'birch', 'alder', 'olive', 'mugwort', 'ragweed']

const airQuality: ApiHandler = (url) => {
  const hours = hoursOf(dateRange(url))
  const aq = hours.map(airHour)
  const hourly: Record<string, unknown> = { time: hours.map(localHour), european_aqi: aq.map((a) => a.aqi) }
  for (const p of POLLEN_KEYS) hourly[`${p}_pollen`] = aq.map((a) => a.pollen[p])
  const body: Record<string, unknown> = { latitude: Number(url.searchParams.get('latitude')), longitude: Number(url.searchParams.get('longitude')), timezone: 'Europe/Madrid', hourly }
  if (url.searchParams.get('current')) {
    const c = airHour(Date.now())
    body.current = {
      time: localHour(Date.now()),
      european_aqi: c.aqi,
      pm2_5: c.pm25,
      pm10: c.pm10,
      ozone: c.o3,
      nitrogen_dioxide: c.no2,
      ...Object.fromEntries(POLLEN_KEYS.map((p) => [`${p}_pollen`, c.pollen[p]])),
    }
  }
  return body
}

// ---------- Nominatim y Overpass (nombres inventados o genéricos) ----------

function cityAt(lat: number, lon: number) {
  if (lon > 1.5) return { city: 'Barcelona', suburb: 'Eixample', state: 'Cataluña', iso: 'ES-CT' }
  if (lon > -1.5) return { city: 'València', suburb: 'Ciutat Vella', state: 'Comunidad Valenciana', iso: 'ES-VC' }
  const retiro = lon > -3.692
  return { city: 'Madrid', suburb: retiro ? 'Retiro' : 'Centro', state: 'Comunidad de Madrid', iso: 'ES-MD' }
}

const nominatim: ApiHandler = (url) => {
  const lat = Number(url.searchParams.get('lat'))
  const lon = Number(url.searchParams.get('lon'))
  const c = cityAt(lat, lon)
  const zoom = Number(url.searchParams.get('zoom') ?? 14)
  const address = { suburb: c.suburb, city: c.city, state: c.state, 'ISO3166-2-lvl4': c.iso, country: 'España', country_code: 'es' }
  if (zoom >= 18) return { name: 'Café La Esquina', category: 'amenity', type: 'cafe', lat: String(lat + 0.0002), lon: String(lon - 0.0001), address }
  return { name: c.city, display_name: `${c.suburb}, ${c.city}, ${c.state}, España`, address }
}

const overpass: ApiHandler = (_url, _method, body) => {
  const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(decodeURIComponent((body ?? '').replace(/\+/g, ' ')))
  const lat = m ? Number(m[1]) : CASA[0]
  const lon = m ? Number(m[2]) : CASA[1]
  const near = (dLat: number, dLon: number, name: string, tags: Record<string, string>) => ({ type: 'node', lat: lat + dLat, lon: lon + dLon, tags: { name, ...tags } })
  return {
    elements: [
      near(0.0001, 0.0002, 'Café La Esquina', { amenity: 'cafe' }),
      near(-0.0002, 0.0001, 'Gimnasio Central', { leisure: 'fitness_centre' }),
      near(0.0003, -0.0002, 'Librería del Barrio', { shop: 'books' }),
      near(-0.0003, -0.0003, 'Taberna El Patio', { amenity: 'restaurant' }),
    ],
  }
}

// ---------- Aire del dormitorio (SONOFF AirGuard vía eWeLink) ----------

const DEVICE = 'airguard-dorm'
const AIR_DAYS = 93

interface AirSeries {
  start: number
  co2: Int16Array
  temp: Float32Array
  hum: Float32Array
  /** Minutos sin lectura (el monitor sin wifi). */
  miss: Uint8Array
}
let air: AirSeries | null = null

/** Una lectura por minuto desde hace 93 días, con la física de una habitación de verdad (aprox.). */
function getAir(): AirSeries {
  if (air) return air
  const w = getWorld()
  const start = dayStart(-AIR_DAYS)
  const n = Math.floor((Date.now() - start) / M) + 1
  const homeMask = new Uint8Array(n)
  const sleepMask = new Uint8Array(n)
  const mark = (mask: Uint8Array, a: number, b: number) => {
    for (let i = Math.max(0, Math.floor((a - start) / M)); i < Math.min(n, Math.ceil((b - start) / M)); i++) mask[i] = 1
  }
  for (const [a, b] of w.home) mark(homeMask, a, b)
  for (const [a, b] of w.sleep) mark(sleepMask, a, b)
  const co2 = new Int16Array(n)
  const temp = new Float32Array(n)
  const hum = new Float32Array(n)
  const miss = new Uint8Array(n)
  const r = rng(424242)
  let c = 650
  let tc = 19.5
  let rh = 46
  let wasAsleep = false
  let ventUntil = -1
  let dayEq = 0
  for (let i = 0; i < n; i++) {
    const t = start + i * M
    const d = new Date(t)
    const mins = d.getHours() * 60 + d.getMinutes()
    if (mins === 0) dayEq = (r() - 0.5) * 260
    const home = homeMask[i] === 1
    const asleep = home && sleepMask[i] === 1
    // Al levantarse se abre la ventana 10-15 min; algunas tardes, otra vez.
    if (wasAsleep && !asleep && home) ventUntil = i + 10 + Math.floor(r() * 6)
    if (home && !asleep && mins === 21 * 60 + 40 && r() < 0.45) ventUntil = i + 8
    wasAsleep = asleep
    const vent = i < ventUntil && home
    let eqC: number, tauC: number, eqT: number, tauT: number, eqH: number, tauH: number
    if (vent) {
      ;[eqC, tauC, eqT, tauT, eqH, tauH] = [430, 4, 14.5, 7, 38, 8]
    } else if (asleep) {
      ;[eqC, tauC, eqT, tauT, eqH, tauH] = [1240 + dayEq, 170, 18.6, 120, 53, 90]
    } else if (home) {
      const cooking = mins >= 21 * 60 && mins < 21 * 60 + 35
      ;[eqC, tauC, eqT, tauT, eqH, tauH] = [760 + dayEq * 0.5, 70, 21.2, 70, cooking ? 62 : 45, cooking ? 15 : 60]
    } else {
      ;[eqC, tauC, eqT, tauT, eqH, tauH] = [445, 110, 17.8, 160, 41, 120]
    }
    c += (eqC - c) / tauC + (r() - 0.5) * 7
    tc += (eqT - tc) / tauT + (r() - 0.5) * 0.04
    rh += (eqH - rh) / tauH + (r() - 0.5) * 0.4
    co2[i] = Math.round(Math.max(410, c))
    temp[i] = Math.round(tc * 10) / 10
    hum[i] = Math.round(Math.min(80, Math.max(25, rh)))
  }
  // Un par de cortes de wifi de unas horas, lejos de las últimas 24 h.
  for (const [dOff, hh, len] of [
    [-38, 3, 160],
    [-12, 14, 95],
  ]) {
    const i0 = Math.floor((dayStart(dOff) + hh * H - start) / M)
    for (let i = i0; i < i0 + len && i < n; i++) if (i >= 0) miss[i] = 1
  }
  air = { start, co2, temp, hum, miss }
  return air
}

const airThinCache = new Map<string, Row[]>()
/** Como air_readings_thin: tramos de p_step_s (mín. 60 s) con medias, máximo de CO2 y mínimo de humedad. */
function airThin(args: Record<string, unknown>): Row[] {
  const key = `${args.p_from}|${args.p_to}|${args.p_step_s}`
  const hit = airThinCache.get(key)
  if (hit) return hit
  const a = getAir()
  const step = Math.max(60, Number(args.p_step_s) || 60) * 1000
  const from = Date.parse(String(args.p_from))
  const to = Date.parse(String(args.p_to))
  const out: Row[] = []
  const i0 = Math.max(0, Math.ceil((from - a.start) / M))
  const i1 = Math.min(a.co2.length, Math.ceil((to - a.start) / M))
  let bucket = -1
  let acc = { n: 0, co2: 0, max: 0, temp: 0, hum: 0, hmin: 100 }
  const flush = () => {
    if (bucket < 0 || !acc.n) return
    out.push({
      t: new Date(bucket).toISOString(),
      device_id: DEVICE,
      n: acc.n,
      co2: Math.round((acc.co2 / acc.n) * 10) / 10,
      co2_max: acc.max,
      temp_c: Math.round((acc.temp / acc.n) * 100) / 100,
      humidity: Math.round((acc.hum / acc.n) * 10) / 10,
      humidity_min: acc.hmin,
      pm25: null,
      pm10: null,
    })
  }
  for (let i = i0; i < i1; i++) {
    if (a.miss[i]) continue
    const t = a.start + i * M
    const b = Math.floor(t / step) * step
    if (b !== bucket) {
      flush()
      bucket = b
      acc = { n: 0, co2: 0, max: 0, temp: 0, hum: 0, hmin: 100 }
    }
    acc.n++
    acc.co2 += a.co2[i]
    acc.max = Math.max(acc.max, a.co2[i])
    acc.temp += a.temp[i]
    acc.hum += a.hum[i]
    acc.hmin = Math.min(acc.hmin, a.hum[i])
  }
  flush()
  airThinCache.set(key, out)
  return out
}

/** Las lecturas de la última hora (para «Ahora»). */
function latestReadings(): Row[] {
  const a = getAir()
  const out: Row[] = []
  for (let i = Math.max(0, a.co2.length - 60); i < a.co2.length; i++) {
    out.push({ user_id: UID, device_id: DEVICE, at: new Date(a.start + i * M).toISOString(), co2: a.co2[i], temp_c: a.temp[i], humidity: a.hum[i], pm25: null, pm10: null })
  }
  return out
}

/** Tiempo y aire de fuera en «Casa», hora a hora (lo guarda el cron). */
function outdoorRows(): Row[] {
  const out: Row[] = []
  const now = Date.now()
  for (let t = dayStart(-AIR_DAYS - 2); t <= now; t += H) {
    const w = wxHour(t)
    const a = airHour(t)
    out.push({
      user_id: UID,
      at: new Date(t).toISOString(),
      temp_c: w.temp,
      humidity: w.hum,
      dew_point: w.dew,
      wind_kmh: w.wind,
      precip_mm: w.rainMm,
      pressure_hpa: 1019,
      cloud_cover: w.code <= 1 ? 10 : w.code === 2 ? 45 : 90,
      aqi: a.aqi,
      pm25: a.pm25,
      pm10: a.pm10,
      o3: a.o3,
      no2: a.no2,
      pollen: Object.fromEntries(Object.entries(a.pollen).filter(([, v]) => v > 0)),
    })
  }
  return out
}
let outdoorCache: { hour: number; rows: Row[] } | null = null

function ewelinkStatus() {
  const now = Date.now()
  const lastMin = new Date(Math.floor(now / M) * M).toISOString()
  const d = new Date(now)
  return {
    configured: true,
    connected: true,
    redirect_url: null,
    region: 'eu',
    last_poll_at: lastMin,
    last_ok_at: lastMin,
    last_error: null,
    devices: [
      {
        id: DEVICE,
        name: 'Dormitorio',
        model: 'AirGuard TH',
        uiid: 211,
        kind: 'co2',
        online: true,
        fw: '1.3.2',
        rssi: -57,
        shared: false,
        settings: {},
      },
    ],
    quota: { month: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, used: 12_480, budget: 45_000, limit: 50_000, interval_min: 1 },
  }
}

const ewelink: ApiHandler = (url, method) => {
  const op = url.searchParams.get('op')
  if (op === 'poll') return { polled: true, added: 1, devices: 1, status: ewelinkStatus() }
  if (op === 'connect') return { url: '/aire?ewelink=ok' }
  if (op === 'disconnect') return { ok: true }
  void method
  return ewelinkStatus()
}

// ---------- Registro ----------

export const tables: Record<string, TableSource> = {
  places: PLACE_ROWS,
  location_tokens: [{ user_id: UID, token_hash: 'demo', created_at: '2026-03-02T09:58:00Z', revoked_at: null }],
  // La tabla cruda solo se lee para «última señal» y para borrar un día: basta con los puntos de las últimas 48 h.
  location_points: () => {
    const since = Date.now() - 48 * H
    return getWorld()
      .points.filter((p) => p.t >= since)
      .map((p) => ({ user_id: UID, ...toRow(p) }))
  },
  air_readings: latestReadings,
  outdoor_hourly: () => {
    const hour = Math.floor(Date.now() / H)
    if (!outdoorCache || outdoorCache.hour !== hour) outdoorCache = { hour, rows: outdoorRows() }
    return outdoorCache.rows
  },
}

export const rpcs: Record<string, (args: Record<string, unknown>) => unknown> = {
  location_points_day: (args) => pointsBetween(args).map(toRow),
  location_points_thin: locationThin,
  air_readings_thin: airThin,
}

export const api: Record<string, ApiHandler> = {
  ewelink,
  'ext:api.open-meteo.com': forecast,
  'ext:archive-api.open-meteo.com': forecast,
  'ext:air-quality-api.open-meteo.com': airQuality,
  'ext:nominatim.openstreetmap.org': nominatim,
  'ext:overpass-api.de': overpass,
}
