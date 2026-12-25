// Metas que se rellenan solas con datos de otras secciones (Garmin, peso, Libros). Las de suma cuentan
// desde el día en que creaste la meta; las de nivel (peso) toman el último dato. Lógica pura.

export type GoalSource = 'run_km' | 'workouts' | 'train_hours' | 'strength' | 'steps' | 'books' | 'pages' | 'weight' | 'body_fat'

export interface SourceDef {
  id: GoalSource
  label: string
  unit: string
  /** sum: valor inicial + lo acumulado desde start_date. level: último valor medido. */
  mode: 'sum' | 'level'
}

export const GOAL_SOURCES: SourceDef[] = [
  { id: 'run_km', label: 'Km corridos', unit: 'km', mode: 'sum' },
  { id: 'workouts', label: 'Entrenos', unit: 'entrenos', mode: 'sum' },
  { id: 'train_hours', label: 'Horas entrenando', unit: 'h', mode: 'sum' },
  { id: 'strength', label: 'Sesiones de fuerza', unit: 'sesiones', mode: 'sum' },
  { id: 'steps', label: 'Pasos (Garmin)', unit: 'pasos', mode: 'sum' },
  { id: 'books', label: 'Libros terminados', unit: 'libros', mode: 'sum' },
  { id: 'pages', label: 'Páginas leídas', unit: 'páginas', mode: 'sum' },
  { id: 'weight', label: 'Peso', unit: 'kg', mode: 'level' },
  { id: 'body_fat', label: 'Grasa corporal', unit: '%', mode: 'level' },
]
export const sourceDef = (id: string | null | undefined) => GOAL_SOURCES.find((s) => s.id === id) ?? null

/** Sugerencia de fuente por el título de la meta. */
export function guessSource(title: string): GoalSource | null {
  const n = title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (/\b(km|kilometros?)\b/.test(n) && /\b(correr|corridos?|running|carrera)\b/.test(n)) return 'run_km'
  if (/\b(correr|running)\b/.test(n)) return 'run_km'
  if (/\bpasos\b/.test(n)) return 'steps'
  if (/\bpaginas\b/.test(n)) return 'pages'
  if (/\b(libros?|leer)\b/.test(n)) return 'books'
  if (/\bgrasa\b/.test(n)) return 'body_fat'
  if (/\b(peso|kilos|adelgazar|bajar a)\b/.test(n)) return 'weight'
  if (/\b(fuerza|gimnasio|gym)\b/.test(n)) return 'strength'
  if (/\bhoras\b/.test(n) && /\b(entren|deporte)/.test(n)) return 'train_hours'
  if (/\b(entrenos?|entrenamientos?|entrenar)\b/.test(n)) return 'workouts'
  return null
}

export interface GoalData {
  workouts: readonly { started_at: string; kind: string; duration_min: number | null; distance_km: number | null }[]
  steps: readonly { date: string; steps: number | null }[]
  books: readonly { status: string; finished_on: string | null }[]
  /** Páginas leídas por fecha. */
  pages: ReadonlyMap<string, number>
  weights: readonly { date: string; weight_kg: number; body_fat: number | null }[]
}

const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d

/** Valor actual que tocaría según la fuente, o null si aún no hay datos. */
export function autoValue(
  goal: { auto?: string | null; start_value: number; start_date: string; deadline?: string | null },
  d: GoalData,
  localDate: (iso: string) => string | null,
): number | null {
  const src = sourceDef(goal.auto)
  if (!src) return null
  const since = goal.start_date
  // Lo de después de la fecha límite no cuenta: una meta de 2026 no se completa corriendo en enero de 2027.
  const inDates = (date: string) => date >= since && (!goal.deadline || date <= goal.deadline)
  const ws = d.workouts.filter((w) => inDates(localDate(w.started_at) ?? ''))
  const sum = (x: number) => round(goal.start_value + x)
  switch (src.id) {
    case 'run_km':
      return sum(ws.filter((w) => w.kind === 'run').reduce((a, w) => a + (Number(w.distance_km) || 0), 0))
    case 'workouts':
      return sum(ws.length)
    case 'strength':
      return sum(ws.filter((w) => w.kind === 'strength').length)
    case 'train_hours':
      return sum(ws.reduce((a, w) => a + (w.duration_min ?? 0), 0) / 60)
    case 'steps':
      return sum(d.steps.filter((s) => inDates(s.date)).reduce((a, s) => a + (s.steps ?? 0), 0))
    case 'books':
      return sum(d.books.filter((b) => b.status === 'read' && b.finished_on && inDates(b.finished_on)).length)
    case 'pages':
      return sum([...d.pages].filter(([date]) => inDates(date)).reduce((a, [, p]) => a + p, 0))
    case 'weight': {
      const last = d.weights.at(-1)
      return last ? round(last.weight_kg) : null
    }
    case 'body_fat': {
      const last = [...d.weights].reverse().find((w) => w.body_fat !== null)
      return last ? round(last.body_fat!) : null
    }
  }
}

/**
 * ¿El valor actual de la meta es solo su valor inicial? Sin registros en el historial y, si la fuente
 * es de nivel (peso, grasa), sin ningún dato medido: con datos, el valor actual es la última medida
 * aunque coincida con el inicio. `undefined` = sin cargar: no se sabe, así que no.
 */
export function isUntouched(
  goal: { auto?: string | null },
  entries: readonly unknown[] | undefined,
  weights: GoalData['weights'] | undefined,
): boolean {
  if (!entries || entries.length > 0) return false
  if (sourceDef(goal.auto)?.mode !== 'level') return true
  if (!weights) return false
  const measured = autoValue(
    { auto: goal.auto, start_value: 0, start_date: '' },
    { workouts: [], steps: [], books: [], pages: new Map(), weights },
    () => null,
  )
  return measured === null
}

/**
 * Metas automáticas cuyo valor ha cambiado (sin tocar archivadas). Una meta de suma marcada como completada a mano no se
 * reabre porque llegue otro dato y siga por debajo; las de nivel (peso) sí, si la medida vuelve a quedar lejos.
 */
export function goalUpdates<
  G extends {
    id: string
    auto?: string | null
    archived: boolean
    current_value: number
    start_value: number
    target_value?: number
    start_date: string
    deadline?: string | null
    completed_at?: string | null
  },
>(
  goals: readonly G[],
  d: GoalData,
  localDate: (iso: string) => string | null,
): { goal: G; value: number }[] {
  const out: { goal: G; value: number }[] = []
  for (const g of goals) {
    if (g.archived || !g.auto) continue
    const v = autoValue(g, d, localDate)
    if (v !== null && g.completed_at && sourceDef(g.auto)?.mode === 'sum' && v < (g.target_value ?? 0)) continue
    if (v !== null && Math.abs(v - g.current_value) >= 0.05) out.push({ goal: g, value: v })
  }
  return out
}
