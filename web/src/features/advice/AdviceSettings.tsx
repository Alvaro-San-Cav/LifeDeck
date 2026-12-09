// Ajustes de los avisos «según tus datos» (los manda la Edge Function nudges; columnas de 0063_advice_alerts.sql).
import { CloudSun, Sunrise } from 'lucide-react'
import { Group, Row, Toggle } from '../../components/ui'
import { useSleepSettings, useUpdateSleepSettings } from '../sleep/api'
import { Tile } from '../settings/Tile'

export function AdviceSettings() {
  const { data } = useSleepSettings()
  const update = useUpdateSleepSettings()
  const footer = update.error ? (
    <span role="alert" className="text-danger">
      No se ha podido guardar. Inténtalo de nuevo.
    </span>
  ) : (
    'Aire y polen de tu casa y lluvia próxima, como mucho tres al día y nunca mientras duermes. El resumen llega al levantarte. Necesita los avisos activados en este dispositivo.'
  )
  return (
    <Group title="Avisos según tus datos" footer={footer}>
      <Row
        icon={
          <Tile color="blue">
            <CloudSun size={17} strokeWidth={2.25} />
          </Tile>
        }
        label="Aire, polen y lluvia"
        detail="Cuando pase algo y qué hacer"
        trailing={<Toggle label="Avisos de aire, polen y lluvia" checked={data?.advice_alert ?? true} disabled={!data} onChange={(v) => update.mutate({ advice_alert: v })} />}
      />
      <Row
        icon={
          <Tile color="orange">
            <Sunrise size={17} strokeWidth={2.25} />
          </Tile>
        }
        label="Resumen de la mañana"
        detail="Tiempo, aire, sueño y qué vigilar"
        trailing={<Toggle label="Resumen de la mañana" checked={data?.morning_brief ?? true} disabled={!data} onChange={(v) => update.mutate({ morning_brief: v })} />}
      />
    </Group>
  )
}
