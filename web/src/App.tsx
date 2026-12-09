import { QueryClientProvider } from '@tanstack/react-query'
import { Suspense, lazy, useEffect, type MouseEvent } from 'react'
import { BrowserRouter, Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import './app/nav.css'
import { RouteErrorBoundary } from './app/RouteErrorBoundary'
import { HUB_HOME_EVENT, PRIMARY_NAV, type NavItem } from './app/navItems'
import { isDatosChild, isHubChild } from './app/routes'
import { Sidebar } from './app/Sidebar'
import { IconChip, IconHub } from './components/hudIcons'
import { cx } from './components/ui'
import { PushNotice } from './features/notifications/PushNotice'
import { AuthProvider, LoginPage, RequireAuth } from './features/auth'
import { CalendarPage } from './features/calendar'
import { FinancePage } from './features/finance'
import { PrivacyPage } from './features/legal/PrivacyPage'
import { GoalsPage } from './features/goals'
import { SleepPage } from './features/sleep'
import { TodayPage } from './features/today'
import { TrainingPage } from './features/training'
import { isSupabaseConfigured } from './lib/supabase'
import { queryClient } from './lib/queryClient'
import { motionReduced } from './lib/theme'
import { todayLocal } from './lib/dates'

// Pantallas secundarias (cuelgan del hub o de Ajustes): se cargan al abrirlas para que el arranque
// de la PWA no parsee sus gráficos y análisis.
const YoutubePage = lazy(() => import('./features/youtube').then((m) => ({ default: m.YoutubePage })))
const SpotifyPage = lazy(() => import('./features/spotify').then((m) => ({ default: m.SpotifyPage })))
const NetflixPage = lazy(() => import('./features/netflix').then((m) => ({ default: m.NetflixPage })))
const SteamPage = lazy(() => import('./features/steam').then((m) => ({ default: m.SteamPage })))
const BooksPage = lazy(() => import('./features/books').then((m) => ({ default: m.BooksPage })))
const DatosPage = lazy(() => import('./features/datos').then((m) => ({ default: m.DatosPage })))
const MapPage = lazy(() => import('./features/map').then((m) => ({ default: m.MapPage })))
const ContactsPage = lazy(() => import('./features/contacts').then((m) => ({ default: m.ContactsPage })))
const WeekPage = lazy(() => import('./features/week').then((m) => ({ default: m.WeekPage })))
const ProgressPage = lazy(() => import('./features/progress').then((m) => ({ default: m.ProgressPage })))
const WeatherPage = lazy(() => import('./features/weather').then((m) => ({ default: m.WeatherPage })))
const IntakePage = lazy(() => import('./features/intake').then((m) => ({ default: m.IntakePage })))
const PcPage = lazy(() => import('./features/pc').then((m) => ({ default: m.PcPage })))
const AirPage = lazy(() => import('./features/air').then((m) => ({ default: m.AirPage })))
const RelationsPage = lazy(() => import('./features/relations').then((m) => ({ default: m.RelationsPage })))
const ChangesPage = lazy(() => import('./features/changes').then((m) => ({ default: m.ChangesPage })))
const DayPage = lazy(() => import('./features/day').then((m) => ({ default: m.DayPage })))
const SettingsPage = lazy(() => import('./features/settings').then((m) => ({ default: m.SettingsPage })))

type Tab = NavItem

/** 5 huecos: dos pestañas a cada lado del botón Hoy (centro). Progreso y Metas se abren desde el hub. */
const leftTabs: Tab[] = PRIMARY_NAV.slice(1, 3)
const rightTabs: Tab[] = PRIMARY_NAV.slice(3, 5)

/** Acceso a Ajustes: chip arriba a la derecha (se desplaza con la página). */
function SettingsLink() {
  const { pathname } = useLocation()
  const active = pathname === '/settings'
  return (
    <Link
      to="/settings"
      aria-label="Ajustes"
      aria-current={active ? 'page' : undefined}
      className={cx(
        // before:-inset-1 → zona táctil de 44 px sin mover el icono (no pisa la cabecera de la página).
        "press absolute right-3 top-[calc(env(safe-area-inset-top)+6px)] z-30 flex h-9 w-9 lg:hidden items-center justify-center before:absolute before:-inset-1 before:content-['']",
        active ? 'text-accent' : 'text-subtle active:text-muted',
      )}
    >
      <IconChip size={20} active={active} className={active ? 'drop-shadow-[0_0_6px_currentColor]' : undefined} />
    </Link>
  )
}

/** Volver al hub desde Progreso / Metas (o a Ocio digital desde cada fuente): chip arriba a la izquierda. */
export function BackToHub() {
  const { pathname } = useLocation()
  if (!isHubChild(pathname)) return null
  const datos = isDatosChild(pathname)
  return (
    <Link
      to={datos ? '/datos' : '/'}
      aria-label={datos ? 'Volver a Ocio digital' : 'Volver al menú'}
      className="press absolute left-3 top-[calc(env(safe-area-inset-top)+2px)] z-30 flex h-8 items-center lg:hidden px-2 hud text-[10px] text-muted before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-['']"
    >
      <span aria-hidden>{datos ? '‹ OCIO DIGITAL' : '‹ MENÚ'}</span>
    </Link>
  )
}

/** Corchetes HUD alrededor del icono activo. */
function Brackets() {
  return (
    <span aria-hidden className="pointer-events-none absolute -inset-1.5 animate-fade-in">
      <span className="absolute top-0 left-0 h-2 w-2 border-t-2 border-l-2 border-accent" />
      <span className="absolute top-0 right-0 h-2 w-2 border-t-2 border-r-2 border-accent" />
      <span className="absolute bottom-0 left-0 h-2 w-2 border-b-2 border-l-2 border-accent" />
      <span className="absolute right-0 bottom-0 h-2 w-2 border-r-2 border-b-2 border-accent" />
    </span>
  )
}

function SideTab({ to, label, Icon }: Tab) {
  return (
    <li className="flex-1">
      <NavLink
        to={to}
        className={({ isActive }) =>
          cx(
            'press glitch-tap group relative flex min-h-13 flex-col items-center justify-center gap-1',
            // Inactivas en muted (no subtle): a este tamaño, subtle no llega a contraste legible.
            isActive ? 'text-accent' : 'text-muted active:text-text',
          )
        }
      >
        {({ isActive }) => (
          <>
            {isActive && <span aria-hidden className="animate-tab-in absolute top-0 h-[2px] w-12 bg-accent glow-box" />}
            <span className="relative flex h-7 w-7 items-center justify-center">
              {isActive && <Brackets />}
              <Icon size={22} active={isActive} className={isActive ? 'drop-shadow-[0_0_6px_currentColor]' : undefined} />
            </span>
            <span className="hud glitch-label relative whitespace-nowrap text-[10.5px] tracking-[0.04em]">
              {/* Fuera del flujo: la etiqueta no se descentra ni cambia de ancho al activarse. */}
              {isActive && (
                <span aria-hidden className="absolute right-full mr-0.5 text-accent">
                  &gt;
                </span>
              )}
              <span className={isActive ? 'text-text' : undefined}>{label}</span>
            </span>
          </>
        )}
      </NavLink>
    </li>
  )
}

/** Botón central Hoy, elevado. Activo también en Progreso y Metas (cuelgan del hub). */
function HubTab() {
  const { pathname } = useLocation()
  const hubActive = pathname === '/' || isHubChild(pathname)
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== '/') return
    // Ya en Hoy: arriba del todo y la página vuelve a su estado inicial.
    e.preventDefault()
    document.getElementById('app-scroll')?.scrollTo?.({ top: 0, behavior: motionReduced() ? 'auto' : 'smooth' })
    window.dispatchEvent(new CustomEvent(HUB_HOME_EVENT))
  }
  return (
    <li className="relative flex-1">
      <Link
        to="/"
        aria-label="Menú"
        aria-current={hubActive ? 'page' : undefined}
        onClick={onClick}
        className={cx(
          'press relative flex min-h-13 flex-col items-center justify-center gap-1',
          hubActive ? 'text-accent' : 'text-muted active:text-text',
        )}
      >
        <span className="hub-btn" aria-hidden>
          <span className="hub-btn__press glitch-tap">
            <span className="hub-btn__frame" />
            <span className="hub-btn__core">
              <IconHub size={30} active={hubActive} />
            </span>
          </span>
        </span>
        <span aria-hidden className="invisible h-7" />
        <span aria-hidden className="hud whitespace-nowrap text-[10.5px] tracking-[0.04em]">
          <span className={hubActive ? 'text-text' : undefined}>Menú</span>
        </span>
      </Link>
    </li>
  )
}

export function TabBar() {
  return (
    <nav className="tabbar z-40 shrink-0 bg-bg lg:hidden" aria-label="Secciones">
      <ul className="mx-auto flex max-w-lg">
        {leftTabs.map((t) => (
          <SideTab key={t.to} {...t} />
        ))}
        <HubTab />
        {rightTabs.map((t) => (
          <SideTab key={t.to} {...t} />
        ))}
      </ul>
    </nav>
  )
}

/** Capas vivas del fondo (estilos en index.css, solo visibles en oscuro). La rejilla va en body::before. */
function BackgroundFx() {
  return (
    <div aria-hidden className="fx-layer">
      <div className="fx-halo" />
      <div className="fx-sweep" />
      <div className="fx-sweep fx-sweep-2" />
      <div className="fx-sweep fx-sweep-3" />
      <div className="fx-vsweep" />
      <div className="fx-rain fx-rain-1" />
      <div className="fx-rain fx-rain-2" />
      <div className="fx-rain fx-rain-3" />
      <div className="fx-rain fx-rain-4" />
      <div className="fx-rain fx-rain-5" />
      <div className="fx-rain fx-rain-6" />
      <div className="fx-glitch" />
      <div className="fx-glitch fx-glitch-2" />
      <div className="fx-beam" />
      <div className="fx-vignette" />
      <div className="fx-grain" />
    </div>
  )
}

/** Re-monta el contenido al cambiar de pestaña para lanzar la animación de entrada. */
function AnimatedOutlet() {
  const { pathname } = useLocation()
  // El scroll vive en <main>: al cambiar de pestaña, vuelve arriba.
  useEffect(() => {
    document.getElementById('app-scroll')?.scrollTo?.({ top: 0 })
  }, [pathname])
  return (
    <div key={pathname} className="animate-page-in">
      <RouteErrorBoundary>
        <Suspense
          fallback={
            <p role="status" className="hud px-4 pt-safe py-6 text-[11px] text-subtle">
              Cargando…
            </p>
          }
        >
          <Outlet />
        </Suspense>
      </RouteErrorBoundary>
    </div>
  )
}

/**
 * Precarga el Mapa en segundo plano: su código (Leaflet incluido) y los puntos de hoy + lugares.
 * Al abrirlo ya está todo en caché. Se repite al volver a la app (los puntos de hoy cambian).
 */
function usePrefetchMap() {
  useEffect(() => {
    let cancelled = false
    const run = () => {
      if (cancelled || document.visibilityState !== 'visible') return
      void import('./features/map')
        .then((m) => (cancelled ? undefined : m.prefetchMapToday(queryClient, todayLocal())))
        .catch(() => {})
    }
    // Safari no tiene requestIdleCallback.
    const idle = (cb: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(cb, { timeout: 3000 }) : setTimeout(cb, 1500))
    idle(run)
    const onVis = () => document.visibilityState === 'visible' && idle(run)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])
}

function AppLayout() {
  usePrefetchMap()
  return (
    // Marco fijo a pantalla completa: el contenido hace scroll dentro de <main> y la barra queda
    // fuera del scroll. Con la barra position:fixed sobre el scroll del documento, Safari iOS la
    // dejaba "colgando" a media pantalla al cambiar la altura visible.
    <div className="fixed inset-0 flex flex-col lg:flex-row">
      <BackgroundFx />
      <div aria-hidden className="status-scrim" />
      <Sidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!isSupabaseConfigured && (
          <div className="bg-warning/15 px-4 py-2 text-center text-sm text-warning pt-safe">
            Falta configurar Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
          </div>
        )}
        <main id="app-scroll" className="relative z-[1] min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8 lg:overflow-x-hidden lg:pb-16">
          <BackToHub />
          <PushNotice />
          <SettingsLink />
          <AnimatedOutlet />
        </main>
        <TabBar />
      </div>
    </div>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route
              element={
                <RequireAuth>
                  <AppLayout />
                </RequireAuth>
              }
            >
              <Route index element={<TodayPage />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="sleep" element={<SleepPage />} />
              <Route path="training" element={<TrainingPage />} />
              <Route path="finance" element={<FinancePage />} />
              <Route path="progress" element={<ProgressPage />} />
              <Route path="goals" element={<GoalsPage />} />
              <Route path="youtube" element={<YoutubePage />} />
              <Route path="spotify" element={<SpotifyPage />} />
              <Route path="netflix" element={<NetflixPage />} />
              <Route path="steam" element={<SteamPage />} />
              <Route path="books" element={<BooksPage />} />
              <Route path="datos" element={<DatosPage />} />
              <Route path="map" element={<MapPage />} />
              <Route path="weather" element={<WeatherPage />} />
              <Route path="week" element={<WeekPage />} />
              <Route path="contacts" element={<ContactsPage />} />
              <Route path="consumo" element={<IntakePage />} />
              <Route path="ordenador" element={<PcPage />} />
              <Route path="aire" element={<AirPage />} />
              <Route path="relaciones" element={<RelationsPage />} />
              <Route path="cambios" element={<ChangesPage />} />
              <Route path="dia" element={<DayPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}
