import { describe, expect, it } from 'vitest'
import { advise, morningBrief, worstPollutant, type AdviceInput, type Outside, type OutsideHour } from '../../../../supabase/functions/_shared/advice'
import { airForecastUrl, parseOutside, weatherForecastUrl } from '../../../../supabase/functions/_shared/outside'
import { advicePhase, advicePush, bodyFrom, hadBadAir, isTravelling, type PlanSettings } from '../../../../supabase/functions/nudges/advicePlan'

const TZ = 'Europe/Madrid'
const H = 3_600_000
// 2026-11-26 16:00 en Madrid (UTC+1).
const NOW = Date.parse('2026-11-26T15:00:00Z')

const hour = (offset: number, o: Partial<OutsideHour> = {}): OutsideHour => ({ t: NOW + offset * H, aqi: 70, temp: 12, rainProb: 0, rainMm: 0, uv: 1, ...o })
const outside = (o: Partial<Outside> = {}): Outside => ({
  aqi: 30,
  pm25: 8,
  pm10: 15,
  o3: 40,
  no2: 20,
  pollen: {},
  hours: [hour(0, { aqi: 30 }), hour(1, { aqi: 30 }), hour(2, { aqi: 30 })],
  ...o,
})
const input = (o: Partial<AdviceInput> = {}): AdviceInput => ({ now: NOW, timezone: TZ, outside: outside(), room: null, night: null, body: null, ...o })
const keys = (i: AdviceInput) => advise(i).map((a) => a.key)

describe('aire de la ciudad', () => {
  const bad = outside({
    aqi: 76,
    pm25: 34,
    hours: [hour(0, { aqi: 76 }), hour(2, { aqi: 70 }), hour(7, { aqi: 48 })],
  })

  it('malo: dice qué es lo peor, qué hacer y cuándo mejora', () => {
    const [a] = advise(input({ outside: bad }))
    expect(a).toMatchObject({ key: 'air_bad', severity: 'warn', title: 'Aire malo fuera (índice 76)', url: '/weather' })
    expect(a.body).toContain('partículas finas (PM2.5), 34 µg/m³')
    expect(a.body).toContain('entrena dentro')
    expect(a.body).toContain('FFP2')
    expect(a.body).toContain('mejore hacia las 23:00')
  })

  it('muy malo por encima de 80, y si no mejora lo dice', () => {
    const [a] = advise(input({ outside: outside({ aqi: 95, pm25: 60, hours: [hour(1, { aqi: 90 })] }) }))
    expect(a).toMatchObject({ key: 'air_very_bad', severity: 'bad' })
    expect(a.body).toContain('No se prevé que mejore')
  })

  it('60 o menos no molesta; solo avisa de que ya está bien si antes hubo aviso', () => {
    expect(keys(input({ outside: outside({ aqi: 55 }) }))).toEqual([])
    expect(keys(input({ outside: outside({ aqi: 30 }) }))).toEqual([])
    expect(keys(input({ outside: outside({ aqi: 55 }), hadBadAir: true }))).toEqual([])
    expect(keys(input({ outside: outside({ aqi: 30 }), hadBadAir: true }))).toEqual(['air_clear'])
  })

  it('contaminante peor según sus propios cortes; nada si todo está bien', () => {
    expect(worstPollutant({ pm25: 22, pm10: 30, o3: 60, no2: 150 })).toMatchObject({ key: 'no2' })
    expect(worstPollutant({ pm25: 5, pm10: 10, o3: 30, no2: 10 })).toBeNull()
    expect(worstPollutant({ pm25: null, pm10: null, o3: null, no2: null })).toBeNull()
  })

  it('sin dato de índice no inventa nada', () => {
    expect(keys(input({ outside: outside({ aqi: null }) }))).toEqual([])
    expect(keys(input({ outside: null }))).toEqual([])
  })
})

describe('polen y tiempo', () => {
  it('polen alto', () => {
    expect(advise(input({ outside: outside({ pollen: { olive: 150, grass: 10 } }) }))[0]).toMatchObject({ key: 'pollen', title: 'Polen alto de olivo' })
    expect(keys(input({ outside: outside({ pollen: { olive: 80 } }) }))).toEqual([])
  })
  it('lluvia en las próximas 3 horas, si no está lloviendo ya', () => {
    const hours = [hour(0), hour(2, { rainProb: 70 })]
    expect(advise(input({ outside: outside({ hours }) }))[0]).toMatchObject({ key: 'rain', title: 'Lluvia hacia las 18:00' })
    expect(keys(input({ outside: outside({ hours: [hour(0, { rainMm: 2 }), hour(2, { rainProb: 70 })] }) }))).toEqual([])
    expect(keys(input({ outside: outside({ hours: [hour(0), hour(5, { rainProb: 90 })] }) }))).toEqual([])
  })
  it('calor, heladas y UV', () => {
    expect(keys(input({ outside: outside({ hours: [hour(1, { temp: 36 })] }) }))).toEqual(['heat'])
    const cold = advise(input({ outside: outside({ hours: [hour(10, { temp: -2 })] }) }))[0]
    expect(cold.title).toBe('Heladas: mínima de −2 °C')
    expect(keys(input({ outside: outside({ hours: [hour(1, { uv: 8 })] }) }))).toEqual(['uv'])
  })
})

describe('habitación, sueño y cuerpo', () => {
  it('CO2 alto; con aire malo fuera, ventilar poco', () => {
    const a = advise(input({ room: { co2: 1350, temp: 21, hum: 45 } }))[0]
    expect(a).toMatchObject({ key: 'room_co2', title: 'Habitación cargada: 1.350 ppm de CO2' })
    const b = advise(input({ outside: outside({ aqi: 75 }), room: { co2: 1350, temp: 21, hum: 45 } }))
    expect(b.find((x) => x.key === 'room_co2')!.body).toContain('solo 3 minutos')
  })
  it('humedad y temperatura (esta solo de noche)', () => {
    expect(keys(input({ room: { co2: 600, temp: 23, hum: 30 } }))).toEqual(['room_hum'])
    const night = Date.parse('2026-11-26T21:00:00Z')
    expect(advise(input({ now: night, outside: null, room: { co2: 600, temp: 23.5, hum: 50 } })).map((a) => a.key)).toEqual(['room_temp'])
  })
  it('poco sueño solo si falta más de 1 h 15', () => {
    expect(advise(input({ night: { hours: 5.67, targetHours: 8, score: 55 } }))[0]).toMatchObject({ key: 'sleep_short', title: 'Has dormido poco: 5 h 40' })
    expect(keys(input({ night: { hours: 7, targetHours: 8, score: null } }))).toEqual([])
  })
  it('cuerpo forzado solo si coinciden pulso alto y VFC baja', () => {
    expect(keys(input({ body: { rhr: 58, rhrBase: 52, hrv: 38, hrvBase: 48 } }))).toEqual(['body_strain'])
    expect(keys(input({ body: { rhr: 58, rhrBase: 52, hrv: 47, hrvBase: 48 } }))).toEqual([])
    expect(keys(input({ body: { rhr: 58, rhrBase: null, hrv: 38, hrvBase: 48 } }))).toEqual([])
  })
  it('ordena por gravedad', () => {
    const list = advise(input({ outside: outside({ aqi: 90, pm25: 60, hours: [hour(1, { uv: 8, aqi: 90 })] }), night: { hours: 5, targetHours: 8, score: null } }))
    expect(list.map((a) => a.severity)).toEqual(['bad', 'warn', 'info'])
  })
})

describe('resumen de la mañana', () => {
  it('junta tiempo, aire y sueño, y abre con lo que hay que vigilar', () => {
    const i = input({
      now: Date.parse('2026-11-26T08:00:00Z'),
      outside: outside({ aqi: 76, pm25: 34, hours: [{ t: Date.parse('2026-11-26T08:00:00Z'), aqi: 76, temp: 6, rainProb: 0, rainMm: 0, uv: 1 }, { t: Date.parse('2026-11-26T16:00:00Z'), aqi: 50, temp: 14, rainProb: 80, rainMm: 1, uv: 0 }] }),
      night: { hours: 6.17, targetHours: 8, score: 64 },
    })
    const b = morningBrief(i, advise(i))!
    expect(b.title).toBe('Hoy ojo: aire malo fuera (índice 76)')
    expect(b.body).toContain('6–14 °C · lluvia hacia las 17:00 · aire malo (76) · dormiste 6 h 10 (64)')
  })
  it('día tranquilo y sin datos', () => {
    const i = input()
    expect(morningBrief(i, advise(i))!.title).toBe('Buenos días: nada que vigilar')
    expect(morningBrief(input({ outside: null }), [])).toBeNull()
  })
})

describe('cuándo se manda', () => {
  const S: PlanSettings = { target_wake: '09:00', target_bed: '01:30', advice_alert: true, morning_brief: true }
  const at = (hhmm: string) => new Date(`2026-11-26T${hhmm}:00+01:00`)
  const none = new Set<string>()

  it('resumen al levantarte, avisos despierto y silencio de noche', () => {
    expect(advicePhase(S, TZ, at('09:15'), none)).toBe('brief')
    expect(advicePhase(S, TZ, at('09:15'), new Set(['adv_brief']))).toBe('events')
    expect(advicePhase(S, TZ, at('11:30'), none)).toBe('events')
    expect(advicePhase(S, TZ, at('00:15'), none)).toBe('events') // se acuesta a la 1:30
    expect(advicePhase(S, TZ, at('00:45'), none)).toBeNull()
    expect(advicePhase(S, TZ, at('04:00'), none)).toBeNull()
    expect(advicePhase({ ...S, advice_alert: false }, TZ, at('12:00'), none)).toBeNull()
    expect(advicePhase({ ...S, morning_brief: false }, TZ, at('09:15'), none)).toBe('events')
  })

  const air = advise(input({ outside: outside({ aqi: 76, pm25: 34, pollen: { olive: 200 } }) }))

  it('un aviso por vez, sin repetir tipo y con tope diario', () => {
    expect(advicePush('events', air, null, none)).toMatchObject({ kind: 'adv_air_bad', payload: { url: '/weather' } })
    expect(advicePush('events', air, null, new Set(['adv_air_bad']))).toMatchObject({ kind: 'adv_pollen' })
    expect(advicePush('events', air, null, new Set(['adv_air_bad', 'adv_pollen']))).toBeNull()
    expect(advicePush('events', air, null, new Set(['adv_air_very_bad']))).toMatchObject({ kind: 'adv_pollen' })
    const full = new Set(['adv_rain', 'adv_air_clear', 'adv_pollen'])
    expect(advicePush('events', air, null, full)).toBeNull()
    const veryBad = advise(input({ outside: outside({ aqi: 95, pm25: 60 }) }))
    expect(advicePush('events', veryBad, null, full)).toMatchObject({ kind: 'adv_air_very_bad' })
  })

  it('lo que no es de push (sueño, cuerpo, habitación) no se manda suelto', () => {
    const list = advise(input({ outside: null, night: { hours: 4, targetHours: 8, score: null }, room: { co2: 1500, temp: 20, hum: 45 } }))
    expect(advicePush('events', list, null, none)).toBeNull()
  })

  it('el resumen da por avisado el aire que ya cuenta', () => {
    const p = advicePush('brief', air, { title: 'T', body: 'B' }, none)!
    expect(p).toMatchObject({ kind: 'adv_brief', also: ['adv_air_bad', 'adv_pollen'], payload: { title: 'T', url: '/' } })
    expect(advicePush('brief', air, null, none)).toBeNull()
  })

  it('«ya está bien» solo tras un aviso de aire malo', () => {
    expect(hadBadAir(new Set(['adv_air_bad']))).toBe(true)
    expect(hadBadAir(new Set(['adv_air_bad', 'adv_air_clear']))).toBe(false)
    expect(hadBadAir(none)).toBe(false)
  })

  it('de viaje (a más de 30 km) y pulso frente a la base', () => {
    const home = { lat: 40.4, lon: -3.7 }
    const now = new Date(NOW)
    expect(isTravelling(home, { lat: 41.4, lon: -3.7, t: now.toISOString() }, now)).toBe(true)
    expect(isTravelling(home, { lat: 40.41, lon: -3.7, t: now.toISOString() }, now)).toBe(false)
    expect(isTravelling(home, { lat: 41.4, lon: -3.7, t: '2026-11-20T00:00:00Z' }, now)).toBe(false)
    expect(isTravelling(home, null, now)).toBe(false)
    const rows = Array.from({ length: 12 }, (_, i) => ({ date: `2026-11-${String(10 + i).padStart(2, '0')}`, rhr: 52, hrv_night: 48 }))
    expect(bodyFrom([...rows, { date: '2026-11-26', rhr: 60, hrv_night: 36 }], '2026-11-26')).toEqual({ rhr: 60, rhrBase: 52, hrv: 36, hrvBase: 48 })
    expect(bodyFrom(rows.slice(0, 5), '2026-11-26')).toBeNull()
  })
})

describe('Open-Meteo para el servidor', () => {
  it('URLs redondeadas y unión por hora', () => {
    expect(new URL(weatherForecastUrl(40.41678, -3.70379)).searchParams.get('latitude')).toBe('40.42')
    expect(new URL(airForecastUrl(40.4, -3.7)).searchParams.get('current')).toContain('european_aqi')
    const t = Date.parse('2026-11-26T15:00:00Z') / 1000
    const o = parseOutside(
      { hourly: { time: [t], temperature_2m: [12], precipitation_probability: [20], precipitation: [0], uv_index: [1] } },
      { current: { european_aqi: 76, pm2_5: 34, olive_pollen: 5 }, hourly: { time: [t, t + 3600], european_aqi: [76, 50] } },
    )!
    expect(o).toMatchObject({ aqi: 76, pm25: 34, pm10: null, pollen: { olive: 5 } })
    expect(o.hours).toEqual([
      { t: t * 1000, aqi: 76, temp: 12, rainProb: 20, rainMm: 0, uv: 1 },
      { t: (t + 3600) * 1000, aqi: 50, temp: null, rainProb: null, rainMm: null, uv: null },
    ])
    expect(parseOutside(null, null)).toBeNull()
  })
})
