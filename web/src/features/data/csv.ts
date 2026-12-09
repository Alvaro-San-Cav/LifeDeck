// Exportación CSV de registros de hábitos (RFC 4180). Puro para testear.
import type { Habit, HabitLog } from '../../types/db'

export const CSV_HEADER = ['fecha', 'hábito', 'valor', 'objetivo', 'unidad', 'saltado', 'nota'] as const

/**
 * Escapa una celda: entre comillas si lleva coma, comillas, salto de línea o espacios en los
 * bordes. Los textos que empiezan por = + - @ (o tabulador/retorno) se prefijan con ' para que
 * Excel/Numbers no los ejecuten como fórmula (CSV injection).
 */
export function csvCell(value: string | number | boolean | null | undefined, { text = false } = {}): string {
  if (value === null || value === undefined) return ''
  let s = String(value)
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  if (/[",\r\n]/.test(s) || s !== s.trim()) s = `"${s.replace(/"/g, '""')}"`
  return s
}

export function csvRow(cells: string[]): string {
  return cells.join(',')
}

type LogRow = Pick<HabitLog, 'habit_id' | 'date' | 'value'> & Partial<Pick<HabitLog, 'note' | 'skipped'>>
type HabitInfo = Pick<Habit, 'id' | 'name' | 'target_qty' | 'unit'>

/**
 * Registros → CSV ordenado por fecha y nombre de hábito. Con BOM para que Excel detecte UTF-8
 * y CRLF como separador de línea.
 */
export function habitLogsToCsv(logs: LogRow[], habits: HabitInfo[]): string {
  const byId = new Map(habits.map((h) => [h.id, h]))
  const rows = logs
    .map((l) => ({ log: l, habit: byId.get(l.habit_id) }))
    .sort(
      (a, b) =>
        a.log.date.localeCompare(b.log.date) || (a.habit?.name ?? '').localeCompare(b.habit?.name ?? '', 'es'),
    )
    .map(({ log, habit }) =>
      csvRow([
        csvCell(log.date),
        csvCell(habit?.name ?? '(hábito eliminado)', { text: true }),
        csvCell(log.value),
        csvCell(habit?.target_qty),
        csvCell(habit?.unit, { text: true }),
        csvCell(log.skipped ? 'sí' : 'no'),
        csvCell(log.note, { text: true }),
      ]),
    )
  return '﻿' + [csvRow([...CSV_HEADER]), ...rows].join('\r\n') + '\r\n'
}
