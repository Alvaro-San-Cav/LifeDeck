// Menú: avisos del día que no son tuyos pero te afectan — festivo, aire malo, polen alto. Nada si no hay nada.
import { addDays } from '../../lib/dates'
import { useToday } from '../calendar/useToday'
import { useAir, useHereCoords, useHolidaysFor } from './api'
import { POLLEN_LABEL, aqiBad, aqiLabel, holidayOn, topPollen } from './extras'

export function DayNotes() {
  const today = useToday()
  const tomorrow = addDays(today, 1)
  const here = useHereCoords()
  const holidays = useHolidaysFor([today, tomorrow])
  const air = useAir(here, today, today, today).data
  const hToday = holidayOn(holidays, today)
  const hTomorrow = holidayOn(holidays, tomorrow)
  const aqi = air?.now?.aqi ?? null
  const pollen = topPollen(air?.days[0]?.pollen ?? {})

  const notes: { text: string; tone: string }[] = []
  if (hToday) notes.push({ text: `Hoy festivo · ${hToday.name}`, tone: 'text-accent-2' })
  else if (hTomorrow) notes.push({ text: `Mañana festivo · ${hTomorrow.name}`, tone: 'text-accent-2' })
  if (aqiBad(aqi)) notes.push({ text: `Aire ${aqiLabel(aqi)} (${Math.round(aqi!)})`, tone: 'text-warning' })
  if (pollen) notes.push({ text: `Polen ${pollen.level} · ${POLLEN_LABEL[pollen.kind]}`, tone: pollen.level === 'alto' ? 'text-warning' : 'text-muted' })
  if (!notes.length) return null

  return (
    <ul className="hud -mt-1 mb-3 flex flex-wrap gap-x-3 gap-y-1 text-[9.5px] uppercase" aria-label="Avisos del día">
      {notes.map((n) => (
        <li key={n.text} className={n.tone}>
          ◆ {n.text}
        </li>
      ))}
    </ul>
  )
}
