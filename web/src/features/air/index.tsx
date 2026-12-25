// Aire: el SONOFF AirGuard de la habitación, leído de eWeLink. Estando en casa (lugar «Casa» del Mapa) se asume que
// estás en la habitación, así que ese aire es el tuyo; fuera de casa es solo el de la habitación.
import { Wind } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Kpi, Panel } from '../../components/media'
import { Button, Column, Columns, EmptyState, Page, Segmented } from '../../components/ui'
import { addDays, todayLocal } from '../../lib/dates'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useLocationRange, usePlaces } from '../map/api'
import { useSleepLogs } from '../sleep/api'
import { useGarminDaily } from '../training/api'
import { useIntake } from '../intake/api'
import { usePcSessions } from '../pc/api'
import { useNow } from '../today/hub/useNow'
import {
  airNights,
  dailyExposure,
  fillDays,
  fmtHum,
  fmtMin,
  fmtPpm,
  fmtTemp,
  gaps,
  homesOf,
  hourProfile,
  humidityVerdict,
  presenceAt,
  primaryDevice,
  summarize,
  ventilations,
  CO2_STUFFY,
  HUM_HIGH,
  HUM_LOW,
  TEMP_SLEEP_HI,
  TEMP_SLEEP_LO,

  type Presence,
} from './analysis'
import { stepFor, useAirLatest, useAirRange, useAirStatus, useOutdoor } from './api'
import { AirChart, BandBar, DayCo2Bars, HourProfile, type Span } from './charts'
import { errorText } from './format'
import { AdvicePanel } from '../advice/AdvicePanel'
import { ROOM_KEYS } from '../advice/keys'
import { cityAir, inOut, outdoorAt, ventAdvice } from './outdoor'
import { Connect, DevicePanel, InOutPanel, NightsPanel, NowCard, VentCard } from './parts'
import { IdealTempPanel, RoomPanel, SleepRoomPanel, WorkPanel } from './insightParts'
import { heatLoss, median, mouldRisk, nightCooling, nightVentilation } from './room'
import { fullNights, idealTemp, sleepSplits } from './sleepCross'
import { workBands } from './work'
import { heatGrid } from './correlate'
import { CrossPanel, HeatPanel } from './crossParts'
import { useJournal } from '../journal/api'

const H = 3_600_000
type Range = '24h' | '7d' | '30d' | '90d'
const RANGES: readonly { value: Range; label: string }[] = [
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 días' },
  { value: '30d', label: '30 días' },
  { value: '90d', label: '90 días' },
]
const HOURS: Record<Range, number> = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30, '90d': 24 * 90 }

const NOTICE: Record<string, { tone: 'success' | 'warning' | 'danger'; text: string }> = {
  ok: { tone: 'success', text: 'eWeLink conectado. Primera medida guardada: a partir de ahora se mide sola cada minuto.' },
  no_devices: { tone: 'warning', text: 'Conectado, pero tu cuenta eWeLink no tiene ningún monitor de aire. Añádelo en la app eWeLink.' },
  denied: { tone: 'warning', text: 'Has cancelado el permiso en eWeLink. No se ha conectado nada.' },
  invalid: { tone: 'danger', text: 'El enlace de vuelta no era válido (¿otra pestaña?). Vuelve a pulsar «Conectar».' },
  error: { tone: 'danger', text: 'eWeLink no aceptó la conexión. Revisa la app de desarrollador y vuelve a intentarlo.' },
  not_configured: { tone: 'warning', text: 'Faltan las claves de eWeLink en el servidor (mira los pasos abajo).' },
}

/** Lee y limpia ?ewelink= de la URL (vuelta de la autorización). */
function useReturnNotice() {
  const [code] = useState(() => new URLSearchParams(window.location.search).get('ewelink'))
  useEffect(() => {
    if (!code) return
    const url = new URL(window.location.href)
    url.searchParams.delete('ewelink')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  }, [code])
  return code ? (NOTICE[code] ?? NOTICE.error) : null
}

const TONE = { success: 'text-success', warning: 'text-warning', danger: 'text-danger' } as const

// Columnas de escritorio dentro de la pila del móvil: cada bloque y cada columna siguen siendo una pila con el mismo
// hueco (gap-4), así que en móvil el espaciado no cambia. Una columna sin nada que pintar desaparece (empty:hidden) y
// no deja un hueco de más.
const BLOCK = 'flex flex-col gap-4'
const COL = 'flex flex-col gap-4 empty:hidden'

/** Separación mínima entre puntos de ubicación para la presencia en casa (s). */
const PRESENCE_STEP_S = 600
const NIGHT_PRESENCE_STEP_S = 1800

export function AirPage() {
  const now = useNow().getTime()
  const today = todayLocal(undefined, new Date(now))
  const notice = useReturnNotice()
  const [range, setRange] = useState<Range>('24h')
  const [pick, setPick] = useState<string | null>(null)

  const status = useAirStatus()
  const st = status.data
  const latestQ = useAirLatest()

  // Ventana elegida (fina) y 30 días a 15 min para horas y días (salen de la consulta de 90 días de las noches).
  const hours = HOURS[range]
  const step = stepFor(hours)
  // Redondeo al minuto (o al tramo) para que la clave de la consulta no cambie en cada render.
  const to = Math.ceil(now / (step * 1000)) * step * 1000
  const from = to - hours * H
  const rangeQ = useAirRange(from, to, step)
  const LONG_STEP = 900
  const longTo = Math.ceil(now / (LONG_STEP * 1000)) * LONG_STEP * 1000
  const longFrom = longTo - 30 * 24 * H
  // 90 días para las noches (cruces con el sueño y temperatura ideal). Los 30 días son su tramo final (mismo fin y
  // mismos tramos de 15 min), así que no se piden aparte.
  const sleepFrom = longTo - 90 * 24 * H
  const sleepQ = useAirRange(sleepFrom, longTo, LONG_STEP)
  // Fuera (outdoor_hourly): cubre la ventana elegida y los 90 días de las noches.
  const outQ = useOutdoor(Math.min(from, sleepFrom), to)
  const outdoor = useMemo(() => outQ.data ?? [], [outQ.data])

  const places = usePlaces().data
  const homes = useMemo(() => homesOf(places ?? []), [places])
  const locDays = Math.max(31, Math.ceil(hours / 24) + 1)
  // Solo para saber si estabas en casa: un punto cada 10 min basta. Con uno por minuto (31 días) la consulta pasaba
  // de los 8 s del servidor, fallaba y la página no sabía si estabas en casa.
  const points = useLocationRange(today, locDays, PRESENCE_STEP_S).data
  // Las noches cubren 90 días: para saber cuáles dormiste fuera basta un punto cada 30 min.
  const nightPoints = useLocationRange(today, 92, NIGHT_PRESENCE_STEP_S).data
  const logs = useSleepLogs({ from: addDays(today, -91), to: today }).data
  const daily = useGarminDaily(today, 92).data
  const intake = useIntake().data
  // 92 días, como el sueño y Garmin: con el alcance por defecto las noches de más de 45 días no tendrían ordenador que
  // mirar y nunca se excluirían por «ordenador hasta tarde».
  const pc = usePcSessions(92).data
  const journal = useJournal({ from: addDays(today, -91), to: today }).data

  const allRows = useMemo(() => rangeQ.data ?? [], [rangeQ.data])
  const allSleep = useMemo(() => sleepQ.data ?? [], [sleepQ.data])
  const allLong = useMemo(() => allSleep.filter((r) => r.t >= longFrom), [allSleep, longFrom])
  const deviceIds = useMemo(() => [...new Set([...allLong, ...allRows].map((r) => r.device))], [allLong, allRows])
  const device = pick && deviceIds.includes(pick) ? pick : primaryDevice(allLong.length ? allLong : allRows)
  const rows = useMemo(() => allRows.filter((r) => r.device === device), [allRows, device])
  const longRows = useMemo(() => allLong.filter((r) => r.device === device), [allLong, device])
  const sleepRows = useMemo(() => allSleep.filter((r) => r.device === device), [allSleep, device])

  const presence = useMemo(() => presenceAt(points ?? [], homes, rows.map((r) => r.t)), [points, homes, rows])
  const longPresence = useMemo(() => presenceAt(points ?? [], homes, longRows.map((r) => r.t)), [points, homes, longRows])
  const presenceNow: Presence = useMemo(() => presenceAt(points ?? [], homes, [now])[0], [points, homes, now])

  const latest = (latestQ.data ?? []).find((l) => l.device_id === device) ?? latestQ.data?.[0] ?? null
  const devInfo = st?.devices.find((d) => d.id === (latest?.device_id ?? device)) ?? null
  const nameOf = (id: string) => st?.devices.find((d) => d.id === id)?.name ?? id

  // Aire estando en casa (= el que respiras) en la ventana elegida.
  const homeRows = useMemo(() => rows.filter((_, i) => presence[i] === 'home'), [rows, presence])
  const knowPresence = homes.length > 0
  const sumHome = useMemo(() => summarize(knowPresence ? homeRows : rows, step), [knowPresence, homeRows, rows, step])
  const sumAll = useMemo(() => summarize(rows, step), [rows, step])
  // Con el periodo aún cargando (o sin poder cargarlo) no hay filas, pero eso no es un hueco del monitor.
  const rangeReady = rangeQ.data !== undefined
  const holes = useMemo(() => (rangeReady ? gaps(rows, from, Math.min(to, now), Math.max(15, (2 * step) / 60)) : []), [rangeReady, rows, from, to, now, step])
  const holeMin = holes.reduce((s, g) => s + (g.to - g.from) / 60_000, 0)

  // Todas las noches (la lista las enseña, también las de fuera) y solo las de casa para todo lo que se calcula.
  const allNights = useMemo(() => airNights(sleepRows, LONG_STEP, logs ?? [], { points: nightPoints ?? [], homes }), [sleepRows, logs, nightPoints, homes])
  const nights = useMemo(() => allNights.filter((n) => !n.away), [allNights])
  const nightSpans: Span[] = useMemo(
    () =>
      (logs ?? [])
        .filter((l) => l.bed_at && l.wake_at)
        .map((l) => ({ from: Date.parse(l.bed_at!), to: Date.parse(l.wake_at!) }))
        .filter((s) => s.to > from && s.from < to),
    [logs, from, to],
  )
  const full = useMemo(() => fullNights(nights, logs ?? [], daily ?? [], intake ?? [], pc ?? []), [nights, logs, daily, intake, pc])
  const cross = useMemo(() => sleepSplits(full), [full])
  const ideal = useMemo(() => idealTemp(full), [full])
  const nightVents = useMemo(() => nightVentilation(sleepRows, LONG_STEP, nights), [sleepRows, nights])
  const fresh = useMemo(() => median(nightVents.map((v) => v.freshLs)), [nightVents])
  const loss = useMemo(() => heatLoss(nightCooling(sleepRows, nights, outdoor)), [sleepRows, nights, outdoor])
  const mould = useMemo(() => mouldRisk(longRows, outdoor, LONG_STEP), [longRows, outdoor])
  const work = useMemo(() => workBands(longRows, longPresence, pc ?? [], LONG_STEP), [longRows, longPresence, pc])
  const hum = useMemo(() => humidityVerdict(nights), [nights])
  const days = useMemo(() => fillDays(dailyExposure(longRows, longPresence, LONG_STEP)), [longRows, longPresence])
  const profile = useMemo(() => hourProfile(longRows, LONG_STEP, (i) => !knowPresence || longPresence[i] === 'home'), [longRows, longPresence, knowPresence])
  // Ventilaciones: con datos finos (ventana de 24 h o 7 días).
  const vents = useMemo(() => (step <= 300 ? ventilations(rows) : []), [rows, step])
  const heat = useMemo(() => heatGrid(longRows, LONG_STEP, (i) => !knowPresence || longPresence[i] === 'home'), [longRows, longPresence, knowPresence])
  const outRange = useMemo(() => outdoor.filter((h) => h.t >= from && h.t < to), [outdoor, from, to])
  const io = useMemo(() => inOut(rows, outRange, step), [rows, outRange, step])
  const city = useMemo(() => cityAir(outRange), [outRange])
  const overTemp = useMemo(() => outRange.map((h) => ({ t: h.t, v: h.temp })), [outRange])
  const overHum = useMemo(() => outRange.map((h) => ({ t: h.t, v: h.hum })), [outRange])
  const advice = useMemo(
    () => (latest && Date.parse(latest.at) > now - 30 * 60_000 ? ventAdvice({ co2: latest.co2, temp: latest.temp_c, hum: latest.humidity }, outdoorAt(outdoor, now)) : null),
    [latest, outdoor, now],
  )
  const rise = useMemo(() => {
    const r = nights.filter((n) => n.riseRate !== null && n.riseRate > 0).slice(-7)
    return r.length ? r.reduce((s, n) => s + n.riseRate!, 0) / r.length : null
  }, [nights])

  const hasData = (latestQ.data?.length ?? 0) > 0 || allLong.length > 0
  const loading = status.isPending || latestQ.isPending
  // Un fallo al leer no es «aún no hay lecturas»: sin esto se invitaría a conectar eWeLink a quien ya lo tiene.
  const loadFailed = !loading && (latestQ.isError || status.isError)

  return (
    <Page title="Aire" subtitle="CO2 · temperatura · humedad">
      <div className="flex flex-col gap-4">
        {notice && (
          <p role="status" className={`panel cut-sm px-3 py-2.5 text-[13px] ${TONE[notice.tone]}`}>
            {notice.text}
          </p>
        )}

        {isSupabaseConfigured && <AdvicePanel only={ROOM_KEYS} />}

        {!isSupabaseConfigured ? (
          <EmptyState icon={<Wind size={22} />} title="Sin conexión a datos" hint="Configura Supabase para guardar las lecturas del aire." />
        ) : !hasData && loadFailed ? (
          <EmptyState
            icon={<Wind size={22} />}
            title="No se pudieron cargar las lecturas"
            hint="Revisa la conexión e inténtalo de nuevo."
            action={
              <Button
                variant="secondary"
                disabled={latestQ.isFetching || status.isFetching}
                onClick={() => {
                  void latestQ.refetch()
                  void status.refetch()
                }}
              >
                Reintentar
              </Button>
            }
          />
        ) : !hasData ? (
          <EmptyState
            icon={<Wind size={22} />}
            title={loading ? 'Cargando…' : st?.connected ? 'Esperando la primera lectura' : 'Aún no hay lecturas'}
            hint={
              loading
                ? 'Un momento.'
                : st?.connected
                  ? (errorText(st.last_error) ?? 'Se mide cada minuto; en un momento aparecerá aquí.')
                  : 'Conecta tu cuenta eWeLink (abajo) y el monitor empezará a guardar sus medidas.'
            }
          />
        ) : (
          <>
            {/* Escritorio: el periodo y sus gráficas a la izquierda; la lectura de ahora, fija a la derecha mientras se recorren. */}
            <Columns layout="main-side" className={BLOCK}>
              <Column sticky className={`${COL} lg:col-start-2 lg:row-start-1`}>
                <NowCard latest={latest} device={devInfo} presence={presenceNow} now={now} />
                {advice && <VentCard advice={advice} />}
              </Column>
              <Column className={`${COL} lg:col-start-1 lg:row-start-1`}>
                {deviceIds.length > 1 && (
                  <Segmented label="Monitor" value={device ?? deviceIds[0]} options={deviceIds.map((id) => ({ value: id, label: nameOf(id) }))} onChange={setPick} />
                )}

                <Segmented label="Periodo" value={range} options={RANGES} onChange={setRange} />

                <div className="grid grid-cols-3 gap-2">
                  <Kpi
                    k={knowPresence ? 'CO2 en casa' : 'CO2 medio'}
                    v={fmtPpm(sumHome?.co2Avg ?? null)}
                    sub={sumHome?.co2Max != null ? `pico ${fmtPpm(sumHome.co2Max)}` : undefined}
                    tone={sumHome?.co2Avg != null ? (sumHome.co2Avg < 800 ? 'success' : sumHome.co2Avg >= CO2_STUFFY ? 'danger' : undefined) : undefined}
                  />
                  <Kpi
                    k="Sobre 1.000"
                    v={sumHome ? fmtMin(sumHome.bandMin.stuffy + sumHome.bandMin.bad) : '—'}
                    sub={sumHome && sumHome.minutes ? `${Math.round(((sumHome.bandMin.stuffy + sumHome.bandMin.bad) / sumHome.minutes) * 100)} % del tiempo` : undefined}
                  />
                  <Kpi
                    k="Humedad"
                    v={fmtHum(sumHome?.humAvg ?? null)}
                    sub={sumHome?.humMin != null ? `mín. ${fmtHum(sumHome.humMin)}` : undefined}
                    tone={sumHome?.humAvg != null && (sumHome.humAvg < HUM_LOW || sumHome.humAvg > HUM_HIGH) ? 'danger' : undefined}
                  />
                </div>
                {!rangeReady ? (
                  rangeQ.isError ? (
                    <p role="alert" className="-mt-2 flex items-center justify-between gap-2 text-[11px] text-danger">
                      No se pudieron cargar las lecturas de este periodo.
                      <button type="button" className="press hud min-h-11 shrink-0 px-2 text-[11px] text-accent" onClick={() => rangeQ.refetch()}>
                        REINTENTAR
                      </button>
                    </p>
                  ) : (
                    <p className="-mt-2 text-[11px] text-subtle">Cargando las lecturas del periodo…</p>
                  )
                ) : (
                  <p className="-mt-2 text-[11px] text-subtle">
                    {knowPresence
                      ? `Solo cuenta el aire mientras estabas en casa (${fmtMin(sumHome?.minutes ?? 0)} medidos de ${fmtMin(sumAll?.minutes ?? 0)}).`
                      : 'Sin lugar «Casa» en el Mapa: cuenta todo el aire de la habitación, estés o no.'}
                    {holeMin >= 30 && ` Faltan datos ${fmtMin(Math.round(holeMin))} (monitor sin wifi o sin medir): no cuentan como aire bueno ni malo.`}
                  </p>
                )}

                <Panel title="CO2" right={<Legend />}>
                  <AirChart rows={rows} stepS={step} from={from} to={to} metric="co2" height={170} nights={nightSpans} presence={knowPresence ? presence : undefined} pending={!rangeReady} />
                  {sumHome && sumHome.minutes > 0 && (
                    <div className="mt-3">
                      <BandBar bandMin={sumHome.bandMin} />
                    </div>
                  )}
                </Panel>

                <Panel title="Temperatura" right={<span className="text-[11px] text-subtle">franja {TEMP_SLEEP_LO}–{TEMP_SLEEP_HI} °C para dormir · discontinua: fuera</span>}>
                  <AirChart rows={rows} stepS={step} from={from} to={to} metric="temp" height={120} ideal={[TEMP_SLEEP_LO, TEMP_SLEEP_HI]} nights={nightSpans} overlay={overTemp} pending={!rangeReady} />
                  {sumAll && (
                    <p className="mt-2 text-[12px] text-muted">
                      Media {fmtTemp(sumAll.tempAvg)} · entre {fmtTemp(sumAll.tempMin)} y {fmtTemp(sumAll.tempMax)}
                    </p>
                  )}
                </Panel>

                <Panel title="Humedad" right={<span className="text-[11px] text-subtle">franja: {HUM_LOW}–{HUM_HIGH} %</span>}>
                  <AirChart rows={rows} stepS={step} from={from} to={to} metric="hum" height={120} ideal={[HUM_LOW, HUM_HIGH]} nights={nightSpans} overlay={overHum} pending={!rangeReady} />
                  <p className="mt-1 text-[11px] text-subtle">Discontinua: humedad relativa de fuera (a su temperatura; al entrar y calentarse baja, mira «Dentro y fuera»).</p>
                  {sumAll && (sumAll.humLowMin > 0 || sumAll.humHighMin > 0) && (
                    <p className="mt-2 text-[12px] text-muted">
                      {sumAll.humLowMin > 0 && `${fmtMin(sumAll.humLowMin)} por debajo del ${HUM_LOW} %`}
                      {sumAll.humLowMin > 0 && sumAll.humHighMin > 0 && ' · '}
                      {sumAll.humHighMin > 0 && `${fmtMin(sumAll.humHighMin)} por encima del ${HUM_HIGH} %`}
                    </p>
                  )}
                </Panel>

                {rows.some((r) => r.pm25 !== null) && (
                  <Panel title="Partículas PM2.5">
                    <AirChart rows={rows} stepS={step} from={from} to={to} metric="pm25" height={110} ideal={[0, 15]} />
                  </Panel>
                )}

                <InOutPanel io={io} city={city} />
              </Column>
            </Columns>

            {/* Escritorio: las noches (lista larga) junto a lo que se saca de ellas. */}
            <Columns layout="halves" className={BLOCK}>
              <Column className={COL}>
                <NightsPanel nights={allNights} outdoor={outdoor} />
              </Column>
              <Column className={COL}>
                <SleepRoomPanel splits={cross.splits} clean={cross.clean} excluded={cross.excluded} />

                <IdealTempPanel bins={ideal.bins} best={ideal.best} nights={ideal.nights} />

                <Panel title="¿Humidificador?">
                  <p className="text-[13px] text-muted">
                    {hum.verdict === 'unknown'
                      ? `Aún no se sabe: hacen falta 5 noches medidas (llevas ${hum.measured}).`
                      : hum.verdict === 'dry'
                        ? `Sí merece la pena: en el ${Math.round(hum.dryShare * 100)} % de tus noches la humedad media baja del ${HUM_LOW} %.`
                        : hum.verdict === 'humid'
                          ? `No: al revés, en el ${Math.round(hum.humidShare * 100)} % de tus noches pasa del ${HUM_HIGH} %. Ventila más o piensa en un deshumidificador.`
                          : `No hace falta: tus noches están en la franja buena (${hum.measured} noches medidas).`}
                  </p>
                </Panel>
              </Column>
            </Columns>

            {/* Escritorio: cruces en dispersión junto al mapa de calor del CO2. */}
            <Columns layout="halves" className={BLOCK}>
              <Column className={COL}>
                <CrossPanel nights={full} days={days} journal={journal ?? []} daily={daily ?? []} />
              </Column>
              <Column className={COL}>
                <HeatPanel grid={heat} today={today} homeOnly={knowPresence} />
              </Column>
            </Columns>

            {/* Escritorio: patrones del CO2 a la izquierda; la habitación, el teletrabajo y el monitor a la derecha. */}
            <Columns layout="halves" className={BLOCK}>
              <Column className={COL}>
                <Panel title="Ventilación">
                  <div className="flex flex-col gap-1.5 text-[13px] text-muted">
                    {step <= 300 ? (
                      // Sin las lecturas del periodo (cargando o con error) no se afirma que no hubo ventilaciones.
                      !rangeReady ? null : vents.length ? (
                        <ul className="flex flex-col gap-0.5">
                          {vents.slice(-6).reverse().map((v) => (
                            <li key={v.t}>
                              <span className="font-mono tabular text-text">
                                {new Date(v.t).toLocaleString('es-ES', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                              </span>{' '}
                              · de {fmtPpm(v.from)} a {fmtPpm(v.to)} ppm
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>No se ve ninguna ventilación en este periodo (bajada de 200 ppm o más en menos de 20 min).</p>
                      )
                    ) : (
                      <p>Las ventilaciones se ven con 24 h o 7 días.</p>
                    )}
                    {rise !== null && (
                      <p>
                        Con la habitación cerrada el CO2 sube unas <span className="font-mono tabular text-text">{Math.round(rise)} ppm/h</span> al acostarte
                        {rise > 150 ? ': deja la puerta entreabierta o ventila antes de dormir.' : '.'}
                      </p>
                    )}
                  </div>
                </Panel>

                <Panel title="Por horas" right={<span className="text-[11px] text-subtle">{knowPresence ? 'en casa · ' : ''}30 días</span>}>
                  <HourProfile hours={profile} />
                </Panel>

                {knowPresence && days.length > 0 && (
                  <Panel title="Cada día en casa" right={<span className="text-[11px] text-subtle">CO2 medio</span>}>
                    <DayCo2Bars days={days.map((d) => ({ date: d.date, co2: d.air?.co2Avg ?? null, min: d.homeMin }))} />
                  </Panel>
                )}
              </Column>
              <Column className={COL}>
                {!knowPresence && (
                  <p className="panel cut-sm px-3 py-2.5 text-[12px] text-muted">
                    Marca tu casa como lugar «Casa» en el Mapa: así sabré cuándo estás en la habitación y solo contaré el aire que respiras.
                  </p>
                )}

                <RoomPanel vents={nightVents} fresh={fresh} loss={loss} mould={mould} />

                {knowPresence && <WorkPanel bands={work} />}

                {st?.connected && <DevicePanel status={st} now={now} />}
              </Column>
            </Columns>
          </>
        )}

        {isSupabaseConfigured && <Connect status={st} now={now} />}
      </div>
    </Page>
  )
}

function Legend() {
  return (
    <span className="flex items-center gap-2 text-[10px] text-subtle">
      <span className="inline-block h-2 w-3" style={{ background: 'var(--chart-5)' }} aria-hidden /> noche
      <span className="inline-block h-[3px] w-3 bg-subtle" aria-hidden /> fuera de casa
    </span>
  )
}

