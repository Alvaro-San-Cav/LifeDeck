// Apuntar una toma recordando la última unos segundos para poder deshacerla.
import { useEffect, useState } from 'react'
import { playSfx } from '../../lib/sfx'
import { useAddIntake, useDeleteIntake } from './api'
import type { Substance, Unit } from './logic'

interface Logged {
  label: string
  at: number
  /** Id de la toma guardada; null mientras se guarda. */
  id: string | null
  n: number
}

/** Apunta una toma y recuerda la última para poder deshacerla unos segundos. */
export function useLogIntake() {
  const add = useAddIntake()
  const del = useDeleteIntake()
  const [last, setLast] = useState<Logged | null>(null)

  useEffect(() => {
    if (!last) return
    const t = setTimeout(() => setLast((cur) => (cur?.n === last.n ? null : cur)), 8000)
    return () => clearTimeout(t)
  }, [last])

  const log = (substance: Substance, u: Unit, at: number) => {
    const n = Date.now()
    setLast({ label: u.label, at, id: null, n })
    playSfx('success')
    add.mutate(
      { substance, kind: u.kind, amount: u.amount, taken_at: new Date(at).toISOString() },
      {
        onSuccess: (id) => setLast((cur) => (cur?.n === n ? { ...cur, id } : cur)),
        onError: () => setLast((cur) => (cur?.n === n ? null : cur)),
      },
    )
  }
  const undo = () => {
    if (!last?.id) return
    del.mutate(last.id)
    setLast(null)
  }
  return { log, last, undo, addError: add.isError, undoError: del.isError }
}
