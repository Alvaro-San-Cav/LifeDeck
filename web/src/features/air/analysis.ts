// Aire del dormitorio: lógica pura sobre las lecturas resumidas (air_readings_thin), tu ubicación y tus noches.
// Regla: un hueco sin lecturas es que FALTAN datos (no se rellena ni cuenta como aire bueno).
// Estando en casa (según el Mapa) se asume que estás en la habitación del monitor.
import { addDays } from '../../lib/dates'
import type { Place } from '../map/api'
import type { Pt } from '../map/logic'
import { placeFor } from '../map/places'
import type { SleepLog } from '../sleep/types'

export interface AirRow {
  /** Inicio del tramo, ms epoch. */
  t: number
  device: string
  /** Lecturas que resume el tramo (≈ minutos medidos). */
  n: number
  co2: number | null
  co2Max: number | null
  temp: number | null
  hum: number | null
  humMin: number | null
  pm25: number | null
  pm10: number | null
}

// ---------- Umbrales ----------

export type Co2Band = 'good' | 'ok' | 'stuffy' | 'bad'
/** Bandas de CO2 (ppm): ~420 en la calle; >1000 ya se nota en la concentración y el sueño. */
export const CO2_BANDS: readonly { key: Co2Band; max: number; label: string }[] = [
  { key: 'good', max: 800, label: 'Bueno' },
  { key: 'ok', max: 1000, label: 'Aceptable' },
  { key: 'stuffy', max: 1400, label: 'Cargado' },
  { key: 'bad', max: Infinity, label: 'Malo' },
]
export const CO2_STUFFY = 1000
export const HUM_LOW = 40
export const HUM_HIGH = 60
/** Temperatura recomendada para dormir. */
export const TEMP_SLEEP_LO = 16
export const TEMP_SLEEP_HI = 20

export function co2Band(ppm: number): Co2Band {
  return CO2_BANDS.find((b) => ppm < b.max)?.key ?? 'bad'
}
export const bandLabel = (b: Co2Band) => CO2_BANDS.find((x) => x.key === b)!.label

const MIN = 60_000
const H = 60 * MIN

/** Minutos medidos que representa una fila: sus lecturas, nunca más que el tramo. */
export const coveredMin = (r: AirRow, stepS: number) => Math.min(r.n, stepS / 60)

/** El monitor con más lecturas (el de la habitación, si hay varios). */
export function primaryDevice(rows: readonly AirRow[]): string | null {
  const n = new Map<string, number>()
  for (const r of rows) n.set(r.device, (n.get(r.device) ?? 0) + r.n)
  let best: string | null = null
  for (const [d, c] of n) if (best === null || c > n.get(best)!) best = d
  return best
}

// ---------- Presencia ----------

export type Presence = 'home' | 'away' | 'unknown'
/** Sin puntos en este tiempo no se sabe dónde estabas (en casa el móvil manda pocos puntos: hasta 24 h vale). */
const STALE_MS = 24 * H
const LEAD_MS = 30 * MIN

/**
 * Dónde estabas en cada instante (`times` en orden): en casa si el último punto antes es de un lugar «Casa» y no
 * hay uno fuera después; si entre un punto en casa y otro fuera, se toma la mitad del hueco como hora de salida.
 */
export function presenceAt(points: readonly Pt[], homes: readonly Place[], times: readonly number[]): Presence[] {
  if (!homes.length || !points.length) return times.map(() => 'unknown')
  const home = points.map((p) => placeFor(p, homes) !== null)
  const out: Presence[] = []
  let i = -1 // último punto con t <= instante
  for (const t of times) {
    while (i + 1 < points.length && points[i + 1].t <= t) i++
    const prev = i >= 0 ? i : null
    const next = i + 1 < points.length ? i + 1 : null
    if (prev === null) {
      out.push(next !== null && points[next].t - t <= LEAD_MS ? (home[next] ? 'home' : 'away') : 'unknown')
      continue
    }
    const p = points[prev]
    if (next !== null && home[next] !== home[prev]) {
      const mid = (p.t + points[next].t) / 2
      out.push((t < mid ? home[prev] : home[next]) ? 'home' : 'away')
      continue
    }
    if (next === null && t - p.t > STALE_MS) {
      out.push('unknown')
      continue
    }
    out.push(home[prev] ? 'home' : 'away')
  }
  return out
}

/** Tus casas: la de un contacto (sitio con `contact_id`) no lo es. */
export const homesOf = (places: readonly Place[]) => places.filter((p) => p.kind === 'casa' && !p.contact_id)

// ---------- Resúmenes ----------

export interface AirSummary {
  /** Minutos medidos. */
  minutes: number
  co2Avg: number | null
  co2Max: number | null
  bandMin: Record<Co2Band, number>
  tempAvg: number | null
  tempMin: number | null
  tempMax: number | null
  humAvg: number | null
  humMin: number | null
  humLowMin: number
  humHighMin: number
  pm25Avg: number | null
}

/** Medias ponderadas por minutos medidos; null si no hay ninguna lectura. */
export function summarize(rows: readonly AirRow[], stepS: number): AirSummary | null {
  let minutes = 0
  const acc = { co2: [0, 0], temp: [0, 0], hum: [0, 0], pm25: [0, 0] }
  const bandMin: Record<Co2Band, number> = { good: 0, ok: 0, stuffy: 0, bad: 0 }
  let co2Max: number | null = null
  let tempMin: number | null = null
  let tempMax: number | null = null
  let humMin: number | null = null
  let humLowMin = 0
  let humHighMin = 0
  const add = (k: keyof typeof acc, v: number | null, w: number) => {
    if (v === null) return
    acc[k][0] += v * w
    acc[k][1] += w
  }
  for (const r of rows) {
    const w = coveredMin(r, stepS)
    if (w <= 0) continue
    minutes += w
    add('co2', r.co2, w)
    add('temp', r.temp, w)
    add('hum', r.hum, w)
    add('pm25', r.pm25, w)
    if (r.co2 !== null) bandMin[co2Band(r.co2)] += w
    const peak = r.co2Max ?? r.co2
    if (peak !== null) co2Max = Math.max(co2Max ?? 0, peak)
    if (r.temp !== null) {
      tempMin = Math.min(tempMin ?? Infinity, r.temp)
      tempMax = Math.max(tempMax ?? -Infinity, r.temp)
    }
    const lo = r.humMin ?? r.hum
    if (lo !== null) humMin = Math.min(humMin ?? Infinity, lo)
    if (r.hum !== null && r.hum < HUM_LOW) humLowMin += w
    if (r.hum !== null && r.hum > HUM_HIGH) humHighMin += w
  }
  if (!minutes) return null
  const avg = (k: keyof typeof acc) => (acc[k][1] ? acc[k][0] / acc[k][1] : null)
  return { minutes, co2Avg: avg('co2'), co2Max, bandMin, tempAvg: avg('temp'), tempMin, tempMax, humAvg: avg('hum'), humMin, humLowMin, humHighMin, pm25Avg: avg('pm25') }
}

/** Filas con inicio en [from, to). */
export const within = (rows: readonly AirRow[], from: number, to: number) => rows.filter((r) => r.t >= from && r.t < to)

// ---------- Noches ----------

export interface AirNight {
  date: string
  bed: number
  wake: number
  /** Minutos de noche y minutos con lecturas. */
  nightMin: number
  measuredMin: number
  /** Más de la mitad de la noche medida: cuenta para comparar. */
  measured: boolean
  air: AirSummary | null
  /** ppm/h que sube el CO2 las primeras 2 h en la cama (habitación cerrada). */
  riseRate: number | null
  score: number | null
  hours: number
  deepMin: number | null
  quality: number | null
  /** Fuera de casa la mayor parte de la noche (según el Mapa): ese aire no es el tuyo y no cuenta. */
  away: boolean
}

/** Tu ubicación y tus lugares «Casa», para saber qué noches dormiste fuera. */
export interface NightWhere {
  points: readonly Pt[]
  homes: readonly Place[]
}

/** ¿Pasaste fuera de casa al menos la mitad de la noche? Se mira cada 30 min; sin datos de ubicación, no. */
export function awayNight(bed: number, wake: number, where: NightWhere | undefined): boolean {
  if (!where?.homes.length || !where.points.length) return false
  const times: number[] = []
  for (let t = bed + 15 * MIN; t < wake; t += 30 * MIN) times.push(t)
  if (!times.length) return false
  const p = presenceAt(where.points, where.homes, times)
  return p.filter((x) => x === 'away').length >= times.length / 2
}

/** Pendiente (por hora) de la recta que mejor ajusta los puntos (t ms, v). */
export function slopePerHour(pts: readonly { t: number; v: number }[]): number | null {
  if (pts.length < 4) return null
  const n = pts.length
  const mt = pts.reduce((s, p) => s + p.t, 0) / n
  const mv = pts.reduce((s, p) => s + p.v, 0) / n
  let num = 0
  let den = 0
  for (const p of pts) {
    num += (p.t - mt) * (p.v - mv)
    den += (p.t - mt) ** 2
  }
  return den ? (num / den) * H : null
}

export function airNights(rows: readonly AirRow[], stepS: number, logs: readonly SleepLog[], where?: NightWhere): AirNight[] {
  const out: AirNight[] = []
  for (const l of logs) {
    const bed = l.bed_at ? Date.parse(l.bed_at) : NaN
    const wake = l.wake_at ? Date.parse(l.wake_at) : NaN
    if (!Number.isFinite(bed) || !Number.isFinite(wake) || wake <= bed) continue
    const inNight = within(rows, bed, wake)
    const air = summarize(inNight, stepS)
    const nightMin = (wake - bed) / MIN
    const measuredMin = air?.minutes ?? 0
    const first2h = inNight.filter((r) => r.t < bed + 2 * H && r.co2 !== null).map((r) => ({ t: r.t, v: r.co2! }))
    const g = l.garmin as { score?: unknown; deep_s?: unknown } | null | undefined
    const score = typeof g?.score === 'number' ? g.score : null
    const deep = typeof g?.deep_s === 'number' ? g.deep_s / 60 : null
    const away = awayNight(bed, wake, where)
    out.push({
      date: l.date,
      bed,
      wake,
      nightMin,
      measuredMin,
      measured: !away && measuredMin >= nightMin / 2,
      air,
      riseRate: slopePerHour(first2h),
      score,
      hours: nightMin / 60,
      deepMin: deep,
      quality: l.quality,
      away,
    })
  }
  return out.sort((a, b) => a.bed - b.bed)
}

/** «Anoche»: la última noche registrada, solo si te levantaste hace menos de 20 h; una más antigua ya no es anoche. */
export function lastNight(nights: readonly AirNight[], now: number): AirNight | null {
  // Una noche fuera de casa también es «anoche»: la ficha lo dice en vez de enseñar el aire de una habitación vacía.
  const last = nights.length ? nights[nights.length - 1] : null
  return last && last.wake > now - 20 * H ? last : null
}

export interface NightLink {
  stuffyN: number
  freshN: number
  /** Diferencias «noches cargadas» − «noches frescas» (null si no hay datos en algún grupo). */
  scoreDiff: number | null
  hoursDiff: number | null
  deepDiff: number | null
}

const MIN_GROUP = 3
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)

/** Noches medidas con CO2 medio ≥ 1000 frente al resto: puntuación de Garmin, horas y sueño profundo. */
export function nightLink(nights: readonly AirNight[]): NightLink | null {
  const m = nights.filter((n) => n.measured && n.air?.co2Avg != null)
  const stuffy = m.filter((n) => n.air!.co2Avg! >= CO2_STUFFY)
  const fresh = m.filter((n) => n.air!.co2Avg! < CO2_STUFFY)
  if (stuffy.length < MIN_GROUP || fresh.length < MIN_GROUP) return { stuffyN: stuffy.length, freshN: fresh.length, scoreDiff: null, hoursDiff: null, deepDiff: null }
  const diff = (f: (n: AirNight) => number | null) => {
    const a = mean(stuffy.map(f).filter((x): x is number => x !== null))
    const b = mean(fresh.map(f).filter((x): x is number => x !== null))
    return a === null || b === null ? null : a - b
  }
  return { stuffyN: stuffy.length, freshN: fresh.length, scoreDiff: diff((n) => n.score), hoursDiff: diff((n) => n.hours), deepDiff: diff((n) => n.deepMin) }
}

export type HumVerdict = 'dry' | 'humid' | 'fine' | 'unknown'

/** ¿Hace falta humidificador? Con al menos 5 noches medidas: seca si en ≥ 40 % la humedad media baja de 40 %. */
export function humidityVerdict(nights: readonly AirNight[]): { verdict: HumVerdict; measured: number; dryShare: number; humidShare: number } {
  const m = nights.filter((n) => n.measured && n.air?.humAvg != null)
  if (m.length < 5) return { verdict: 'unknown', measured: m.length, dryShare: 0, humidShare: 0 }
  const dryShare = m.filter((n) => n.air!.humAvg! < HUM_LOW).length / m.length
  const humidShare = m.filter((n) => n.air!.humAvg! > HUM_HIGH).length / m.length
  const verdict = dryShare >= 0.4 ? 'dry' : humidShare >= 0.4 ? 'humid' : 'fine'
  return { verdict, measured: m.length, dryShare, humidShare }
}

// ---------- Exposición en casa ----------

/** Día local 'YYYY-MM-DD' de un instante (zona del dispositivo). */
export function localDay(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export interface DayExposure {
  date: string
  /** Minutos medidos estando en casa (= en la habitación). */
  homeMin: number
  air: AirSummary | null
}

/** Por día: el aire que respiraste en casa. `presence` va alineado con `rows`. */
export function dailyExposure(rows: readonly AirRow[], presence: readonly Presence[], stepS: number): DayExposure[] {
  const byDay = new Map<string, AirRow[]>()
  rows.forEach((r, i) => {
    if (presence[i] !== 'home') return
    const d = localDay(r.t)
    const list = byDay.get(d)
    if (list) list.push(r)
    else byDay.set(d, [r])
  })
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => {
      const air = summarize(list, stepS)
      return { date, homeMin: air?.minutes ?? 0, air }
    })
}

/**
 * Rellena los días que faltan entre el primero y el último (un día fuera o con el monitor apagado es un hueco,
 * `air: null`), para que cada barra quede en la posición de su fecha.
 */
export function fillDays(days: readonly DayExposure[]): DayExposure[] {
  if (!days.length) return []
  const by = new Map(days.map((d) => [d.date, d]))
  const end = days[days.length - 1].date
  const out: DayExposure[] = []
  for (let d = days[0].date; d <= end; d = addDays(d, 1)) out.push(by.get(d) ?? { date: d, homeMin: 0, air: null })
  return out
}

/** CO2 medio por hora del día (solo filas con `keep`, p. ej. estando en casa). */
export function hourProfile(rows: readonly AirRow[], stepS: number, keep: (i: number) => boolean = () => true): (number | null)[] {
  const sum = Array.from({ length: 24 }, () => [0, 0])
  rows.forEach((r, i) => {
    if (r.co2 === null || !keep(i)) return
    const w = coveredMin(r, stepS)
    const h = new Date(r.t).getHours()
    sum[h][0] += r.co2 * w
    sum[h][1] += w
  })
  return sum.map(([s, w]) => (w ? s / w : null))
}

// ---------- Ventilación y huecos ----------

export interface Ventilation {
  t: number
  from: number
  to: number
}

/**
 * Bajadas bruscas de CO2 (≥ 200 ppm en ≤ 20 min): abriste la ventana o la puerta. Cada una se fecha en el último
 * punto alto antes de caer (no hasta 20 min antes) y llega hasta donde deja de bajar: una ventilación, un evento.
 */
export function ventilations(rows: readonly AirRow[]): Ventilation[] {
  const pts = rows.filter((r) => r.co2 !== null)
  const out: Ventilation[] = []
  for (let i = 0; i < pts.length; i++) {
    let best = -1
    for (let j = i + 1; j < pts.length && pts[j].t - pts[i].t <= 20 * MIN; j++) {
      if (pts[i].co2! - pts[j].co2! >= 200 && (best < 0 || pts[j].co2! < pts[best].co2!)) best = j
    }
    if (best < 0) continue
    // Inicio: el último punto de la meseta previa (a menos de 20 ppm del máximo antes de la bajada).
    let peak = -Infinity
    for (let k = i; k < best; k++) peak = Math.max(peak, pts[k].co2!)
    let s = i
    for (let k = i; k < best; k++) if (pts[k].co2! >= peak - 20) s = k
    // Final: mientras siga bajando sin un hueco de más de 20 min.
    let e = best
    while (e + 1 < pts.length && pts[e + 1].t - pts[e].t <= 20 * MIN && pts[e + 1].co2! < pts[e].co2!) e++
    out.push({ t: pts[s].t, from: Math.round(pts[s].co2!), to: Math.round(pts[e].co2!) })
    i = e
  }
  return out
}

/** Tramos sin lecturas de más de `maxGapMin` dentro de [from, to): datos que faltan (la gráfica se corta). */
export function gaps(rows: readonly AirRow[], from: number, to: number, maxGapMin = 15): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  let last = from
  for (const r of rows) {
    if (r.t - last > maxGapMin * MIN) out.push({ from: last, to: r.t })
    last = Math.max(last, r.t)
  }
  if (to - last > maxGapMin * MIN) out.push({ from: last, to })
  return out
}

// ---------- Eje de tiempo ----------

/**
 * Marcas del eje de tiempo en horas de reloj locales: hasta 36 h, las horas en punto múltiplo de 6 (00, 06, 12 y
 * 18); en ventanas más largas, medianoches cada N días (unas 5 marcas). Así «18:00» o «24 nov» caen en ese instante.
 */
export function timeTicks(from: number, to: number): number[] {
  const out: number[] = []
  if (!(to > from)) return out
  const d = new Date(from)
  if (to - from <= 36 * H) {
    d.setMinutes(0, 0, 0)
    for (let k = 0; k < 40 && d.getTime() <= to; k++) {
      if (d.getTime() >= from && d.getHours() % 6 === 0) out.push(d.getTime())
      d.setHours(d.getHours() + 1)
    }
    return out
  }
  const every = Math.ceil((to - from) / (24 * H) / 5)
  d.setHours(0, 0, 0, 0)
  if (d.getTime() < from) d.setDate(d.getDate() + 1)
  for (let k = 0; d.getTime() <= to; k++) {
    if (k % every === 0) out.push(d.getTime())
    d.setDate(d.getDate() + 1)
  }
  return out
}

// ---------- Formato ----------

/** ppm en es-ES, con punto de millar también en los de 4 cifras («1.250», como el «1.000 ppm» de los textos). */
export const fmtPpm = (v: number | null) => (v === null ? '—' : Math.round(v).toLocaleString('es-ES', { useGrouping: 'always' }))
export const fmtTemp = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} °C`)
export const fmtHum = (v: number | null) => (v === null ? '—' : `${Math.round(v)} %`)
export function fmtMin(m: number): string {
  const r = Math.round(m)
  if (r < 60) return `${r} min`
  const h = Math.floor(r / 60)
  const mm = r % 60
  return mm ? `${h} h ${String(mm).padStart(2, '0')}` : `${h} h`
}
