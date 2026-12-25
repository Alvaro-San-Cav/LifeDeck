import { describe, expect, it } from 'vitest'
import { clean, dayStats, inBlind, pathUntil, splitBlind, denoise, dist, drawPath, fitStay, fmtInt, fmtKm, pointAt, posAt, segments, suggestRadius, timeWarp, tracks, type Pt } from './logic'

const T0 = Date.parse('2026-11-16T08:00:00')
const MIN = 60_000
const p = (min: number, lat: number, lon: number, motion: string | null = null): Pt => ({ t: T0 + min * MIN, lat, lon, acc: 10, speed: null, motion })
// ~111 m por 0.001 de latitud.
const HOME = { lat: 40.4, lon: -3.7 }
const WORK = { lat: 40.43, lon: -3.7 }

describe('dist', () => {
  it('aprox. 111 m por milésima de latitud', () => {
    expect(dist({ lat: 40, lon: -3 }, { lat: 40.001, lon: -3 })).toBeCloseTo(111.2, 0)
  })
})

describe('clean', () => {
  it('quita saltos imposibles respecto al último punto bueno', () => {
    const pts = [p(0, 40.4, -3.7), p(1, 41.4, -3.7), p(1, 40.4, -3.7), p(2, 40.401, -3.7)]
    expect(clean(pts).map((x) => x.t)).toEqual([T0, T0 + MIN, T0 + 2 * MIN])
  })
  it('el AVE a 300 km/h no es un salto imposible', () => {
    // Un punto cada 10 s a ~83 m/s hacia el norte (0,0075° ≈ 834 m).
    const ave = Array.from({ length: 30 }, (_, i): Pt => ({ ...p(0, 40.4 + i * 0.0075, -3.7), t: T0 + i * 10_000 }))
    expect(clean(ave)).toHaveLength(30)
  })
  it('tras un vuelo, lo registrado en destino se conserva y no se dibuja la recta', () => {
    const mad = [p(0, 40.49, -3.57), p(5, 40.491, -3.57)]
    // Aterrizas 2 h 20 min después a ~1.250 km (Londres): un punto cada 30 s durante 10 min.
    const lon = Array.from({ length: 21 }, (_, i) => p(140 + i * 0.5, 51.47 + i * 0.0002, -0.45))
    const out = clean([...mad, ...lon])
    expect(out.map((x) => x.t)).toEqual([...mad, ...lon].map((x) => x.t))
    expect(tracks(out).map((tr) => tr.length)).toEqual([2, 21])
  })
  it('puntos sueltos del avión en crucero se siguen descartando', () => {
    const mad = [p(0, 40.49, -3.57), p(5, 40.491, -3.57)]
    // 250 m/s hacia el norte: un punto por minuto (0,135° ≈ 15 km), que ni cuadran con Madrid ni entre sí.
    const air = Array.from({ length: 10 }, (_, i) => p(30 + i, 42 + i * 0.135, -3.57))
    expect(clean([...mad, ...air])).toHaveLength(2)
  })
  it('un fallo que dura un rato justo después de un punto bueno no se toma por un vuelo', () => {
    // 111 km en un minuto y cinco lecturas seguidas ahí: ni en avión.
    const wrong = Array.from({ length: 5 }, (_, i) => p(1 + i, 41.4, -3.7))
    expect(clean([p(0, 40.4, -3.7), ...wrong, p(6, 40.401, -3.7)]).map((x) => x.t)).toEqual([T0, T0 + 6 * MIN])
  })
})

describe('segments', () => {
  const day = [
    ...Array.from({ length: 6 }, (_, i) => p(i * 3, HOME.lat + (i % 2) * 0.0002, HOME.lon)), // casa 0–15 min
    ...Array.from({ length: 5 }, (_, i) => p(18 + i * 3, HOME.lat + (i + 1) * 0.005, HOME.lon, 'driving')), // trayecto
    ...Array.from({ length: 6 }, (_, i) => p(36 + i * 4, WORK.lat, WORK.lon + (i % 2) * 0.0003)), // trabajo 36–56
  ]
  it('parada, trayecto, parada', () => {
    const s = segments(day)
    expect(s.map((x) => x.kind)).toEqual(['stay', 'move', 'stay'])
    expect(s[1]).toMatchObject({ kind: 'move', motion: 'driving' })
    expect((s[1] as { meters: number }).meters).toBeGreaterThan(2500)
    const st = dayStats(day, s)
    expect(st.stays).toBe(2)
    expect(st.first).toBe(T0)
  })
  it('quieto en el gimnasio iOS deja de mandar puntos: la parada dura hasta que sales, no hasta el último punto', () => {
    // 12 min de puntos, 45 min sin ninguno y el siguiente ya a ~220 m (andando hacia casa).
    const gym = Array.from({ length: 7 }, (_, i) => p(i * 2, WORK.lat + (i % 2) * 0.0001, WORK.lon))
    const back = Array.from({ length: 6 }, (_, i) => p(58 + i, WORK.lat + 0.002 + i * 0.001, WORK.lon, 'walking'))
    const s = segments([...gym, ...back])
    expect(s.map((x) => x.kind)).toEqual(['stay', 'move'])
    // Sale ~2,6 min antes del primer punto de vuelta (222 m a 1,4 m/s): ~55 min de parada.
    expect((s[0].to - s[0].from) / MIN).toBeGreaterThan(54)
    expect(s[0].to).toBeLessThan(back[0].t)
    expect(s[1].from).toBe(s[0].to)
  })
  it('un silencio seguido de un punto lejos (móvil apagado) no alarga la parada', () => {
    const stay = Array.from({ length: 6 }, (_, i) => p(i * 2, WORK.lat, WORK.lon))
    const s = segments([...stay, p(40, WORK.lat + 0.01, WORK.lon, 'driving'), p(41, WORK.lat + 0.02, WORK.lon, 'driving')])
    expect(s[0].to).toBe(stay[5].t)
  })
  it('los km del trayecto no cuentan lecturas imprecisas: cuadran con el total del día', () => {
    // Lectura de wifi (150 m de error) desviada ~170 m al este, 3 s después de un punto bueno del trayecto.
    const wifi: Pt = { ...p(0, HOME.lat + 0.01, HOME.lon + 0.002), t: day[7].t + 3000, acc: 150 }
    const noisy = [...day.slice(0, 8), wifi, ...day.slice(8)]
    const meters = (pts: Pt[]) => (segments(pts).find((x) => x.kind === 'move') as { meters: number }).meters
    expect(meters(noisy)).toBeCloseTo(meters(day), 3)
  })
  it('el baile del GPS esperando (sin llegar a parada) no suma metros al trayecto', () => {
    // Andando 1 km al norte, 6 min quieto con el GPS bailando ±15 m (no llega a parada de 8 min) y otro km.
    const walk = (from: number, min0: number) => Array.from({ length: 10 }, (_, i) => p(min0 + i, from + (i + 1) * 0.001, HOME.lon, 'walking'))
    const wait = Array.from({ length: 36 }, (_, i): Pt => ({ ...p(0, HOME.lat + 0.01 + (i % 2 ? 0.00013 : -0.00013), HOME.lon), t: T0 + 10 * MIN + i * 10_000 }))
    const pts = [p(0, HOME.lat, HOME.lon, 'walking'), ...walk(HOME.lat, 1), ...wait, ...walk(HOME.lat + 0.01, 17)]
    const s = segments(pts)
    expect(s.map((x) => x.kind)).toEqual(['move'])
    // ~2,2 km reales; el baile sumaba otro km (35 pasos de ~29 m).
    expect((s[0] as { meters: number }).meters).toBeLessThan(2350)
    expect((s[0] as { meters: number }).meters).toBeCloseTo(dayStats(pts, s).meters, 3)
  })
  describe('extremos imprecisos del trayecto', () => {
    const home = (acc = 10) => Array.from({ length: 6 }, (_, i): Pt => ({ ...p(i * 3, HOME.lat + (i % 2) * 0.0002, HOME.lon), acc })) // casa 0–15 min
    const FAR = { lat: HOME.lat + 0.072, lon: HOME.lon } // ~8 km al norte
    const move = (pts: Pt[]) => segments(pts).find((x) => x.kind === 'move') as { meters: number; from: number; to: number }

    it('llegar a una parada de lecturas de antena: el salto hasta ella cuenta', () => {
      // Cuatro puntos andando (de ~111 m en ~111 m) y, 11 min después, una parada a 8 km donde solo hay lecturas de 150 m de error.
      const walk = Array.from({ length: 4 }, (_, i) => p(16 + i, HOME.lat + (i + 1) * 0.001, HOME.lon, 'walking'))
      const far = Array.from({ length: 6 }, (_, i): Pt => ({ ...p(30 + i * 4, FAR.lat, FAR.lon + (i % 2) * 0.0003), acc: 150 }))
      const pts = [...home(), ...walk, ...far]
      const s = segments(pts)
      expect(s.map((x) => x.kind)).toEqual(['stay', 'move', 'stay'])
      expect(move(pts)).toMatchObject({ from: T0 + 15 * MIN, to: T0 + 30 * MIN })
      // Se quedaba en los ~440 m andados, junto a un «Recorrido» de 8 km.
      expect(move(pts).meters).toBeGreaterThan(7900)
      expect(Math.abs(move(pts).meters - dayStats(pts, s).meters)).toBeLessThan(100)
    })
    it('salir de una parada con la última lectura imprecisa (directo al metro): también', () => {
      const origin = home().map((x, i, all): Pt => (i === all.length - 1 ? { ...x, acc: 150 } : x))
      // Sales del metro a 8 km: cuatro puntos buenos andando y la parada de destino.
      const walk = Array.from({ length: 4 }, (_, i) => p(27 + i, FAR.lat + i * 0.001, FAR.lon, 'walking'))
      const dest = Array.from({ length: 6 }, (_, i) => p(31 + i * 4, FAR.lat + 0.004, FAR.lon + (i % 2) * 0.0003))
      const pts = [...origin, ...walk, ...dest]
      const s = segments(pts)
      expect(s.map((x) => x.kind)).toEqual(['stay', 'move', 'stay'])
      expect(move(pts).meters).toBeGreaterThan(8300)
      expect(Math.abs(move(pts).meters - dayStats(pts, s).meters)).toBeLessThan(100)
    })
    it('sin parada en ese extremo, la lectura imprecisa sigue sin contar', () => {
      // El día acaba andando y con una lectura de antena a ~3 km: ni el trayecto ni el total del día la suman.
      const walk = Array.from({ length: 10 }, (_, i) => p(16 + i, HOME.lat + (i + 1) * 0.001, HOME.lon, 'walking'))
      const antenna: Pt = { ...p(27, HOME.lat + 0.04, HOME.lon), acc: 1500 }
      const pts = [...home(), ...walk, antenna]
      const s = segments(pts)
      expect(s.map((x) => x.kind)).toEqual(['stay', 'move'])
      expect(move(pts).meters).toBeLessThan(1200)
      expect(Math.abs(move(pts).meters - dayStats(pts, s).meters)).toBeLessThan(100)
    })
  })
  it('poco tiempo en un sitio no es parada', () => {
    expect(segments([p(0, 40.4, -3.7), p(3, 40.4, -3.7)]).filter((x) => x.kind === 'stay')).toHaveLength(0)
  })
})

describe('tracks y pointAt', () => {
  it('corta en huecos largos con salto', () => {
    expect(tracks([p(0, 40.4, -3.7), p(5, 40.401, -3.7), p(60, 40.5, -3.7)])).toHaveLength(2)
    expect(tracks([p(0, 40.4, -3.7), p(60, 40.4001, -3.7)])).toHaveLength(1)
  })
  it('punto más cercano a una hora', () => {
    const pts = [p(0, 1, 1), p(10, 2, 2), p(20, 3, 3)]
    expect(pointAt(pts, T0 + 12 * MIN)?.lat).toBe(2)
    expect(pointAt(pts, T0 + 16 * MIN)?.lat).toBe(3)
    expect(pointAt([], T0)).toBeNull()
  })
  it('formato km', () => {
    expect(fmtKm(850)).toBe('850 m')
    expect(fmtKm(2450)).toBe('2,5 km')
    expect(fmtKm(23400)).toBe('23 km')
    expect(fmtKm(1_234_500)).toBe('1.235 km')
    expect(fmtKm(15_000_000)).toBe('15.000 km')
    expect(fmtInt(8432)).toBe('8.432')
    expect(fmtInt(950)).toBe('950')
  })
})

describe('denoise y drawPath', () => {
  const at = (min: number, dLat: number, acc: number | null = 40): Pt => ({ t: T0 + min * MIN, lat: 40.4 + dLat, lon: -3.7, acc, speed: null, motion: null })
  it('el GPS bailando en casa se queda en un punto; los imprecisos fuera', () => {
    const jitter = [at(0, 0), at(1, 0.0002), at(2, -0.0002), at(3, 0.0003, 30), at(4, 0, 300)]
    expect(denoise(jitter)).toHaveLength(1)
  })
  it('un trayecto real se conserva', () => {
    const walk = Array.from({ length: 10 }, (_, i) => at(i, i * 0.0005, 10))
    expect(denoise(walk).length).toBeGreaterThanOrEqual(9)
  })
  it('cada parada se dibuja en su centro (llegada y salida); la distancia no cuenta el ruido', () => {
    const home = Array.from({ length: 12 }, (_, i) => at(i, (i % 3) * 0.0003, 50))
    const segs = segments(home)
    expect(segs.map((s) => s.kind)).toEqual(['stay'])
    const path = drawPath(home, segs)
    expect(path.map((x) => x.t)).toEqual([segs[0].from, segs[0].to])
    expect(path[0].lat).toBe(path[1].lat)
    // El rato parado no es un hueco sin GPS.
    expect(splitBlind(tracks(path)).blind).toEqual([])
    expect(dayStats(home, segs).meters).toBe(0)
  })
})

describe('fitStay', () => {
  it('centro por mediana: los puntos de llegada no lo arrastran; radio = 90 % de los puntos', () => {
    const base = { lat: 40.4, lon: -3.67 }
    const m = 1 / 111_320
    // 90 puntos a ≤ 10 m del sitio real y 8 de llegada a ~100 m al norte.
    const pts = [
      ...Array.from({ length: 90 }, (_, k) => ({ lat: base.lat + ((k % 10) - 5) * m, lon: base.lon })),
      ...Array.from({ length: 8 }, () => ({ lat: base.lat + 100 * m, lon: base.lon })),
    ]
    const f = fitStay(pts)
    expect(dist(f, base)).toBeLessThan(2)
    expect(f.spread).toBeLessThan(10)
    expect(suggestRadius(f.spread)).toBe(25)
    expect(suggestRadius(41)).toBe(45)
    expect(suggestRadius(900)).toBe(200)
  })
})

describe('llegada a una parada larga', () => {
  it('el camino de llegada no se traga en la parada (no hay recta hasta el centro)', () => {
    const home = { lat: 40.4, lon: -3.67 }
    const m = 1 / 111_320
    const pts: Pt[] = []
    let t = T0
    // 150 m andando hacia casa, 1 punto cada 6 s a 1 m/s.
    for (let d = 150; d > 0; d -= 6, t += 6000) pts.push({ t, lat: home.lat - d * m, lon: home.lon, acc: 14, speed: 1, motion: 'walking' })
    // 3 horas en casa, el GPS baila ±5 m.
    for (let k = 0; k < 1800; k++, t += 6000) pts.push({ t, lat: home.lat + ((k % 5) - 2) * 2.5 * m, lon: home.lon, acc: 15, speed: 0, motion: null })
    const segs = segments(pts)
    const stay = segs.find((s) => s.kind === 'stay')!
    expect(stay.kind).toBe('stay')
    expect(dist(pts[stay.i], home)).toBeLessThanOrEqual(50)
    const path = drawPath(pts, segs)
    // Ningún salto del dibujo es mayor que lo que se anda entre dos puntos buenos + el borde.
    for (let x = 1; x < path.length; x++) expect(dist(path[x - 1], path[x])).toBeLessThan(60)
  })
})

describe('metro: posición vieja y saltos sin GPS (datos reales del 18/11)', () => {
  const at = (hms: string) => Date.parse(`2026-11-18T${hms}+01:00`)
  const q = (hms: string, lat: number, lon: number, acc: number, motion: string | null = null): Pt => ({ t: at(hms), lat, lon, acc, speed: null, motion })
  const trip = [
    q('08:56:59', 40.48224, -3.72428, 23, 'walking'), // saliendo de casa
    q('09:01:59', 40.48161, -3.72847, 14, 'walking'),
    q('09:03:20', 40.48185, -3.72868, 33, 'walking'), // entrada al metro
    q('09:10:20', 40.48221, -3.72449, 54), // posición vieja de casa
    q('09:16:11', 40.50615, -3.73142, 50, 'stationary'),
    q('09:20:26', 40.51714, -3.74276, 50, 'stationary'),
    q('09:21:55', 40.52011, -3.75178, 50),
    q('09:23:59', 40.51989, -3.75403, 22, 'walking'),
  ]

  it('clean quita la posición vieja de casa y conserva las estaciones', () => {
    expect(clean(trip).map((x) => x.t)).toEqual(trip.filter((_, i) => i !== 3).map((x) => x.t))
  })
  it('no quita puntos aproximados que siguen el camino', () => {
    const line = [q('10:00:00', 40.40, -3.70, 10), q('10:05:00', 40.41, -3.70, 60), q('10:06:00', 40.42, -3.70, 10)]
    expect(clean(line)).toHaveLength(3)
  })
  it('splitBlind: la ida en metro sale entera en discontinuo', () => {
    const { seen, blind } = splitBlind([clean(trip).slice(1)]) // sin el punto de casa: en los datos reales hay uno por segundo
    expect(blind.map((tr) => tr.map((x) => x.t))).toEqual([[at('09:03:20'), at('09:16:11'), at('09:20:26'), at('09:21:55')]])
    expect(seen.map((tr) => [tr[0].t, tr[tr.length - 1].t])).toEqual([
      [at('09:01:59'), at('09:03:20')],
      [at('09:21:55'), at('09:23:59')],
    ])
    expect(inBlind(blind, at('09:21:00'))).toBe(true)
    expect(inBlind(blind, at('09:23:00'))).toBe(false)
  })
  it('splitBlind: la vuelta también, aunque haya un punto bueno en una estación', () => {
    const back = [
      q('17:24:54', 40.51988, -3.75348, 30, 'walking'),
      q('17:25:53', 40.52011, -3.75185, 35, 'walking'),
      q('17:27:57', 40.51714, -3.74276, 49),
      q('17:28:10', 40.51714, -3.74277, 29), // estación con buena señal
      q('17:33:57', 40.50124, -3.72816, 50),
      q('17:39:50', 40.48186, -3.72868, 45, 'walking'),
      q('17:40:55', 40.48186, -3.72868, 25, 'walking'),
      q('17:41:59', 40.48158, -3.72785, 24, 'running'),
    ]
    const { seen, blind } = splitBlind([back])
    expect(blind.map((tr) => [tr[0].t, tr[tr.length - 1].t])).toEqual([[at('17:25:53'), at('17:39:50')]])
    expect(seen.map((tr) => [tr[0].t, tr[tr.length - 1].t])).toEqual([
      [at('17:24:54'), at('17:25:53')],
      [at('17:39:50'), at('17:41:59')],
    ])
  })
  it('splitBlind: andar con buen GPS nunca es discontinuo', () => {
    const walk = Array.from({ length: 30 }, (_, i) => p(i, 40.4 + i * 0.0005, -3.7, 'walking'))
    expect(splitBlind([walk])).toEqual({ seen: [walk], blind: [] })
  })
  it('pathUntil corta el camino en la hora del timelapse', () => {
    const trs = [[p(0, 40.4, -3.7), p(5, 40.401, -3.7), p(10, 40.402, -3.7)], [p(60, 40.5, -3.7), p(65, 40.501, -3.7)]]
    // Corte entre dos puntos: se añade la punta interpolada (2 reales + punta).
    const cut = pathUntil(trs, T0 + 7 * MIN)
    expect(cut.map((tr) => tr.length)).toEqual([3])
    expect(cut[0][2].lat).toBeCloseTo(40.4014)
    expect(cut[0][2].t).toBe(T0 + 7 * MIN)
    // Corte justo en un punto: sin punta duplicada.
    expect(pathUntil(trs, T0 + 5 * MIN).map((tr) => tr.length)).toEqual([2])
    // Recién salido del primer punto ya hay línea.
    expect(pathUntil(trs, T0 + MIN).map((tr) => tr.length)).toEqual([2])
    // En el hueco entre tramos no se inventa camino.
    expect(pathUntil(trs, T0 + 30 * MIN).map((tr) => tr.length)).toEqual([3])
    expect(pathUntil(trs, T0 + 70 * MIN).map((tr) => tr.length)).toEqual([3, 2])
    expect(pathUntil(trs, T0 - MIN)).toEqual([])
  })
  it('timeWarp comprime las paradas en el eje del timelapse', () => {
    const w = timeWarp(T0, T0 + 100 * MIN, [{ from: T0 + 20 * MIN, to: T0 + 80 * MIN }])
    // 20 min andando + 60 min parado (÷6 = 10) + 20 min andando.
    expect(w.total).toBe(50 * MIN)
    expect(w.toU(T0 + 20 * MIN)).toBe(20 * MIN)
    expect(w.toU(T0 + 50 * MIN)).toBe(25 * MIN)
    expect(w.toT(25 * MIN)).toBe(T0 + 50 * MIN)
    expect(w.toT(40 * MIN)).toBe(T0 + 90 * MIN)
    // Ida y vuelta, y fuera de rango se queda en el extremo.
    expect(w.toT(w.toU(T0 + 33 * MIN))).toBeCloseTo(T0 + 33 * MIN)
    expect(w.toU(T0 - MIN)).toBe(0)
    expect(w.toT(w.total + MIN)).toBe(T0 + 100 * MIN)
    // Sin paradas, el eje es el tiempo tal cual; paradas fuera del día o solapadas no lo rompen.
    expect(timeWarp(T0, T0 + 10 * MIN, []).total).toBe(10 * MIN)
    const odd = timeWarp(T0, T0 + 60 * MIN, [
      { from: T0 - 30 * MIN, to: T0 + 12 * MIN },
      { from: T0 + 6 * MIN, to: T0 + 24 * MIN },
    ])
    expect(odd.total).toBe(4 * MIN + 36 * MIN)
  })
  it('posAt desliza el cursor entre puntos', () => {
    const pts = [p(0, 1, 10), p(10, 2, 20), p(20, 4, 20)]
    expect(posAt(pts, T0 + 5 * MIN)).toMatchObject({ lat: 1.5, lon: 15, t: T0 + 5 * MIN })
    expect(posAt(pts, T0 + 10 * MIN)).toMatchObject({ lat: 2, lon: 20 })
    expect(posAt(pts, T0 + 17.5 * MIN)).toMatchObject({ lat: 3.5, lon: 20 })
    // Fuera del camino: clavado en el extremo.
    expect(posAt(pts, T0 - MIN)).toMatchObject({ lat: 1, lon: 10 })
    expect(posAt(pts, T0 + 99 * MIN)).toMatchObject({ lat: 4, lon: 20 })
    expect(posAt([], T0)).toBeNull()
  })
})

describe('un punto suelto del GPS no parte la parada', () => {
  const T0 = new Date(2026, 10, 10, 9).getTime()
  const at = (min: number, m = 0, acc = 15): Pt => ({ ...p(0, 40.4 + m / 111_320, -3.7), t: T0 + min * 60_000, acc })
  const home = Array.from({ length: 49 }, (_, i) => at(i * 10, (i % 3) * 5))
  const run = (extra: Pt[]) => segments([...home, ...extra].sort((a, b) => a.t - b.t)).map((s) => `${s.kind} ${(s.from - T0) / 60_000}-${(s.to - T0) / 60_000}`)
  it('8 horas en casa con un pico siguen siendo una parada', () => {
    expect(run([])).toEqual(['stay 0-480'])
    expect(run([at(243, 200, 165)])).toEqual(['stay 0-480'])
    expect(run([at(243, 400, 65)])).toEqual(['stay 0-480'])
  })
  it('una salida de verdad (varios puntos) sí la parte', () => {
    expect(run([at(242, 200), at(244, 400), at(246, 400), at(248, 200)]).filter((s) => s.startsWith('stay'))).toHaveLength(2)
  })
})
