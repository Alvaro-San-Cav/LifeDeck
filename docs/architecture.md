# Arquitectura

LifeDeck es una PWA de una sola persona: junta en un panel los datos que ya generan el reloj, el móvil, el PC,
los servicios de ocio y lo que se apunta a mano, y los cruza para dar avisos y respuestas concretas.

```mermaid
flowchart LR
  subgraph Cliente
    PWA["PWA React<br/>(iPhone / escritorio)"]
    SW["Service worker<br/>push + offline"]
    Widget["Widget iOS<br/>(Scriptable)"]
    Rain["Overlay escritorio<br/>(Rainmeter)"]
    Agent["Agente PC<br/>(PowerShell)"]
    Overland["Overland<br/>(GPS iOS)"]
  end

  subgraph Vercel
    API["Vercel Functions<br/>/api/*"]
  end

  subgraph Supabase
    DB[("Postgres<br/>+ RLS")]
    Auth["Auth<br/>Google OAuth PKCE"]
    Cron["pg_cron + pg_net"]
    Edge["Edge Functions<br/>send-reminders · nudges · place-alerts"]
  end

  subgraph Externos
    Garmin["Garmin Connect"]
    Spotify["Spotify"]
    Steam["Steam"]
    GCal["Google Calendar"]
    EWe["eWeLink<br/>(sensor CO2)"]
    Meteo["Open-Meteo"]
    Claude["Claude API"]
  end

  PWA -- supabase-js --> DB
  PWA --> Auth
  PWA --> API
  Widget --> API
  Rain --> API
  Agent --> API
  Overland --> API
  API --> DB
  API --> Garmin & Spotify & Steam & GCal & EWe & Claude
  PWA --> Meteo
  Cron --> Edge
  Cron --> API
  Edge --> DB
  Edge -- Web Push --> SW
```

## Piezas

| Capa | Tecnología | Dónde |
| --- | --- | --- |
| Interfaz | React 19, Vite, TypeScript, Tailwind 4, TanStack Query, React Router 7, Leaflet | `web/src` |
| PWA | `vite-plugin-pwa` (injectManifest), service worker propio con Web Push | `web/src/sw.ts` |
| API | Vercel Functions (Node), lógica pura en `_lib` con tests | `web/api` |
| Datos | Supabase Postgres, 72 migraciones SQL, RLS en todas las tablas | `supabase/migrations` |
| Trabajos programados | `pg_cron` → `pg_net` → Edge Functions (Deno) o endpoints `?op=cron` | `supabase/functions` |
| IA | Claude (Anthropic SDK) para la captura rápida por texto/voz e informes | `web/api/_lib/capture.ts` |
| Satélites | Widget Scriptable, skin Rainmeter, agente PowerShell de uso del PC | `scriptable/`, `rainmeter/`, `agent/` |

## Decisiones

- **Lógica pura separada de la E/S.** Cada integración tiene un `handleX.ts` fino y un módulo puro con la
  lógica (parsers, agregados, reglas de avisos). Así se prueba sin red: ~200 ficheros de test (Vitest) y
  smoke tests de cada pantalla en un iPhone emulado (Playwright).
- **Seguridad por defecto.** RLS en todas las tablas, registro cerrado (solo una cuenta), tokens propios con
  ámbito y caducidad para widget/insights (guardados con hash), claves de terceros cifradas en servidor, CSP
  estricta, limitación de peticiones en los endpoints públicos y zonas privadas que nunca guardan GPS.
- **Un motor de avisos.** `supabase/functions/_shared/advice.ts` decide los consejos tanto para la tarjeta
  «Qué hacer ahora» como para los push, para que lo que se ve y lo que llega coincidan.
- **Tabla diaria común.** Todas las fuentes se resumen en `facts` (una fila por día), y el motor de
  relaciones busca qué variables se mueven juntas (ver [relations.md](relations.md)).
- **Confirmación antes de escribir.** La captura con IA propone acciones y nada se guarda hasta que el usuario
  lo confirma (ver [capture.md](capture.md)).
- **Ubicación sin repetidos.** Overland manda un punto por segundo también en reposo: al entrar se deja uno cada
  10 s (`thinStill` en `web/api/_lib/overland.ts`). El detalle antiguo se guarda en el PC, cifrado, con
  `agent/archive_locations.py`, que después puede aligerar la base (`thin`, migración 0072).
- **Móvil primero.** Barra inferior con botón central en móvil; en escritorio las mismas rutas pasan a una
  barra lateral.

## Documentos por área

- [auth.md](auth.md) — acceso con Google, registro cerrado
- [push.md](push.md) — recordatorios push
- [sleep.md](sleep.md) — sueño y avisos insistentes
- [advice.md](advice.md) — motor de consejos
- [capture.md](capture.md) — captura rápida con Claude
- [day.md](day.md) — línea de 24 h por día
- [relations.md](relations.md) — tabla diaria y correlaciones
- [air.md](air.md) — aire de la habitación (CO2)
- [pc.md](pc.md) — uso real del ordenador
- [widget.md](widget.md) — widget de iPhone
- [rainmeter.md](rainmeter.md) — overlay de escritorio
- [insights.md](insights.md) — acceso de lectura para análisis con Claude
