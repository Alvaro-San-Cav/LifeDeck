// Spotify · el periodo visto contra todo tu historial: artistas nuevos y reencuentros. Lógica pura.
import type { ArtistHistory } from './api'

const YEAR = 365 * 86_400_000

export interface Perspective {
  /** Artistas que escuchas por primera vez en el periodo, por tiempo. */
  fresh: { name: string; ms: number }[]
  freshCount: number
  /** Artistas que vuelven tras más de un año sin sonar. */
  returns: { name: string; ms: number; lastBefore: string; yearsAway: number }[]
}

export function perspective(rows: readonly ArtistHistory[], fromISO: string, n = 5): Perspective {
  const from = Date.parse(fromISO)
  const fresh = rows.filter((r) => Date.parse(r.first_at) >= from).sort((a, b) => b.in_ms - a.in_ms)
  const returns = rows
    .filter((r) => r.last_before && from - Date.parse(r.last_before) > YEAR)
    .sort((a, b) => b.in_ms - a.in_ms)
    .map((r) => ({ name: r.artist, ms: r.in_ms, lastBefore: r.last_before!.slice(0, 10), yearsAway: Math.floor((from - Date.parse(r.last_before!)) / YEAR) }))
  return { fresh: fresh.slice(0, n).map((r) => ({ name: r.artist, ms: r.in_ms })), freshCount: fresh.length, returns: returns.slice(0, n) }
}
