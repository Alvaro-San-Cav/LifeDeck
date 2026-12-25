// Motor invisible de hábitos automáticos: al abrir Inicio mira los últimos días y marca lo que tus datos
// ya demuestran (entreno, pasos, gimnasio por GPS, lectura, horas de sueño, suplementos). No pinta nada.
// También va en Consumo: apuntar la creatina marca su hábito al momento.
import { useEffect, useMemo, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { addDays, weekdayMon0 } from '../../lib/dates'
import { queryKeys } from '../../lib/queryClient'
import { supabase } from '../../lib/supabase'
import { useBookProgress } from '../books/api'
import { useIntake } from '../intake/api'
import { supplementDays } from '../intake/logic'
import { useLocationDay, usePlaces } from '../map/api'
import { clean, segments } from '../map/logic'
import { placeFor } from '../map/places'
import { useSleepLogs } from '../sleep/api'
import { useGarminDaily, useWorkouts } from '../training/api'
import { useHabits, useLogs } from './api'
import { autoWrites, pagesPerDay } from './auto'

const BACK = 3

function useGymMinutes(date: string, on: boolean): number {
  const pts = useLocationDay(date, on).data
  const places = usePlaces().data
  return useMemo(() => {
    if (!on || !pts?.length || !places?.some((p) => p.kind === 'gimnasio')) return 0
    return segments(clean(pts))
      .filter((s) => s.kind === 'stay' && placeFor(s, places)?.kind === 'gimnasio')
      .reduce((a, s) => a + (s.to - s.from) / 60_000, 0)
  }, [on, pts, places])
}

export function AutoHabits({ today }: { today: string }) {
  const qc = useQueryClient()
  const from = addDays(today, -BACK)
  const habits = useHabits().data
  const logs = useLogs(from, today).data
  const auto = useMemo(() => (habits ?? []).filter((h) => h.auto), [habits])
  const rules = new Set(auto.map((h) => h.auto))
  const workouts = useWorkouts().data
  const daily = useGarminDaily(today, BACK + 1).data
  const progress = useBookProgress().data
  const sleep = useSleepLogs({ from, to: addDays(today, 1) }).data
  const intake = useIntake().data
  const supplements = useMemo(() => (intake ? supplementDays(intake) : null), [intake])
  // El GPS solo se baja si algún hábito lo usa.
  const gymToday = useGymMinutes(today, rules.has('gym'))
  const gymYesterday = useGymMinutes(addDays(today, -1), rules.has('gym'))
  /** Último valor escrito por hábito y día: solo el último, para poder volver a uno anterior (tomar, deshacer, tomar). */
  const done = useRef(new Map<string, number>())

  const writes = useMemo(() => {
    if (!auto.length || !logs) return []
    const dates = Array.from({ length: BACK + 1 }, (_, i) => addDays(today, -i))
    return autoWrites(
      auto,
      logs,
      dates,
      {
        workouts: workouts ?? [],
        steps: new Map((daily ?? []).map((d) => [d.date, d.steps])),
        gymMin: new Map([
          [today, gymToday],
          [addDays(today, -1), gymYesterday],
        ]),
        pages: pagesPerDay(progress ?? []),
        sleep: new Map((sleep ?? []).map((l) => [l.date, { bed_at: l.bed_at, wake_at: l.wake_at }])),
        supplements,
      },
      weekdayMon0,
    )
  }, [auto, logs, workouts, daily, gymToday, gymYesterday, progress, sleep, supplements, today])

  useEffect(() => {
    const keyOf = (w: { habitId: string; date: string }) => `${w.habitId}|${w.date}`
    const todo = writes.filter((w) => done.current.get(keyOf(w)) !== w.value)
    if (!todo.length) return
    for (const w of todo) done.current.set(keyOf(w), w.value)
    void (async () => {
      const { error } = await supabase
        .from('habit_logs')
        .upsert(
          todo.map((w) => ({ habit_id: w.habitId, date: w.date, value: w.value, skipped: false, auto: true })),
          { onConflict: 'habit_id,date' },
        )
      if (error) {
        for (const w of todo) if (done.current.get(keyOf(w)) === w.value) done.current.delete(keyOf(w))
        return
      }
      await qc.invalidateQueries({ queryKey: queryKeys.logsAll })
    })()
  }, [writes, qc])

  return null
}
