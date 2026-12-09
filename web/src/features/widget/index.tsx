// Sección "Widget" de Ajustes. Mantener export WidgetSettings.
import { useEffect, useState, type ReactNode } from 'react'
import { Check, Code, Copy, Download, KeyRound, LayoutGrid, Watch, TriangleAlert } from 'lucide-react'
import { Button, Group, Row } from '../../components/ui'
import { isSupabaseConfigured, supabase as db } from '../../lib/supabase'
import scriptSource from '../../../../scriptable/loader.js?raw'
import garminRelaySource from '../../../../scriptable/garmin-relay.js?raw'
import { Tile } from '../settings/Tile'
import { generateToken, sha256Hex, widgetUrl } from './token'

type Copied = 'url' | 'script' | 'garmin' | null

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** Descarga un texto como archivo (en el iPhone va a Archivos, desde donde Scriptable puede abrirlo). */
function downloadText(name: string, text: string) {
  const href = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }))
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}

function CopiedMark() {
  return (
    <span className="flex items-center gap-1 text-[13px] text-success">
      <Check size={15} strokeWidth={2.5} aria-hidden />
      Copiado
    </span>
  )
}

const LOCK_STEPS: ReactNode[] = [
  <>Abre <b className="font-semibold text-text">Atajos</b> › Automatización › Nueva › «Hora del día» (p. ej. 7:00) › Ejecutar inmediatamente.</>,
  <>Acción «Ejecutar script» de Scriptable: script «LifeDeck», parámetro <code className="font-mono text-accent">wallpaper</code>.</>,
  <>Acción «Establecer fondo de pantalla» con el resultado del script › Pantalla de bloqueo (desactiva «Mostrar vista previa»).</>,
  <>Repite la automatización a otras horas (13:00, 18:00, 22:00) para que el fondo esté al día.</>,
]

const SETUP_STEPS: ReactNode[] = [
  <>Instala <b className="font-semibold text-text">Scriptable</b> desde la App Store.</>,
  <>En Scriptable pulsa +, pega el código del script y llámalo «LifeDeck». Solo una vez: sirve para todos los widgets.</>,
]

const HOME_STEPS: ReactNode[] = [
  <>Mantén pulsada la pantalla de inicio › Editar › Añadir widget › Scriptable › tamaño <b className="font-semibold text-text">pequeño</b>, <b className="font-semibold text-text">mediano</b> o <b className="font-semibold text-text">grande</b> (con calendario).</>,
  <>Mantén pulsado el widget › Editar widget › Script: «LifeDeck».</>,
  <>En «Parameter» pega la URL. Cada zona abre su pantalla: hábitos, progreso o metas.</>,
]

const code = (t: string) => <code className="font-mono text-accent">{t}</code>

const GARMIN_STEPS: ReactNode[] = [
  <>En Scriptable pulsa +, pega el código y llámalo <b className="font-semibold text-text">«LifeDeck Garmin»</b>.</>,
  <>Ejecútalo una vez en Scriptable. Si no tienes el widget, te pide la URL: pulsa «Copiar URL» arriba y pégala.</>,
  <>Después te pide tu clave personal de Garmin (la misma que en Entreno). Se guarda en el llavero del iPhone.</>,
  <>Atajos › Automatización › «Al despertar» o una hora fija › Ejecutar script de Scriptable › «LifeDeck Garmin» › Ejecutar inmediatamente.</>,
]

const CAROUSEL_STEPS: ReactNode[] = [
  <>Añade otro widget Scriptable <b className="font-semibold text-text">grande</b> y arrástralo <b className="font-semibold text-text">encima</b> del primero: iOS los apila en una pila (Smart Stack) y pasas de uno a otro deslizando arriba/abajo.</>,
  <>En cada widget de la pila, «Parameter»: la misma URL + un espacio + la vista: {code('deporte')}, {code('finanzas')} o {code('agenda')}. Sin vista = Hoy.</>,
  <>Ejemplo: {code('https://…/api/widget?token=… deporte')}. Desactiva «Rotación inteligente» en la pila si no quieres que iOS cambie de widget solo.</>,
]

const LOCK_WIDGET_STEPS: ReactNode[] = [
  <>Mantén pulsada la pantalla de bloqueo › Personalizar › Pantalla de bloqueo › toca la fila de widgets bajo la hora.</>,
  <>Añade Scriptable <b className="font-semibold text-text">rectangular</b> (saludo, progreso, siguiente tarea, cuenta atrás a dormir) y, si cabe, el <b className="font-semibold text-text">circular</b> (anillo de progreso).</>,
  <>Toca cada widget › Script: «LifeDeck» › Parameter: la misma URL.</>,
]

function Steps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="flex flex-col gap-3 px-4 py-3.5">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-3 text-[15px] leading-snug text-text">
          <span className="hud flex h-6 w-6 shrink-0 items-center justify-center bg-surface-2 text-[11px] text-accent" aria-hidden>
            {i + 1}
          </span>
          <span className="min-w-0 pt-px">{step}</span>
        </li>
      ))}
    </ol>
  )
}

export function WidgetSettings() {
  const [hasToken, setHasToken] = useState<boolean | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<Copied>(null)

  useEffect(() => {
    if (!isSupabaseConfigured) return
    let cancelled = false
    db.from('widget_tokens')
      .select('created_at, revoked_at')
      .maybeSingle()
      .then(({ data, error }) => {
        // Si la consulta falla se queda en «desconocido» (null): mejor preguntar de más al regenerar.
        if (cancelled || error) return
        // Un token revocado (p. ej. por la auditoría de seguridad) ya no sirve: cuenta como sin configurar.
        setHasToken(Boolean(data && !data.revoked_at))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(t)
  }, [copied])

  async function generate() {
    // Pide confirmación salvo que sepamos seguro que no hay URL activa (hasToken === false).
    if (hasToken !== false && !url && !confirm('El widget que ya tengas configurado dejará de funcionar. ¿Generar una URL nueva?'))
      return
    setBusy(true)
    setError(null)
    try {
      const token = generateToken()
      const token_hash = await sha256Hex(token)
      // user_id lo pone la BD (default auth.uid()); un token por usuario.
      const { error: err } = await db.from('widget_tokens').upsert({ token_hash }, { onConflict: 'user_id' })
      if (err) throw err
      setUrl(widgetUrl(location.origin, token))
      setHasToken(true)
    } catch {
      setError('No se ha podido generar la URL. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  async function copy(what: Exclude<Copied, null>, text: string) {
    setError(null)
    if (await copyText(text)) setCopied(what)
    else setError('No se ha podido copiar. Mantén pulsado el texto para copiarlo.')
  }

  const status = hasToken === null ? undefined : hasToken ? 'URL activa' : 'Sin configurar'

  return (
    <div className="flex flex-col gap-7">
      <Group
        title="Widget"
        footer={
          <>
            Varios widgets con el mismo script: inicio (hoy, deporte, finanzas y agenda, también en carrusel), pantalla de
            bloqueo y fondo de bloqueo. iOS lo refresca cada 15–60 min (decide él); los contadores (tiempo despierto, cuenta atrás a dormir) avanzan en vivo. Al tocar cada
            zona se abre su pantalla de la app.
            {error && (
              <p role="alert" className="mt-1 text-danger">
                {error}
              </p>
            )}
          </>
        }
      >
        <Row
          icon={
            <Tile color="indigo">
              <LayoutGrid size={17} strokeWidth={2.25} />
            </Tile>
          }
          label="Widget para iPhone"
          detail="Hoy, deporte, finanzas y agenda con Scriptable"
          trailing={status && <span className="shrink-0 text-[13px] text-muted">{status}</span>}
        />

        {url && (
          <div className="flex flex-col gap-3 px-4 py-3">
            <p className="flex items-start gap-2 text-[13px] leading-snug text-danger">
              <TriangleAlert size={16} className="mt-px shrink-0" aria-hidden />
              Cópiala ahora: solo se muestra una vez. Quien tenga esta URL puede ver tus hábitos, sueño, entrenos y finanzas.
            </p>
            <code className="block rounded-xl bg-surface-2 p-3 text-xs break-all text-text select-all">{url}</code>
            <Button onClick={() => copy('url', url)}>
              {copied === 'url' ? <Check size={18} strokeWidth={2.5} aria-hidden /> : <Copy size={18} aria-hidden />}
              {copied === 'url' ? 'URL copiada' : 'Copiar URL'}
            </Button>
          </div>
        )}

        <Row
          icon={
            <Tile color="amber">
              <KeyRound size={17} strokeWidth={2.25} />
            </Tile>
          }
          label={busy ? 'Generando…' : hasToken ? 'Generar URL nueva' : 'Generar URL'}
          detail={hasToken ? 'La URL anterior dejará de funcionar' : undefined}
          onClick={generate}
          disabled={busy || !isSupabaseConfigured}
          chevron
        />
        <Row
          icon={
            <Tile color="slate">
              <Code size={17} strokeWidth={2.25} />
            </Tile>
          }
          label="Copiar código del script"
          detail="Se pega una vez: el widget se actualiza solo"
          onClick={() => copy('script', scriptSource)}
          trailing={copied === 'script' ? <CopiedMark /> : undefined}
        />
      </Group>

      <Group
        title="Script en el iPhone"
        footer="El script descarga solo la última versión del widget, no hace falta volver a pegarlo. Si un widget muestra «Run script», edítalo y elige «LifeDeck». Si generas una URL nueva, pégala otra vez en «Parameter»."
      >
        <Steps steps={SETUP_STEPS} />
      </Group>

      <Group
        title="01 // Widget pantalla de inicio"
        footer="Pequeño: contador, siguiente hábito pendiente y reloj de sueño. Mediano: contador, gráfico de 7 días, cuenta atrás en vivo, hábitos, días limpio y meta principal. Grande: además calendario del mes (lleno = día perfecto) y agenda de hoy y mañana con cuenta atrás al siguiente evento. Para la agenda, ejecuta una vez el script en Scriptable y permite el acceso al Calendario."
      >
        <Steps steps={HOME_STEPS} />
      </Group>

      <Group
        title="02 // Carrusel de widgets"
        footer="Deporte: sesiones y km de la semana, tira L-D por tipo (F fuerza, B boxeo, C carrera), km de 8 semanas y últimas sesiones. Finanzas: gastos, ingresos y ahorro del mes (resumen de PersAcc), relevancia del gasto, top categorías y bandeja pendiente. Agenda: calendario del mes grande y eventos. También funcionan en mediano y pequeño."
      >
        <Steps steps={CAROUSEL_STEPS} />
      </Group>

      <Group
        title="03 // Widget pantalla de bloqueo"
        footer="iOS pinta los widgets de bloqueo en un solo color, adaptado a tu fondo. El de arriba de la hora (en línea) muestra solo el contador."
      >
        <Steps steps={LOCK_WIDGET_STEPS} />
      </Group>

      <Group
        title="Extra // Fondo de bloqueo con datos"
        footer="Para una pantalla de bloqueo entera con tu saludo, pendientes, rachas, sueño y metas: el script dibuja un fondo HUD y Atajos lo pone como fondo. Pruébalo ejecutando el script en Scriptable › «Fondo de bloqueo»."
      >
        <Steps steps={LOCK_STEPS} />
      </Group>

      <Group
        title="Extra // Relevo de Garmin"
        footer="Garmin no da tokens de acceso a los servidores de LifeDeck, pero sí a tu móvil. El script pide uno solo cuando hace falta (duran ~24 h) y lo sube; es el respaldo del agente del PC. Usa el token del widget: si generas una URL nueva, vuelve a pegarla en el widget. Tu clave de Garmin no sale del iPhone."
      >
        <Row
          icon={
            <Tile color="green">
              <Watch size={17} strokeWidth={2.25} />
            </Tile>
          }
          label="Copiar código del relevo"
          detail="Script «LifeDeck Garmin» para Scriptable"
          onClick={() => copy('garmin', garminRelaySource)}
          trailing={copied === 'garmin' ? <CopiedMark /> : undefined}
        />
        <Row
          icon={
            <Tile color="slate">
              <Download size={17} strokeWidth={2.25} />
            </Tile>
          }
          label="Descargar archivo"
          detail="LifeDeck Garmin.js"
          onClick={() => downloadText('LifeDeck Garmin.js', garminRelaySource)}
        />
        <Steps steps={GARMIN_STEPS} />
      </Group>
    </div>
  )
}
