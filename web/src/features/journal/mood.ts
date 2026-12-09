import { Annoyed, Frown, Laugh, Meh, Smile, type LucideIcon } from 'lucide-react'

export interface MoodDef {
  value: 1 | 2 | 3 | 4 | 5
  label: string
  Icon: LucideIcon
  /** Color CSS (derivado de tokens): de neutro (muted) a verde (success). */
  color: string
}

/** Mezcla de tokens: t = 0 → --color-muted, t = 1 → --color-success. Sigue al tema activo. */
function mix(t: number): string {
  const pct = Math.round(Math.min(1, Math.max(0, t)) * 100)
  return `color-mix(in oklab, var(--color-success) ${pct}%, var(--color-muted))`
}

/** Versión translúcida de un color CSS (fondos suaves). */
export function soft(color: string, alpha: number): string {
  return `color-mix(in oklab, ${color} ${Math.round(alpha * 100)}%, transparent)`
}

export const MOODS: readonly MoodDef[] = [
  { value: 1, label: 'Mal', Icon: Frown, color: mix(0) },
  { value: 2, label: 'Regular', Icon: Annoyed, color: mix(0.25) },
  { value: 3, label: 'Normal', Icon: Meh, color: mix(0.5) },
  { value: 4, label: 'Bien', Icon: Smile, color: mix(0.75) },
  { value: 5, label: 'Genial', Icon: Laugh, color: mix(1) },
]

/** Definición del ánimo más cercano (acepta medias como 3,4). */
export function moodDef(mood: number): MoodDef {
  const i = Math.min(4, Math.max(0, Math.round(mood) - 1))
  return MOODS[i]
}

export function moodColor(mood: number): string {
  return mix((mood - 1) / 4)
}
