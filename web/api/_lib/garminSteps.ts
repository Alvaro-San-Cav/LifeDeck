// Pasos intradía de Garmin, en tramos de 15 min: GET /wellness-service/wellness/dailySummaryChart?date=YYYY-MM-DD
// No está en el cliente oficial (solo trae totales diarios): es «best effort». Si falla o cambia de forma,
// se devuelve [] y la función nudges compara las fotos de pasos como antes.
import { describeGarminError, garminGet } from './garmin.ts'
import type { Fetch } from './gcal.ts'

/** [epoch en segundos del inicio del tramo, pasos] */
export type StepBucket = [number, number]

export function parseStepChart(body: unknown): StepBucket[] {
  if (!Array.isArray(body)) return []
  const out: StepBucket[] = []
  for (const it of body as Record<string, unknown>[]) {
    const start = it?.startGMT
    const steps = it?.steps
    if (typeof start !== 'string' || typeof steps !== 'number' || !(steps >= 0)) continue
    const ms = Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(start) ? start : `${start}Z`)
    if (Number.isFinite(ms)) out.push([Math.round(ms / 1000), Math.round(steps)])
  }
  return out.sort((a, b) => a[0] - b[0])
}

/** Nunca lanza: un 401/403 de esta ruta no oficial no debe tirar el token ni la sync. */
export async function fetchStepBuckets(fetchFn: Fetch, token: string, date: string): Promise<StepBucket[]> {
  try {
    const rows = parseStepChart(await garminGet(fetchFn, token, `/wellness-service/wellness/dailySummaryChart?date=${date}`))
    if (!rows.length) console.info('garmin intraday: sin tramos')
    return rows
  } catch (e) {
    console.info('garmin intraday', describeGarminError(e))
    return []
  }
}
