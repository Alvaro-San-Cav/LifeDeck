// Lógica pura de los avisos del aire de la habitación (sin dependencias de Deno). La usa nudges/index.ts.
// - CO2 alto: ≥ 1200 ppm durante 15 min estando en casa (lugar «Casa» del Mapa) y fuera de tus horas de dormir.
//   Como mucho uno cada tramo de 2 h (clave 'air_co2_HH' en nudge_sends).
// - Antes de dormir: entre 45 y 15 min antes de tu hora de acostarte, si la habitación está a 900 ppm o más. Uno por noche.
// Ninguno sale si ya has pulsado «Me voy a dormir» y aún no te has levantado.
import { addDays, localDateTime, parseTimeToMinutes } from './logic.ts'

export const AIR_HIGH = 1200
export const AIR_BED = 900
export const AIR_SUSTAIN_MIN = 15
/** Un punto de ubicación vale para saber si estás en casa durante estas horas. */
export const HOME_FRESH_H = 6
/** Margen (m) alrededor de una «Casa» privada: dentro no se guardan puntos, así que el último queda fuera del radio. */
export const HOME_PRIVATE_MARGIN_M = 100

export interface AirReadingRow {
  at: string
  co2: number | null
}
export interface HomePlace {
  lat: number
  lon: number
  radius_m: number
  /** Zona privada: /api/location descarta los puntos de dentro. */
  private?: boolean | null
}
export interface LastPoint {
  t: string
  lat: number
  lon: number
}

function distM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6_371_000
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/**
 * true/false según el último punto (≤ 6 h) y los lugares «Casa»; null si no se sabe.
 * Con una «Casa» privada no entran puntos mientras estás dentro: si el último punto guardado (de cualquier
 * antigüedad) está pegado a ella, sigues en casa; al salir entrarían puntos nuevos más lejos.
 */
export function atHomeFrom(point: LastPoint | null, homes: readonly HomePlace[], now: Date): boolean | null {
  if (!point || !homes.length) return null
  if (homes.some((h) => h.private && distM(point, h) <= Number(h.radius_m) + HOME_PRIVATE_MARGIN_M)) return true
  if (now.getTime() - Date.parse(point.t) > HOME_FRESH_H * 3_600_000) return null
  return homes.some((h) => distM(point, h) <= Number(h.radius_m) + 30)
}

/** ¿Está `m` (minutos del día) dentro de tus horas de dormir [bed, wake), con paso por medianoche? */
export function inSleepWindow(m: number, bedMin: number, wakeMin: number): boolean {
  return bedMin <= wakeMin ? m >= bedMin && m < wakeMin : m >= bedMin || m < wakeMin
}

export interface AirNudge {
  kind: string
  date: string
  payload: { title: string; body: string; url: string; tag: string }
}

const minus = (m: number, d: number) => (((m - d) % 1440) + 1440) % 1440
/** ppm en es-ES con punto de millar desde 4 cifras («1.300»), como en la app. */
const ppm = (v: number) => Math.round(v).toLocaleString('es-ES', { useGrouping: 'always' })

/** Fila de sleep_logs de la noche en curso: desde las 12:00 la de mañana (misma regla que «Me voy a dormir»). */
export function airNightDate(tz: string, now: Date): string {
  const { date, minutes } = localDateTime(tz || 'Europe/Madrid', now)
  return minutes >= 720 ? addDays(date, 1) : date
}

/**
 * Aviso del aire que toca ahora (o null). `readings` del monitor principal, de más antigua a más nueva.
 * `inBed`: ya te has acostado (bed_at sin wake_at en la fila de esta noche) y no hay que molestar.
 */
export function airNudgeDue(
  readings: readonly AirReadingRow[],
  atHome: boolean | null,
  settings: { target_bed: string; target_wake: string },
  tz: string,
  now: Date,
  inBed = false,
): AirNudge | null {
  if (atHome !== true || inBed) return null
  const { date, minutes } = localDateTime(tz || 'Europe/Madrid', now)
  const bed = parseTimeToMinutes(settings.target_bed)
  const wake = parseTimeToMinutes(settings.target_wake)
  const t = now.getTime()
  const valid = readings.filter((r) => r.co2 !== null && t - Date.parse(r.at) <= 20 * 60_000 && Date.parse(r.at) <= t)
  if (!valid.length) return null
  const last = valid[valid.length - 1]

  // Antes de dormir: ventana [bed-45, bed-15].
  const from = minus(bed, 45)
  const to = minus(bed, 15)
  if (inSleepWindow(minutes, from, to) && last.co2! >= AIR_BED) {
    return {
      kind: 'air_bed',
      // Si la ventana cruza la medianoche, la madrugada lleva la fecha de la víspera: una sola clave por noche.
      date: from > to && minutes < to ? addDays(date, -1) : date,
      payload: {
        title: 'Ventila antes de dormir',
        body: `La habitación está a ${ppm(last.co2!)} ppm de CO2. Abre 5-10 min ahora y dormirás con aire más fresco.`,
        url: '/aire',
        tag: 'air-co2',
      },
    }
  }

  if (inSleepWindow(minutes, bed, wake)) return null
  const recent = valid.filter((r) => t - Date.parse(r.at) <= (AIR_SUSTAIN_MIN + 1) * 60_000)
  if (recent.length < 2) return null
  const span = Date.parse(recent[recent.length - 1].at) - Date.parse(recent[0].at)
  if (span < (AIR_SUSTAIN_MIN - 5) * 60_000) return null
  if (recent.some((r) => r.co2! < AIR_HIGH)) return null
  const block = Math.floor(minutes / 120) * 2
  return {
    kind: `air_co2_${String(block).padStart(2, '0')}`,
    date,
    payload: {
      title: `CO2 alto: ${ppm(last.co2!)} ppm`,
      body: 'Llevas un rato con el aire cargado en la habitación (cansa y cuesta concentrarse). Ventila unos minutos.',
      url: '/aire',
      tag: 'air-co2',
    },
  }
}
