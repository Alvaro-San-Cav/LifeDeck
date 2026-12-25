import { describe, expect, it, vi } from 'vitest'
import { capturePrompt, contactsNamed, handleCapture, knownAbout, sanitizeCapture, type CaptureHabit } from './capture.ts'

const HABITS: CaptureHabit[] = [
  { id: 'h-agua', name: 'Agua', type: 'quantity', unit: 'vasos', target_qty: 8 },
  { id: 'h-leer', name: 'Leer', type: 'boolean', unit: null, target_qty: 1 },
]
const base = { day: 'today', date: null, time: null, end_time: null, bed: null, wake: null, minutes: null, km: null, place: null, substance: null, kind: null, count: null, habit_id: null, goal_id: null, mode: null, value: null, amount: null, category: null, mood: null, text: null, contact: null, name: null, relation: null, field: null, month: null, dom: null, year: null }

describe('sanitizeCapture', () => {
  it('una fecha fuera del último mes no se apunta hoy: va a «Sin apuntar»', () => {
    const r = sanitizeCapture(
      {
        actions: [
          { ...base, type: 'weight', value: 82, date: '2026-11-01' },
          { ...base, type: 'money', kind: 'gasto', amount: 120, text: 'Dentista', date: '2026-10-10' },
          { ...base, type: 'workout', kind: 'run', km: 10, text: 'Carrera', date: '2026-11-15' },
          { ...base, type: 'sleep', bed: '23:00', wake: '07:00', date: '2026-10-01' },
          { ...base, type: 'event', text: 'Cena', date: '2026-12-24' },
          { ...base, type: 'money', kind: 'gasto', amount: 7.5 },
          { ...base, type: 'weight', value: 81, date: '2026-12-01' },
        ],
        unparsed: null,
      },
      HABITS,
      [],
      { today: '2026-12-25' },
    )
    expect(r.actions).toEqual([{ type: 'weight', date: '2026-12-01', kg: 81 }])
    expect(r.unparsed).toBe('82 kg 2026-11-01 · Dentista 120 € 2026-10-10 · Carrera 2026-11-15 · sueño 2026-10-01 · Cena · 7,5 €')
  })

  it('se queda con lo que cuadra y descarta lo inventado', () => {
    const r = sanitizeCapture(
      {
        actions: [
          { ...base, type: 'intake', substance: 'caffeine', kind: 'coffee', count: 2, time: '08:30' },
          { ...base, type: 'intake', substance: 'caffeine', kind: 'frappuccino', count: 1 },
          { ...base, type: 'habit', habit_id: 'h-agua', value: 2 },
          { ...base, type: 'habit', habit_id: 'h-leer', value: 5 },
          { ...base, type: 'habit', habit_id: 'no-existe', value: 1 },
          { ...base, type: 'mood', mood: 9 },
          { ...base, type: 'note', day: 'yesterday', text: '  Me duele la rodilla izquierda  ' },
          { ...base, type: 'intake', substance: 'supplement', kind: 'creatine', count: 40, time: '25:00' },
        ],
        unparsed: 'llamar a mamá',
      },
      HABITS,
    )
    expect(r.actions).toEqual([
      { type: 'intake', day: 'today', time: '08:30', substance: 'caffeine', kind: 'coffee', count: 2 },
      { type: 'habit', day: 'today', habit_id: 'h-agua', value: 2 },
      // Sí/no: siempre 1.
      { type: 'habit', day: 'today', habit_id: 'h-leer', value: 1 },
      { type: 'note', day: 'yesterday', text: 'Me duele la rodilla izquierda' },
      { type: 'intake', day: 'today', time: null, substance: 'supplement', kind: 'creatine', count: 10 },
    ])
    // Lo que no cuadró con el catálogo se le dice al usuario.
    expect(r.unparsed).toBe('llamar a mamá · frappuccino')
  })

  it('aguanta basura', () => {
    expect(sanitizeCapture(null, HABITS)).toEqual({ actions: [], unparsed: null })
    expect(sanitizeCapture({ actions: 'x' }, HABITS)).toEqual({ actions: [], unparsed: null })
  })
})

describe('capturePrompt', () => {
  it('lleva el catálogo y los hábitos con su id', () => {
    const p = capturePrompt(HABITS)
    expect(p).toContain('coffee (Café)')
    expect(p).toContain('creatine (Creatina)')
    expect(p).toContain('h-agua: «Agua» (cantidad, objetivo 8 vasos)')
  })
})

describe('handleCapture', () => {
  const req = (body: unknown, method = 'POST') => new Request('http://x/api/insights?section=capture', { method, body: method === 'POST' ? JSON.stringify(body) : undefined })

  it('pasa la hora local al modelo y devuelve las acciones validadas', async () => {
    const complete = vi.fn(async () => JSON.stringify({ actions: [{ ...base, type: 'mood', mood: 4 }], unparsed: null }))
    const res = await handleCapture(req({ text: 'hoy estoy bien', local: '2026-12-01T18:30', weekday: 'martes' }), { complete, habits: async () => HABITS })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ actions: [{ type: 'mood', day: 'today', mood: 4 }], unparsed: null })
    const [system, user] = complete.mock.calls[0] as unknown as [string, string]
    expect(system).toContain('h-leer')
    expect(user).toContain('martes 2026-12-01, 18:30')
    expect(user).toContain('hoy estoy bien')
  })

  it('rechaza vacío, largo, otro método y salida rota', async () => {
    const deps = { complete: async () => 'no es json', habits: async () => [] }
    expect((await handleCapture(req({ text: '  ' }), deps)).status).toBe(400)
    expect((await handleCapture(req({ text: 'x'.repeat(2001) }), deps)).status).toBe(400)
    expect((await handleCapture(req(null, 'GET'), deps)).status).toBe(405)
    expect((await handleCapture(req({ text: 'café' }), deps)).status).toBe(502)
  })
})

describe('sanitizeCapture · contactos y contexto', () => {
  const CONTACTS = [
    { id: 'uuid-marta', name: 'Marta López', relation: 'amigos' },
    { id: 'uuid-mama', name: 'Mamá', relation: 'familia' },
  ]

  it('traduce los refs a ids reales, crea nuevos y descarta lo que no cuadra', () => {
    const r = sanitizeCapture(
      {
        actions: [
          { ...base, type: 'contact_update', contact: 'c1', field: 'kids', text: 'Lucía' },
          { ...base, type: 'contact_update', contact: 'c1', field: 'birthday', month: 3, dom: 3 },
          { ...base, type: 'contact_update', contact: 'c1', field: 'birthday', month: 13, dom: 3 },
          { ...base, type: 'contact_update', contact: 'c2', field: 'email', text: 'no-es-email' },
          { ...base, type: 'contact_update', contact: 'c2', field: 'relation', text: 'pareja' },
          { ...base, type: 'contact_update', contact: 'c9', field: 'likes', text: 'sushi' },
          { ...base, type: 'contact_update', contact: 'c1', field: 'inventado', text: 'x' },
          { ...base, type: 'contact_log', contact: 'new', name: 'Pedro Ruiz', day: 'yesterday', text: 'Cena en su casa' },
          { ...base, type: 'contact_new', name: 'Pedro Ruiz', relation: 'trabajo' },
          { ...base, type: 'contact_new', name: 'marta lopez', relation: 'amigos' },
          { ...base, type: 'contact_update', contact: 'new', name: 'Pedro Ruiz', field: 'work', text: 'Iberdrola' },
          { ...base, type: 'contact_log', contact: 'new', name: 'Nadie', text: null },
          { ...base, type: 'context_note', text: 'Teletrabajas los viernes' },
        ],
        unparsed: null,
      },
      HABITS,
      CONTACTS,
    )
    expect(r.actions).toEqual([
      { type: 'contact_new', name: 'Pedro Ruiz', relation: 'trabajo' },
      { type: 'contact_update', contact_id: 'uuid-marta', contact_name: 'Marta López', field: 'kids', text: 'Lucía', month: null, dom: null, year: null },
      { type: 'contact_update', contact_id: 'uuid-marta', contact_name: 'Marta López', field: 'birthday', text: null, month: 3, dom: 3, year: null },
      { type: 'contact_update', contact_id: 'uuid-mama', contact_name: 'Mamá', field: 'relation', text: 'pareja', month: null, dom: null, year: null },
      { type: 'contact_log', day: 'yesterday', contact_id: null, contact_name: 'Pedro Ruiz', text: 'Cena en su casa' },
      { type: 'contact_update', contact_id: null, contact_name: 'Pedro Ruiz', field: 'work', text: 'Iberdrola', month: null, dom: null, year: null },
      // Alguien que no está: la app pregunta quién es (sin candidatos).
      { type: 'contact_log', day: 'today', contact_id: null, contact_name: 'Nadie', text: null, choices: [] },
      { type: 'context_note', text: 'Teletrabajas los viernes' },
    ])
    // Lo dicho que no vale no se calla.
    expect(r.unparsed).toBe('Marta López: 3/13 · Mamá: no-es-email')
  })

  it('«Óscar vive en el 3º B»: si hay varios Óscar, pregunta; si hay uno, es ese', () => {
    const people = [
      { id: 'j1', name: 'Óscar Pérez', relation: 'amigos' },
      { id: 'j2', name: 'Oscar Navarro', relation: 'trabajo' },
      { id: 'a', name: 'Ana', relation: 'amigos' },
    ]
    const say = { ...base, type: 'contact_update', contact: null, name: 'Óscar', field: 'address', text: '3º B' }
    expect(sanitizeCapture({ actions: [say], unparsed: null }, HABITS, people).actions).toEqual([
      {
        type: 'contact_update',
        contact_id: null,
        contact_name: 'Óscar',
        field: 'address',
        text: '3º B',
        month: null,
        dom: null,
        year: null,
        choices: [
          { id: 'j1', name: 'Óscar Pérez' },
          { id: 'j2', name: 'Oscar Navarro' },
        ],
      },
    ])
    const one = sanitizeCapture({ actions: [{ ...say, name: 'mi amigo Óscar Pérez' }], unparsed: null }, HABITS, people).actions[0]
    expect(one).toMatchObject({ contact_id: 'j1', contact_name: 'Óscar Pérez', field: 'address', text: '3º B' })
    expect(one).not.toHaveProperty('choices')
  })

  it('si Claude elige uno de varios Óscar, la hoja pregunta con su elección marcada', () => {
    const people = [
      { id: 'j1', name: 'Óscar Pérez', relation: 'amigos' },
      { id: 'j2', name: 'Oscar Navarro', relation: 'trabajo', address: 'Chamberí' },
    ]
    const say = { ...base, type: 'contact_update', contact: 'c2', name: 'Óscar', field: 'address', text: '3º B, al lado de Chamberí' }
    expect(sanitizeCapture({ actions: [say], unparsed: null }, HABITS, people).actions[0]).toMatchObject({
      contact_id: null,
      contact_name: 'Óscar',
      choices: [
        { id: 'j2', name: 'Oscar Navarro' },
        { id: 'j1', name: 'Óscar Pérez' },
      ],
      suggested: 'j2',
    })
    // Con el nombre completo, o si es el único que encaja, va directo.
    const full = sanitizeCapture({ actions: [{ ...say, name: 'Óscar Navarro' }], unparsed: null }, HABITS, people).actions[0]
    expect(full).toMatchObject({ contact_id: 'j2', contact_name: 'Oscar Navarro' })
    expect(full).not.toHaveProperty('choices')
  })

  it('el prompt da a Claude dónde vive y trabaja cada contacto', () => {
    const p = capturePrompt([], [{ id: 'j', name: 'Óscar', relation: 'amigos', address: '3º B', work: 'Correos' }])
    expect(p).toContain('- c1: «Óscar» (amigos; vive en 3º B; trabaja en Correos)')
  })

  it('contactsNamed busca por palabras, sin tildes ni relleno', () => {
    const people = [
      { id: 'j1', name: 'Óscar Pérez', relation: 'amigos' },
      { id: 'jm', name: 'Óscar María', relation: 'familia' },
    ]
    expect(contactsNamed('oscar', people).map((c) => c.id)).toEqual(['j1', 'jm'])
    expect(contactsNamed('Óscar Pérez', people).map((c) => c.id)).toEqual(['j1'])
    expect(contactsNamed('mi amigo', people)).toEqual([])
  })

  it('el prompt lleva los contactos con ref corta, no su id', () => {
    const p = capturePrompt(HABITS, CONTACTS)
    expect(p).toContain('c1: «Marta López» (amigos)')
    expect(p).not.toContain('uuid-marta')
  })
})

describe('sanitizeCapture · tareas, dinero, peso, objetivos y quitar datos', () => {
  const TODAY = '2026-12-05'
  const goals = [{ id: 'goal-km', title: 'Correr 100 km', unit: 'km', current_value: 40, target_value: 100 }]
  const people = [{ id: 'j1', name: 'Óscar Navarro', relation: 'amigos', likes: ['sushi', 'pádel'], work: 'Correos' }]
  const run = (actions: unknown[]) => sanitizeCapture({ actions, unparsed: null }, HABITS, people, { goals, today: TODAY }).actions

  it('tareas: con fecha válida, hora solo con fecha; fechas raras fuera', () => {
    expect(
      run([
        { ...base, type: 'task', text: 'Llamar al dentista', date: '2026-12-08', time: '10:00' },
        { ...base, type: 'task', text: 'Comprar pan', date: null, time: '09:00' },
        { ...base, type: 'task', text: 'Viejo', date: '2020-01-01' },
        { ...base, type: 'task', text: '  ' },
      ]),
    ).toEqual([
      { type: 'task', title: 'Llamar al dentista', date: '2026-12-08', time: '10:00' },
      { type: 'task', title: 'Comprar pan', date: null, time: null },
      { type: 'task', title: 'Viejo', date: null, time: null },
    ])
  })

  it('dinero: gasto/ingreso con importe y fecha (ayer o fecha reciente)', () => {
    expect(
      run([
        { ...base, type: 'money', kind: 'gasto', amount: 12.499, text: 'Súper', category: 'Comida' },
        { ...base, type: 'money', kind: 'ingreso', amount: 300, text: 'Clase', day: 'yesterday' },
        { ...base, type: 'money', kind: 'gasto', amount: 45, text: 'Cena', date: '2026-12-01' },
        { ...base, type: 'money', kind: 'gasto', amount: -3, text: 'Mal' },
        { ...base, type: 'money', kind: 'regalo', amount: 3, text: 'Mal' },
      ]),
    ).toEqual([
      { type: 'money', date: TODAY, kind: 'GASTO', amount: 12.5, concept: 'Súper', category: 'Comida' },
      { type: 'money', date: '2026-12-04', kind: 'INGRESO', amount: 300, concept: 'Clase', category: null },
      { type: 'money', date: '2026-12-01', kind: 'GASTO', amount: 45, concept: 'Cena', category: null },
    ])
  })

  it('peso entre 20 y 300 kg; objetivo por ref, sumando o fijando', () => {
    expect(
      run([
        { ...base, type: 'weight', value: 78.44 },
        { ...base, type: 'weight', value: 5 },
        { ...base, type: 'goal', goal_id: 'g1', mode: 'add', value: 5 },
        { ...base, type: 'goal', goal_id: 'g1', mode: 'set', value: 50 },
        { ...base, type: 'goal', goal_id: 'g9', mode: 'add', value: 5 },
        { ...base, type: 'goal', goal_id: 'g1', mode: 'add', value: 0 },
      ]),
    ).toEqual([
      { type: 'weight', date: TODAY, kg: 78.4 },
      { type: 'goal', goal_id: 'goal-km', mode: 'add', value: 5 },
      { type: 'goal', goal_id: 'goal-km', mode: 'set', value: 50 },
    ])
  })

  it('quitar: un elemento de una lista o vaciar un campo de un valor', () => {
    expect(
      run([
        { ...base, type: 'contact_remove', contact: 'c1', name: 'Óscar', field: 'likes', text: 'sushi' },
        { ...base, type: 'contact_remove', contact: 'c1', name: 'Óscar', field: 'work', text: 'Correos' },
        { ...base, type: 'contact_remove', contact: 'c1', name: 'Óscar', field: 'likes', text: null },
        { ...base, type: 'contact_remove', contact: 'c1', name: 'Óscar', field: 'birthday' },
      ]),
    ).toEqual([
      { type: 'contact_remove', contact_id: 'j1', contact_name: 'Óscar Navarro', field: 'likes', text: 'sushi' },
      { type: 'contact_remove', contact_id: 'j1', contact_name: 'Óscar Navarro', field: 'work', text: null },
    ])
  })

  it('sin la fecha de hoy no se apuntan dinero ni peso (no se sabe el día)', () => {
    const r = sanitizeCapture({ actions: [{ ...base, type: 'weight', value: 80 }], unparsed: null }, HABITS, people, { goals }).actions
    expect(r).toEqual([])
  })

  it('el prompt lleva objetivos y categorías; el mensaje, lo que ya se sabe de quien nombra', async () => {
    const p = capturePrompt(HABITS, people, { goals, categories: [{ kind: 'GASTO', name: 'Comida' }, { kind: 'INGRESO', name: 'Nómina' }] })
    expect(p).toContain('- g1: «Correr 100 km» (va por 40 km de 100)')
    expect(p).toContain('Categorías de gasto: Comida')
    expect(p).toContain('Categorías de ingreso: Nómina')
    expect(knownAbout('Óscar ya no come sushi', people)).toBe('Lo que ya sabes de las personas que nombra:\n- c1 «Óscar Navarro»: le gusta: sushi, pádel; trabajo: Correos')
    expect(knownAbout('He ido al súper', people)).toBe('')
    const complete = vi.fn(async () => '{"actions":[],"unparsed":null}')
    await handleCapture(
      new Request('https://x', { method: 'POST', body: JSON.stringify({ text: 'Óscar ya no come sushi', local: '2026-12-05T10:00', weekday: 'sábado' }) }),
      { habits: async () => HABITS, contacts: async () => people, goals: async () => goals, categories: async () => { throw new Error('db') }, complete },
    )
    const [, user] = complete.mock.calls[0] as unknown as [string, string]
    expect(user).toContain('Lo que ya sabes')
    expect(user).toContain('<texto>\nÓscar ya no come sushi\n</texto>')
  })
})

describe('sanitizeCapture · entrenos, sueño y eventos', () => {
  const TODAY = '2026-12-05'
  const run = (actions: unknown[]) => sanitizeCapture({ actions, unparsed: null }, HABITS, [], { today: TODAY }).actions

  it('entreno: tipo válido, números en rango y fecha', () => {
    expect(
      run([
        { ...base, type: 'workout', kind: 'run', km: 5.004, minutes: 28, value: 7, time: '08:00' },
        { ...base, type: 'workout', kind: 'other', text: 'Pádel', minutes: 90, day: 'yesterday' },
        { ...base, type: 'workout', kind: 'yoga' },
        { ...base, type: 'workout', kind: 'strength', minutes: 5000, km: -1, value: 15 },
      ]),
    ).toEqual([
      { type: 'workout', date: TODAY, time: '08:00', kind: 'run', title: null, minutes: 28, km: 5, rpe: 7 },
      { type: 'workout', date: '2026-12-04', time: null, kind: 'other', title: 'Pádel', minutes: 90, km: null, rpe: null },
      { type: 'workout', date: TODAY, time: null, kind: 'strength', title: null, minutes: null, km: null, rpe: null },
    ])
  })

  it('sueño: horas, calidad 1-5 y nota; sin nada útil no se apunta', () => {
    expect(
      run([
        { ...base, type: 'sleep', bed: '01:00', wake: '07:30', value: 2, text: 'Me desperté dos veces' },
        { ...base, type: 'sleep', bed: '25:00', value: 9 },
      ]),
    ).toEqual([{ type: 'sleep', date: TODAY, bed: '01:00', wake: '07:30', quality: 2, note: 'Me desperté dos veces' }])
  })

  it('evento: con fecha de hoy en adelante; fin solo si va después del inicio', () => {
    expect(
      run([
        { ...base, type: 'event', text: 'Dentista', date: '2026-12-10', time: '18:00', end_time: '17:00' },
        { ...base, type: 'event', text: 'Cena con Ana', date: '2026-12-06', time: '21:30', end_time: '23:30', place: 'La Tagliatella' },
        { ...base, type: 'event', text: 'Boda', date: '2026-12-20' },
        { ...base, type: 'event', text: 'Pasado', date: '2026-12-01', time: '10:00' },
        { ...base, type: 'event', text: 'Sin fecha' },
      ]),
    ).toEqual([
      { type: 'event', title: 'Dentista', date: '2026-12-10', time: '18:00', end_time: null, place: null },
      { type: 'event', title: 'Cena con Ana', date: '2026-12-06', time: '21:30', end_time: '23:30', place: 'La Tagliatella' },
      { type: 'event', title: 'Boda', date: '2026-12-20', time: null, end_time: null, place: null },
    ])
  })
})
