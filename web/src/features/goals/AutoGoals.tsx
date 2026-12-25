// Motor invisible de metas automáticas: recalcula el valor actual de las metas con fuente (km, entrenos,
// pasos, libros, peso…) y lo apunta en su historial cuando cambia. No pinta nada.
import { useEffect, useMemo, useRef } from 'react'
import { localDateOf } from '../../lib/dates'
import { useBookProgress, useBooks } from '../books/api'
import { pagesPerDay } from '../habits/auto'
import { useBodyWeights, useGarminDaily, useWorkouts } from '../training/api'
import { useGoals, useSetCurrentValue } from './api'
import { goalUpdates } from './auto'

const DAY = 86_400_000

export function AutoGoals({ today }: { today: string }) {
  const goals = useGoals().data
  const auto = useMemo(() => (goals ?? []).filter((g) => g.auto && !g.archived), [goals])
  const uses = (id: string) => auto.some((g) => g.auto === id)
  const stepsFrom = auto.filter((g) => g.auto === 'steps').map((g) => g.start_date).sort()[0]
  const stepDays = stepsFrom ? Math.min(400, Math.round((Date.parse(today) - Date.parse(stepsFrom)) / DAY) + 1) : 1
  const workouts = useWorkouts().data
  // Al cambiar el número de días se sirven antes los de la consulta anterior (solo hoy): con ellos la meta de pasos
  // se quedaría en los de un día.
  const dailyQ = useGarminDaily(today, stepDays)
  const daily = dailyQ.isPlaceholderData ? undefined : dailyQ.data
  const books = useBooks().data
  const progress = useBookProgress().data
  const weights = useBodyWeights().data
  const setValue = useSetCurrentValue()
  /** Último valor escrito de cada meta (para no repetirlo mientras se recarga). */
  const done = useRef(new Map<string, number>())

  const updates = useMemo(() => {
    if (!auto.length) return []
    // No escribir con datos a medio cargar: una fuente vacía pondría la meta a cero.
    if (!workouts || !weights || (uses('steps') && !daily) || ((uses('books') || uses('pages')) && (!books || !progress))) return []
    return goalUpdates(auto, { workouts, steps: daily ?? [], books: books ?? [], pages: pagesPerDay(progress ?? []), weights }, localDateOf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, workouts, daily, books, progress, weights])

  useEffect(() => {
    for (const u of updates) {
      if (done.current.get(u.goal.id) === u.value) continue
      done.current.set(u.goal.id, u.value)
      setValue(u.goal, u.value, 'Automático')
    }
  }, [updates, setValue])

  return null
}
