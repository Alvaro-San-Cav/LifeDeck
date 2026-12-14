import { describe, expect, it } from 'vitest'
import { fetchStepBuckets, parseStepChart } from './garminSteps.ts'

describe('pasos intradía de Garmin', () => {
  it('lee los tramos en GMT, ordenados, y descarta lo que no encaja', () => {
    const rows = [{ startGMT: '2026-11-17T09:15:00.0', steps: 120 }, { startGMT: '2026-11-17T09:00:00.0', steps: 0 }, { steps: 5 }, { startGMT: 'x', steps: 5 }]
    expect(parseStepChart(rows)).toEqual([
      [Date.parse('2026-11-17T09:00:00Z') / 1000, 0],
      [Date.parse('2026-11-17T09:15:00Z') / 1000, 120],
    ])
    expect(parseStepChart({})).toEqual([])
  })
  it('un 403 de la ruta no oficial no lanza', async () => {
    expect(await fetchStepBuckets(async () => new Response('no', { status: 403 }), 't', '2026-11-17')).toEqual([])
  })
})
