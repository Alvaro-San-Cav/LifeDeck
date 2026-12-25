// Mapa: lógica pura sobre los puntos de un día (distancias, paradas, trayectos, posición a una hora).

export interface Pt {
  /** ms epoch */
  t: number
  lat: number
  lon: number
  acc: number | null
  speed: number | null
  motion: string | null
}

const R = 6_371_000
const rad = (d: number) => (d * Math.PI) / 180

/** Distancia en metros entre dos puntos (haversine). */
export function dist(a: Pick<Pt, 'lat' | 'lon'>, b: Pick<Pt, 'lat' | 'lon'>): number {
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Saltos más rápidos que esto son errores del GPS (o un avión). El AVE, a 310 km/h, pasa. */
const MAX_SPEED_MS = 95 // ~340 km/h
/** Ni un avión va más rápido: un salto así no se recupera aunque los puntos siguientes cuadren entre sí. */
const MAX_FLIGHT_MS = 330 // ~1.190 km/h
/** Rato de puntos descartados pero coherentes entre sí a partir del cual son reales (has aterrizado), no un fallo. */
const REANCHOR_MS = 2 * 60_000
/** Sin puntos durante más de esto + lejos = hueco (no se dibuja una recta entre los dos lados). */
const GAP_MS = 15 * 60_000
const GAP_M = 500

/** Precisión a partir de la cual un punto es "aproximado" (antena o wifi, no GPS). */
export const COARSE_ACC_M = 40
/** Silencio previo que delata un punto viejo: iOS sin señal (metro, túnel) repite una posición antigua. */
const STALE_GAP_MS = 2 * 60_000
/** Rodeo mínimo (m) que tiene que añadir un punto aproximado para descartarlo como viejo. */
const STALE_DETOUR_M = 150

/**
 * Quita puntos imposibles (saltos a más de ~340 km/h respecto al anterior bueno) y posiciones viejas:
 * puntos aproximados que llegan tras un silencio, repiten un sitio anterior y obligan a dar un rodeo (p. ej. al entrar en el metro,
 * iOS devuelve la última posición conocida de casa y la línea "volvía" a casa antes de seguir el viaje).
 * Tras un vuelo, lo registrado en destino se recupera: si los descartados cuadran entre sí un par de minutos
 * y llegar hasta ahí era posible en avión, se vuelve a tomar como bueno desde el primero.
 */
export function clean(points: readonly Pt[]): Pt[] {
  const fast: Pt[] = []
  // Descartados seguidos que cuadran entre sí (candidatos a ser el sitio real tras un salto largo).
  let run: Pt[] = []
  for (const p of points) {
    const prev = fast[fast.length - 1]
    if (prev) {
      const dt = (p.t - prev.t) / 1000
      if (dt <= 0) continue
      if (dist(prev, p) / dt > MAX_SPEED_MS) {
        const q = run[run.length - 1]
        if (q && p.t <= q.t) continue
        if (q && dist(q, p) / ((p.t - q.t) / 1000) <= MAX_SPEED_MS) run.push(p)
        else run = [p]
        // Solo tras un hueco largo (tracks() lo corta: no se dibuja la recta) y a velocidad de avión como mucho.
        const gap = run[0].t - prev.t
        if (p.t - run[0].t >= REANCHOR_MS && gap > GAP_MS && dist(prev, run[0]) / (gap / 1000) <= MAX_FLIGHT_MS) {
          fast.push(...run)
          run = []
        }
        continue
      }
    }
    fast.push(p)
    run = []
  }
  const out: Pt[] = []
  for (let i = 0; i < fast.length; i++) {
    const p = fast[i]
    const prev = out[out.length - 1]
    const next = fast[i + 1]
    if (prev && next && p.acc !== null && p.acc >= COARSE_ACC_M && p.t - prev.t >= STALE_GAP_MS) {
      // Viejo = repite un sitio donde ya estuviste antes (no el último) y obliga a un rodeo para seguir.
      const detour = dist(prev, p) + dist(p, next) - dist(prev, next)
      const near = Math.max(p.acc, 50)
      const revisits = out.some((o) => o.t <= prev.t - STALE_GAP_MS && dist(o, p) <= near)
      if (revisits && detour > Math.max(STALE_DETOUR_M, 2 * p.acc)) continue
    }
    out.push(p)
  }
  return out
}

/** Salto sin GPS: ≥ 300 m sin un camino visto entre medias (metro, túnel). */
export const BLIND_GAP_MS = 3 * 60_000
export const BLIND_MIN_M = 300

/** ¿El paso de `a` a `b` es un salto sin GPS? Lejos y, o mucho rato sin puntos, o algún extremo aproximado. */
function blindHop(a: Pt, b: Pt): boolean {
  if (dist(a, b) < BLIND_MIN_M) return false
  const coarse = (p: Pt) => p.acc !== null && p.acc >= COARSE_ACC_M
  return b.t - a.t >= BLIND_GAP_MS || coarse(a) || coarse(b)
}

/** Entre dos saltos sin GPS, un rato corto y casi sin moverte (en una estación) los une en un solo tramo. */
const BRIDGE_MS = 10 * 60_000
function bridge(tr: readonly Pt[], from: number, to: number): boolean {
  if (to <= from) return true
  if (tr[to].t - tr[from].t > BRIDGE_MS) return false
  let m = 0
  for (let x = from + 1; x <= to; x++) m += dist(tr[x - 1], tr[x])
  return m < BLIND_MIN_M
}

/**
 * Separa los tramos en lo visto (línea continua) y lo recorrido sin GPS (discontinuo: rectas entre
 * puntos sueltos, no el camino real). Un viaje en metro sale entero en discontinuo: los saltos seguidos
 * se unen aunque entre medias haya un punto bueno en una estación (paradas de < 300 m entre saltos).
 * La distancia total no cambia.
 */
export function splitBlind(trs: readonly Pt[][]): { seen: Pt[][]; blind: Pt[][] } {
  const seen: Pt[][] = []
  const blind: Pt[][] = []
  for (const tr of trs) {
    // Rangos [i, j] de índices sin GPS, unidos si entre uno y el siguiente te mueves menos de 300 m.
    const ranges: [number, number][] = []
    for (let x = 1; x < tr.length; x++) {
      if (!blindHop(tr[x - 1], tr[x])) continue
      const last = ranges[ranges.length - 1]
      if (last && bridge(tr, last[1], x - 1)) last[1] = x
      else ranges.push([x - 1, x])
    }
    let k = 0
    for (const [i, j] of ranges) {
      if (i > k) seen.push(tr.slice(k, i + 1))
      blind.push(tr.slice(i, j + 1))
      k = j
    }
    if (tr.length - 1 > k) seen.push(tr.slice(k))
  }
  return { seen, blind }
}

/** ¿`t` cae dentro de un salto sin GPS? */
export function inBlind(blind: readonly Pt[][], t: number): boolean {
  return blind.some((tr) => t > tr[0].t && t < tr[tr.length - 1].t)
}

/** Punto intermedio entre `a` y `b` a la hora `t` (recta; a estas distancias la curvatura no se nota). */
function lerpPt(a: Pt, b: Pt, t: number): Pt {
  const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0
  return { ...a, t, lat: a.lat + (b.lat - a.lat) * k, lon: a.lon + (b.lon - a.lon) * k }
}

/**
 * Posición a la hora `t` sobre el camino dibujado, interpolada entre sus puntos: el cursor se desliza
 * por la línea en vez de saltar de punto en punto. Fuera del camino se queda en su extremo.
 */
export function posAt(path: readonly Pt[], t: number): Pt | null {
  if (!path.length) return null
  let lo = 0
  let hi = path.length - 1
  if (t <= path[lo].t) return { ...path[lo], t }
  if (t >= path[hi].t) return { ...path[hi], t }
  // Último punto con hora <= t.
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (path[mid].t <= t) lo = mid
    else hi = mid
  }
  return lerpPt(path[lo], path[hi], t)
}

/** Eje del timelapse: el tiempo del día con las paradas comprimidas. */
export interface TimeWarp {
  /** Longitud del eje (ms «comprimidos»). */
  total: number
  /** Hora real → posición en el eje. */
  toU(t: number): number
  /** Posición en el eje → hora real. */
  toT(u: number): number
}

/** Cuántas veces más rápido pasan las paradas en el timelapse (y cuánto menos ocupan en el deslizador). */
export const STAY_SPEEDUP = 6

/**
 * Eje entre `first` y `last` donde cada parada ocupa `k` veces menos que su duración real. Lo usan
 * la reproducción y el deslizador: sin él, un día con 8 h en la oficina deja el recorrido en un par de
 * milímetros de barra y no hay forma de moverse por él.
 */
export function timeWarp(first: number, last: number, stays: readonly { from: number; to: number }[], k = STAY_SPEEDUP): TimeWarp {
  const ts = [first]
  const us = [0]
  const push = (t: number, rate: number) => {
    const prev = ts[ts.length - 1]
    if (t <= prev) return
    us.push(us[us.length - 1] + (t - prev) * rate)
    ts.push(t)
  }
  const clamp = (t: number) => Math.max(first, Math.min(last, t))
  for (const s of [...stays].sort((a, b) => a.from - b.from)) {
    push(clamp(s.from), 1)
    push(clamp(s.to), 1 / k)
  }
  push(last, 1)
  // Interpolación lineal a trozos entre nudos (búsqueda binaria).
  const at = (xs: number[], ys: number[], x: number) => {
    const n = xs.length - 1
    if (x <= xs[0]) return ys[0]
    if (x >= xs[n]) return ys[n]
    let lo = 0
    let hi = n
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (xs[mid] <= x) lo = mid
      else hi = mid
    }
    return ys[lo] + ((x - xs[lo]) * (ys[hi] - ys[lo])) / (xs[hi] - xs[lo])
  }
  return { total: us[us.length - 1], toU: (t) => at(ts, us, t), toT: (u) => at(us, ts, u) }
}

/**
 * Camino recorrido hasta `t` (para el timelapse): los tramos cortados en `t`, con la punta interpolada
 * para que la línea crezca de forma continua y acabe justo donde está el cursor.
 */
export function pathUntil(trs: readonly Pt[][], t: number): Pt[][] {
  const out: Pt[][] = []
  for (const tr of trs) {
    const k = tr.findIndex((p) => p.t > t)
    if (k === -1) {
      if (tr.length > 1) out.push([...tr])
      continue
    }
    const part = tr.slice(0, k)
    if (part.length && part[part.length - 1].t < t) part.push(lerpPt(tr[k - 1], tr[k], t))
    if (part.length > 1) out.push(part)
    break
  }
  return out
}

/** Tramos continuos para dibujar: se corta donde hay un hueco largo con salto de posición. */
export function tracks(points: readonly Pt[]): Pt[][] {
  const out: Pt[][] = []
  let cur: Pt[] = []
  for (const p of points) {
    const prev = cur[cur.length - 1]
    if (prev && p.t - prev.t > GAP_MS && dist(prev, p) > GAP_M) {
      if (cur.length) out.push(cur)
      cur = []
    }
    cur.push(p)
  }
  if (cur.length) out.push(cur)
  return out
}

export interface Stay {
  kind: 'stay'
  from: number
  to: number
  lat: number
  lon: number
  /** Radio (m) que contiene el 90 % de los puntos de la parada alrededor de su centro. */
  spread: number
  /** Índices [i, j] en el array de puntos. */
  i: number
  j: number
}
export interface Move {
  kind: 'move'
  from: number
  to: number
  meters: number
  /** Movimiento más frecuente según iOS (walking, driving…) o null. */
  motion: string | null
  i: number
  j: number
}
export type Segment = Stay | Move

/** Radio de una parada y tiempo mínimo para considerarla parada. */
export const STAY_RADIUS_M = 120
/** Borde de una parada: puntos de sus extremos más lejos que esto (o 3× su distancia mediana) de su centro son ya el camino. */
export const STAY_EDGE_M = 50
export const STAY_MIN_MS = 8 * 60_000
/** Silencio tras el último punto de una parada a partir del cual se da por hecho que seguías allí. */
export const STAY_SILENT_MS = 5 * 60_000
/** Un solo punto fuera del radio, con el siguiente otra vez dentro antes de esto, es un error del GPS y no una salida. */
export const STAY_BLIP_MS = 20 * 60_000
/** Paso andando (m/s) para estimar cuándo saliste de una parada tras un silencio. */
const WALK_MS = 1.4
/** Distancia máxima del primer punto tras el silencio para alargar la parada hasta él. */
const STAY_EXIT_M = 500

function centroid(pts: readonly Pt[]): { lat: number; lon: number } {
  let lat = 0
  let lon = 0
  for (const p of pts) {
    lat += p.lat
    lon += p.lon
  }
  return { lat: lat / pts.length, lon: lon / pts.length }
}

function mode(values: (string | null)[]): string | null {
  const c = new Map<string, number>()
  for (const v of values) if (v && v !== 'stationary') c.set(v, (c.get(v) ?? 0) + 1)
  let best: string | null = null
  let n = 0
  for (const [k, v] of c) if (v > n) [best, n] = [k, v]
  return best
}

const median = (xs: number[]): number => {
  const a = [...xs].sort((x, y) => x - y)
  const m = a.length >> 1
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}

/**
 * Centro y radio reales de una parada: mediana (los puntos de llegada y salida no la arrastran,
 * como pasaba con la media) y el radio que recoge el 90 % de los puntos.
 */
export function fitStay(pts: readonly Pick<Pt, 'lat' | 'lon'>[]): { lat: number; lon: number; spread: number; core: number } {
  if (!pts.length) return { lat: 0, lon: 0, spread: 0, core: 0 }
  const c = { lat: median(pts.map((p) => p.lat)), lon: median(pts.map((p) => p.lon)) }
  const d = pts.map((p) => dist(c, p)).sort((x, y) => x - y)
  return { ...c, spread: d[Math.min(d.length - 1, Math.floor(d.length * 0.9))], core: d[d.length >> 1] }
}

/** Radio sugerido para guardar un lugar a partir de la dispersión de una parada (múltiplo de 5, 25–200 m). */
export function suggestRadius(spread: number): number {
  return Math.max(25, Math.min(200, Math.ceil(spread / 5) * 5))
}

/**
 * Divide el día en paradas (≥ 8 min dentro de 120 m) y trayectos entre ellas.
 * Algoritmo voraz: desde cada punto, alarga la ventana mientras todo quede cerca del centro.
 */
export function segments(points: readonly Pt[]): Segment[] {
  const stays: Stay[] = []
  let i = 0
  while (i < points.length) {
    let j = i
    let c = { lat: points[i].lat, lon: points[i].lon }
    const inside = [points[i]]
    while (j + 1 < points.length) {
      if (dist(c, points[j + 1]) <= STAY_RADIUS_M) j++
      // Andando iOS manda muchos puntos: uno suelto entre dos dentro no parte la parada (ni inventa un paseo).
      // Solo cuando ya es una parada: de paso por un sitio, ese punto es el camino.
      else if (
        points[j].t - points[i].t >= STAY_MIN_MS &&
        j + 2 < points.length &&
        points[j + 2].t - points[j].t <= STAY_BLIP_MS &&
        dist(c, points[j + 2]) <= STAY_RADIUS_M
      )
        j += 2
      else break
      inside.push(points[j])
      c = centroid(inside)
    }
    // La ventana crece comparando cada punto con el centro de ese momento: si luego pasas horas en el
    // sitio, el centro se va hacia él y la parada "empieza" en mitad del camino de llegada (y se pintaba
    // una recta desde ahí hasta el centro). Se recortan los bordes lejos del centro real y se recalcula.
    let a = i
    let b = j
    let fit = fitStay(points.slice(a, b + 1))
    for (let pass = 0; pass < 2; pass++) {
      // El núcleo (distancia mediana) casi no lo mueve el camino de llegada; la dispersión del 90 % sí.
      const edge = Math.max(STAY_EDGE_M, fit.core * 3)
      while (a < b && dist(fit, points[a]) > edge) a++
      while (b > a && dist(fit, points[b]) > edge) b--
      fit = fitStay(points.slice(a, b + 1))
    }
    if (points[b].t - points[a].t >= STAY_MIN_MS) {
      // Quieto, iOS deja de mandar puntos (en el gimnasio, 45 min sin ninguno): la parada no acaba en el último
      // punto sino al salir, que es la hora del siguiente menos lo que se tarda andando hasta él. Solo si ese
      // siguiente punto queda cerca: lejos, lo mismo apagaste el móvil y no se sabe cuándo te fuiste.
      let to = points[b].t
      const nx = points[b + 1]
      const out = nx ? dist(fit, nx) : Infinity
      if (nx && nx.t - to > STAY_SILENT_MS && out <= STAY_EXIT_M) to = Math.max(to, nx.t - (out / WALK_MS) * 1000)
      stays.push({ kind: 'stay', from: points[a].t, to, lat: fit.lat, lon: fit.lon, spread: fit.spread, i: a, j: b })
      i = b + 1
    } else i++
  }
  const out: Segment[] = []
  let k = 0
  // `fromStay` / `toStay`: el extremo es el borde de una parada (el último punto de la de salida, el primero de la de llegada).
  let prev: Stay | undefined
  const pushMove = (a: number, b: number, fromStay: boolean, toStay: boolean) => {
    if (b <= a) return
    // Mismos metros que suma el total del día (drawPath): sin lecturas imprecisas ni el baile del GPS.
    const path = denoise(points.slice(a, b + 1))
    // El borde de una parada cuenta siempre, aunque su lectura sea imprecisa: el total del día une el trayecto
    // con el centro de la parada, y sin ese extremo se perdía el salto hasta ella (salir de casa directo al
    // metro, llegar a un sitio donde solo hay lecturas de antena).
    if (fromStay && path[0] !== points[a]) path.unshift(points[a])
    if (toStay && path[path.length - 1] !== points[b]) path.push(points[b])
    // Si no queda con qué medir (p. ej. todo lecturas de antena al acabar el día), la recta entre extremos.
    const m = path.length > 1 ? pathMeters([path]) : dist(points[a], points[b])
    if (m < 50) return
    // Tras una parada alargada por un silencio, el trayecto empieza al salir de ella.
    const from = Math.max(points[a].t, prev?.to ?? -Infinity)
    out.push({ kind: 'move', from, to: points[b].t, meters: m, motion: mode(points.slice(a, b + 1).map((p) => p.motion)), i: a, j: b })
  }
  for (const [n, s] of stays.entries()) {
    pushMove(k, s.i, n > 0, true)
    out.push(s)
    prev = s
    k = s.j
  }
  if (points.length) pushMove(k, points.length - 1, stays.length > 0, false)
  return out
}

export interface DayStats {
  meters: number
  points: number
  first: number | null
  last: number | null
  movingMs: number
  stays: number
}

/** Puntos peor que esto no se dibujan ni suman distancia (dentro de casa el GPS da 30–100 m de error). */
export const MAX_DRAW_ACC_M = 100
/** Movimiento mínimo para contar: por debajo, es el GPS «bailando» aunque estés quieto. */
export const MIN_STEP_M = 25

/**
 * Quita el ruido del GPS: descarta puntos imprecisos y los que se mueven menos que el error de los dos
 * puntos (o 25 m) respecto al último que se ha quedado. Así estar en casa no dibuja una maraña.
 */
export function denoise(points: readonly Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of points) {
    if (p.acc !== null && p.acc > MAX_DRAW_ACC_M) continue
    const last = out[out.length - 1]
    if (!last) {
      out.push(p)
      continue
    }
    const gate = Math.max(MIN_STEP_M, ((last.acc ?? 20) + (p.acc ?? 20)) / 2)
    if (dist(last, p) > gate) out.push(p)
  }
  return out
}

/**
 * Camino a dibujar: cada parada es su centro (a la hora de llegada y a la de salida, para que el tiempo
 * parado no parezca un hueco sin GPS) y los trayectos van sin ruido.
 */
export function drawPath(points: readonly Pt[], segs: readonly Segment[]): Pt[] {
  if (!segs.length) return denoise(points)
  const out: Pt[] = []
  for (const s of segs) {
    if (s.kind === 'stay') {
      const at = { ...points[s.i], lat: s.lat, lon: s.lon, acc: null }
      out.push(at)
      if (s.to > s.from) out.push({ ...at, t: s.to })
    }
    else out.push(...denoise(points.slice(s.i, s.j + 1)))
  }
  return out
}

/** Distancia de unos tramos ya limpios. */
export function pathMeters(trs: readonly Pt[][]): number {
  let m = 0
  for (const tr of trs) for (let x = 1; x < tr.length; x++) m += dist(tr[x - 1], tr[x])
  return m
}

/** `path` = camino ya limpio (drawPath); si no se da, se limpia aquí. */
export function dayStats(points: readonly Pt[], segs: readonly Segment[], path: readonly Pt[] = drawPath(points, segs)): DayStats {
  const meters = pathMeters(tracks(path))
  return {
    meters,
    points: points.length,
    first: points[0]?.t ?? null,
    last: points[points.length - 1]?.t ?? null,
    movingMs: segs.filter((s) => s.kind === 'move').reduce((a, s) => a + (s.to - s.from), 0),
    stays: segs.filter((s) => s.kind === 'stay').length,
  }
}

/** Punto más cercano en el tiempo a `t` (búsqueda binaria; puntos ordenados). */
export function pointAt(points: readonly Pt[], t: number): Pt | null {
  if (!points.length) return null
  let lo = 0
  let hi = points.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].t < t) lo = mid + 1
    else hi = mid
  }
  const a = points[Math.max(0, lo - 1)]
  const b = points[lo]
  return Math.abs(a.t - t) <= Math.abs(b.t - t) ? a : b
}

export const MOTION_LABEL: Record<string, string> = {
  walking: 'Andando',
  running: 'Corriendo',
  cycling: 'En bici',
  driving: 'En vehículo',
  automotive: 'En vehículo',
}

/** Entero en es-ES con punto de millar también en los de 4 cifras: «8.432», «15.000». */
export const fmtInt = (n: number): string => Math.round(n).toLocaleString('es-ES', { useGrouping: 'always' })

export function fmtKm(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`
  return m < 10_000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${fmtInt(m / 1000)} km`
}

export function fmtDur(ms: number): string {
  const min = Math.round(ms / 60_000)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const r = min % 60
  return r ? `${h} h ${r} min` : `${h} h`
}

export function hhmm(t: number): string {
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
