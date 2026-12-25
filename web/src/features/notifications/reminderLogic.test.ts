import {
  dueDayOffset,
  filterPending,
  findCandidates,
  key,
  localDateTime,
  parseTimeToMinutes,
  reminderPayload,
  shouldReleaseClaim,
  weekdayMon0,
  WINDOW_MINUTES,
  type ReminderHabit,
} from '../../../../supabase/functions/send-reminders/logic.ts'

import { catchUpWindowMin } from '../../../../supabase/functions/_shared/quiet.ts'

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

function habit(over: Partial<ReminderHabit> = {}): ReminderHabit {
  return {
    id: 'h1',
    user_id: 'u1',
    name: 'Beber agua',
    emoji: '💧',
    target_qty: 1,
    days_of_week: ALL_DAYS,
    reminder_time: '08:00:00',
    ...over,
  }
}

describe('parseTimeToMinutes', () => {
  it('acepta HH:MM y HH:MM:SS', () => {
    expect(parseTimeToMinutes('08:30')).toBe(510)
    expect(parseTimeToMinutes('23:59:00')).toBe(1439)
  })
})

describe('dueDayOffset (ventana (now-30, now])', () => {
  it('la ventana es de 30 min (dobla el intervalo del cron)', () => expect(WINDOW_MINUTES).toBe(30))
  it('justo a la hora -> hoy', () => expect(dueDayOffset(480, 480)).toBe(0))
  it('hace 14 min -> hoy', () => expect(dueDayOffset(480, 494)).toBe(0))
  it('hace 20 min (cron con retraso) -> hoy', () => expect(dueDayOffset(480, 500)).toBe(0))
  it('hace 29 min -> hoy', () => expect(dueDayOffset(480, 509)).toBe(0))
  it('hace 30 min -> fuera', () => expect(dueDayOffset(480, 510)).toBeNull())
  it('en el futuro -> fuera', () => expect(dueDayOffset(481, 480)).toBeNull())
  it('cruce de medianoche: 23:55 a las 00:05 -> ayer', () => expect(dueDayOffset(1435, 5)).toBe(1))
  it('cruce de medianoche: 23:40 a las 00:05 -> ayer', () => expect(dueDayOffset(1420, 5)).toBe(1))
  it('cruce de medianoche: 23:30 a las 00:05 -> fuera', () => expect(dueDayOffset(1410, 5)).toBeNull())
  it('00:00 a las 00:00 -> hoy', () => expect(dueDayOffset(0, 0)).toBe(0))
})

describe('weekdayMon0', () => {
  it('lunes = 0, domingo = 6', () => {
    expect(weekdayMon0('2026-11-16')).toBe(0) // lunes
    expect(weekdayMon0('2026-11-15')).toBe(6) // domingo
  })
})

describe('localDateTime', () => {
  it('convierte a la zona del usuario', () => {
    const now = new Date('2026-11-15T23:30:00Z')
    expect(localDateTime('Europe/Madrid', now)).toEqual({ date: '2026-11-16', minutes: 30 })
    expect(localDateTime('America/New_York', now)).toEqual({ date: '2026-11-15', minutes: 18 * 60 + 30 })
  })
})

describe('findCandidates', () => {
  const tz = new Map([['u1', 'Europe/Madrid']])

  it('incluye el hábito en ventana y programado hoy', () => {
    // 07:05Z = 08:05 Madrid (invierno), domingo 2026-11-15
    const res = findCandidates([habit()], tz, new Date('2026-11-15T07:05:00Z'))
    expect(res).toEqual([{ habit: habit(), date: '2026-11-15', today: '2026-11-15' }])
  })

  it('excluye si no está programado ese día', () => {
    const res = findCandidates([habit({ days_of_week: [0, 1, 2, 3, 4, 5] })], tz, new Date('2026-11-15T07:05:00Z'))
    expect(res).toEqual([])
  })

  it('un aviso a la hora de levantarse sale al acabar el silencio, y el de anoche como «ayer»', () => {
    const win = (_u: string, min: number) => catchUpWindowMin(min, '23:30', '07:30', WINDOW_MINUTES)
    const at = (id: string, reminder_time: string) => habit({ id, reminder_time })
    const habits = [at('despertar', '07:30'), at('noche', '23:15'), at('tarde', '22:45')]
    // 08:00 en Madrid: primera ejecución fuera del silencio.
    const res = findCandidates(habits, tz, new Date('2026-11-15T07:00:00Z'), win)
    expect(res.map((c) => [c.habit.id, c.date])).toEqual([['despertar', '2026-11-15'], ['noche', '2026-11-14']])
    // 09:00: ya no.
    expect(findCandidates(habits, tz, new Date('2026-11-15T08:00:00Z'), win)).toEqual([])
  })

  it('no avisa de una hora anterior al alta del hábito', () => {
    const win = (_u: string, min: number) => catchUpWindowMin(min, '23:30', '07:30', WINDOW_MINUTES)
    // Creado a las 23:50 del 14 (hora de Madrid); a las 08:00 se rescata lo de anoche.
    const created_at = '2026-11-14T22:50:00Z'
    const habits = [habit({ id: 'antes', reminder_time: '23:15', created_at }), habit({ id: 'despues', reminder_time: '07:30', created_at }), habit({ id: 'viejo', reminder_time: '23:15', created_at: '2026-11-01T10:00:00Z' })]
    const res = findCandidates(habits, tz, new Date('2026-11-15T07:00:00Z'), win)
    expect(res.map((c) => c.habit.id)).toEqual(['despues', 'viejo'])
  })

  it('excluye fuera de ventana', () => {
    expect(findCandidates([habit()], tz, new Date('2026-11-15T07:30:00Z'))).toEqual([])
  })

  it('incluye si el cron llega tarde (08:20 local para un aviso de 08:00)', () => {
    expect(findCandidates([habit()], tz, new Date('2026-11-15T07:20:00Z'))).toHaveLength(1)
  })

  it('cruce de medianoche usa la fecha de ayer (y su día de semana)', () => {
    // 23:05Z domingo = 00:05 lunes Madrid; recordatorio 23:55 del domingo
    const h = habit({ reminder_time: '23:55', days_of_week: [6] })
    expect(findCandidates([h], tz, new Date('2026-11-15T23:05:00Z'))).toEqual([{ habit: h, date: '2026-11-15', today: '2026-11-16' }])
  })

  it('usa la zona por defecto si falta el perfil o la tz es inválida', () => {
    const now = new Date('2026-11-15T07:05:00Z')
    expect(findCandidates([habit({ user_id: 'otro' })], tz, now)).toHaveLength(1)
    expect(findCandidates([habit()], new Map([['u1', 'No/Existe']]), now)).toHaveLength(1)
  })
})

describe('filterPending', () => {
  const c = { habit: habit({ target_qty: 8 }), date: '2026-11-15' }

  it('mantiene si no hay log o no llega al objetivo', () => {
    expect(filterPending([c], new Map(), new Set())).toEqual([c])
    expect(filterPending([c], new Map([[key('h1', '2026-11-15'), 7]]), new Set())).toEqual([c])
  })
  it('quita si está completado', () => {
    expect(filterPending([c], new Map([[key('h1', '2026-11-15'), 8]]), new Set())).toEqual([])
  })
  it('quita si ya se envió', () => {
    expect(filterPending([c], new Map(), new Set([key('h1', '2026-11-15')]))).toEqual([])
  })
})

describe('reminderPayload', () => {
  it('usa sólo el nombre, con url y tag', () => {
    expect(reminderPayload(habit())).toEqual({
      title: 'LifeDeck',
      body: 'Beber agua — aún no lo has hecho hoy',
      url: '/',
      tag: 'h1',
    })
  })
  it('ignora la clave de icono guardada en emoji', () => {
    expect(reminderPayload(habit({ emoji: 'water' })).body).toBe('Beber agua — aún no lo has hecho hoy')
  })
  it('cantidad con progreso parcial: cuánto llevas', () => {
    const h = habit({ type: 'quantity', target_qty: 8, unit: 'vasos' })
    expect(reminderPayload(h, { date: '2026-11-15', today: '2026-11-15', value: 3 }).body).toBe(
      'Beber agua — llevas 3 de 8 vasos hoy',
    )
    expect(reminderPayload(h, { value: 0 }).body).toBe('Beber agua — aún no lo has hecho hoy')
  })
  it('tras cruzar la medianoche dice "ayer"', () => {
    expect(reminderPayload(habit(), { date: '2026-11-15', today: '2026-11-16' }).body).toBe(
      'Beber agua — aún no lo has hecho ayer',
    )
  })
})

describe('shouldReleaseClaim', () => {
  it('libera si todo falló por errores transitorios', () => {
    expect(shouldReleaseClaim([{ ok: false, status: 500 }, { ok: false }])).toBe(true)
  })
  it('no libera si alguno llegó, si hay suscripciones caducadas o si no hubo envíos', () => {
    expect(shouldReleaseClaim([{ ok: true }, { ok: false, status: 503 }])).toBe(false)
    expect(shouldReleaseClaim([{ ok: false, status: 410 }, { ok: false, status: 500 }])).toBe(false)
    expect(shouldReleaseClaim([])).toBe(false)
  })
})
