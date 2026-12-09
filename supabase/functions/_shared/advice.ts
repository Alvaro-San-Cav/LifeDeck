// «Qué hacer ahora»: convierte lo que miden las fuentes (aire y polen de la ciudad, previsión, habitación, sueño y
// pulso) en consejos concretos. Lógica pura sin dependencias: la usan la app (tarjeta de avisos) y la Edge Function
// `nudges` (push). Son orientaciones generales, no consejo médico.

export type Severity = 'good' | 'info' | 'warn' | 'bad'

export type AdviceKey =
  | 'air_very_bad'
  | 'air_bad'
  | 'air_clear'
  | 'pollen'
  | 'rain'
  | 'heat'
  | 'cold'
  | 'uv'
  | 'room_co2'
  | 'room_hum'
  | 'room_temp'
  | 'sleep_short'
  | 'body_strain'

export interface Advice {
  key: AdviceKey
  severity: Severity
  title: string
  body: string
  url: string
}

export type PollutantKey = 'pm25' | 'pm10' | 'o3' | 'no2'

export interface OutsideHour {
  /** Inicio de la hora (ms). */
  t: number
  aqi: number | null
  temp: number | null
  rainProb: number | null
  rainMm: number | null
  uv: number | null
}

export interface Outside {
  /** Índice europeo de calidad del aire ahora. */
  aqi: number | null
  pm25: number | null
  pm10: number | null
  o3: number | null
  no2: number | null
  /** Granos/m³ ahora, por tipo (grass, olive…). */
  pollen: Record<string, number | undefined>
  /** Previsión y últimas horas, ordenadas. */
  hours: readonly OutsideHour[]
}

export interface AdviceInput {
  now: number
  timezone: string
  outside: Outside | null
  /** Última lectura reciente del monitor de la habitación. */
  room: { co2: number | null; temp: number | null; hum: number | null } | null
  /** La noche de hoy (solo si está registrada). */
  night: { hours: number; targetHours: number; score: number | null } | null
  /** Pulso en reposo y VFC de hoy frente a tu base de 4 semanas. */
  body: { rhr: number | null; rhrBase: number | null; hrv: number | null; hrvBase: number | null } | null
  /** Hubo aviso de aire malo hace poco: si ya está bien, se dice. */
  hadBadAir?: boolean
}

const H = 3_600_000
export const AQI_BAD = 60
export const AQI_VERY_BAD = 80
export const AQI_CLEAR = 40

/** Cortes EAQI por contaminante (µg/m³): límite superior de bueno…muy malo. Los mismos que la página Tiempo. */
export const POLLUTANT_BANDS: Record<PollutantKey, number[]> = {
  pm25: [10, 20, 25, 50, 75],
  pm10: [20, 40, 50, 100, 150],
  o3: [50, 100, 130, 240, 380],
  no2: [40, 90, 120, 230, 340],
}
const POLLUTANT_NAME: Record<PollutantKey, string> = { pm25: 'partículas finas (PM2.5)', pm10: 'partículas (PM10)', o3: 'ozono', no2: 'dióxido de nitrógeno' }
const POLLUTANT_TIP: Record<PollutantKey, string> = {
  pm25: 'Si vas a estar un buen rato en la calle, una mascarilla FFP2 las filtra.',
  pm10: 'Evita las calles con mucho tráfico u obras.',
  o3: 'El ozono pega más de 12 a 19 h: sal a primera hora o al anochecer.',
  no2: 'Viene del tráfico: evita las horas punta y las avenidas grandes.',
}

/** Granos/m³ a partir de los que el polen es alto. Los mismos que la página Tiempo. */
export const POLLEN_HIGH: Record<string, number> = { grass: 50, birch: 50, alder: 50, olive: 100, mugwort: 30, ragweed: 20 }
const POLLEN_NAME: Record<string, string> = { grass: 'gramíneas', birch: 'abedul', alder: 'aliso', olive: 'olivo', mugwort: 'artemisa', ragweed: 'ambrosía' }

const num = (v: number, digits = 0) => v.toLocaleString('es-ES', { maximumFractionDigits: digits, minimumFractionDigits: digits, useGrouping: 'always' })
const signedTemp = (v: number) => `${v < 0 ? '−' : ''}${num(Math.abs(Math.round(v)))}`

export function localParts(t: number, timezone: string): { date: string; hour: number; time: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value]),
  )
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), time: `${p.hour}:${p.minute}` }
}

/** «hacia las 23:00» (hoy) o «mañana hacia las 09:00». */
function when(t: number, now: number, tz: string): string {
  const a = localParts(t, tz)
  const sameDay = a.date === localParts(now, tz).date
  return `${sameDay ? '' : 'mañana '}hacia las ${a.time}`
}

/** El contaminante que peor está respecto a sus cortes; null si ninguno pasa de «aceptable». */
export function worstPollutant(o: Pick<Outside, PollutantKey>): { key: PollutantKey; value: number; level: number } | null {
  let best: { key: PollutantKey; value: number; level: number; ratio: number } | null = null
  for (const key of Object.keys(POLLUTANT_BANDS) as PollutantKey[]) {
    const value = o[key]
    if (value === null) continue
    const bands = POLLUTANT_BANDS[key]
    const i = bands.findIndex((max) => value <= max)
    const level = i === -1 ? 5 : i
    const ratio = value / bands[3]
    if (!best || level > best.level || (level === best.level && ratio > best.ratio)) best = { key, value, level, ratio }
  }
  return best && best.level >= 2 ? { key: best.key, value: best.value, level: best.level } : null
}

const future = (o: Outside, now: number, hours: number) => o.hours.filter((h) => h.t > now - H && h.t <= now + hours * H)

function airAdvice(i: AdviceInput, o: Outside): Advice | null {
  if (o.aqi === null) return null
  const aqi = Math.round(o.aqi)
  if (aqi <= AQI_BAD) {
    if (!i.hadBadAir || aqi > AQI_CLEAR) return null
    return { key: 'air_clear', severity: 'good', title: `El aire ya está bien (índice ${aqi})`, body: 'Buen momento para ventilar a fondo o salir a hacer deporte.', url: '/weather' }
  }
  const very = aqi > AQI_VERY_BAD
  const worst = worstPollutant(o)
  const better = future(o, i.now, 36).find((h) => h.t > i.now && h.aqi !== null && h.aqi <= AQI_BAD)
  const parts = [
    worst ? `Lo peor: ${POLLUTANT_NAME[worst.key]}, ${num(worst.value)} µg/m³.` : null,
    very ? 'Nada de deporte intenso fuera; ventanas cerradas salvo 3-5 min para ventilar.' : 'Mejor entrena dentro o suave y ventila corto.',
    worst ? POLLUTANT_TIP[worst.key] : null,
    better ? `Se espera que mejore ${when(better.t, i.now, i.timezone)}.` : 'No se prevé que mejore en las próximas horas.',
  ]
  return {
    key: very ? 'air_very_bad' : 'air_bad',
    severity: very ? 'bad' : 'warn',
    title: `Aire ${very ? 'muy malo' : 'malo'} fuera (índice ${aqi})`,
    body: parts.filter(Boolean).join(' '),
    url: '/weather',
  }
}

function pollenAdvice(o: Outside): Advice | null {
  let best: { name: string; ratio: number; value: number } | null = null
  for (const [k, high] of Object.entries(POLLEN_HIGH)) {
    const v = o.pollen[k]
    if (v === undefined || v < high) continue
    if (!best || v / high > best.ratio) best = { name: POLLEN_NAME[k], ratio: v / high, value: v }
  }
  if (!best) return null
  return {
    key: 'pollen',
    severity: 'warn',
    title: `Polen alto de ${best.name}`,
    body: 'Ventanas cerradas a mediodía, y al llegar a casa ducha y cambio de ropa. Si eres alérgico, ten a mano tu tratamiento.',
    url: '/weather',
  }
}

const isRain = (h: OutsideHour) => (h.rainMm !== null && h.rainMm >= 0.5) || (h.rainProb !== null && h.rainProb >= 60)

function weatherAdvice(i: AdviceInput, o: Outside): Advice[] {
  const out: Advice[] = []
  const current = o.hours.find((h) => h.t <= i.now && h.t > i.now - H)
  const soon = o.hours.find((h) => h.t > i.now && h.t <= i.now + 3 * H && isRain(h))
  if (soon && !(current && current.rainMm !== null && current.rainMm >= 0.5)) {
    out.push({
      key: 'rain',
      severity: 'info',
      title: `Lluvia ${when(soon.t, i.now, i.timezone)}`,
      body: `${soon.rainProb !== null ? `Probabilidad ${Math.round(soon.rainProb)} %. ` : ''}Lleva paraguas si sales y recoge la ropa tendida.`,
      url: '/weather',
    })
  }
  const next = future(o, i.now, 18)
  const temps = next.map((h) => h.temp).filter((x): x is number => x !== null)
  if (temps.length) {
    const max = Math.max(...temps)
    const min = Math.min(...temps)
    if (max >= 34) out.push({ key: 'heat', severity: 'warn', title: `Calor fuerte: hasta ${signedTemp(max)} °C`, body: 'Persianas bajadas de día, bebe agua a menudo y deja el deporte para primera hora o la noche.', url: '/weather' })
    if (min <= 0) out.push({ key: 'cold', severity: 'warn', title: `Heladas: mínima de ${signedTemp(min)} °C`, body: 'Abrígate y cuidado con el hielo si sales temprano.', url: '/weather' })
  }
  const today = localParts(i.now, i.timezone).date
  const uvs = next.filter((h) => localParts(h.t, i.timezone).date === today).map((h) => h.uv).filter((x): x is number => x !== null)
  const uv = uvs.length ? Math.max(...uvs) : 0
  if (uv >= 7) out.push({ key: 'uv', severity: 'info', title: `Sol fuerte: UV hasta ${num(uv)}`, body: 'Crema solar y gorra si sales entre las 12 y las 16 h.', url: '/weather' })
  return out
}

function roomAdvice(i: AdviceInput): Advice[] {
  const r = i.room
  if (!r) return []
  const out: Advice[] = []
  if (r.co2 !== null && r.co2 >= 1200) {
    const outsideBad = (i.outside?.aqi ?? 0) > AQI_BAD
    out.push({
      key: 'room_co2',
      severity: 'warn',
      title: `Habitación cargada: ${num(r.co2)} ppm de CO2`,
      body: outsideBad ? 'Fuera el aire también está malo: ventila solo 3 minutos con la ventana abierta del todo.' : 'Ventila 5-10 minutos: el CO2 alto cansa y cuesta concentrarse.',
      url: '/aire',
    })
  }
  if (r.hum !== null && r.hum < 35) out.push({ key: 'room_hum', severity: 'info', title: `Aire seco en la habitación (${num(r.hum)} %)`, body: 'Bebe agua y, si pasa a menudo, plantéate un humidificador.', url: '/aire' })
  if (r.hum !== null && r.hum > 70) out.push({ key: 'room_hum', severity: 'warn', title: `Mucha humedad en la habitación (${num(r.hum)} %)`, body: 'Ventila para sacarla: mantenida, trae moho.', url: '/aire' })
  const hour = localParts(i.now, i.timezone).hour
  if (r.temp !== null && r.temp > 22 && (hour >= 20 || hour < 3))
    out.push({ key: 'room_temp', severity: 'info', title: `Habitación calurosa para dormir (${num(r.temp, 1)} °C)`, body: 'Entre 16 y 20 °C se duerme mejor: ventila o apaga la calefacción antes de acostarte.', url: '/aire' })
  return out
}

/** «5 h 40». */
export function fmtHours(h: number): string {
  const m = Math.round(h * 60)
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

function sleepAdvice(i: AdviceInput): Advice | null {
  const n = i.night
  if (!n || n.hours <= 0 || n.hours > n.targetHours - 1.25) return null
  return {
    key: 'sleep_short',
    severity: 'warn',
    title: `Has dormido poco: ${fmtHours(n.hours)}`,
    body: 'Hoy nada de café después de las 15:00, la siesta de 20 min como mucho y acuéstate antes.',
    url: '/sleep',
  }
}

function bodyAdvice(i: AdviceInput): Advice | null {
  const b = i.body
  if (!b || b.rhr === null || b.rhrBase === null || b.hrv === null || b.hrvBase === null) return null
  const up = b.rhr - b.rhrBase
  const down = 1 - b.hrv / b.hrvBase
  if (up < 5 || down < 0.15) return null
  return {
    key: 'body_strain',
    severity: 'warn',
    title: 'Hoy el cuerpo va forzado',
    body: `Pulso en reposo +${num(up)} ppm y VFC −${num(down * 100)} % frente a tu media. Entrena suave y prioriza dormir.`,
    url: '/training',
  }
}

const ORDER: Record<Severity, number> = { bad: 0, warn: 1, good: 2, info: 3 }

/** Pulso en reposo y VFC de hoy frente a la media de los días anteriores (mín. 10 con dato). */
export function bodyFrom(rows: readonly { date: string; rhr: number | null; hrv_night: number | null }[], today: string) {
  const cur = rows.find((r) => r.date === today)
  const base = (k: 'rhr' | 'hrv_night') => {
    const v = rows.filter((r) => r.date < today).map((r) => r[k]).filter((x): x is number => x !== null)
    return v.length >= 10 ? v.reduce((s, x) => s + x, 0) / v.length : null
  }
  return cur ? { rhr: cur.rhr, rhrBase: base('rhr'), hrv: cur.hrv_night, hrvBase: base('hrv_night') } : null
}

/** Todos los consejos que aplican ahora, de más a menos importante. */
export function advise(i: AdviceInput): Advice[] {
  const o = i.outside
  const list: (Advice | null)[] = [
    ...(o ? [airAdvice(i, o), pollenAdvice(o), ...weatherAdvice(i, o)] : []),
    ...roomAdvice(i),
    sleepAdvice(i),
    bodyAdvice(i),
  ]
  return list.filter((a): a is Advice => a !== null).sort((a, b) => ORDER[a.severity] - ORDER[b.severity])
}

/** El resumen de la mañana: tiempo de hoy, aire, sueño y lo que conviene vigilar. */
export function morningBrief(i: AdviceInput, advice: readonly Advice[]): { title: string; body: string } | null {
  const parts: string[] = []
  const today = localParts(i.now, i.timezone).date
  const hours = i.outside?.hours.filter((h) => localParts(h.t, i.timezone).date === today) ?? []
  const temps = hours.map((h) => h.temp).filter((x): x is number => x !== null)
  if (temps.length) parts.push(`${signedTemp(Math.min(...temps))}–${signedTemp(Math.max(...temps))} °C`)
  const rain = hours.find((h) => h.t >= i.now - H && isRain(h))
  if (rain) parts.push(`lluvia hacia las ${localParts(rain.t, i.timezone).time}`)
  const aqi = i.outside?.aqi
  if (aqi !== null && aqi !== undefined) parts.push(`aire ${aqi > AQI_VERY_BAD ? 'muy malo' : aqi > AQI_BAD ? 'malo' : aqi > AQI_CLEAR ? 'moderado' : 'bueno'} (${Math.round(aqi)})`)
  if (i.night) parts.push(`dormiste ${fmtHours(i.night.hours)}${i.night.score !== null ? ` (${Math.round(i.night.score)})` : ''}`)
  const alerts = advice.filter((a) => a.severity === 'bad' || a.severity === 'warn')
  if (!parts.length && !alerts.length) return null
  const title = alerts.length ? `Hoy ojo: ${alerts[0].title.charAt(0).toLowerCase()}${alerts[0].title.slice(1)}` : 'Buenos días: nada que vigilar'
  const body = [parts.join(' · '), ...alerts.slice(0, 2).map((a) => a.body.split('. ')[0].replace(/\.$/, '') + '.')].filter(Boolean).join(' — ')
  return { title, body: body.slice(0, 300) }
}
