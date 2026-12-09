// Textos de la página Relaciones. Lógica pura.
import type { FactVar, Relation } from '../../lib/relations'

export { fmtDiff, fmtValue } from '../../lib/factFormat'
import { fmtValue, inSentence } from '../../lib/factFormat'

export const lagLabel = (lag: 0 | 1) => (lag === 1 ? 'día anterior' : 'mismo día')

/** ¿Es buena, mala o neutra la diferencia para el objetivo? */
export function tone(target: FactVar, diff: number): 'good' | 'bad' | 'neutral' {
  if (target.better === 'none' || diff === 0) return 'neutral'
  return (diff > 0) === (target.better === 'up') ? 'good' : 'bad'
}

/** Frase del efecto en unidades del objetivo. */
export function sentence(r: Relation, driver: FactVar, target: FactVar): string {
  const when = r.lag === 1 ? 'El día después de' : 'Los días con'
  const t = inSentence(target.label)
  const d = inSentence(driver.label)
  if (r.split === 'zero') {
    return `${when} ${d} (${r.high.n} días), ${t}: ${fmtValue(target, r.high.mean)}; sin (${r.low.n} días): ${fmtValue(target, r.low.mean)}.`
  }
  return `${when} más ${d} (${fmtValue(driver, r.high.from)} o más), ${t}: ${fmtValue(target, r.high.mean)}; con menos (hasta ${fmtValue(driver, r.low.upTo)}): ${fmtValue(target, r.low.mean)}.`
}
