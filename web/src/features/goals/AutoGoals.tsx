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
  const daily = useGarminDaily(today, stepDays).data
  const books = useBooks().data
  const progress = useBookProgress().data
  const weights = useBodyWeights().data
  const setValue = useSetCurrentValue()
  const done = useRef(new Set<string>())

  const updates = useMemo(() => {
    if (!auto.length) return []
    // No escribir con datos a medio cargar: una fuente vacía pondría la meta a cero.
    if (!workouts || !weights || (uses('steps') && !daily) || ((uses('books') || uses('pages')) && (!books || !progress))) return []
    return goalUpdates(auto, { workouts, steps: daily ?? [], books: books ?? [], pages: pagesPerDay(progress ?? []), weights }, localDateOf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, workouts, daily, books, progress, weights])

  useEffect(() => {
    for (const u of updates) {
      const k = `${u.goal.id}|${u.value}`
      if (done.current.has(k)) continue
      done.current.add(k)
      setValue(u.goal, u.value, 'Automático')
    }
  }, [updates, setValue])

  return null
}
