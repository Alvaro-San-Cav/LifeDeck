/** Conversión entre cantidades y el texto de un campo numérico (lógica pura). */

/**
 * Texto inicial de un campo numérico: punto decimal y sin separador de miles.
 * (formatQty usa es-ES, que agrupa miles con punto: «12.345,5» no se puede volver a leer.)
 */
export function editableQty(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '0'
  return String(Math.round(value * 100) / 100)
}

/** Lee una cantidad escrita con coma o punto decimal; null si no es un número válido. */
export function parseQty(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
