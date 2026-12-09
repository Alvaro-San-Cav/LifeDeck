// Formato de importes y porcentajes de la tarjeta «Patrimonio» (euros redondeados, signo «−» tipográfico).
import { groupEs } from './logic'

const eur0 = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })

/** Euros sin decimales, agrupando también los de 4 cifras (es-ES escribe «5000 €»; aquí «5.000 €»). */
export function eurRound(n: number): string {
  return groupEs(eur0.format(Math.round(n)))
}

/**
 * Como eurRound pero con «−» tipográfico en los negativos y, con `plus`, «+» en los positivos.
 * El signo sale del valor ya redondeado: −0,40 € se escribe «0 €», nunca «−0 €».
 */
export function eurRoundSigned(n: number, plus = false): string {
  const r = Math.round(n)
  const sign = r < 0 ? '−' : plus && r > 0 ? '+' : ''
  return `${sign}${eurRound(Math.abs(r))}`
}

/** Porcentaje con una decimal y signo: «+12,3 %», «−4,0 %», «0,0 %» (nunca «-0,0 %»). */
export function pctFmt(n: number): string {
  const r = Math.round(n * 10) / 10
  const sign = r > 0 ? '+' : r < 0 ? '−' : ''
  return `${sign}${Math.abs(r).toFixed(1).replace('.', ',')} %`
}

/** Porcentaje sin signo con una decimal: «12,3 %». */
export function pctPlain(n: number): string {
  return `${(Math.round(n * 10) / 10).toFixed(1).replace('.', ',')} %`
}

/** 'YYYY-MM-DD' → 'DD/MM' (fecha de los precios); '—' si no encaja. */
export function dayMonth(iso: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[2]}/${m[1]}` : '—'
}
