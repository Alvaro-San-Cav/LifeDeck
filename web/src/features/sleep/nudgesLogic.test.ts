import {
  buildNudgePayload,
  DEFAULT_NUDGE_SETTINGS,
  dueNudges,
  formatDelay,
  nightDate,
  nudgeKey,
  pendingHabitNames,
  sendKind,
  autoStandUp,
  standUpLookbackMin,
  shouldReleaseClaim,
  combineSitting,
  watchData,
  watchSource,
  workoutEnd,
  isDriving,
  mutedBySleep,
  MOVING_MOTIONS,
  type StepSnap,
  workoutRecent,
  standUpSlots,
  toNudgeSettings,
  type DueNudge,
  type NudgeSettings,
  type SummaryHabit,
  pcSource,
  type PcSpan,
} from '../../../../supabase/functions/nudges/logic.ts'

const TZ = 'Europe/Madrid'
const S = DEFAULT_NUDGE_SETTINGS
const ALL = [0, 1, 2, 3, 4, 5, 6]

/** Instante a partir de hora local de Madrid en noviembre (CET = UTC+1). */
function madrid(date: string, hhmm: string): Date {
  return new Date(`${date}T${hhmm}:00+01:00`)
}

function kinds(settings: NudgeSettings, at: Date, tz = TZ) {
  return dueNudges('u1', settings, tz, at).map((n) => `${n.kind}@${n.date}`)
}

describe('dueNudges: despertar tarde', () => {
  it('nada antes de objetivo + margen', () => {
    expect(kinds(S, madrid('2026-11-15', '07:55'))).toEqual([])
  })
  it('primer aviso en la ventana tras objetivo + margen, con el retraso real', () => {
    const due = dueNudges('u1', S, TZ, madrid('2026-11-15', '08:12'))
    expect(due).toEqual([{ user_id: 'u1', kind: 'late_wake', date: '2026-11-15', delayMin: 42 }])
  })
  it('escalada a +90 min', () => {
    expect(kinds(S, madrid('2026-11-15', '09:00'))).toEqual(['late_wake_2@2026-11-15'])
  })
  it('escalada respeta márgenes grandes (margen + 30)', () => {
    const s = { ...S, late_wake_grace_min: 75 }
    expect(kinds(s, madrid('2026-11-15', '09:00'))).toEqual(['late_wake@2026-11-15'])
    expect(kinds(s, madrid('2026-11-15', '09:15'))).toEqual(['late_wake_2@2026-11-15'])
  })
  it('desactivado no avisa', () => {
    expect(kinds({ ...S, late_wake_alert: false }, madrid('2026-11-15', '08:12'))).toEqual([])
  })
  it('usa la zona del usuario', () => {
    // 08:12 en Madrid = 07:12 en Londres: aún no toca.
    expect(kinds(S, madrid('2026-11-15', '08:12'), 'Europe/London')).toEqual([])
    // tz inválida -> Europe/Madrid
    expect(kinds(S, madrid('2026-11-15', '08:12'), 'No/Existe')).toEqual(['late_wake@2026-11-15'])
  })
})

describe('dueNudges: hora de dormir', () => {
  it('30 min antes: la fila es la del día siguiente', () => {
    expect(kinds(S, madrid('2026-11-14', '23:05'))).toEqual(['bedtime_soon@2026-11-15'])
  })
  it('+45 min cruzando medianoche: misma fila', () => {
    const due = dueNudges('u1', S, TZ, madrid('2026-11-15', '00:20'))
    expect(due).toEqual([{ user_id: 'u1', kind: 'bedtime_late', date: '2026-11-15', delayMin: 50 }])
  })
  it('objetivo pasada la medianoche (00:10): aviso previo a las 23:40 de la víspera', () => {
    const s = { ...S, target_bed: '00:10' }
    expect(kinds(s, madrid('2026-11-14', '23:45'))).toEqual(['bedtime_soon@2026-11-15'])
    expect(kinds(s, madrid('2026-11-15', '01:00'))).toEqual(['bedtime_late@2026-11-15'])
  })
  it('nightDate', () => {
    expect(nightDate('2026-11-14', 1410)).toBe('2026-11-15')
    expect(nightDate('2026-11-15', 10)).toBe('2026-11-15')
  })
})

describe('dueNudges: resumen nocturno', () => {
  it('a la hora configurada', () => {
    expect(kinds(S, madrid('2026-11-15', '21:40'))).toEqual(['evening_summary@2026-11-15'])
    expect(kinds({ ...S, evening_summary: false }, madrid('2026-11-15', '21:40'))).toEqual([])
  })
  it('a las 23:50 con cron tardío pasada la medianoche cuenta para el día anterior', () => {
    const s = { ...S, evening_summary_time: '23:50', bedtime_alert: false }
    expect(kinds(s, madrid('2026-11-16', '00:05'))).toEqual(['evening_summary@2026-11-15'])
  })
})

describe('pendingHabitNames', () => {
  const h = (over: Partial<SummaryHabit>): SummaryHabit => ({
    id: 'h',
    name: 'H',
    type: 'boolean',
    target_qty: 1,
    days_of_week: ALL,
    ...over,
  })
  it('programados, sin completar, sin saltar y sin tipo avoid', () => {
    const habits = [
      h({ id: 'a', name: 'Leer' }),
      h({ id: 'b', name: 'Agua', type: 'quantity', target_qty: 8 }),
      h({ id: 'c', name: 'Correr' }),
      h({ id: 'd', name: 'Sin azúcar', type: 'avoid' }),
      h({ id: 'e', name: 'Gimnasio', days_of_week: [0] }), // solo lunes; 2026-11-15 es domingo
      h({ id: 'f', name: 'Meditar' }),
    ]
    const logs = [
      { habit_id: 'a', value: 1, skipped: false },
      { habit_id: 'b', value: 5, skipped: false },
      { habit_id: 'f', value: 0, skipped: true },
    ]
    expect(pendingHabitNames(habits, logs, '2026-11-15')).toEqual(['Agua', 'Correr'])
  })
})

describe('buildNudgePayload', () => {
  const n = (kind: DueNudge['kind'], delayMin = 0): DueNudge => ({ user_id: 'u1', kind, date: '2026-11-15', delayMin })

  it('despertar: texto con retraso; nada si ya registró la hora', () => {
    const p = buildNudgePayload(n('late_wake', 42), { settings: S, sleepLog: null })
    expect(p).toMatchObject({ title: 'SISTEMA // Despertar retrasado +42 min', url: '/sleep', tag: 'nudge-wake' })
    expect(p?.body).toContain('Registra tu hora o levántate')
    expect(buildNudgePayload(n('late_wake', 42), { settings: S, sleepLog: { bed_at: null, wake_at: 'x' } })).toBeNull()
    expect(buildNudgePayload(n('late_wake_2', 90), { settings: S })?.title).toBe('SISTEMA // Sigues offline +1 h 30 min')
  })

  it('dormir: mismo tag para que el segundo reemplace al primero; nada si ya se acostó', () => {
    const soon = buildNudgePayload(n('bedtime_soon'), { settings: S })
    const late = buildNudgePayload(n('bedtime_late', 45), { settings: S })
    expect(soon?.body).toBe('Faltan 30 min para dormir (23:30). Cierra pantallas.')
    expect(late?.tag).toBe(soon?.tag)
    expect(buildNudgePayload(n('bedtime_late', 45), { settings: S, sleepLog: { bed_at: 'x', wake_at: null } })).toBeNull()
  })

  it('dormir: el aviso previo dice los minutos que faltan de verdad', () => {
    // Hora de dormir 23:20: el evento es a las 22:50 y el cron de las 23:00 lo manda cuando faltan 20.
    const s = { ...S, target_bed: '23:20' }
    const due = dueNudges('u1', s, TZ, madrid('2026-11-14', '23:00')).find((x) => x.kind === 'bedtime_soon')!
    expect(due.delayMin).toBe(-20)
    expect(buildNudgePayload(due, { settings: s })).toMatchObject({
      title: 'SISTEMA // Apagado en 20 min',
      body: 'Faltan 20 min para dormir (23:20). Cierra pantallas.',
    })
    expect(buildNudgePayload(n('bedtime_soon', -30), { settings: S })?.title).toBe('SISTEMA // Apagado en 30 min')
  })

  it('dormir: con 1 min por delante el verbo va en singular', () => {
    // Hora de dormir 23:31: el evento es a las 23:01 y, si el envío de las 23:15 se pierde, el de las 23:30 llega con 1 min.
    const s = { ...S, target_bed: '23:31' }
    const due = dueNudges('u1', s, TZ, madrid('2026-11-14', '23:30')).find((x) => x.kind === 'bedtime_soon')!
    expect(due.delayMin).toBe(-1)
    expect(buildNudgePayload(due, { settings: s })).toMatchObject({
      title: 'SISTEMA // Apagado en 1 min',
      body: 'Falta 1 min para dormir (23:31). Cierra pantallas.',
    })
    expect(buildNudgePayload(n('bedtime_soon', -2), { settings: S })?.body).toBe(
      'Faltan 2 min para dormir (23:30). Cierra pantallas.',
    )
  })

  it('resumen: lista hasta 3 y cuenta el resto; nada si no queda nada', () => {
    const p = buildNudgePayload(n('evening_summary'), { settings: S, pendingHabits: ['A', 'B', 'C', 'D', 'E'] })
    expect(p?.body).toBe('Quedan 5 protocolos pendientes: A, B, C y 2 más')
    expect(buildNudgePayload(n('evening_summary'), { settings: S, pendingHabits: ['Leer'] })?.body).toBe(
      'Queda 1 protocolo pendiente: Leer',
    )
    expect(buildNudgePayload(n('evening_summary'), { settings: S, pendingHabits: [] })).toBeNull()
  })
})

describe('utilidades', () => {
  it('formatDelay', () => {
    expect(formatDelay(42)).toBe('42 min')
    expect(formatDelay(120)).toBe('2 h')
  })
  it('toNudgeSettings aplica defaults y normaliza', () => {
    expect(toNudgeSettings(null)).toEqual(S)
    const s = toNudgeSettings({ target_wake: '06:45:00', late_wake_grace_min: '15' as unknown as number })
    expect(s.target_wake).toBe('06:45:00')
    expect(s.late_wake_grace_min).toBe(15)
    expect(s.target_bed).toBe('23:30')
  })
  it('nudgeKey', () => {
    expect(nudgeKey('u', 'late_wake', '2026-11-15')).toBe('u|late_wake|2026-11-15')
  })
})

describe('dueNudges: levantarse de la mesa', () => {
  const on: NudgeSettings = { ...S, stand_up_alert: true }
  // 2026-11-16 es lunes; 2026-11-15 domingo.
  const stand = (at: Date, s = on) => dueNudges('u1', s, TZ, at).filter((n) => n.kind === 'stand_up')

  it('desactivado por defecto', () => {
    expect(stand(madrid('2026-11-16', '10:05'), S)).toEqual([])
  })
  it('huecos desde inicio + intervalo hasta el fin (incluido)', () => {
    expect(standUpSlots(on)).toEqual([600, 660, 720, 780, 840, 900, 960, 1020, 1080, 1140])
    expect(standUpSlots({ ...on, stand_up_every_min: 90, stand_up_end: '13:00' })).toEqual([630, 720])
  })
  it('respeta el intervalo mínimo', () => {
    expect(standUpSlots({ ...on, stand_up_every_min: 5, stand_up_end: '10:00' })).toEqual([570, 600])
  })
  it('avisa en la ventana del hueco, con la hora en la clave', () => {
    const due = stand(madrid('2026-11-16', '10:10'))
    expect(due).toEqual([{ user_id: 'u1', kind: 'stand_up', date: '2026-11-16', delayMin: 0, slot: '10:00' }])
    expect(sendKind(due[0])).toBe('stand_up_1000')
  })
  it('nada antes del primer hueco ni fuera de horario', () => {
    expect(stand(madrid('2026-11-16', '09:45'))).toEqual([])
    expect(stand(madrid('2026-11-16', '19:45'))).toEqual([])
  })
  it('solo los días elegidos', () => {
    expect(stand(madrid('2026-11-15', '10:10'))).toEqual([])
    expect(stand(madrid('2026-11-15', '10:10'), { ...on, stand_up_days: [6] })).toHaveLength(1)
  })
  it('sin racha medida no afirma cuánto llevas; tag fijo', () => {
    const n: DueNudge = { user_id: 'u1', kind: 'stand_up', date: '2026-11-16', delayMin: 0, slot: '10:00' }
    const p = buildNudgePayload(n, { settings: { ...on, stand_up_every_min: 90 } })
    expect(p).toMatchObject({ title: 'SISTEMA // Levántate', tag: 'nudge-stand' })
    expect(p?.body).toContain('Toca levantarse')
  })
  it('sendKind no cambia los demás avisos', () => {
    expect(sendKind({ kind: 'late_wake' })).toBe('late_wake')
  })
  it('toNudgeSettings normaliza números y días', () => {
    const s = toNudgeSettings({ stand_up_every_min: '45' as unknown as number, stand_up_days: ['1', '2'] as unknown as number[] })
    expect(s.stand_up_every_min).toBe(45)
    expect(s.stand_up_days).toEqual([1, 2])
  })
})

describe('levantarse en modo automático', () => {
  const auto: NudgeSettings = { ...S, stand_up_alert: true, stand_up_mode: 'auto' }
  const now = madrid('2026-11-16', '11:07') // lunes

  it('el modo auto no usa los huecos fijos en dueNudges', () => {
    expect(dueNudges('u1', auto, TZ, madrid('2026-11-16', '10:10')).filter((n) => n.kind === 'stand_up')).toEqual([])
  })
  it('avisa al llegar al intervalo quieto, con los minutos reales', () => {
    expect(autoStandUp('u1', auto, TZ, now, 65, null)).toEqual([
      { user_id: 'u1', kind: 'stand_up', date: '2026-11-16', delayMin: 65, slot: '11:00' },
    ])
  })
  it('no avisa si aún no llevas el intervalo', () => {
    expect(autoStandUp('u1', auto, TZ, now, 40, null)).toEqual([])
  })
  it('no repite antes de otro intervalo (con margen para el cron)', () => {
    expect(autoStandUp('u1', auto, TZ, now, 120, madrid('2026-11-16', '10:30'))).toEqual([])
    expect(autoStandUp('u1', auto, TZ, now, 120, madrid('2026-11-16', '10:10'))).toHaveLength(1)
  })
  it('respeta horario y días', () => {
    expect(autoStandUp('u1', auto, TZ, madrid('2026-11-16', '20:00'), 90, null)).toEqual([])
    expect(autoStandUp('u1', auto, TZ, madrid('2026-11-15', '11:07'), 90, null)).toEqual([])
  })
  it('sin datos frescos cae al horario fijo', () => {
    expect(autoStandUp('u1', auto, TZ, madrid('2026-11-16', '10:10'), null, null)).toEqual([
      { user_id: 'u1', kind: 'stand_up', date: '2026-11-16', delayMin: 0, slot: '10:00' },
    ])
  })
  it('al caer al horario fijo tampoco repite antes de un intervalo desde el último aviso', () => {
    // 10:45 salió un aviso automático; a las 11:15 no hay datos y el hueco fijo de las 11:00 sigue en ventana.
    const at = madrid('2026-11-16', '11:15')
    expect(autoStandUp('u1', auto, TZ, at, null, madrid('2026-11-16', '10:45'))).toEqual([])
    expect(autoStandUp('u1', auto, TZ, at, null, madrid('2026-11-16', '10:00'))).toEqual([
      { user_id: 'u1', kind: 'stand_up', date: '2026-11-16', delayMin: 0, slot: '11:00' },
    ])
  })
  it('standUpLookbackMin: lee desde el inicio del horario de hoy, y como mínimo el intervalo, más el margen', () => {
    // Intervalo 60, inicio 09:00. A las 13:00 hay que ver 4 h de racha, no solo 2 h.
    expect(standUpLookbackMin(auto, 13 * 60, 30)).toBe(4 * 60 + 60)
    expect(standUpLookbackMin(auto, 13 * 60, 45)).toBe(4 * 60 + 90)
    // Al empezar el día (o antes del horario) queda como antes: intervalo + margen.
    expect(standUpLookbackMin(auto, 9 * 60 + 15, 30)).toBe(120)
    expect(standUpLookbackMin(auto, 7 * 60, 30)).toBe(120)
  })
  it('desactivado o en modo fijo no hace nada', () => {
    expect(autoStandUp('u1', { ...auto, stand_up_alert: false }, TZ, now, 90, null)).toEqual([])
    expect(autoStandUp('u1', { ...auto, stand_up_mode: 'timer' }, TZ, now, 90, null)).toEqual([])
  })
  it('el texto usa los minutos detectados', () => {
    const p = buildNudgePayload({ user_id: 'u1', kind: 'stand_up', date: '2026-11-16', delayMin: 75, slot: '11:00' }, { settings: auto })
    expect(p?.body).toContain('1 h 15 min')
  })
  it('toNudgeSettings: modo desconocido = timer', () => {
    expect(toNudgeSettings({ stand_up_mode: 'x' as 'auto' }).stand_up_mode).toBe('timer')
  })
})

describe('shouldReleaseClaim', () => {
  it('suelta el envío si no llegó a nadie y todos los fallos son transitorios (5xx, 429, red)', () => {
    expect(shouldReleaseClaim([{ ok: false, status: 500 }, { ok: false }])).toBe(true)
    expect(shouldReleaseClaim([{ ok: false, status: 429 }])).toBe(true)
  })
  it('no lo suelta si llegó a alguien, si no había dispositivos o si el fallo no se arregla reintentando', () => {
    expect(shouldReleaseClaim([{ ok: true }, { ok: false, status: 503 }])).toBe(false)
    expect(shouldReleaseClaim([])).toBe(false)
    expect(shouldReleaseClaim([{ ok: false, status: 410 }, { ok: false, status: 500 }])).toBe(false)
    expect(shouldReleaseClaim([{ ok: false, status: 403 }])).toBe(false)
  })
})

describe('pasos de Garmin', () => {
  const now = madrid('2026-11-16', '11:07')
  const iso = (hhmm: string) => madrid('2026-11-16', hhmm).toISOString()
  const snap = (hhmm: string, steps: number, until: string | null = hhmm) => ({ t: iso(hhmm), steps, data_until: until ? iso(until) : null })
  const sitting = (snaps: StepSnap[], at = now) => combineSitting([watchSource(watchData(snaps, at))], [], at, 60)

  it('racha desde la última subida de pasos hasta donde llegan los datos', () => {
    const snaps = [snap('09:58', 1000), snap('10:13', 1500), snap('10:28', 1520), snap('10:43', 1530), snap('10:58', 1540, '10:55')]
    expect(sitting(snaps)).toBe(42) // movimiento visto hasta 10:13 → quieto hasta 10:55
  })
  it('sin subidas cuenta desde la primera foto', () => {
    expect(sitting([snap('09:58', 1000), snap('10:58', 1040, '10:55')])).toBe(57)
  })
  it('pasos que bajan (día nuevo) también cortan la racha', () => {
    expect(sitting([snap('10:28', 9000), snap('10:43', 20), snap('10:58', 25, '10:55')])).toBe(12)
  })
  it('datos del reloj viejos o sin pulso = null', () => {
    expect(sitting([snap('10:58', 1000, '10:00')])).toBeNull()
    expect(sitting([snap('10:58', 1000, null)])).toBeNull()
    expect(sitting([])).toBeNull()
  })
  it('un paseo partido entre dos fotos cuenta', () => {
    expect(sitting([snap('10:13', 0), snap('10:28', 60), snap('10:43', 120), snap('10:58', 120, '10:55')])).toBe(12)
  })
})

describe('combineSitting', () => {
  const now = madrid('2026-11-16', '11:00')
  const ms = (hhmm: string) => madrid('2026-11-16', hhmm).getTime()
  const src = (since: string, until: string, brk: string | null = null) => ({ since: ms(since), until: ms(until), brk: brk ? ms(brk) : null })

  it('una fuente atrasada no acorta la racha', () => {
    expect(combineSitting([src('09:30', '11:00'), src('09:30', '10:20')], [], now, 60)).toBe(90)
  })
  it('manda el descanso más reciente de cualquiera, también del GPS', () => {
    expect(combineSitting([src('09:00', '11:00', '10:00'), src('09:00', '10:30', '10:20')], [], now, 60)).toBe(40)
    expect(combineSitting([src('09:00', '11:00', '10:00')], [ms('10:45')], now, 60)).toBe(15)
  })
  it('un movimiento GPS anterior a lo observado no alarga la racha', () => {
    expect(combineSitting([src('10:00', '11:00')], [ms('08:00')], now, 60)).toBe(60)
  })
  it('solo GPS: nunca afirma que sigas sentado', () => {
    expect(combineSitting([null, null], [ms('10:30')], now, 60)).toBe(0)
    expect(combineSitting([null, null], [ms('09:00')], now, 60)).toBeNull()
    expect(combineSitting([null, null], [], now, 60)).toBeNull()
  })
})

describe('variables menos obvias', () => {
  const now = madrid('2026-11-16', '11:00')
  const ms = (hhmm: string) => madrid('2026-11-16', hhmm).getTime()
  const iso = (hhmm: string) => madrid('2026-11-16', hhmm).toISOString()

  it('despertar o acabar un entreno corta la racha', () => {
    const watch = { since: ms('07:30'), until: ms('11:00'), brk: null }
    expect(combineSitting([watch], [ms('09:30'), null], now, 60)).toBe(90)
    expect(workoutEnd([{ started_at: iso('09:00'), duration_min: 60 }, { started_at: iso('12:00'), duration_min: 30 }], now)).toBe(ms('10:00'))
    expect(workoutEnd([{ started_at: iso('10:30'), duration_min: 60 }], now)).toBe(ms('11:00'))
    expect(workoutEnd([], now)).toBeNull()
  })
  it('conducir: motion de coche o velocidad de vehículo, y solo con un punto reciente', () => {
    expect(isDriving({ t: iso('10:55'), motion: 'driving', speed: 0 }, now)).toBe(true)
    expect(isDriving({ t: iso('10:55'), motion: null, speed: 20 }, now)).toBe(true)
    expect(isDriving({ t: iso('10:55'), motion: 'walking', speed: 1.4 }, now)).toBe(false)
    expect(isDriving({ t: iso('10:30'), motion: 'driving', speed: 20 }, now)).toBe(false)
    expect(isDriving(undefined, now)).toBe(false)
    expect(MOVING_MOTIONS).not.toContain('driving')
  })
})

describe('entrenos', () => {
  const ms = (hhmm: string) => madrid('2026-11-16', hhmm).getTime()

  it('workoutRecent: en curso o terminado hace menos de 1 h', () => {
    const now = madrid('2026-11-16', '12:00')
    const w = (hhmm: string, dur: number | null) => ({ started_at: new Date(ms(hhmm)).toISOString(), duration_min: dur })
    expect(workoutRecent([w('10:30', 45)], now)).toBe(true) // acabó 11:15
    expect(workoutRecent([w('11:45', 60)], now)).toBe(true) // en curso
    expect(workoutRecent([w('09:00', 60)], now)).toBe(false) // acabó 10:00
    expect(workoutRecent([w('12:30', 30)], now)).toBe(false) // futuro
    expect(workoutRecent([w('11:30', null)], now)).toBe(true)
  })
})

describe('pcSource (agente del ordenador)', () => {
  // Mañana real del 1 dic: uso 10:44-11:01, 11:07-11:33, vídeo 11:39-11:40, 11:41-12:04 y 12:33-12:37.
  const at = (hhmm: string) => new Date(`2026-12-01T${hhmm}:00`).getTime()
  const day = (until: string): PcSpan[] =>
    (
      [
        ['on', '10:44', '12:43'],
        ['active', '10:44', '11:01'],
        ['active', '11:07', '11:33'],
        ['media', '11:39', '11:40'],
        ['active', '11:41', '12:04'],
        ['active', '12:33', '12:37'],
      ] as const
    )
      .map(([kind, a, b]) => ({ kind, start: at(a), end: Math.min(at(b), at(until)) }))
      .filter((s) => s.start < at(until))
  const now = (hhmm: string) => new Date(at(hhmm))
  const mins = (spans: PcSpan[], n: Date) => combineSitting([pcSource(spans, n)], [], n, 60)

  it('cuenta desde el último descanso de 5 min o más', () => {
    expect(mins(day('11:30'), now('11:30'))).toBe(23)
    // 11:33 → 11:39 son 6 min sin tocarlo: la racha empieza en el vídeo de las 11:39.
    expect(mins(day('12:00'), now('12:00'))).toBe(21)
  })

  it('equipo encendido pero sin uso: estás fuera de la mesa', () => {
    expect(mins(day('12:20'), now('12:20'))).toBe(0)
    expect(mins(day('12:43'), now('12:46'))).toBe(0)
  })

  it('sin datos recientes del agente no opina', () => {
    expect(mins(day('12:43'), now('13:10'))).toBeNull()
    expect(mins([], now('12:00'))).toBeNull()
  })

  it('un hueco sin pasos en el reloj no es un descanso; sin datos del reloj o con pasos, sí', () => {
    const watch = (n: number, until = '12:30') => ({ from: at('10:00'), until: at(until), buckets: [{ s: at('11:30'), e: at('11:45'), n: 200 }, { s: at('12:00'), e: at('12:30'), n }] })
    const run = (w: ReturnType<typeof watch>) => combineSitting([pcSource(day('12:20'), now('12:20'), w)], [], now('12:20'), 60)
    expect(run(watch(10))).toBe(41) // 12:04-12:20 quieto: la racha sigue desde las 11:39
    expect(run(watch(200))).toBe(0)
    expect(run(watch(10, '12:10'))).toBe(0) // el reloj aún no cubre todo el hueco
  })
})

describe('mutedBySleep', () => {
  const at = (evening_summary_time: string) => ({ ...S, target_bed: '23:30', target_wake: '07:30', evening_summary_time })
  it('la rutina de sueño nunca se calla; lo demás, sí', () => {
    expect(mutedBySleep('bedtime_late', at('21:30'))).toBe(false)
    expect(mutedBySleep('stand_up', at('21:30'))).toBe(true)
  })
  it('el resumen solo se calla si lo has puesto a una hora en la que duermes', () => {
    // 23:00: dentro del margen previo o de la hora adelantada por deuda, pero antes de dormir.
    expect(mutedBySleep('evening_summary', at('21:30'))).toBe(false)
    expect(mutedBySleep('evening_summary', at('23:00'))).toBe(false)
    expect(mutedBySleep('evening_summary', at('23:45'))).toBe(true)
  })
})
