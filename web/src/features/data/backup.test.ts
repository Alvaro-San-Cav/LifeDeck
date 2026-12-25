import {
  BACKUP_VERSION,
  EXTRA_NAMES,
  backupFileName,
  buildBackup,
  chunk,
  friendlyRestoreError,
  parseBackup,
  planRestore,
  validateBackup,
  type BackupData,
} from './backup'

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const USER = 'aaaaaaaa-0000-4000-8000-000000000000'

function sample(): BackupData {
  return {
    profiles: [{ id: USER, timezone: 'Europe/Madrid', created_at: '2026-01-01T00:00:00Z' }],
    habits: [
      {
        id: U(1), user_id: USER, name: 'Leer', emoji: 'read', color: 'blue', type: 'boolean', target_qty: 1,
        unit: null, days_of_week: [0, 1, 2, 3, 4, 5, 6], reminder_time: null, sort_order: 0, archived: false,
        created_at: '2026-01-01T00:00:00Z',
      },
      {
        id: U(2), user_id: USER, name: 'Viejo', emoji: null, color: null, type: 'quantity', target_qty: 8,
        unit: 'vasos', days_of_week: [0], reminder_time: '08:00:00', sort_order: 1, archived: true,
        created_at: '2026-01-01T00:00:00Z',
      },
    ],
    habit_logs: [
      { id: U(10), habit_id: U(1), user_id: USER, date: '2026-01-02', value: 1, note: null, skipped: false, updated_at: 'x' },
      { id: U(11), habit_id: U(2), user_id: USER, date: '2026-01-02', value: 3, note: 'ok', skipped: false, updated_at: 'x' },
    ],
    goals: [
      {
        id: U(20), user_id: USER, title: 'Ahorrar', emoji: null, start_value: 0, current_value: 100,
        target_value: 1000, unit: '€', start_date: '2026-01-01', deadline: null, completed_at: null,
        sort_order: 0, archived: false, note: null, category: null, created_at: 'x',
      },
    ],
    goal_entries: [
      { id: U(30), goal_id: U(20), user_id: USER, date: '2026-01-05', value: 100, delta: 100, note: null, created_at: 'x' },
    ],
    journal_entries: [{ id: U(40), user_id: USER, date: '2026-01-05', mood: 4, note: 'bien', updated_at: 'x' }],
    sleep_logs: [
      { id: U(50), user_id: USER, date: '2026-01-05', bed_at: '2026-01-04T23:10:00Z', wake_at: '2026-01-05T07:00:00Z', quality: 4, note: null, updated_at: 'x' },
    ],
    sleep_settings: [],
  }
}

describe('buildBackup / backupFileName', () => {
  it('incluye app, versión y fecha', () => {
    const b = buildBackup(sample(), new Date('2026-03-04T10:00:00Z'))
    expect(b.app).toBe('lifedeck')
    expect(b.version).toBe(BACKUP_VERSION)
    expect(b.exported_at).toBe('2026-03-04T10:00:00.000Z')
  })
  it('nombra el archivo con la fecha', () => {
    expect(backupFileName('2026-03-04')).toBe('lifedeck-2026-03-04.json')
    expect(backupFileName('2026-03-04', 'csv', 'registros')).toBe('lifedeck-registros-2026-03-04.csv')
  })
})

describe('validateBackup', () => {
  it('acepta una copia generada por la app (ida y vuelta JSON)', () => {
    const res = parseBackup(JSON.stringify(buildBackup(sample())))
    expect(res.ok).toBe(true)
  })
  it('rechaza JSON roto y archivos ajenos', () => {
    expect(parseBackup('{nope')).toEqual({ ok: false, error: 'El archivo no es un JSON válido.' })
    expect(validateBackup({ foo: 1 }).ok).toBe(false)
    expect(validateBackup(null).ok).toBe(false)
    expect(validateBackup([]).ok).toBe(false)
  })
  it('rechaza versiones futuras o inválidas', () => {
    const b = buildBackup(sample())
    const future = validateBackup({ ...b, version: BACKUP_VERSION + 1 })
    expect(future.ok).toBe(false)
    if (!future.ok) expect(future.error).toMatch(/más nueva/)
    expect(validateBackup({ ...b, version: '1' }).ok).toBe(false)
    expect(validateBackup({ ...b, version: 0 }).ok).toBe(false)
  })
  it('trata tablas ausentes como vacías', () => {
    const res = validateBackup({ app: 'lifedeck', version: 1, data: { habits: [] } })
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.backup.data.journal_entries).toEqual([])
  })
  it('señala la fila y el campo erróneos', () => {
    const data = sample()
    ;(data.habit_logs[1] as unknown as Record<string, unknown>).date = '02/01/2026'
    const res = validateBackup(buildBackup(data))
    expect(res).toEqual({ ok: false, error: 'Dato no válido en «registros» (fila 2, campo date).' })
  })
  it('rechaza ids que no son uuid y secciones que no son listas', () => {
    const data = sample()
    data.habits[0].id = 'abc'
    expect(validateBackup(buildBackup(data)).ok).toBe(false)
    const res = validateBackup({ app: 'lifedeck', version: 1, data: { goals: {} } })
    expect(res.ok).toBe(false)
  })
  it('valida el ánimo entre 1 y 5', () => {
    const data = sample()
    data.journal_entries[0].mood = 7
    expect(validateBackup(buildBackup(data)).ok).toBe(false)
  })
})

describe('planRestore', () => {
  it('quita user_id y columnas desconocidas, y resume', () => {
    const data = sample()
    ;(data.habits[0] as unknown as Record<string, unknown>).hacker = 'x'
    const { plan, summary } = planRestore(buildBackup(data))
    expect(plan.habits[0]).not.toHaveProperty('user_id')
    expect(plan.habits[0]).not.toHaveProperty('hacker')
    expect(plan.habit_logs.every((l) => !('user_id' in l))).toBe(true)
    expect(plan.journal_entries[0]).toEqual({ id: U(40), date: '2026-01-05', mood: 4, note: 'bien', updated_at: 'x' })
    expect(summary).toMatchObject({
      habits: 2, archivedHabits: 1, habitLogs: 2, goals: 1, goalEntries: 1, journalEntries: 1, skipped: 0,
    })
  })
  it('descarta huérfanos y duplicados', () => {
    const data = sample()
    data.habit_logs.push({ ...data.habit_logs[0], id: U(12), habit_id: U(99) }) // hábito inexistente
    data.habit_logs.push({ ...data.habit_logs[0], id: U(13), value: 0 }) // mismo hábito+fecha
    data.goal_entries.push({ ...data.goal_entries[0], id: U(31), goal_id: U(98) })
    const { plan, summary } = planRestore(buildBackup(data))
    expect(plan.habit_logs).toHaveLength(2)
    expect(plan.habit_logs.find((l) => l.habit_id === U(1))?.id).toBe(U(13)) // gana la última
    expect(plan.goal_entries).toHaveLength(1)
    expect(summary.skipped).toBe(3)
  })
  it('no inventa campos ausentes (para que apliquen los defaults)', () => {
    const res = validateBackup({
      app: 'lifedeck',
      version: 1,
      data: { habits: [{ id: U(1), name: 'Mín' }], habit_logs: [{ id: U(2), habit_id: U(1), date: '2026-01-01' }] },
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const { plan } = planRestore(res.backup)
    expect(plan.habits[0]).toEqual({ id: U(1), name: 'Mín' })
    expect(plan.habit_logs[0]).toEqual({ id: U(2), habit_id: U(1), date: '2026-01-01' })
  })
})

describe('chunk', () => {
  it('parte en trozos', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 3)).toEqual([])
  })
})

describe('friendlyRestoreError', () => {
  it('traduce códigos de Postgres', () => {
    expect(friendlyRestoreError({ code: '42501', message: 'new row violates row-level security policy' })).toMatch(
      /otra cuenta/,
    )
    expect(friendlyRestoreError({ code: '23503' })).toMatch(/no existen/)
    expect(friendlyRestoreError({ code: '23514' })).toMatch(/no válidos/)
    expect(friendlyRestoreError(new TypeError('Failed to fetch'))).toMatch(/conexión/)
    expect(friendlyRestoreError(undefined)).toMatch(/No se ha podido/)
  })
})

describe('restaurar v2', () => {
  it('acepta hábitos «evitar», conserva la categoría y restaura el sueño', () => {
    const data = sample()
    ;(data.habits[0] as { type: string }).type = 'avoid'
    ;(data.goals[0] as { category: string | null }).category = 'finanzas'
    const v = validateBackup(buildBackup(data))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    const { plan, summary } = planRestore(v.backup)
    expect(plan.goals[0]).toMatchObject({ category: 'finanzas' })
    expect(plan.sleep_logs).toHaveLength(1)
    expect(plan.sleep_logs[0]).not.toHaveProperty('user_id')
    expect(summary.sleepLogs).toBe(1)
  })

  it('copias antiguas sin sueño siguen siendo válidas', () => {
    const data = sample() as Partial<ReturnType<typeof sample>>
    delete data.sleep_logs
    delete data.sleep_settings
    const v = validateBackup({ app: 'lifedeck', version: 1, exported_at: 'x', data })
    expect(v.ok).toBe(true)
    if (v.ok) expect(planRestore(v.backup).plan.sleep_logs).toEqual([])
  })
})

describe('finanzas, entrenos y resúmenes', () => {
  function withExtras() {
    const data = sample()
    data.finance_entries = [
      {
        id: U(60), user_id: USER, date: '2026-01-06', kind: 'GASTO', amount: 12.5, concept: 'Café', category: null,
        relevance: 'LI', status: 'pending', created_at: 'x', processed_at: null,
      },
    ]
    data.workouts = [
      {
        id: U(70), user_id: USER, kind: 'strength', source: 'manual', external_id: null, title: 'Pierna',
        started_at: '2026-01-06T18:00:00Z', duration_min: 60, distance_km: null, avg_hr: null, max_hr: null,
        calories: null, rpe: 8, note: null, data: {}, muscle_groups: ['legs'], created_at: 'x',
      },
      {
        id: U(71), user_id: USER, kind: 'run', source: 'garmin', external_id: '123', title: 'Carrera',
        started_at: '2026-01-07T07:00:00Z', duration_min: 30, distance_km: 5, avg_hr: 150, max_hr: 170,
        calories: 300, rpe: null, note: null, data: {}, created_at: 'x',
      },
    ]
    data.finance_snapshots = [{ user_id: USER, month: '2026-01', data: { gastos: 10 }, updated_at: 'x' }]
    data.finance_categories = [{ user_id: USER, kind: 'GASTO', name: 'Café', updated_at: 'x' }]
    data.finance_hints = [{ user_id: USER, data: { hints: [] }, updated_at: 'x' }]
    data.portfolio_snapshots = [{ user_id: USER, data: { total: 1 }, updated_at: 'x' }]
    return data
  }

  it('valida y planifica apuntes y entrenos; los importados se upsertan sin id', () => {
    const v = validateBackup(buildBackup(withExtras()))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    const { plan, summary } = planRestore(v.backup)
    expect(plan.finance_entries).toHaveLength(1)
    expect(plan.finance_entries[0]).not.toHaveProperty('user_id')
    expect(plan.workouts).toEqual([expect.objectContaining({ id: U(70), muscle_groups: ['legs'] })])
    expect(plan.imported_workouts).toHaveLength(1)
    expect(plan.imported_workouts[0]).not.toHaveProperty('id')
    expect(plan.imported_workouts[0]).toMatchObject({ source: 'garmin', external_id: '123' })
    expect(summary).toMatchObject({ financeEntries: 1, workouts: 2, exportOnly: 4, skipped: 0 })
  })

  it('rechaza apuntes o entrenos no válidos', () => {
    const bad = withExtras()
    bad.finance_entries![0].amount = -1
    expect(validateBackup(buildBackup(bad)).ok).toBe(false)
    const bad2 = withExtras()
    ;(bad2.workouts![0] as { kind: string }).kind = 'yoga'
    expect(validateBackup(buildBackup(bad2)).ok).toBe(false)
  })

  it('copias antiguas sin finanzas ni entrenos siguen siendo válidas', () => {
    const v = validateBackup(buildBackup(sample()))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    const { plan, summary } = planRestore(v.backup)
    expect(plan.finance_entries).toEqual([])
    expect(plan.workouts).toEqual([])
    expect(plan.imported_workouts).toEqual([])
    expect(summary.exportOnly).toBe(0)
  })
})

describe('resto de tablas (contactos, libros, consumos…)', () => {
  const extras = () => ({
    ...sample(),
    contacts: [
      { id: U(80), user_id: USER, name: 'Ana', via_id: U(81), likes: ['té'] },
      { id: U(81), user_id: USER, name: 'Luis', via_id: U(99) },
    ],
    contact_logs: [
      { id: U(82), user_id: USER, contact_id: U(80), date: '2026-01-05', note: 'café' },
      { id: U(83), user_id: USER, contact_id: U(99), date: '2026-01-05', note: null },
    ],
    places: [{ id: U(84), user_id: USER, name: 'Casa', lat: 40, lon: -3, contact_id: U(99) }],
    books: [{ id: U(85), user_id: USER, title: 'Libro' }],
    book_progress: [{ book_id: U(85), user_id: USER, date: '2026-01-05', page: 10 }],
    book_goals: [{ user_id: USER, year: 2026, target: 12 }],
    intake_logs: [{ id: U(86), user_id: USER, substance: 'caffeine', kind: 'coffee', amount: '95.00', taken_at: '2026-01-05T08:00:00Z' }],
    body_weights: [{ user_id: USER, date: '2026-01-05', weight_kg: 78.4 }],
    agenda_tasks: [{ id: U(87), user_id: USER, title: 'Pan', date: null }],
    user_context_notes: [{ id: U(88), user_id: USER, text: 'Teletrabajas' }],
    work_schedule: [{ user_id: USER, blocks: {}, use_holidays: true }],
    athlete_profile: [{ user_id: USER, max_hr: 190, garmin_synced_at: 'x' }],
  })

  it('ida y vuelta: todas las tablas, sin user_id, sin huérfanas ni enlaces rotos', () => {
    const v = parseBackup(JSON.stringify(buildBackup(extras() as unknown as BackupData)))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    const { plan, summary } = planRestore(v.backup)
    for (const t of EXTRA_NAMES) {
      expect(plan.extra[t], t).toHaveLength(t === 'contacts' ? 2 : 1)
      for (const r of plan.extra[t]) expect(r).not.toHaveProperty('user_id')
    }
    expect(plan.extra.contacts).toEqual([{ id: U(80), name: 'Ana', via_id: U(81), likes: ['té'] }, { id: U(81), name: 'Luis', via_id: null }])
    expect(plan.extra.places[0].contact_id).toBeNull()
    expect(plan.extra.athlete_profile[0]).toEqual({ max_hr: 190 })
    expect(summary.skipped).toBe(1) // el registro de un contacto que no está
  })

  it('señala la fila errónea y admite copias antiguas sin estas tablas', () => {
    const bad = extras()
    bad.contacts[1].name = ''
    expect(validateBackup(buildBackup(bad as unknown as BackupData))).toEqual({ ok: false, error: 'Dato no válido en «contactos» (fila 2, campo name).' })
    const { plan, summary } = planRestore(buildBackup(sample()))
    expect(plan.extra.contacts).toEqual([])
    expect(summary.skipped).toBe(0)
  })

  it('conserva el seguimiento automático, el sueño de Garmin y los avisos apagados', () => {
    const data = sample()
    Object.assign(data.habits[0], { auto: 'steps', auto_param: '8000' })
    Object.assign(data.habit_logs[0], { auto: true })
    Object.assign(data.goals[0], { auto: 'weight' })
    Object.assign(data.sleep_logs[0], { source: 'garmin', garmin: { total_s: 1 } })
    data.sleep_settings = [{ air_alert: false, weekly_report: false, advice_alert: false, morning_brief: false }] as unknown as BackupData['sleep_settings']
    const { plan } = planRestore(buildBackup(data))
    expect(plan.habits[0]).toMatchObject({ auto: 'steps', auto_param: '8000' })
    expect(plan.habit_logs[0]).toMatchObject({ auto: true })
    expect(plan.goals[0]).toMatchObject({ auto: 'weight' })
    expect(plan.sleep_logs[0]).toMatchObject({ source: 'garmin', garmin: { total_s: 1 } })
    expect(plan.sleep_settings[0]).toEqual({ air_alert: false, weekly_report: false, advice_alert: false, morning_brief: false })
  })
})
