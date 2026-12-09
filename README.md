# LifeDeck

**Panel de vida personal en forma de PWA.** Junta en un sitio lo que ya miden el reloj, el móvil, el ordenador
y los servicios que uso (sueño, entreno, finanzas, agenda, ubicación, aire de la habitación, ocio digital…),
lo cruza y lo convierte en avisos concretos y respuestas a «¿qué ha cambiado y por qué?».

Hecha para el iPhone como app instalable y con vista de escritorio. Uso diario real, una sola cuenta.

> Las capturas usan **datos de demostración inventados** (`web/e2e/demo`): ninguna muestra datos reales.

<p align="center">
  <img src="docs/screenshots/today.png" width="24%" alt="Hoy" />
  <img src="docs/screenshots/sleep.png" width="24%" alt="Sueño" />
  <img src="docs/screenshots/training.png" width="24%" alt="Entreno" />
  <img src="docs/screenshots/finance.png" width="24%" alt="Finanzas" />
</p>

![Escritorio](docs/screenshots/desktop-today.png)

## Qué hace

- **Hoy:** resumen del día (sueño, recuperación, agenda, tiempo, a quién escribir), hábitos y acciones de un toque.
- **Captura rápida con IA:** escribes o dictas «2 cafés, creatina, he corrido 5 km» y Claude lo reparte en
  hábitos, consumo, entrenos, gastos o contactos. Nada se guarda sin confirmarlo.
- **Sueño y entreno** desde Garmin: fases, regularidad, disposición, pulso, carga y récords.
- **Finanzas:** días hasta la nómina, previsión de gasto, histórico y bandeja de movimientos.
- **Mapa:** recorrido del día con lugares guardados, semana y mapa de calor (con zonas privadas que nunca se guardan).
- **Mi día / Semana / Qué ha cambiado / Relaciones:** una tabla diaria común a todas las fuentes y un motor
  que detecta qué empeora y qué variables se mueven juntas.
- **Aire, tiempo y ordenador:** CO2 de la habitación (eWeLink), previsión y calidad del aire (Open-Meteo),
  uso real del PC medido por un agente local.
- **Contactos:** cumpleaños, cada cuánto hablar con cada persona y aviso al pasar cerca de su casa.
- **Ocio digital:** Spotify, YouTube, Netflix, Steam y libros.
- **Push y avisos insistentes:** recordatorios de hábitos, hora de dormir y consejos según los datos.
- **Satélites:** widget de iPhone (Scriptable), overlay de escritorio (Rainmeter) y CLI de lectura para
  analizar los datos con Claude.

## Stack

| | |
| --- | --- |
| Frontend | React 19 · TypeScript · Vite · Tailwind CSS 4 · TanStack Query · React Router 7 · Leaflet |
| PWA | vite-plugin-pwa (injectManifest) · service worker propio · Web Push (VAPID) |
| Backend | Supabase (Postgres + RLS, Auth con Google OAuth PKCE, pg_cron, Edge Functions en Deno) |
| API | Vercel Functions (Node) |
| IA | Claude API (Anthropic SDK) |
| Integraciones | Garmin · Google Calendar · Spotify · Steam · eWeLink · Open-Meteo · Overland (GPS) |
| Calidad | Vitest (~2000 tests) · Playwright (smoke en iPhone emulado + capturas con datos demo) · oxlint |

Arquitectura y decisiones: [docs/architecture.md](docs/architecture.md).

## Galería

| | | |
| --- | --- | --- |
| ![Agenda](docs/screenshots/calendar.png) | ![Mapa](docs/screenshots/map.png) | ![Mi día](docs/screenshots/day.png) |
| ![Qué ha cambiado](docs/screenshots/changes.png) | ![Relaciones](docs/screenshots/relations.png) | ![Semana](docs/screenshots/week.png) |
| ![Tiempo](docs/screenshots/weather.png) | ![Aire](docs/screenshots/air.png) | ![Ordenador](docs/screenshots/pc.png) |
| ![Progreso](docs/screenshots/progress.png) | ![Metas](docs/screenshots/goals.png) | ![Contactos](docs/screenshots/contacts.png) |
| ![Consumo](docs/screenshots/intake.png) | ![Ocio digital](docs/screenshots/datos.png) | ![Spotify](docs/screenshots/spotify.png) |
| ![Steam](docs/screenshots/steam.png) | ![Libros](docs/screenshots/books.png) | ![Ajustes](docs/screenshots/settings.png) |

<p>
  <img src="docs/screenshots/desktop-training.png" width="49%" alt="Entreno en escritorio" />
  <img src="docs/screenshots/desktop-finance.png" width="49%" alt="Finanzas en escritorio" />
</p>

## Estructura

```
web/          PWA (src/), Vercel Functions (api/), tests e2e y modo demo (e2e/)
supabase/     migraciones SQL (schema + RLS + cron) y Edge Functions
docs/         documentación por área y capturas
scriptable/   widget de iPhone
rainmeter/    overlay de escritorio para Windows
agent/        agente PowerShell de uso del ordenador
```

## Desarrollo

```bash
cd web
cp .env.example .env.local   # claves de Supabase
npm install
npm run dev
npm test                     # Vitest
npm run e2e                  # smoke de cada pantalla (sin Supabase)
npm run screenshots          # regenera docs/screenshots con datos demo
```

## Documentación

- [docs/architecture.md](docs/architecture.md) — visión general, diagrama y decisiones
- [docs/auth.md](docs/auth.md) — inicio de sesión con Google (OAuth PKCE) y registro cerrado
- [docs/push.md](docs/push.md) — recordatorios push (VAPID, Edge Function, cron)
- [docs/sleep.md](docs/sleep.md) — sueño y avisos insistentes
- [docs/advice.md](docs/advice.md) — motor de consejos
- [docs/capture.md](docs/capture.md) — captura rápida con Claude
- [docs/day.md](docs/day.md) · [docs/relations.md](docs/relations.md) — línea del día, tabla diaria y correlaciones
- [docs/air.md](docs/air.md) · [docs/pc.md](docs/pc.md) — aire de la habitación y uso del ordenador
- [docs/widget.md](docs/widget.md) · [docs/rainmeter.md](docs/rainmeter.md) — widget de iPhone y overlay de escritorio
- [docs/insights.md](docs/insights.md) — acceso de lectura para analizar los datos con Claude
