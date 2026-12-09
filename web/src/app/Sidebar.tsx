import { useEffect, type MouseEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { IconChip, IconHub } from '../components/hudIcons'
import { cx } from '../components/ui'
import { useOnline } from '../features/pwa/useOnline'
import { motionReduced } from '../lib/theme'
import { EXPLORE_NAV, HUB_HOME_EVENT, PRIMARY_NAV, type NavItem } from './navItems'
import { isDatosChild } from './routes'

/** ¿El foco está en algo donde se escribe? Entonces los atajos de teclado no actúan. */
function typingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

/**
 * Atajos de escritorio: 1–5 abren las secciones principales y «,» Ajustes (como en macOS).
 * No actúan escribiendo, con modificadores ni con una hoja abierta.
 */
function useNavShortcuts() {
  const navigate = useNavigate()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typingTarget(e.target)) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      const n = Number(e.key)
      if (Number.isInteger(n) && n >= 1 && n <= PRIMARY_NAV.length) {
        e.preventDefault()
        navigate(PRIMARY_NAV[n - 1].to)
      } else if (e.key === ',') {
        e.preventDefault()
        navigate('/settings')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])
}

function isActive(item: NavItem, pathname: string): boolean {
  if (item.to === '/') return pathname === '/'
  // Las fuentes de Datos (YouTube, Spotify…) mantienen activo «Ocio digital».
  if (item.to === '/datos' && isDatosChild(pathname)) return true
  return pathname === item.to || pathname.startsWith(`${item.to}/`)
}

function SideLink({ item, kbd }: { item: NavItem; kbd?: string }) {
  const { pathname } = useLocation()
  const active = isActive(item, pathname)
  const { Icon } = item
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (item.to !== '/' || pathname !== '/') return
    // Ya en Hoy: arriba del todo y la página vuelve a su estado inicial (igual que en la barra móvil).
    e.preventDefault()
    document.getElementById('app-scroll')?.scrollTo?.({ top: 0, behavior: motionReduced() ? 'auto' : 'smooth' })
    window.dispatchEvent(new CustomEvent(HUB_HOME_EVENT))
  }
  return (
    <li>
      <Link
        to={item.to}
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        className={cx(
          'side-link press group relative flex h-9 items-center gap-3 pr-2 pl-4',
          active ? 'is-active text-text' : 'text-muted hover:text-text',
        )}
      >
        <Icon size={18} active={active} className={cx('shrink-0', active ? 'text-accent drop-shadow-[0_0_6px_currentColor]' : 'text-subtle group-hover:text-muted')} />
        <span className="min-w-0 flex-1 truncate text-[14px]">{item.label}</span>
        {kbd && (
          <kbd aria-hidden className="side-kbd">
            {kbd}
          </kbd>
        )}
      </Link>
    </li>
  )
}

/** Barra lateral de escritorio (≥1024 px): todas las secciones a la vista, sin pasar por el hub. */
export function Sidebar() {
  useNavShortcuts()
  const online = useOnline()
  const { pathname } = useLocation()
  const settingsActive = pathname === '/settings'
  return (
    <aside className="sidebar relative z-40 hidden w-[232px] shrink-0 flex-col lg:flex" aria-label="Secciones">
      <Link to="/" className="press flex items-center gap-3 px-5 pt-6 pb-5" aria-label="LifeDeck · Menú">
        <span className="side-mark" aria-hidden>
          <IconHub size={20} active />
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="font-display text-[17px] leading-none font-bold tracking-[0.08em] uppercase">LifeDeck</span>
          <span className="hud flex items-center gap-1.5 text-[9px] text-subtle">
            <span aria-hidden className={cx('status-dot', !online && 'is-off')} />
            {online ? 'En línea' : 'Sin conexión'}
          </span>
        </span>
      </Link>

      <nav className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-4" aria-label="Navegación principal">
        <ul className="flex flex-col gap-0.5">
          {PRIMARY_NAV.map((item, i) => (
            <SideLink key={item.to} item={item} kbd={String(i + 1)} />
          ))}
        </ul>
        <h2 className="hud mt-6 mb-2 px-5 text-[10px] text-subtle">
          <span className="text-accent">//</span> Explorar
        </h2>
        <ul className="flex flex-col gap-0.5">
          {EXPLORE_NAV.map((item) => (
            <SideLink key={item.to} item={item} />
          ))}
        </ul>
      </nav>

      <div className="side-foot py-3">
        <Link
          to="/settings"
          aria-current={settingsActive ? 'page' : undefined}
          className={cx(
            'side-link press group relative flex h-9 items-center gap-3 pr-2 pl-4',
            settingsActive ? 'is-active text-text' : 'text-muted hover:text-text',
          )}
        >
          <IconChip size={18} active={settingsActive} className={settingsActive ? 'text-accent' : 'text-subtle group-hover:text-muted'} />
          <span className="flex-1 text-[14px]">Ajustes</span>
          <kbd aria-hidden className="side-kbd">
            ,
          </kbd>
        </Link>
      </div>
    </aside>
  )
}
