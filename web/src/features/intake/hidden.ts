// Categorías y opciones ocultas en «Apuntar»: lo que nunca apuntas no estorba. Se guarda en este
// dispositivo. Claves: «alcohol» oculta la sustancia entera; «caffeine:mate», solo esa opción.
import { useEffect, useState } from 'react'
import { SUBSTANCES, UNITS, type Substance, type Unit } from './logic'

const KEY = 'lifedeck.intake.hidden'

export const unitKey = (s: Substance, kind: string) => `${s}:${kind}`

/** Suplemento quitado del seguimiento (panel de Consumo, fichas de Hoy y parte): se puede seguir apuntando. */
export const trackKey = (kind: string) => `track:supplement:${kind}`

/** Quita los suplementos que dejaste de seguir. */
export function trackedSupplements<T extends { kind: string }>(list: readonly T[], hidden: ReadonlySet<string>): T[] {
  return list.filter((x) => !hidden.has(trackKey(x.kind)))
}

export function visibleSubstances(hidden: ReadonlySet<string>): Substance[] {
  return SUBSTANCES.filter((s) => !hidden.has(s))
}

export function visibleUnits(s: Substance, hidden: ReadonlySet<string>): Unit[] {
  return UNITS[s].filter((u) => !hidden.has(unitKey(s, u.kind)))
}

/** ¿Se puede apuntar esto con un toque? (sustancia visible y opción visible). */
export function isShown(s: Substance, kind: string, hidden: ReadonlySet<string>): boolean {
  return !hidden.has(s) && !hidden.has(unitKey(s, kind))
}

function read(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

export function useHiddenIntake() {
  const [hidden, setHidden] = useState<Set<string>>(read)
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify([...hidden]))
    } catch {
      /* modo privado */
    }
  }, [hidden])
  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const set = (key: string, on: boolean) =>
    setHidden((prev) => {
      if (prev.has(key) === on) return prev
      const next = new Set(prev)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })
  return { hidden, toggle, hide: (key: string) => set(key, true), show: (key: string) => set(key, false) }
}
