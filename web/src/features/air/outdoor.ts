// Dentro frente a fuera: humedad absoluta, «¿ventilo ahora?» y comparativas con el tiempo y el aire de la ciudad
// (outdoor_hourly, 0058_outdoor.sql). Lógica pura.
import { POLLEN_LABEL, aqiBad, aqiLabel, topPollen, type Pollen } from '../weather/extras'
import { coveredMin, fmtPpm, type AirRow } from './analysis'

export interface OutdoorHour {
  t: number
  temp: number | null
  hum: number | null
  dew: number | null
  wind: number | null
  rain: number | null
  aqi: number | null
  pm25: number | null
  pm10: number | null
  o3: number | null
  no2: number | null
  pollen: Partial<Record<Pollen, number>>
}

const H = 3_600_000

/** Vapor de agua (g/m³) en el aire a `t` °C y `rh` % (fórmula de Magnus). */
export function absHumidity(t: number, rh: number): number {
  return (6.112 * Math.exp((17.67 * t) / (t + 243.5)) * rh * 2.1674) / (273.15 + t)
}

/** Humedad relativa (%) que tendría el aire de fuera al calentarse (o enfriarse) a la temperatura de dentro. */
export function rhAt(outT: number, outRh: number, inT: number): number {
  return Math.min(100, (absHumidity(outT, outRh) / absHumidity(inT, 100)) * 100)
}

/** Hora de fuera más cercana a `t` (como mucho 90 min de distancia; si no, null: faltan datos). */
export function outdoorAt(hours: readonly OutdoorHour[], t: number): OutdoorHour | null {
  let lo = 0
  let hi = hours.length - 1
  if (hi < 0) return null
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (hours[mid].t < t) lo = mid + 1
    else hi = mid
  }
  const cands = [hours[lo], hours[lo - 1]].filter(Boolean)
  const best = cands.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a))
  return Math.abs(best.t - t) <= 1.5 * H ? best : null
}

// ---------- ¿Ventilo ahora? ----------

export type VentVerdict = 'open' | 'short' | 'wait' | 'not_needed'

export interface VentAdvice {
  verdict: VentVerdict
  title: string
  lines: string[]
}

/** Consejo para ventilar ya: CO2 de dentro, temperatura y humedad de los dos lados, calidad del aire y polen de fuera. */
export function ventAdvice(inside: { co2: number | null; temp: number | null; hum: number | null }, out: OutdoorHour | null): VentAdvice | null {
  const { co2, temp: tin, hum: rhin } = inside
  if (co2 === null) return null
  const lines: string[] = []
  const pollen = out ? topPollen(out.pollen) : null
  const badAir = out !== null && aqiBad(out.aqi)
  const badPollen = pollen?.level === 'alto'

  if (out && tin !== null && out.temp !== null && out.hum !== null) {
    const rh = Math.round(rhAt(out.temp, out.hum, tin))
    const note =
      rhin !== null && rhin < 40 && rh < rhin
        ? ' Ventila corto y cierra, que reseca.'
        : rhin !== null && rhin > 60 && rh < rhin
          ? ' Ventilar te quita humedad.'
          : ''
    lines.push(`El aire de fuera, a la temperatura de tu habitación, tendría un ${rh} % de humedad (ahora tienes ${rhin !== null ? Math.round(rhin) + ' %' : '—'}).${note}`)
  }
  if (out?.aqi != null) lines.push(`Aire de la ciudad: ${aqiLabel(out.aqi)} (índice europeo ${Math.round(out.aqi)}).`)
  if (pollen) lines.push(`Polen ${pollen.level} de ${POLLEN_LABEL[pollen.kind]}.`)
  if (!out) lines.push('Sin datos de fuera de esta hora (marca «Casa» en el Mapa o espera a la próxima hora).')

  if (co2 < 800) return { verdict: 'not_needed', title: `No hace falta: ${Math.round(co2)} ppm de CO2`, lines }
  if ((badAir || badPollen) && co2 < 1400) {
    return { verdict: 'wait', title: 'Mejor espera', lines: [`${badAir ? 'Fuera el aire está mal' : 'Hay mucho polen'} y el CO2 aún es aguantable (${fmtPpm(co2)} ppm).`, ...lines] }
  }
  if (badAir || badPollen) {
    return { verdict: 'short', title: 'Ventila solo 3-5 min', lines: [`Dentro ya está muy cargado (${fmtPpm(co2)} ppm), aunque fuera tampoco está bien.`, ...lines] }
  }
  const delta = tin !== null && out?.temp != null ? tin - out.temp : null
  const mins = delta === null ? '5-10 min' : delta >= 15 ? '5 min con la ventana abierta del todo' : delta >= 8 ? '5-10 min' : delta >= -2 ? '10-15 min' : null
  if (mins === null) {
    return {
      verdict: 'short',
      title: 'Fuera hace más calor',
      lines: [`Hace ${Math.round(-delta!)} °C más fuera que dentro: ventila poco ahora y a fondo a primera hora o de noche.`, ...lines],
    }
  }
  const title = co2 >= 1000 ? `Ventila ya: ${mins}` : `Te vendría bien ventilar: ${mins}`
  const why = delta !== null && delta >= 8 ? `Con ${Math.round(delta)} °C de diferencia el aire se renueva rápido: corto y a fondo enfría menos las paredes.` : null
  return { verdict: co2 >= 1000 ? 'open' : 'short', title, lines: why ? [why, ...lines] : lines }
}

// ---------- Comparativas del periodo ----------

export interface InOut {
  /** Minutos con dato dentro y fuera a la vez. */
  minutes: number
  tempIn: number | null
  tempOut: number | null
  ahIn: number | null
  ahOut: number | null
  /** Humedad media que tendría el aire de fuera calentado a la temperatura de dentro. */
  rhOutWarmed: number | null
}

/** Medias de dentro y fuera solo en los ratos con datos de los dos lados (lo demás falta, no cuenta). */
export function inOut(rows: readonly AirRow[], hours: readonly OutdoorHour[], stepS: number): InOut | null {
  let min = 0
  const acc = { ti: 0, to: 0, ai: 0, ao: 0, rh: 0 }
  for (const r of rows) {
    if (r.temp === null || r.hum === null) continue
    const o = outdoorAt(hours, r.t + (stepS * 1000) / 2)
    if (!o || o.temp === null || o.hum === null) continue
    const w = coveredMin(r, stepS)
    min += w
    acc.ti += r.temp * w
    acc.to += o.temp * w
    acc.ai += absHumidity(r.temp, r.hum) * w
    acc.ao += absHumidity(o.temp, o.hum) * w
    acc.rh += rhAt(o.temp, o.hum, r.temp) * w
  }
  if (!min) return null
  return { minutes: min, tempIn: acc.ti / min, tempOut: acc.to / min, ahIn: acc.ai / min, ahOut: acc.ao / min, rhOutWarmed: acc.rh / min }
}

export interface CityAir {
  hours: number
  aqiAvg: number | null
  /** Horas con índice europeo > 60 (malo o peor). */
  badHours: number
  pm25Avg: number | null
  no2Avg: number | null
  /** Polen más fuerte del periodo (máximo horario). */
  pollen: ReturnType<typeof topPollen>
  tempMin: number | null
  tempMax: number | null
}

export function cityAir(hours: readonly OutdoorHour[]): CityAir | null {
  if (!hours.length) return null
  const avg = (f: (h: OutdoorHour) => number | null) => {
    const v = hours.map(f).filter((x): x is number => x !== null)
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null
  }
  const peak: Partial<Record<Pollen, number>> = {}
  for (const h of hours) for (const [k, v] of Object.entries(h.pollen) as [Pollen, number][]) peak[k] = Math.max(peak[k] ?? 0, v)
  const temps = hours.map((h) => h.temp).filter((x): x is number => x !== null)
  return {
    hours: hours.length,
    aqiAvg: avg((h) => h.aqi),
    badHours: hours.filter((h) => aqiBad(h.aqi)).length,
    pm25Avg: avg((h) => h.pm25),
    no2Avg: avg((h) => h.no2),
    pollen: topPollen(peak),
    tempMin: temps.length ? Math.min(...temps) : null,
    tempMax: temps.length ? Math.max(...temps) : null,
  }
}

/** Temperatura media de fuera entre dos instantes (p. ej. una noche). */
export function outdoorMean(hours: readonly OutdoorHour[], from: number, to: number, key: 'temp' | 'hum' | 'aqi'): number | null {
  const v = hours.filter((h) => h.t >= from && h.t < to).map((h) => h[key]).filter((x): x is number => x !== null)
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null
}
