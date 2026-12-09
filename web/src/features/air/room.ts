// Lo que el monitor dice de la propia habitación: cuánto aire fresco entra de noche, cuánto calor pierde y si hay
// riesgo de moho o condensación en las paredes frías. Estimaciones con física sencilla; lógica pura.
import { coveredMin, slopePerHour, within, type AirNight, type AirRow } from './analysis'
import { absHumidity, outdoorAt, outdoorMean, type OutdoorHour } from './outdoor'

const H = 3_600_000

// ---------- Aire fresco de noche ----------

/** CO2 de fondo del aire de fuera (ppm). */
export const OUTDOOR_CO2 = 420
/** CO2 que exhala un adulto durmiendo (L/s): ~13 L/h. */
export const SLEEP_CO2_LS = 0.0036
/** Aire fresco recomendable por persona en un dormitorio (L/s); con ~7 L/s el CO2 se queda por debajo de 1000. */
export const FRESH_AIR_GOAL = 7

export interface NightVent {
  date: string
  /** CO2 medio de las 3 últimas horas, ya estabilizado. */
  plateau: number
  /** L/s de aire fresco por persona (estimación de equilibrio). */
  freshLs: number
}

/**
 * Con el CO2 estabilizado, lo que exhalas entra igual que sale: Q = G / (C − C_fuera). Solo noches en las que las
 * 3 últimas horas están medidas y casi planas (subida o bajada < 60 ppm/h). Supone una persona durmiendo.
 */
export function nightVentilation(rows: readonly AirRow[], stepS: number, nights: readonly AirNight[]): NightVent[] {
  const out: NightVent[] = []
  for (const n of nights) {
    if (!n.measured || n.wake - n.bed < 5 * H) continue
    const tail = within(rows, n.wake - 3 * H, n.wake).filter((r) => r.co2 !== null)
    const min = tail.reduce((s, r) => s + coveredMin(r, stepS), 0)
    if (min < 150) continue
    const slope = slopePerHour(tail.map((r) => ({ t: r.t, v: r.co2! })))
    if (slope === null || Math.abs(slope) > 60) continue
    const plateau = tail.reduce((s, r) => s + r.co2! * coveredMin(r, stepS), 0) / min
    const excess = Math.max(plateau - OUTDOOR_CO2, 50)
    out.push({ date: n.date, plateau, freshLs: SLEEP_CO2_LS / (excess * 1e-6) })
  }
  return out
}

export const median = (xs: readonly number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

// ---------- Pérdida de calor ----------

export interface NightCooling {
  date: string
  /** °C/h que baja (negativo) o sube la habitación de noche. */
  slope: number
  /** Diferencia media dentro − fuera (°C). */
  delta: number
  /** Si sube con fuera más frío: calefacción encendida. */
  heated: boolean
}

/** Cómo cambia la temperatura de noche frente al frío de fuera (noches medidas, con fuera al menos 3 °C más frío). */
export function nightCooling(rows: readonly AirRow[], nights: readonly AirNight[], outdoor: readonly OutdoorHour[]): NightCooling[] {
  const out: NightCooling[] = []
  for (const n of nights) {
    if (!n.measured || n.air?.tempAvg == null) continue
    const tout = outdoorMean(outdoor, n.bed, n.wake, 'temp')
    if (tout === null) continue
    const delta = n.air.tempAvg - tout
    if (delta < 3) continue
    const slope = slopePerHour(within(rows, n.bed, n.wake).filter((r) => r.temp !== null).map((r) => ({ t: r.t, v: r.temp! })))
    if (slope === null) continue
    out.push({ date: n.date, slope, delta, heated: slope > 0.15 })
  }
  return out
}

/** °C/h que pierde la habitación por cada 10 °C de diferencia con fuera (mediana de noches sin calefacción). */
export function heatLoss(c: readonly NightCooling[]): { per10: number; nights: number; heatedNights: number } | null {
  const cool = c.filter((x) => !x.heated && x.slope < 0)
  const k = median(cool.map((x) => -x.slope / x.delta))
  if (k === null || cool.length < 3) return null
  return { per10: k * 10, nights: cool.length, heatedNights: c.filter((x) => x.heated).length }
}

// ---------- Moho y condensación ----------

/** Factor de temperatura de la superficie interior en el punto más frío (esquinas, puentes térmicos): 0,7 típico. */
export const F_RSI = 0.7

export interface MouldRisk {
  /** Minutos con datos de dentro y fuera. */
  minutes: number
  /** Minutos con la pared fría por encima del 80 % de humedad (crece moho si dura). */
  riskMin: number
  /** Minutos con condensación en la pared fría (≥ 100 %). */
  condMin: number
  /** Minutos con más del 70 % de humedad dentro. */
  humidMin: number
  worstWallRh: number | null
}

/** Humedad en la parte más fría de la pared: T_pared = T_fuera + 0,7 · (T_dentro − T_fuera). */
export function wallRh(tin: number, rhin: number, tout: number): number {
  const tw = tout + F_RSI * (tin - tout)
  return (absHumidity(tin, rhin) / absHumidity(tw, 100)) * 100
}

export function mouldRisk(rows: readonly AirRow[], outdoor: readonly OutdoorHour[], stepS: number): MouldRisk | null {
  let minutes = 0
  let riskMin = 0
  let condMin = 0
  let humidMin = 0
  let worst: number | null = null
  for (const r of rows) {
    if (r.temp === null || r.hum === null) continue
    const w = coveredMin(r, stepS)
    if (r.hum > 70) humidMin += w
    const o = outdoorAt(outdoor, r.t + (stepS * 1000) / 2)
    // Sin dato de fuera no se puede estimar la pared (falta el dato); con fuera más caliente sí: medido y sin riesgo.
    if (!o || o.temp === null) continue
    minutes += w
    if (o.temp >= r.temp) continue
    const rh = wallRh(r.temp, r.hum, o.temp)
    worst = worst === null ? rh : Math.max(worst, rh)
    if (rh >= 80) riskMin += w
    if (rh >= 100) condMin += w
  }
  if (!minutes && !humidMin) return null
  return { minutes, riskMin, condMin, humidMin, worstWallRh: worst }
}
