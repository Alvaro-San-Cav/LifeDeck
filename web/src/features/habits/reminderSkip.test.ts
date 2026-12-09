// Recordatorios (supabase/functions/send-reminders/logic.ts): días saltados y hábitos de evitar.
import { filterPending, findCandidates, key, type ReminderHabit } from '../../../../supabase/functions/send-reminders/logic.ts'

function habit(over: Partial<ReminderHabit> = {}): ReminderHabit {
  return {
    id: 'h1',
    user_id: 'u1',
    name: 'Leer',
    emoji: null,
    target_qty: 1,
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    reminder_time: '09:00',
    ...over,
  }
}

const DATE = '2026-11-15'

describe('recordatorios y días saltados', () => {
  it('no recuerda un hábito saltado ese día', () => {
    const c = { habit: habit(), date: DATE }
    expect(filterPending([c], new Map(), new Set(), new Set([key('h1', DATE)]))).toEqual([])
    expect(filterPending([c], new Map(), new Set(), new Set([key('h1', '2026-11-14')]))).toEqual([c])
  })

  it('sin el parámetro skipped se comporta como antes', () => {
    const c = { habit: habit(), date: DATE }
    expect(filterPending([c], new Map(), new Set())).toEqual([c])
  })
})

describe('recordatorios y hábitos de evitar', () => {
  it('nunca son candidatos aunque tengan hora', () => {
    // 09:10 en Madrid (UTC+1 en noviembre).
    const now = new Date('2026-11-15T08:10:00Z')
    const tz = new Map([['u1', 'Europe/Madrid']])
    expect(findCandidates([habit()], tz, now)).toHaveLength(1)
    expect(findCandidates([habit({ type: 'avoid' })], tz, now)).toEqual([])
  })

  it('filterPending también los descarta', () => {
    expect(filterPending([{ habit: habit({ type: 'avoid' }), date: DATE }], new Map(), new Set())).toEqual([])
  })
})
