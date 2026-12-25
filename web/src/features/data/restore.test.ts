// Restaurar: qué se manda a cada tabla (Supabase falso).
import { restoreBackup } from './api'
import { buildBackup, planRestore, type BackupData } from './backup'

type Call = { table: string; rows: Record<string, unknown>[]; onConflict: string }
const db = vi.hoisted(() => ({ calls: [] as unknown[], notes: [] as { id: string }[] }))
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      upsert: async (rows: unknown[], o: { onConflict: string }) => {
        db.calls.push({ table, rows, onConflict: o.onConflict })
        return { error: null }
      },
      select: async () => ({ data: db.notes, error: null }),
    }),
  },
}))

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const EMPTY: BackupData = { profiles: [], habits: [], habit_logs: [], goals: [], goal_entries: [], journal_entries: [], sleep_logs: [], sleep_settings: [] }
const restore = async (data: Record<string, unknown>) => {
  db.calls = []
  await restoreBackup(planRestore(buildBackup({ ...EMPTY, ...data } as BackupData)).plan)
  return db.calls as Call[]
}

describe('restoreBackup', () => {
  it('no devuelve a «pending» un apunte que PersAcc ya pudo importar', async () => {
    const e = (n: number, status: string) => ({ id: U(n), date: '2026-01-06', kind: 'GASTO', amount: 5, concept: 'Pan', status, processed_at: null })
    const calls = await restore({ finance_entries: [e(1, 'pending'), e(2, 'imported')] })
    expect(calls).toHaveLength(2)
    expect(calls[0].rows).toEqual([{ id: U(1), date: '2026-01-06', kind: 'GASTO', amount: 5, concept: 'Pan' }])
    expect(calls[1].rows[0]).toMatchObject({ id: U(2), status: 'imported' })
  })

  it('contactos: primero todos y luego quién presentó a quién; lugares y libros después de lo que enlazan', async () => {
    const calls = await restore({
      contacts: [{ id: U(1), name: 'Ana', via_id: U(2) }, { id: U(2), name: 'Luis', via_id: null }],
      places: [{ id: U(3), name: 'Casa de Ana', lat: 40, lon: -3, contact_id: U(1) }],
      books: [{ id: U(4), title: 'Libro' }],
      book_progress: [{ book_id: U(4), date: '2026-01-05', page: 3 }],
    })
    expect(calls.map((c) => c.table)).toEqual(['contacts', 'contacts', 'places', 'books', 'book_progress'])
    expect(calls[0].rows).toEqual([{ id: U(1), name: 'Ana' }, { id: U(2), name: 'Luis' }])
    expect(calls[1].rows).toEqual([{ id: U(1), name: 'Ana', via_id: U(2) }])
    expect(calls[4].onConflict).toBe('book_id,date')
  })

  it('notas de contexto: solo las que faltan (la BD cuenta el tope en cada INSERT)', async () => {
    db.notes = [{ id: U(1) }]
    const calls = await restore({ user_context_notes: [{ id: U(1), text: 'a' }, { id: U(2), text: 'b' }] })
    expect(calls).toEqual([{ table: 'user_context_notes', rows: [{ id: U(2), text: 'b' }], onConflict: 'id' }])
  })

  it('notas de contexto: si no caben todas, entran las recientes y el resto de la copia sigue', async () => {
    db.notes = Array.from({ length: 199 }, (_, i) => ({ id: U(1000 + i) }))
    db.calls = []
    const note = (n: number, day: string) => ({ id: U(n), text: 'a', created_at: `2026-01-${day}T00:00:00Z` })
    const data = { user_context_notes: [note(1, '01'), note(2, '03'), note(3, '02')], work_schedule: [{ blocks: [] }] }
    const res = await restoreBackup(planRestore(buildBackup({ ...EMPTY, ...data } as unknown as BackupData)).plan)
    expect(res).toEqual({ notesLeftOut: 2 })
    const calls = db.calls as Call[]
    expect(calls.map((c) => c.table)).toEqual(['user_context_notes', 'work_schedule'])
    expect(calls[0].rows.map((r) => r.id)).toEqual([U(2)])
  })
})
