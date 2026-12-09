// Detecta la meta recién completada para mostrar <Celebration>.
import { useEffect, useState } from 'react'
import type { Goal } from '../../types/db'
import { completionSnapshot, newlyCompleted, type CompletionSnapshot } from './celebrate'

const VISIBLE_MS = 2600

/** Devuelve la meta recién completada (se limpia sola tras unos segundos). */
export function useCompletionCelebration(goals: readonly Goal[] | undefined): Goal | null {
  const [snapshot, setSnapshot] = useState<CompletionSnapshot | null>(null)
  const [snapKey, setSnapKey] = useState<string | null>(null)
  const [celebrating, setCelebrating] = useState<Goal | null>(null)

  const key = goals ? goals.map((g) => `${g.id}:${g.completed_at ? 1 : 0}`).join(',') : null
  if (goals && key !== snapKey) {
    const hit = newlyCompleted(snapshot, goals)
    setSnapKey(key)
    setSnapshot(completionSnapshot(goals))
    if (hit) setCelebrating(hit)
  }

  useEffect(() => {
    if (!celebrating) return
    const t = window.setTimeout(() => setCelebrating(null), VISIBLE_MS)
    return () => window.clearTimeout(t)
  }, [celebrating])

  return celebrating
}
