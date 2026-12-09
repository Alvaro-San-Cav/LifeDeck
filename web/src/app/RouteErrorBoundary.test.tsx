import { fireEvent, render, screen } from '@testing-library/react'
import { RouteErrorBoundary } from './RouteErrorBoundary'

vi.mock('../lib/sfx', () => ({ playSfx: vi.fn() }))

let shouldThrow = true
function Boom() {
  if (shouldThrow) throw new Error('fallo de prueba')
  return <p>pantalla bien</p>
}

describe('RouteErrorBoundary', () => {
  it('muestra el aviso en vez de dejar la app en blanco y permite reintentar', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    shouldThrow = true
    render(
      <RouteErrorBoundary>
        <Boom />
      </RouteErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Esta pantalla ha fallado')
    shouldThrow = false
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(screen.getByText('pantalla bien')).toBeInTheDocument()
    spy.mockRestore()
  })

  it('un chunk que ya no existe pide recargar', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    function Stale(): never {
      throw new TypeError('Importing a module script failed.')
    }
    render(
      <RouteErrorBoundary>
        <Stale />
      </RouteErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Hay una versión nueva')
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument()
    spy.mockRestore()
  })
})
