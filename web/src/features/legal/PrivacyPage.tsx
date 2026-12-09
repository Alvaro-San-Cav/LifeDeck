// Política de privacidad pública (sin sesión). Google la exige para publicar la app OAuth.
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

const UPDATED = '15 de noviembre de 2026'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="hud text-[12px] text-accent">
        <span aria-hidden>{'// '}</span>
        {title}
      </h2>
      <div className="flex flex-col gap-2 text-[15px] leading-relaxed text-text">{children}</div>
    </section>
  )
}

export function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-7 px-5 pt-safe pb-16">
      <header className="pt-10">
        <p className="hud text-[11px] text-muted">
          <span className="text-accent" aria-hidden>
            SYS://{' '}
          </span>
          LifeDeck
        </p>
        <h1 className="font-display text-[30px] font-bold uppercase tracking-[0.04em]">Privacidad</h1>
        <p className="text-[13px] text-muted">Última actualización: {UPDATED}</p>
      </header>

      <Section title="Qué es LifeDeck">
        <p>
          LifeDeck es una aplicación personal de hábitos, metas, sueño y agenda. No tiene publicidad, no vende datos y no
          los comparte con terceros.
        </p>
      </Section>

      <Section title="Datos que guarda">
        <p>
          Tu email (para iniciar sesión), y lo que tú introduces: hábitos, registros, metas, notas, horas de sueño y
          preferencias. Se almacenan en Supabase y solo tu cuenta puede leerlos.
        </p>
      </Section>

      <Section title="Google Calendar">
        <p>
          Si conectas Google Calendar, LifeDeck pide el permiso <code className="font-mono text-accent">calendar.events</code>{' '}
          para mostrar, crear, editar y borrar eventos de tu calendario principal cuando tú lo haces desde la app.
        </p>
        <p>
          Los eventos no se copian ni se guardan en LifeDeck: se leen de Google en cada consulta. Solo se guarda, cifrado,
          el token de acceso que Google entrega y tu email de Google, para mantener la conexión. Puedes desconectarlo en
          la pestaña Agenda o desde la configuración de seguridad de tu cuenta de Google; al hacerlo se borra el token.
        </p>
        <p>
          El uso de la información recibida de las APIs de Google cumple la Política de datos de usuario de los servicios
          de API de Google, incluidos los requisitos de uso limitado.
        </p>
      </Section>

      <Section title="Borrar tus datos">
        <p>
          Desde Ajustes › Datos puedes exportar una copia de tus hábitos, registros, metas, diario, sueño, finanzas y
          entrenos. Para borrar tu cuenta y todos sus datos, incluida la conexión con Google, pídeselo al responsable
          de la app y se eliminará por completo.
        </p>
      </Section>

      <Link to="/" className="press hud inline-flex min-h-11 items-center gap-1 self-start text-[12px] text-accent">
        <span aria-hidden>←</span> Volver a LifeDeck
      </Link>
    </main>
  )
}
