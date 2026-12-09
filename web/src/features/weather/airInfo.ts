// Qué significa cada nivel del índice europeo (EAQI) y cada contaminante, y qué implica para ti. Textos generales
// basados en las recomendaciones de la Agencia Europea de Medio Ambiente; no son consejo médico.
import type { Pollutant } from './extras'

export interface LevelInfo {
  /** Rango del índice que cubre el nivel. */
  range: string
  meaning: string
  sport: string
  windows: string
  sensitive: string
}

/** Quién nota antes la mala calidad del aire. */
export const SENSITIVE_WHO = 'asma, alergia, problemas de corazón o pulmón, niños y mayores'

/** Mismo orden que AQI_LEVELS: bueno, aceptable, moderado, malo, muy malo, extremo. */
export const LEVEL_INFO: readonly LevelInfo[] = [
  {
    range: '0–20',
    meaning: 'El aire está limpio. No tiene ningún efecto apreciable.',
    sport: 'Entrena fuera sin límites.',
    windows: 'Buen momento para ventilar a fondo.',
    sensitive: 'Sin precauciones.',
  },
  {
    range: '21–40',
    meaning: 'El aire es aceptable. Casi nadie nota nada.',
    sport: 'Entrena fuera con normalidad.',
    windows: 'Ventila cuando quieras.',
    sensitive: 'Normalidad; las personas muy sensibles podrían notar algo en esfuerzos largos.',
  },
  {
    range: '41–60',
    meaning: 'Hay contaminación apreciable. A la mayoría no le afecta, a los sensibles puede.',
    sport: 'Puedes entrenar fuera; si toses o te pica la garganta, baja la intensidad.',
    windows: 'Ventila, mejor fuera de las horas de más tráfico.',
    sensitive: 'Evita esfuerzos intensos al aire libre si notas síntomas.',
  },
  {
    range: '61–80',
    meaning: 'El aire es malo. Puede irritar ojos y garganta y hacer toser, sobre todo con esfuerzo.',
    sport: 'Mejor dentro; fuera, suave y corto.',
    windows: 'Ventila poco rato (3–5 minutos) y cierra.',
    sensitive: 'Reduce la actividad fuera y ten a mano tu medicación si la usas.',
  },
  {
    range: '81–100',
    meaning: 'El aire es muy malo. Es probable notar molestias aunque no tengas ningún problema de salud.',
    sport: 'No hagas deporte intenso fuera.',
    windows: 'Cerradas salvo una ventilación muy corta.',
    sensitive: 'Quédate dentro en lo posible.',
  },
  {
    range: 'más de 100',
    meaning: 'Episodio extremo: afecta a todo el mundo.',
    sport: 'Nada de ejercicio al aire libre.',
    windows: 'Cerradas; ventila solo cuando baje.',
    sensitive: 'No salgas si no es imprescindible; si te cuesta respirar, consulta a un médico.',
  },
]

export interface PollutantInfo {
  name: string
  source: string
  effect: string
}

export const POLLUTANT_INFO: Record<Pollutant, PollutantInfo> = {
  pm2_5: {
    name: 'Partículas finas (PM2.5)',
    source: 'Tráfico, calefacciones, humo y polvo muy fino.',
    effect: 'Llegan al fondo del pulmón y a la sangre; son las que más pesan en la salud. Una mascarilla FFP2 las filtra.',
  },
  pm10: {
    name: 'Partículas (PM10)',
    source: 'Polvo de calle y obras, desgaste de frenos y neumáticos, calima.',
    effect: 'Se quedan en nariz, garganta y bronquios: tos e irritación.',
  },
  ozone: {
    name: 'Ozono (O₃)',
    source: 'Se forma con sol y calor a partir de otros contaminantes; sube de mediodía a la tarde.',
    effect: 'Irrita las vías respiratorias y reduce el rendimiento al hacer ejercicio. La mascarilla no lo filtra.',
  },
  nitrogen_dioxide: {
    name: 'Dióxido de nitrógeno (NO₂)',
    source: 'Sobre todo motores diésel y gasolina; alto en avenidas y en horas punta.',
    effect: 'Inflama las vías respiratorias y empeora el asma.',
  },
}

const H = 3_600_000

/** La mejor hora de las próximas 24 para salir o ventilar: solo si mejora al menos 10 puntos lo de ahora. */
export function bestHour(hours: readonly { t: number; aqi: number }[], now: number, current: number | null): { t: number; aqi: number } | null {
  if (current === null) return null
  let best: { t: number; aqi: number } | null = null
  for (const h of hours) {
    if (h.t <= now || h.t > now + 24 * H) continue
    if (!best || h.aqi < best.aqi) best = h
  }
  return best && current - best.aqi >= 10 ? best : null
}
