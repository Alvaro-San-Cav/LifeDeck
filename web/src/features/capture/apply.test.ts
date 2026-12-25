import { describe, expect, it } from 'vitest'
import type { Habit, HabitLog, JournalEntry } from '../../types/db'
import { actionLabel, askedNames, defaultPicks, emptyContact, newContacts, planWrites, resolveAction, type CaptureAction } from './apply'

const habit = (id: string, name: string, type: Habit['type'], unit: string | null = null): Habit => ({
  id,
  user_id: 'u',
  name,
  emoji: null,
  color: null,
  type,
  target_qty: type === 'quantity' ? 8 : 1,
  unit,
  days_of_week: [0, 1, 2, 3, 4, 5, 6],
  reminder_time: null,
  sort_order: 0,
  archived: false,
  created_at: '',
})
const HABITS = [habit('agua', 'Agua', 'quantity', 'vasos'), habit('leer', 'Leer', 'boolean')]
const TODAY = '2026-12-01'
const NOW = Date.parse('2026-12-01T18:30')

describe('planWrites', () => {
  it('reparte en tomas, hábitos y diario', () => {
    const logs: HabitLog[] = [{ id: 'l', habit_id: 'agua', user_id: 'u', date: TODAY, value: 3, note: null, skipped: false, updated_at: '' }]
    const journal: JournalEntry[] = [{ id: 'j', user_id: 'u', date: TODAY, mood: 3, note: 'Día largo', updated_at: '' }]
    const w = planWrites(
      [
        { type: 'intake', day: 'today', time: '08:00', substance: 'caffeine', kind: 'coffee', count: 2 },
        { type: 'intake', day: 'yesterday', time: '22:00', substance: 'alcohol', kind: 'beer_m', count: 1 },
        { type: 'habit', day: 'today', habit_id: 'agua', value: 2 },
        { type: 'habit', day: 'today', habit_id: 'agua', value: 1 },
        { type: 'habit', day: 'today', habit_id: 'leer', value: 1 },
        { type: 'note', day: 'today', text: 'Me duele la rodilla izquierda' },
        { type: 'mood', day: 'today', mood: 2 },
      ],
      { today: TODAY, now: NOW, habits: HABITS, logs, journal },
    )
    expect(w.intake.map((r) => [r.kind, new Date(r.taken_at).getHours(), new Date(r.taken_at).getMinutes()])).toEqual([
      ['coffee', 8, 0],
      ['coffee', 7, 59],
      ['beer_m', 22, 0],
    ])
    expect(new Date(w.intake[2].taken_at).getDate()).toBe(30)
    expect(w.intake[0].amount).toBe(95)
    // La cantidad suma a lo que había (3 + 2 + 1).
    expect(w.habits).toEqual([
      { habitId: 'agua', date: TODAY, value: 6 },
      { habitId: 'leer', date: TODAY, value: 1 },
    ])
    // La nota se añade a la existente; el ánimo se cambia.
    expect(w.journal).toEqual([{ date: TODAY, note: 'Día largo\nMe duele la rodilla izquierda', mood: 2 }])
  })

  it('sin hora, la toma es ahora', () => {
    const w = planWrites([{ type: 'intake', day: 'today', time: null, substance: 'supplement', kind: 'creatine', count: 1 }], {
      today: TODAY,
      now: NOW,
      habits: [],
      logs: [],
      journal: [],
    })
    expect(Date.parse(w.intake[0].taken_at)).toBe(NOW)
  })
})

describe('actionLabel', () => {
  it('describe cada acción', () => {
    expect(actionLabel({ type: 'intake', day: 'yesterday', time: '22:00', substance: 'alcohol', kind: 'beer_m', count: 2 }, HABITS)).toEqual({
      what: '2 × Tercio',
      detail: 'ayer · a las 22:00 · 330 ml · 5 %',
    })
    expect(actionLabel({ type: 'habit', day: 'today', habit_id: 'agua', value: 2 }, HABITS).detail).toBe('+2 vasos')
    expect(actionLabel({ type: 'mood', day: 'today', mood: 5 }, HABITS).what).toBe('Ánimo: Genial')
  })
})

describe('planWrites · contactos', () => {
  const marta = { ...emptyContact('Marta López', 'amigos'), id: 'm', likes: ['sushi'], work: 'Indra', notes: 'Vive en Getafe' }
  const ctx = { today: TODAY, now: NOW, habits: HABITS, logs: [], journal: [], contacts: [marta] }

  it('junta los cambios de cada contacto y crea los nuevos con sus datos', () => {
    const w = planWrites(
      [
        { type: 'contact_update', contact_id: 'm', contact_name: 'Marta López', field: 'likes', text: 'Sushi', month: null, dom: null, year: null },
        { type: 'contact_update', contact_id: 'm', contact_name: 'Marta López', field: 'kids', text: 'Lucía', month: null, dom: null, year: null },
        { type: 'contact_update', contact_id: 'm', contact_name: 'Marta López', field: 'notes', text: 'Corre maratones', month: null, dom: null, year: null },
        { type: 'contact_update', contact_id: 'm', contact_name: 'Marta López', field: 'birthday', text: null, month: 3, dom: 3, year: null },
        { type: 'contact_new', name: 'Pedro', relation: 'trabajo' },
        { type: 'contact_update', contact_id: null, contact_name: 'Pedro', field: 'date', text: 'Aniversario', month: 6, dom: 1, year: 2020 },
        { type: 'contact_log', day: 'yesterday', contact_id: null, contact_name: 'Pedro', text: 'Cena' },
        { type: 'context_note', text: 'Teletrabajas los viernes' },
      ],
      ctx,
    )
    // «Sushi» ya estaba (sin mirar mayúsculas): no se duplica.
    expect(w.contactPatches).toEqual([{ id: 'm', patch: { kids: ['Lucía'], notes: 'Vive en Getafe\nCorre maratones', birth_month: 3, birth_day: 3 } }])
    expect(w.contactsNew).toEqual([{ ...emptyContact('Pedro', 'trabajo'), dates: [{ label: 'Aniversario', month: 6, day: 1, year: 2020 }] }])
    expect(w.contactLogs).toEqual([{ contact_id: null, contact_name: 'Pedro', date: '2026-11-30', note: 'Cena' }])
    expect(w.contextNotes).toEqual(['Teletrabajas los viernes'])
  })

  it('enseña el valor de antes cuando se sustituye', () => {
    const a = { type: 'contact_update', contact_id: 'm', contact_name: 'Marta López', field: 'work', text: 'Iberdrola', month: null, dom: null, year: null } as const
    expect(actionLabel(a, HABITS, [marta]).what).toBe('Marta López · trabajo: Indra → Iberdrola')
  })
})

describe('¿quién es Óscar?', () => {
  const j1 = { ...emptyContact('Óscar Pérez', 'amigos'), id: 'j1' }
  const j2 = { ...emptyContact('Óscar Navarro', 'trabajo'), id: 'j2' }
  const choices = [
    { id: 'j1', name: 'Óscar Pérez' },
    { id: 'j2', name: 'Óscar Navarro' },
  ]
  const a = { type: 'contact_update', contact_id: null, contact_name: 'Óscar', field: 'address', text: '3º B', month: null, dom: null, year: null, choices } as const
  const log = { type: 'contact_log', day: 'today', contact_id: null, contact_name: 'oscar', text: null, choices } as const

  it('pregunta una vez por nombre y no apunta hasta elegir', () => {
    expect(askedNames([a, log])).toEqual([{ name: 'Óscar', choices }])
    expect(resolveAction(a, {}, [j1, j2])).toBeNull()
  })

  it('al elegir uno, va a ese contacto y se guarda su dirección', () => {
    const r = resolveAction(a, { oscar: 'j2' }, [j1, j2])
    expect(r).toEqual({ type: 'contact_update', contact_id: 'j2', contact_name: 'Óscar Navarro', field: 'address', text: '3º B', month: null, dom: null, year: null })
    const w = planWrites([r!], { today: TODAY, now: NOW, habits: HABITS, logs: [], journal: [], contacts: [j1, j2] })
    expect(w.contactPatches).toEqual([{ id: 'j2', patch: { address: '3º B' } }])
    expect(actionLabel(r!, HABITS, [j1, j2]).what).toBe('Óscar Navarro · vive en: 3º B')
  })

  it('la sugerencia de Claude sale ya elegida y se apunta en ese', () => {
    const s = { ...a, suggested: 'j2' }
    expect(askedNames([s])).toEqual([{ name: 'Óscar', choices, suggested: 'j2' }])
    const picks = defaultPicks([s])
    expect(picks).toEqual({ oscar: 'j2' })
    expect(resolveAction(s, picks, [j1, j2])).toEqual({ type: 'contact_update', contact_id: 'j2', contact_name: 'Óscar Navarro', field: 'address', text: '3º B', month: null, dom: null, year: null })
    // Una sugerencia que no está entre los candidatos no se usa.
    expect(defaultPicks([{ ...a, suggested: 'x' }])).toEqual({})
  })

  it('«nuevo» lo crea con lo dicho', () => {
    const picks = { oscar: 'new' }
    const actions = [...newContacts(picks, askedNames([a])), resolveAction(a, picks, [j1, j2])!]
    const w = planWrites(actions, { today: TODAY, now: NOW, habits: HABITS, logs: [], journal: [], contacts: [j1, j2] })
    expect(w.contactsNew).toEqual([{ ...emptyContact('Óscar', 'amigos'), address: '3º B' }])
  })
})

describe('tareas, dinero, peso, objetivos y quitar datos', () => {
  const goal = { id: 'g', title: 'Correr 100 km', emoji: null, unit: 'km', current_value: 40, target_value: 100 }
  const oscar = { ...emptyContact('Óscar Navarro', 'amigos'), id: 'j1', likes: ['Sushi', 'pádel'], work: 'Correos' }
  const ctx = { today: TODAY, now: NOW, habits: HABITS, logs: [], journal: [], contacts: [oscar], goals: [goal] }
  const acts: CaptureAction[] = [
    { type: 'task', title: 'Llamar al dentista', date: null, time: '10:00' },
    { type: 'money', date: TODAY, kind: 'GASTO', amount: 12.5, concept: 'Súper', category: 'Comida' },
    { type: 'weight', date: TODAY, kg: 79 },
    { type: 'weight', date: TODAY, kg: 78.4 },
    { type: 'goal', goal_id: 'g', mode: 'add', value: 5 },
    { type: 'goal', goal_id: 'g', mode: 'add', value: 3 },
    { type: 'contact_remove', contact_id: 'j1', contact_name: 'Óscar Navarro', field: 'likes', text: 'sushi' },
    { type: 'contact_remove', contact_id: 'j1', contact_name: 'Óscar Navarro', field: 'work', text: null },
  ]

  it('planWrites: una escritura por cosa, el último peso del día y los avances sumados', () => {
    const w = planWrites(acts, ctx)
    expect(w.tasks).toEqual([{ title: 'Llamar al dentista', notes: null, date: null, time: null }])
    expect(w.money).toEqual([{ date: TODAY, kind: 'GASTO', amount: 12.5, concept: 'Súper', category: 'Comida', relevance: null }])
    expect(w.weights).toEqual([{ date: TODAY, weight_kg: 78.4 }])
    expect(w.goals).toEqual([{ goal_id: 'g', value: 48 }])
    expect(w.contactPatches).toEqual([{ id: 'j1', patch: { likes: ['pádel'], work: null } }])
  })

  it('quitar algo que no está no toca la ficha', () => {
    const w = planWrites([{ type: 'contact_remove', contact_id: 'j1', contact_name: 'Óscar Navarro', field: 'pets', text: 'Rex' }], ctx)
    expect(w.contactPatches).toEqual([])
  })

  it('quitar va por palabras enteras: «chocolate» no se lleva «té»', () => {
    const c = { ...oscar, likes: ['té', 'cine', 'el café solo'] }
    const quitar = (text: string): CaptureAction => ({ type: 'contact_remove', contact_id: 'j1', contact_name: 'Óscar Navarro', field: 'likes', text })
    const plan = (text: string) => planWrites([quitar(text)], { ...ctx, contacts: [c] }).contactPatches
    expect(plan('chocolate')).toEqual([])
    expect(plan('Te')).toEqual([{ id: 'j1', patch: { likes: ['cine', 'el café solo'] } }])
    expect(plan('café')).toEqual([{ id: 'j1', patch: { likes: ['té', 'cine'] } }])
    // La confirmación enseña lo que se quita de verdad.
    expect(actionLabel(quitar('café'), HABITS, [c]).what).toBe('Óscar Navarro · quitar le gusta: el café solo')
    expect(actionLabel(quitar('chocolate'), HABITS, [c])).toEqual({ what: 'Óscar Navarro · quitar le gusta: chocolate', detail: 'no está en su ficha' })
  })

  it('etiquetas legibles', () => {
    const l = (a: CaptureAction) => actionLabel(a, HABITS, [oscar], { goals: [goal], today: TODAY })
    expect(l(acts[0])).toEqual({ what: 'Llamar al dentista', detail: 'tarea · sin fecha' })
    expect(l({ type: 'task', title: 'Pan', date: '2026-12-02', time: '09:30' }).detail).toBe('tarea · mañana · a las 09:30')
    expect(l(acts[1])).toEqual({ what: 'Gasto: 12,50 € · Súper', detail: 'Comida' })
    expect(l(acts[3]).what).toBe('Peso: 78,4 kg')
    expect(l(acts[4])).toEqual({ what: 'Correr 100 km', detail: '+5 km · 45 de 100' })
    expect(l(acts[6]).what).toBe('Óscar Navarro · quitar le gusta: Sushi') // como está en la ficha
    expect(l(acts[7]).what).toBe('Óscar Navarro · quitar trabajo: Correos')
  })
})

describe('entrenos, sueño y eventos', () => {
  const ctx = { today: TODAY, now: NOW, habits: HABITS, logs: [], journal: [], contacts: [] }
  const run: CaptureAction = { type: 'workout', date: TODAY, time: '08:00', kind: 'run', title: null, minutes: 28, km: 5, rpe: 7 }
  const night: CaptureAction = { type: 'sleep', date: TODAY, bed: '01:00', wake: '07:30', quality: 2, note: null }
  const dentist: CaptureAction = { type: 'event', title: 'Dentista', date: '2026-12-03', time: '18:00', end_time: null, place: 'Clínica' }
  const wedding: CaptureAction = { type: 'event', title: 'Boda', date: '2026-12-20', time: null, end_time: null, place: null }

  it('entreno y noche: lo que se escribe', () => {
    const w = planWrites([run, night, { ...night, bed: null, wake: null, quality: null, note: 'Pesadillas' }], ctx)
    expect(w.workouts).toEqual([
      { kind: 'run', title: null, started_at: new Date('2026-12-01T08:00').toISOString(), duration_min: 28, distance_km: 5, avg_hr: null, rpe: 7, note: null, data: {}, muscle_groups: [] },
    ])
    expect(w.sleep).toEqual([
      { date: TODAY, patch: { bed_at: new Date('2026-12-01T01:00').toISOString(), wake_at: new Date('2026-12-01T07:30').toISOString(), quality: 2, note: 'Pesadillas' } },
    ])
  })

  it('eventos: a Google Calendar (una hora por defecto; todo el día sin hora) o, sin conectar, a tareas', () => {
    const w = planWrites([dentist, wedding], { ...ctx, gcal: true })
    expect(w.events).toHaveLength(2)
    expect(w.events[0]).toMatchObject({ title: 'Dentista', allDay: false, location: 'Clínica' })
    expect(Date.parse(w.events[0].end) - Date.parse(w.events[0].start)).toBe(3600_000)
    expect(w.events[1]).toEqual({ title: 'Boda', allDay: true, start: '2026-12-20', end: '2026-12-21', location: null, description: null, colorId: null })
    const off = planWrites([dentist], { ...ctx, gcal: false })
    expect(off.events).toEqual([])
    expect(off.tasks).toEqual([{ title: 'Dentista (Clínica)', notes: null, date: '2026-12-03', time: '18:00' }])
  })

  it('etiquetas', () => {
    const l = (a: CaptureAction, gcal?: boolean) => actionLabel(a, HABITS, [], { today: TODAY, gcal })
    expect(l(run)).toEqual({ what: 'Carrera · 5 km · 28 min', detail: 'entreno · a las 08:00 · esfuerzo 7/10' })
    expect(l(night)).toEqual({ what: 'Sueño: 01:00 → 07:30', detail: 'anoche · calidad 2/5' })
    expect(l(dentist)).toEqual({ what: 'Dentista', detail: 'calendario · 3 dic · 18:00 · Clínica' })
    expect(l(wedding, false).detail).toBe('tarea (Google Calendar sin conectar) · 20 dic · todo el día')
  })
})
