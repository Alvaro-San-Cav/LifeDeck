// Qué te sube el pulso: cruza el pulso continuo de Garmin con los eventos de la agenda y las horas de
// trabajo. Cada evento se compara con tu pulso «tranquilo» de ese día (percentil 30 diurno sin entrenos:
// la mediana se infla con paseos y recados). Los entrenos y la media hora siguiente no cuentan. Lógica pura.

export interface HrSample {
  t: number
  bpm: number
}
export interface Span {
  title: string
  start: number
  end: number
}

const MIN = 60_000
/** Fecha local 'YYYY-MM-DD' de un instante. */
const dayOf = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** Muestras mínimas dentro de un evento para fiarse (Garmin da una cada ~2 min). */
const MIN_SAMPLES = 4
const AFTER_WORKOUT = 30 * MIN
const DAY_FROM = 8
const DAY_TO = 22

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]
}
const inAny = (t: number, spans: readonly { start: number; end: number }[]) => spans.some((s) => t >= s.start && t < s.end)

/** Agrupa títulos parecidos: «Daily 12/11», «daily» y «Daily!» son lo mismo. */
export function eventKey(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\d/#:.,!?()[\]-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

type Range = { start: number; end: number }

/** Pulso tranquilo por día: percentil 30 entre 8 y 22 h sin entrenos. */
export function baselines(hr: readonly HrSample[], workouts: readonly Range[]): Map<string, number> {
  const byDay = new Map<string, number[]>()
  for (const s of hr) {
    const h = new Date(s.t).getHours()
    if (h < DAY_FROM || h >= DAY_TO || inAny(s.t, workouts)) continue
    const d = dayOf(s.t)
    byDay.set(d, [...(byDay.get(d) ?? []), s.bpm])
  }
  const out = new Map<string, number>()
  for (const [d, xs] of byDay) if (xs.length >= 20) out.set(d, pct(xs, 0.3))
  return out
}

export interface EventHr {
  title: string
  start: number
  end: number
  avg: number
  peak: number
  /** Pulsaciones sobre tu tranquilo de ese día. */
  delta: number
}

/** Pulso de cada evento con datos suficientes. */
export function eventsHr(hr: readonly HrSample[], events: readonly Span[], workouts: readonly Span[]): EventHr[] {
  const quiet = workouts.map((w) => ({ start: w.start, end: w.end + AFTER_WORKOUT }))
  const base = baselines(hr, quiet)
  const out: EventHr[] = []
  for (const e of events) {
    const b = base.get(dayOf(e.start))
    if (b === undefined) continue
    const xs = hr.filter((s) => s.t >= e.start && s.t < e.end && !inAny(s.t, quiet)).map((s) => s.bpm)
    // Con huecos grandes (reloj quitado) la media engaña.
    const expected = (e.end - e.start) / (2 * MIN)
    if (xs.length < MIN_SAMPLES || xs.length < expected * 0.5) continue
    const avg = xs.reduce((a, x) => a + x, 0) / xs.length
    out.push({ title: e.title, start: e.start, end: e.end, avg: Math.round(avg), peak: Math.max(...xs), delta: Math.round((avg - b) * 10) / 10 })
  }
  return out
}

export interface Stressor {
  key: string
  title: string
  count: number
  /** Media de pulsaciones sobre lo normal. */
  delta: number
  peak: number
}

/** Tipos de evento ordenados por cuánto te suben el pulso (solo los que lo suben). */
export function topStressors(list: readonly EventHr[], min = 3): Stressor[] {
  const groups = new Map<string, EventHr[]>()
  for (const e of list) {
    const k = eventKey(e.title)
    if (k) groups.set(k, [...(groups.get(k) ?? []), e])
  }
  return [...groups.entries()]
    .map(([key, es]) => ({
      key,
      // El título más reciente es el que reconoces.
      title: es.reduce((a, b) => (b.start > a.start ? b : a)).title,
      count: es.length,
      delta: Math.round((es.reduce((a, e) => a + e.delta, 0) / es.length) * 10) / 10,
      peak: Math.max(...es.map((e) => e.peak)),
    }))
    .filter((s) => s.delta >= min)
    .sort((a, b) => b.delta - a.delta || b.count - a.count)
}

export interface Peak {
  start: number
  end: number
  avg: number
  delta: number
  /** Evento en curso en ese momento, si había. */
  event: string | null
}

/**
 * Los 15 minutos de más tensión: pulso sostenido sobre lo normal dentro de un evento o del trabajo
 * (sentado). Fuera de ellos un pico suele ser andar o subir escaleras, no tensión.
 */
export function tensionPeak(hr: readonly HrSample[], events: readonly Span[], workouts: readonly Span[], windowMin = 15): Peak | null {
  const quiet = workouts.map((w) => ({ start: w.start - 10 * MIN, end: w.end + AFTER_WORKOUT }))
  const base = baselines(hr, quiet)
  const xs = hr.filter((s) => !inAny(s.t, quiet) && inAny(s.t, events))
  let best: Peak | null = null
  let j = 0
  let sum = 0
  for (let i = 0; i < xs.length; i++) {
    sum += xs[i].bpm
    // Ventana continua: un salto (otro evento, otro día) la reinicia.
    if (i > 0 && xs[i].t - xs[i - 1].t > 6 * MIN) while (j < i) sum -= xs[j++].bpm
    while (xs[i].t - xs[j].t > windowMin * MIN) sum -= xs[j++].bpm
    const n = i - j + 1
    if (n < MIN_SAMPLES) continue
    const b = base.get(dayOf(xs[i].t))
    if (b === undefined) continue
    const avg = sum / n
    const delta = avg - b
    if (!best || delta > best.delta) {
      const mid = (xs[j].t + xs[i].t) / 2
      // Un evento concreto gana al bloque genérico de trabajo.
      const during = events.filter((e) => mid >= e.start && mid < e.end).sort((a, b) => a.end - a.start - (b.end - b.start))
      best = { start: xs[j].t, end: xs[i].t, avg: Math.round(avg), delta: Math.round(delta), event: during[0]?.title ?? null }
    }
  }
  return best && best.delta >= 10 ? best : null
}
