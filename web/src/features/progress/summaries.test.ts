import { moodSummary, shortDate, trendSummary } from './summaries'

describe('textos de gráficos', () => {
  it('shortDate sin ceros a la izquierda', () => {
    expect(shortDate('2026-11-03')).toBe('3 nov')
    expect(shortDate('2026-01-31')).toBe('31 ene')
  })

  it('moodSummary con coma decimal y sin "undefined"', () => {
    const pts = [
      { date: '2026-11-01', mood: 4 },
      { date: '2026-11-02', mood: null },
      { date: '2026-11-03', mood: 3 },
    ]
    expect(moodSummary(pts, 3.5, 'Bien')).toBe('Ánimo de los últimos 3 días: 2 registros, media 3,5 (Bien).')
    expect(moodSummary(pts, null, null)).toBe('Ánimo de los últimos 3 días: 2 registros, media —.')
    expect(moodSummary([{ date: '2026-11-01', mood: null }], null, null)).toBe('Ánimo de los últimos 1 días: sin registros.')
  })

  it('trendSummary sin datos', () => {
    expect(trendSummary([{ start: '2026-11-02', done: 0, scheduled: 0, rate: null }])).toMatch(/sin datos/)
  })
})
