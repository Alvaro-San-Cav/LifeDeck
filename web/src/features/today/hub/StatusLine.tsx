import { useIsFetching } from '@tanstack/react-query'
import { cx } from '../../../components/ui'
import { useOnline } from '../../pwa/useOnline'
import { WeatherNow } from '../../weather/WeatherNow'
import { statusClock } from './logic'
import { useNow } from './useNow'

/** Línea de estado del hub: red, sincronización y reloj. */
export function StatusLine() {
  const online = useOnline()
  const fetching = useIsFetching()
  const now = useNow()
  return (
    <p className="hud mb-2 flex h-5 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[9.5px] text-subtle" aria-label="Estado del sistema">
      <span aria-hidden className={cx('status-dot', !online && 'is-off')} />
      <span>{online ? 'NET:ONLINE' : 'NET:OFFLINE'}</span>
      <span aria-hidden>·</span>
      <span aria-live="polite">{fetching > 0 ? 'SYNC…' : 'SYNC:OK'}</span>
      <span aria-hidden>·</span>
      <time className="tabular-nums" dateTime={now.toISOString()}>
        {statusClock(now)}
      </time>
      <WeatherNow />
    </p>
  )
}
