import { addDays, daysBetween } from '../../lib/dates'
import type { ISODate } from '../../types/db'

/** 'Hoy', 'Ayer', 'Hace 3 días' */
export function relativeDay(date: ISODate, today: ISODate): string {
  const n = daysBetween(date, today)
  if (n <= 0) return 'Hoy'
  if (n === 1) return 'Ayer'
  return `Hace ${n} días`
}

/** '2026-11-09' -> 'lun 9 nov' */
export function formatDayShort(date: ISODate): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)))
    .replace(/\./g, '')
    .replace(',', '')
}

/** Título de la página para una fecha: 'Hoy', 'Ayer' o 'lun 9 nov'. */
export function dayTitle(date: ISODate, today: ISODate): string {
  if (date === today) return 'Hoy'
  if (addDays(date, 1) === today) return 'Ayer'
  return formatDayShort(date)
}

/** 'Beber alcohol' -> 'beber alcohol'; 'Sin fumar' -> 'fumar'; 'No azúcar' -> 'azúcar'. */
export function avoidPhrase(name: string): string {
  const t = name.trim().replace(/^(sin|no)\s+/i, '')
  return t.charAt(0).toLocaleLowerCase('es-ES') + t.slice(1)
}

/** (12, 'Fumar') -> '12 días sin fumar' */
export function formatClean(n: number, name: string): string {
  return `${n} ${n === 1 ? 'día' : 'días'} sin ${avoidPhrase(name)}`
}

/** 3 -> '3', 2.5 -> '2,5', 8432 -> '8.432' (miles siempre agrupados: es-ES no agrupa por sí solo los de 4 cifras). */
export function formatQty(n: number): string {
  return n.toLocaleString('es-ES', { maximumFractionDigits: 2, useGrouping: 'always' })
}

/** '2026-11-15' -> 'domingo, 15 nov' */
export function formatDayEs(date: ISODate): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)))
    .replace('.', '')
}

/** 1 -> '1 día', 3 -> '3 días' */
export function formatDays(n: number): string {
  return `${n} ${n === 1 ? 'día' : 'días'}`
}

/** 1 -> '1 día seguido', 12 -> '12 días seguidos' */
export function formatStreak(n: number): string {
  return `${formatDays(n)} ${n === 1 ? 'seguido' : 'seguidos'}`
}

/** 0.8 -> '80 %' (formato es-ES) */
export function formatPercent(rate: number): string {
  return new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 0 }).format(rate)
}

/** Valores rápidos: 0, la mitad y el objetivo (sin repetidos). */
export function quickValues(target: number): number[] {
  const half = Number.isInteger(target) && target >= 2 ? Math.round(target / 2) : target / 2
  return [...new Set([0, half, target])]
}
