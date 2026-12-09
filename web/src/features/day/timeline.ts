// «¿A dónde va mi día?»: junta todas las fuentes con hora (sueño, entrenos, ubicación, ordenador, Netflix, YouTube,
// Steam, horario de trabajo) en una sola línea de 24 h, minuto a minuto. Lógica pura.
//
// Cada minuto tiene una sola categoría. Si varias fuentes hablan del mismo minuto gana la más específica:
// dormir > entrenar > trayecto > pantallas de ocio > trabajo > ordenador > fuera de casa > en casa.
// Lo que ninguna fuente explica queda «sin clasificar»: es un hueco de datos, no tiempo libre.

export const CATS = ['sleep', 'training', 'move', 'screen', 'work', 'computer', 'out', 'home', 'unknown'] as const
export type Cat = (typeof CATS)[number]

export const CAT_LABEL: Record<Cat, string> = {
  sleep: 'Dormir',
  training: 'Entreno',
  move: 'Trayectos',
  screen: 'Pantallas de ocio',
  work: 'Trabajo',
  computer: 'Ordenador (no trabajo)',
  out: 'Fuera de casa',
  home: 'En casa, sin más datos',
  unknown: 'Sin clasificar',
}

/** Nombre de la categoría. Sin horario de trabajo no se sabe si el ordenador era trabajo o no: se queda en «Ordenador». */
export const catLabel = (c: Cat, scheduled: boolean): string => (c === 'computer' && !scheduled ? 'Ordenador' : CAT_LABEL[c])

export interface Span {
  from: number
  to: number
}
export interface Labeled extends Span {
  label: string
}

export interface DayInput {
  /** Medianoche local del día y del siguiente (ms). */
  start: number
  end: number
  /** Para hoy: los minutos posteriores no existen todavía. */
  now?: number
  sleep: readonly Span[]
  training: readonly Labeled[]
  /** Tramos en movimiento según la ubicación. */
  moves: readonly Labeled[]
  /** Netflix, YouTube, Steam y vídeo en el ordenador. */
  screens: readonly Labeled[]
  /** Ordenador con teclado o ratón. */
  pcActive: readonly Span[]
  /** Tramos de tu horario de trabajo. */
  workBlocks: readonly Span[]
  /** Hay un horario de trabajo configurado, aunque este día no tenga tramos (fin de semana, festivo). Si falta, se deduce de `workBlocks`. */
  hasSchedule?: boolean
  /** Paradas en un sitio guardado que no es casa (o sin nombre). `work`: el sitio es tu trabajo. */
  out: readonly (Labeled & { work?: boolean })[]
  /** Paradas en casa. */
  home: readonly Span[]
}

export interface Segment extends Span {
  cat: Cat
  /** Detalle (sitio, serie, juego…) si lo hay. */
  label: string | null
}

const MIN = 60_000

/** Categoría de cada minuto del día (hasta `now` si es hoy). */
export function timeline(inp: DayInput): Segment[] {
  const until = Math.min(inp.end, inp.now ?? inp.end)
  const n = Math.max(0, Math.ceil((until - inp.start) / MIN))
  const cat = new Array<Cat>(n).fill('unknown')
  const label = new Array<string | null>(n).fill(null)
  const paint = (spans: readonly (Span & { label?: string })[], c: Cat, only?: (i: number) => boolean) => {
    for (const s of spans) {
      const a = Math.max(0, Math.floor((s.from - inp.start) / MIN))
      const b = Math.min(n, Math.ceil((s.to - inp.start) / MIN))
      for (let i = a; i < b; i++) {
        if (only && !only(i)) continue
        cat[i] = c
        label[i] = s.label ?? null
      }
    }
  }
  const inWork = new Array<boolean>(n).fill(false)
  for (const w of inp.workBlocks) {
    const a = Math.max(0, Math.floor((w.from - inp.start) / MIN))
    const b = Math.min(n, Math.ceil((w.to - inp.start) / MIN))
    for (let i = a; i < b; i++) inWork[i] = true
  }

  // De menos a más específico: lo último pintado gana.
  paint(inp.home, 'home')
  paint(
    inp.out.filter((o) => !o.work),
    'out',
  )
  // En tu sitio de trabajo: trabajo dentro del horario (o siempre, si no tienes horario); fuera de él, «fuera de casa».
  // Un día libre con horario configurado no es «sin horario»: ahí estar en el sitio de trabajo es «fuera de casa».
  const noSchedule = !(inp.hasSchedule ?? inp.workBlocks.length > 0)
  paint(
    inp.out.filter((o) => o.work),
    'out',
  )
  paint(
    inp.out.filter((o) => o.work),
    'work',
    (i) => noSchedule || inWork[i],
  )
  paint(inp.pcActive, 'computer')
  paint(inp.pcActive, 'work', (i) => inWork[i])
  paint(inp.screens, 'screen')
  paint(inp.moves, 'move')
  paint(inp.training, 'training')
  paint(inp.sleep, 'sleep')

  const out: Segment[] = []
  for (let i = 0; i < n; i++) {
    const last = out[out.length - 1]
    const t = inp.start + i * MIN
    if (last && last.cat === cat[i] && last.label === label[i]) last.to = Math.min(until, t + MIN)
    else out.push({ from: t, to: Math.min(until, t + MIN), cat: cat[i], label: label[i] })
  }
  return out
}

/** Minutos por categoría. */
export function totals(segs: readonly Segment[]): Record<Cat, number> {
  const out = Object.fromEntries(CATS.map((c) => [c, 0])) as Record<Cat, number>
  for (const s of segs) out[s.cat] += (s.to - s.from) / MIN
  return out
}

/** Junta tramos seguidos de la misma categoría (con cualquier detalle) y quita los de menos de `minMin` minutos de la lista. */
export function blocks(segs: readonly Segment[], minMin = 10): Segment[] {
  const merged: Segment[] = []
  for (const s of segs) {
    const last = merged[merged.length - 1]
    if (last && last.cat === s.cat && (last.label === s.label || !last.label || !s.label)) {
      last.to = s.to
      last.label ??= s.label
    } else merged.push({ ...s })
  }
  return merged.filter((s) => (s.to - s.from) / MIN >= minMin)
}

/** Totales de un día con las categorías cuya fuente no tiene dato ese día a null (un hueco no es un 0). */
export function known(t: Record<Cat, number | null>, missing: readonly Cat[]): Record<Cat, number | null> {
  const out = { ...t }
  for (const c of missing) out[c] = null
  return out
}

/**
 * Media de minutos por categoría en varios días, contando solo los minutos transcurridos de cada día.
 * Cada categoría se promedia entre los días en que tiene dato (no null); sin ninguno, la media es null.
 */
export function average(days: readonly Record<Cat, number | null>[]): Record<Cat, number | null> {
  const out = Object.fromEntries(CATS.map((c) => [c, null])) as Record<Cat, number | null>
  for (const c of CATS) {
    const xs = days.map((d) => d[c]).filter((v): v is number => v !== null)
    if (xs.length) out[c] = xs.reduce((a, b) => a + b, 0) / xs.length
  }
  return out
}

/** Parte del día explicada por alguna fuente (0-1). */
export function explained(t: Record<Cat, number>): number {
  const all = CATS.reduce((s, c) => s + t[c], 0)
  return all ? 1 - t.unknown / all : 0
}

export function fmtDur(min: number): string {
  const m = Math.round(min)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}
