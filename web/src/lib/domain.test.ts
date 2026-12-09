// @vitest-environment node
import { countsOn, creationDate, existsOn, isCompleted, isScheduled, normalizeNote } from './domain'

const ALL = [0, 1, 2, 3, 4, 5, 6]

describe('creationDate', () => {
  it('usa la fecha local, no la parte UTC del timestamptz (00:30 en Madrid)', () => {
    expect(creationDate('2026-11-15T23:30:00+00:00', 'Europe/Madrid')).toBe('2026-11-16')
  })
  it('al oeste de UTC, una creación por la tarde es de ese día, no del siguiente', () => {
    // 20:00 en UTC-5 del 15 nov = 01:00Z del 16
    expect(creationDate('2026-11-16T01:00:00Z', 'America/Bogota')).toBe('2026-11-15')
  })
  it('acepta microsegundos y fechas sin hora; basura = null', () => {
    expect(creationDate('2026-01-01T10:00:00.123456+00:00', 'UTC')).toBe('2026-01-01')
    expect(creationDate('2026-01-01', 'Asia/Tokyo')).toBe('2026-01-01')
    expect(creationDate('', 'UTC')).toBeNull()
    expect(creationDate(null, 'UTC')).toBeNull()
    expect(creationDate('nope', 'UTC')).toBeNull()
  })
})

describe('existsOn / countsOn', () => {
  it('existsOn: desde el día de creación (local); sin fecha válida, siempre', () => {
    const h = { created_at: '2026-11-10T08:00:00Z' }
    expect(existsOn(h, '2026-11-09')).toBe(false)
    expect(existsOn(h, '2026-11-10')).toBe(true)
    expect(existsOn({ created_at: '' }, '2000-01-01')).toBe(true)
  })
  it('countsOn: programado y no saltado; los de evitar siempre cuentan', () => {
    const monOnly = { days_of_week: [0], type: 'boolean' }
    expect(countsOn(monOnly, '2026-11-16')).toBe(true)
    expect(countsOn(monOnly, '2026-11-17')).toBe(false)
    expect(countsOn(monOnly, '2026-11-16', new Set(['2026-11-16']))).toBe(false)
    const avoid = { days_of_week: [], type: 'avoid' }
    expect(countsOn(avoid, '2026-11-17', new Set(['2026-11-17']))).toBe(true)
  })
  it('isScheduled / isCompleted', () => {
    expect(isScheduled({ days_of_week: ALL }, '2026-11-17')).toBe(true)
    expect(isCompleted({ target_qty: 8, type: 'quantity' }, 8)).toBe(true)
    expect(isCompleted({ target_qty: 8, type: 'quantity' }, 7)).toBe(false)
    expect(isCompleted({ target_qty: 1, type: 'avoid' }, 0)).toBe(true)
    expect(isCompleted({ target_qty: 1, type: 'avoid' }, 1)).toBe(false)
  })
  it('normalizeNote', () => {
    expect(normalizeNote('  hola ')).toBe('hola')
    expect(normalizeNote('   ')).toBeNull()
    expect(normalizeNote('x'.repeat(600))).toHaveLength(500)
  })
})
