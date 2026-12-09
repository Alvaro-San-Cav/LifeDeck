import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '../components/ui'
import { isChunkLoadError, shouldAutoReload } from './chunkError'

type Props = { children: ReactNode }
type State = { error: unknown; hasError: boolean }

function sessionStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/**
 * Atrapa el fallo de una pantalla para que no deje la app en blanco: la barra de pestañas sigue
 * viva y se puede reintentar. Si el fallo es un chunk que ya no existe (versión nueva desplegada),
 * recarga una vez sola. Se remonta al cambiar de ruta (AnimatedOutlet tiene key por ruta).
 */
export class RouteErrorBoundary extends Component<Props, State> {
  state: State = { error: null, hasError: false }

  static getDerivedStateFromError(error: unknown): State {
    return { error, hasError: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[LifeDeck] Error en la pantalla', error, info.componentStack)
    if (isChunkLoadError(error) && shouldAutoReload(Date.now(), sessionStore())) window.location.reload()
  }

  private retry = () => {
    if (isChunkLoadError(this.state.error)) window.location.reload()
    else this.setState({ error: null, hasError: false })
  }

  render() {
    if (!this.state.hasError) return this.props.children
    const chunk = isChunkLoadError(this.state.error)
    return (
      <div role="alert" className="mx-auto flex w-full max-w-lg flex-col items-center gap-3 px-6 pt-safe py-16 text-center">
        <p className="hud text-[14px] text-danger">
          <span aria-hidden>! </span>
          {chunk ? 'Hay una versión nueva' : 'Esta pantalla ha fallado'}
        </p>
        <p className="max-w-xs text-[15px] text-muted">
          {chunk ? 'Recarga para usar la última versión de LifeDeck.' : 'Tus datos están a salvo. Prueba otra vez o vuelve más tarde.'}
        </p>
        <Button variant="tinted" className="mt-2" onClick={this.retry}>
          {chunk ? 'Recargar' : 'Reintentar'}
        </Button>
      </div>
    )
  }
}
