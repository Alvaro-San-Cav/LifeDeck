// Ajustes: lista agrupada estilo iOS.
import { useState, type ReactNode } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { Column, Columns, cx, Group, Page, Row, Segmented, Toggle } from '../../components/ui'
import { ambient, ambientSupported, readAmbient, readAmbientVolume, saveAmbient, setAmbient, setSfxEnabled, sfxEnabled } from '../../lib/ambient'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { ACCENTS, systemReducedMotion, useAccentPref, useMotionPref, useThemePref, type AccentPref, type MotionPref, type ThemePref } from '../../lib/theme'
import { AccountSettings } from '../auth'
import { GcalSettings } from '../calendar/GcalSettings'
import { SpotifySettings } from '../spotify/SpotifySettings'
import { YoutubeSettings } from '../youtube/YoutubeSettings'
import { DataSettings } from '../data/DataSettings'
import { PersAccConnection, PortfolioConnection } from '../finance/parts'
import { InsightsConnection } from '../insights/InsightsConnection'
import { ContextNotes } from '../insights/ContextNotes'
import { NotificationsSettings } from '../notifications'
import { StandUpSettings } from '../notifications/StandUpSettings'
import { AdviceSettings } from '../advice/AdviceSettings'
import { PersonalSettings } from '../training/PersonalSettings'
import { WidgetSettings } from '../widget'
import { AboutSettings } from './AboutSettings'
import { APP_TAGLINE } from './tagline'

const THEME_OPTIONS: readonly { value: ThemePref; label: ReactNode }[] = [
  { value: 'system', label: <ThemeLabel icon={<Monitor size={15} />} text="Sistema" /> },
  { value: 'light', label: <ThemeLabel icon={<Sun size={15} />} text="Claro" /> },
  { value: 'dark', label: <ThemeLabel icon={<Moon size={15} />} text="Oscuro" /> },
]

function ThemeLabel({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <span className="inline-flex items-center justify-center gap-1.5">
      <span aria-hidden>{icon}</span>
      {text}
    </span>
  )
}

/** Guarda el acento en el perfil para que el widget se pinte igual. Silencioso: es cosmético. */
async function syncAccent(accent: AccentPref): Promise<void> {
  if (!isSupabaseConfigured) return
  try {
    const { data } = await supabase.auth.getUser()
    if (!data.user) return
    await supabase.from('profiles').update({ accent }).eq('id', data.user.id)
  } catch {
    /* sin red: el widget conserva el color anterior */
  }
}

function AccentPicker() {
  const [accent, setAccentPref] = useAccentPref()
  const setAccent = (a: AccentPref) => {
    setAccentPref(a)
    void syncAccent(a)
  }
  return (
    <div role="radiogroup" aria-label="Color de acento" className="grid grid-cols-4 gap-2 px-2 pb-2">
      {ACCENTS.map((a) => {
        const on = a.value === accent
        return (
          <button
            key={a.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => setAccent(a.value)}
            className={cx(
              'press cut-sm flex flex-col items-center gap-1.5 bg-surface-2 py-2.5',
              on ? 'shadow-[inset_0_0_0_1px_var(--color-accent)]' : 'shadow-[inset_0_0_0_1px_var(--color-border)]',
            )}
          >
            <span
              aria-hidden
              className="h-4 w-8"
              style={{ background: a.hex, boxShadow: on ? `0 0 12px ${a.hex}` : undefined }}
            />
            <span className={cx('hud text-[9px]', on ? 'text-text' : 'text-muted')}>{a.label}</span>
          </button>
        )
      })}
    </div>
  )
}

const MOTION_OPTIONS: readonly { value: MotionPref; label: ReactNode }[] = [
  { value: 'full', label: 'Siempre' },
  { value: 'system', label: 'Sistema' },
  { value: 'reduced', label: 'Mínimas' },
]

/** Sonidos de interfaz + sonido ambiente, en su propio grupo. */
function SoundSettings() {
  const [on, setOn] = useState(readAmbient)
  const [volume, setVolume] = useState(readAmbientVolume)
  const [sfx, setSfx] = useState(sfxEnabled)
  if (!ambientSupported()) return null
  return (
    <Group
      title="Sonido"
      footer="En iPhone los sonidos de interfaz respetan el interruptor de silencio y no cortan tu música. El sonido ambiente suena aunque el interruptor esté activado y se pausa al salir de la app."
    >
      <Row
        label="Sonidos de interfaz"
        detail="Bips al pulsar, confirmar, cambiar de pestaña…"
        trailing={
          <Toggle
            label="Sonidos de interfaz"
            checked={sfx}
            onChange={(v) => {
              setSfx(v)
              setSfxEnabled(v)
            }}
          />
        }
      />
      <Row
        label="Sonido ambiente"
        detail="Zumbido y pulsos de terminal, generados en el momento"
        trailing={
          <Toggle
            label="Sonido ambiente"
            checked={on}
            onChange={(v) => {
              setOn(v)
              setAmbient(v, volume)
            }}
          />
        }
      />
      {on && (
        <label className="flex min-h-12 items-center gap-3 px-4 py-2.5">
          <span className="hud text-[11px] text-muted">Volumen</span>
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.05}
            value={volume}
            aria-label="Volumen del sonido ambiente"
            aria-valuetext={`${Math.round(volume * 100)} %`}
            className="h-11 min-w-0 flex-1 accent-[var(--color-accent)]"
            onChange={(e) => {
              const v = Number(e.target.value)
              setVolume(v)
              // Solo ajusta el volumen (setAmbient reiniciaría el fundido de entrada y el deslizador iría con retraso).
              ambient.setVolume(v)
              saveAmbient(true, v)
            }}
          />
          <span aria-hidden className="w-10 text-right font-mono text-[12px] tabular-nums text-muted">
            {Math.round(volume * 100)} %
          </span>
        </label>
      )}
    </Group>
  )
}

function AppearanceSettings() {
  const [theme, setTheme] = useThemePref()
  const [motion, setMotion] = useMotionPref()
  const sysReduced = systemReducedMotion()
  return (
    <Group
      title="Apariencia"
      footer={
        theme === 'system'
          ? 'Sigue el modo claro u oscuro de tu dispositivo. El acento colorea botones, brillos y el fondo.'
          : 'El acento colorea botones, brillos y el fondo.'
      }
    >
      <div className="p-2">
        <Segmented label="Tema" value={theme} options={THEME_OPTIONS} onChange={setTheme} />
      </div>
      <AccentPicker />
      <div className="flex flex-col gap-1.5 p-2">
        <span className="hud px-1 text-[11px] text-muted">Animaciones</span>
        <Segmented label="Animaciones" value={motion} options={MOTION_OPTIONS} onChange={setMotion} />
        {sysReduced && (
          <span className="px-1 text-[12px] text-subtle">
            Tu dispositivo tiene «Reducir movimiento» activado
            {motion === 'system' ? ': las animaciones están casi apagadas.' : '; la app anima igualmente.'}
          </span>
        )}
      </div>
    </Group>
  )
}

function AppFooter() {
  return (
    <footer className="flex flex-col items-center gap-2 pt-2 text-center">
      <img src="/favicon.svg" alt="" aria-hidden width={36} height={36} className="cut-sm h-9 w-9" />
      <p className="text-[13px] text-muted">
        <span className="font-semibold text-text">LifeDeck</span>
        <br />
        {APP_TAGLINE}
      </p>
    </footer>
  )
}

// Escritorio: bloques a columnas que en móvil siguen siendo la misma pila (mismo hueco gap-7). Una sección que no
// se pinta (p. ej. sin sonido en este navegador) puede dejar una columna vacía: empty:hidden evita el hueco de más.
const BLOCK = 'flex flex-col gap-7'
const COL = 'flex flex-col gap-7 empty:hidden'

/** Rótulo de bloque solo en escritorio: con varias columnas ayuda a ubicarse. En móvil no existe (display: none). */
function BlockTitle({ idx, children }: { idx: string; children: ReactNode }) {
  return (
    // Margen en línea: .sec trae margen propio (CSS sin capa) y aquí el hueco lo pone la pila (gap-7 − 16 px).
    <div className="hidden lg:-mb-4 lg:block">
      <h2 className="sec" style={{ margin: 0 }}>
        <span className="sec-idx">{idx}</span>
        {children}
      </h2>
    </div>
  )
}

export function SettingsPage() {
  // Orden de bloques = orden del móvil: preferencias, conexiones y, al final, datos y cuenta. Las conexiones nunca
  // suben a la primera fila en escritorio.
  return (
    <Page title="Ajustes">
      <div className="flex flex-col gap-7 pb-10">
        <BlockTitle idx="01">Preferencias</BlockTitle>
        <Columns layout="halves" className={BLOCK}>
          <Column className={COL}>
            <PersonalSettings />
            <AppearanceSettings />
            <SoundSettings />
            <NotificationsSettings />
            <AdviceSettings />
            <StandUpSettings />
          </Column>
          <Column className={COL}>
            <WidgetSettings />
          </Column>
        </Columns>

        <BlockTitle idx="02">Conexiones</BlockTitle>
        <Columns layout="thirds" className={BLOCK}>
          <Column className={COL}>
            <GcalSettings />
            <SpotifySettings />
            <YoutubeSettings />
          </Column>
          <Column className={COL}>
            <PersAccConnection />
            <PortfolioConnection />
          </Column>
          <Column className={COL}>
            <ContextNotes />
            <InsightsConnection />
          </Column>
        </Columns>

        <BlockTitle idx="03">Datos y cuenta</BlockTitle>
        <Columns layout="halves" className={BLOCK}>
          <Column className={COL}>
            <DataSettings />
          </Column>
          <Column className={COL}>
            <AccountSettings />
            <AboutSettings />
          </Column>
        </Columns>
        <AppFooter />
      </div>
    </Page>
  )
}
