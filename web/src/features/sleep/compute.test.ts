import {
  bedDateFor,
  bedTimestamp,
  circularDiff,
  circularMeanMinutes,
  circularStdMinutes,
  consistencyScore,
  dateRange,
  durationMin,
  formatDeviation,
  formatDuration,
  formatHHMM,
  minutesOfDay,
  nightDurationMin,
  parseHHMM,
  primaryAction,
  sleepDebtMin,
  sleepStats,
  timeOf,
  wakeDateFor,
  wakeDeviationMin,
  wakeTimestamp,
} from './compute'
import type { SleepLog } from './types'

/** ISO de una hora local del dispositivo (los cálculos usan la hora local). */
function local(date: string, hhmm: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  return new Date(y, m - 1, d, h, mi).toISOString()
}

function log(date: string, bed: string | null, wake: string | null): SleepLog {
  const prev = (() => {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)
  })()
  return {
    id: date,
    user_id: 'u',
    date,
    bed_at: bed ? local(parseHHMM(bed) >= 720 ? prev : date, bed) : null,
    wake_at: wake ? local(date, wake) : null,
    quality: null,
    note: null,
    updated_at: '',
  }
}

describe('parse/format HH:MM', () => {
  it('parsea con y sin segundos', () => {
    expect(parseHHMM('07:30')).toBe(450)
    expect(parseHHMM('23:59:00')).toBe(1439)
    expect(parseHHMM('00:00')).toBe(0)
  })
  it('formatea normalizando fuera de rango', () => {
    expect(formatHHMM(450)).toBe('07:30')
    expect(formatHHMM(1440 + 5)).toBe('00:05')
    expect(formatHHMM(-10)).toBe('23:50')
  })
  it('timeOf vacío sin timestamp', () => {
    expect(timeOf(null)).toBe('')
    expect(timeOf(local('2026-11-15', '07:52'))).toBe('07:52')
  })
})

describe('circularDiff', () => {
  it('cruza medianoche por el camino corto', () => {
    expect(circularDiff(10, 1430)).toBe(20) // 00:10 - 23:50
    expect(circularDiff(1430, 10)).toBe(-20)
    expect(circularDiff(480, 450)).toBe(30)
  })
})

describe('durationMin', () => {
  it('calcula a través de medianoche', () => {
    expect(durationMin(local('2026-11-14', '23:30'), local('2026-11-15', '07:15'))).toBe(465)
  })
  it('null si falta un extremo o el orden es imposible', () => {
    expect(durationMin(null, local('2026-11-15', '07:00'))).toBeNull()
    expect(durationMin(local('2026-11-15', '23:00'), undefined)).toBeNull()
    expect(durationMin(local('2026-11-15', '08:00'), local('2026-11-15', '07:00'))).toBeNull()
    expect(durationMin(local('2026-11-13', '08:00'), local('2026-11-15', '07:00'))).toBeNull()
  })
  it('usa tiempo real (DST): la noche del cambio de hora en Madrid, 00:00 -> 08:00 de reloj son 7 h', () => {
    // 23:00Z = 00:00 CET; 06:00Z = 08:00 CEST (cambio el 29-mar-2026 a las 01:00Z).
    expect(durationMin('2026-03-28T23:00:00Z', '2026-03-29T06:00:00Z')).toBe(420)
  })
})

describe('circularMeanMinutes', () => {
  it('23:30 y 00:30 -> 00:00 (no 12:00)', () => {
    expect(circularMeanMinutes([1410, 30])).toBe(0)
  })
  it('23:00, 23:30, 01:00 -> ~23:50', () => {
    const m = circularMeanMinutes([1380, 1410, 60])!
    expect(Math.abs(circularDiff(m, 1430))).toBeLessThanOrEqual(2)
  })
  it('horas de mañana normales', () => {
    expect(circularMeanMinutes([420, 480])).toBe(450)
  })
  it('vacío o totalmente opuesto -> null', () => {
    expect(circularMeanMinutes([])).toBeNull()
    expect(circularMeanMinutes([0, 720])).toBeNull()
  })
})

describe('circularStdMinutes / consistencyScore', () => {
  it('std 0 con horas idénticas, también alrededor de medianoche', () => {
    expect(circularStdMinutes([1430, 1430, 1430])).toBe(0)
    expect(circularStdMinutes([1430, 10])).toBeCloseTo(10, 0)
  })
  it('null con menos de 2 valores', () => {
    expect(circularStdMinutes([450])).toBeNull()
    expect(consistencyScore([450], [])).toBeNull()
  })
  it('100 con horarios fijos; 0 con mucha dispersión', () => {
    expect(consistencyScore([450, 450, 450], [1410, 1410])).toBe(100)
    expect(consistencyScore([300, 600], [1200, 180])).toBe(0)
  })
  it('intermedio y usa solo la serie disponible', () => {
    const s = consistencyScore([420, 480], [])! // std 30 -> 100 * (1 - 30/60) = 50
    expect(s).toBe(50)
  })
  it('el cruce de medianoche no penaliza: 23:50 y 00:10 son consistentes', () => {
    expect(consistencyScore([], [1430, 10, 1430, 10])!).toBeGreaterThan(75)
  })
})

describe('sleepDebtMin', () => {
  it('suma neta frente al objetivo, ignorando noches sin datos', () => {
    expect(sleepDebtMin([420, null, 450], 8)).toBe(60 + 30)
  })
  it('dormir de más compensa y nunca es negativa', () => {
    expect(sleepDebtMin([420, 540], 8)).toBe(0)
    // una noche de 11 h solo descuenta 60 min (no compensa del todo)
    expect(sleepDebtMin([360, 660], 8)).toBe(60)
    expect(sleepDebtMin([600], 8)).toBe(0)
  })
  it('sin ninguna noche con duración es null (dato que falta), no 0', () => {
    expect(sleepDebtMin([], 8)).toBeNull()
    expect(sleepDebtMin([null, null], 8)).toBeNull()
  })
})

describe('wakeDeviationMin / formatDeviation', () => {
  it('+42 min tarde', () => {
    const dev = wakeDeviationMin(local('2026-11-15', '08:12'), '07:30')
    expect(dev).toBe(42)
    expect(formatDeviation(dev)).toEqual({ text: '+42 min tarde', tone: 'warning' })
  })
  it('tono simétrico: >60 min antes o tarde es irregular', () => {
    expect(formatDeviation(-90)?.tone).toBe('danger')
    expect(formatDeviation(90)?.tone).toBe('danger')
    expect(formatDeviation(-45)?.tone).toBe('warning')
  })
  it('antes y en hora', () => {
    expect(formatDeviation(wakeDeviationMin(local('2026-11-15', '07:00'), '07:30'))).toEqual({
      text: '30 min antes',
      tone: 'success',
    })
    expect(formatDeviation(5)?.text).toBe('En hora')
  })
  it('objetivo cerca de medianoche', () => {
    expect(wakeDeviationMin(local('2026-11-15', '00:20'), '23:50:00')).toBe(30)
  })
  it('sin hora -> null', () => {
    expect(wakeDeviationMin(null, '07:30')).toBeNull()
    expect(formatDeviation(null)).toBeNull()
  })
})

describe('formatDuration', () => {
  it('formatos', () => {
    expect(formatDuration(452)).toBe('7 h 32 min')
    expect(formatDuration(45)).toBe('45 min')
    expect(formatDuration(120)).toBe('2 h')
  })
})

describe('fecha de la fila', () => {
  it('levantarse: hoy', () => {
    expect(wakeDateFor(new Date(2026, 10, 15, 7, 50))).toBe('2026-11-15')
  })
  it('acostarse por la noche: mañana; de madrugada: hoy', () => {
    expect(bedDateFor(new Date(2026, 10, 14, 23, 40))).toBe('2026-11-15')
    expect(bedDateFor(new Date(2026, 10, 14, 12, 0))).toBe('2026-11-15')
    expect(bedDateFor(new Date(2026, 10, 15, 0, 30))).toBe('2026-11-15')
    expect(bedDateFor(new Date(2026, 10, 15, 11, 59))).toBe('2026-11-15')
  })
  it('fin de mes y de año', () => {
    expect(bedDateFor(new Date(2026, 11, 31, 23, 0))).toBe('2027-01-01')
  })
})

describe('timestamps al editar', () => {
  it('acostarse ≥12:00 es la víspera, <12:00 el mismo día', () => {
    expect(bedTimestamp('2026-11-15', '23:30')).toBe(local('2026-11-14', '23:30'))
    expect(bedTimestamp('2026-11-15', '00:45')).toBe(local('2026-11-15', '00:45'))
    expect(wakeTimestamp('2026-11-15', '07:10')).toBe(local('2026-11-15', '07:10'))
  })
  it('ida y vuelta conserva la hora de reloj', () => {
    expect(minutesOfDay(bedTimestamp('2026-03-29', '23:15'))).toBe(parseHHMM('23:15'))
    expect(timeOf(wakeTimestamp('2026-03-29', '08:05'))).toBe('08:05')
  })
})

describe('primaryAction', () => {
  it('mañana sin despertar registrado -> wake', () => {
    expect(primaryAction(new Date(2026, 10, 15, 8, 0), { wakeLogged: false, bedLogged: false })).toBe('wake')
    expect(primaryAction(new Date(2026, 10, 15, 8, 0), { wakeLogged: true, bedLogged: false })).toBeNull()
  })
  it('noche/madrugada -> bed', () => {
    expect(primaryAction(new Date(2026, 10, 15, 22, 0), { wakeLogged: true, bedLogged: false })).toBe('bed')
    expect(primaryAction(new Date(2026, 10, 15, 1, 0), { wakeLogged: true, bedLogged: false })).toBe('bed')
    expect(primaryAction(new Date(2026, 10, 15, 22, 0), { wakeLogged: true, bedLogged: true })).toBeNull()
  })
  it('tarde -> ninguno', () => {
    expect(primaryAction(new Date(2026, 10, 15, 16, 0), { wakeLogged: false, bedLogged: false })).toBeNull()
  })
})

describe('sleepStats', () => {
  it('combina medias, duración, consistencia y deuda', () => {
    const logs = [log('2026-11-13', '23:30', '07:30'), log('2026-11-14', '00:30', '07:30'), log('2026-11-15', null, '08:00')]
    const s = sleepStats(logs, 8)
    expect(s.nights).toBe(2)
    expect(s.avgBed).toBe(0)
    expect(s.avgDuration).toBe(450) // (480 + 420) / 2
    expect(s.debt).toBe(60)
    expect(s.consistency).not.toBeNull()
    expect(Math.abs(circularDiff(s.avgWake!, 460))).toBeLessThanOrEqual(1)
  })
  it('cuenta las noches de Garmin sin las dos horas (tiempo en cama del reloj)', () => {
    const garmin = { score: null, total_s: 7 * 3600, awake_s: 1800, deep_s: null, light_s: null, rem_s: null }
    const s = sleepStats([{ ...log('2026-11-15', null, '07:30'), garmin }], 8)
    expect(s.nights).toBe(1)
    expect(s.avgDuration).toBe(450)
    expect(s.debt).toBe(30)
  })
  it('sin datos', () => {
    expect(sleepStats([], 8)).toEqual({ nights: 0, avgWake: null, avgBed: null, avgDuration: null, consistency: null, debt: null })
  })
})

describe('nightDurationMin', () => {
  const garmin = { score: 80, total_s: 25_200, awake_s: 600, deep_s: null, light_s: null, rem_s: null }
  it('usa las horas si están las dos', () => {
    expect(nightDurationMin({ ...log('2026-11-15', '23:30', '07:30'), garmin })).toBe(480)
  })
  it('si falta una hora, usa Garmin (dormido + despierto)', () => {
    expect(nightDurationMin({ ...log('2026-11-15', null, '07:30'), garmin })).toBe(430)
  })
  it('null sin horas ni Garmin', () => {
    expect(nightDurationMin(log('2026-11-15', null, '07:30'))).toBeNull()
    expect(nightDurationMin({ ...log('2026-11-15', null, null), garmin: { ...garmin, total_s: 0 } })).toBeNull()
    expect(nightDurationMin(undefined)).toBeNull()
  })
})

describe('dateRange', () => {
  it('inclusivo', () => {
    expect(dateRange('2026-10-30', '2026-11-02')).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02'])
  })
})
