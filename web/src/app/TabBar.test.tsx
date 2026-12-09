import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { BackToHub, TabBar } from '../App'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <TabBar />
    </MemoryRouter>,
  )
}

describe('TabBar', () => {
  it('5 huecos: Agenda · Sueño · Menú · Entreno · Finanzas (Progreso y Metas fuera)', () => {
    renderAt('/calendar')
    const names = screen.getAllByRole('link').map((a) => (a.getAttribute('aria-label') ?? a.textContent ?? '').replace('>', ''))
    expect(names).toEqual(['Agenda', 'Sueño', 'Menú', 'Entreno', 'Finanzas'])
  })

  it('Menú queda activo en Progreso y Metas', () => {
    renderAt('/goals')
    expect(screen.getByRole('link', { name: 'Menú' })).toHaveAttribute('aria-current', 'page')
  })

  it('volver a pulsar Hoy estando en Hoy emite lifedeck:hub-home', () => {
    renderAt('/')
    const spy = vi.fn()
    window.addEventListener('lifedeck:hub-home', spy)
    fireEvent.click(screen.getByRole('link', { name: 'Menú' }))
    window.removeEventListener('lifedeck:hub-home', spy)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('pulsar Hoy desde otra pestaña solo navega', () => {
    renderAt('/sleep')
    const spy = vi.fn()
    window.addEventListener('lifedeck:hub-home', spy)
    fireEvent.click(screen.getByRole('link', { name: 'Menú' }))
    window.removeEventListener('lifedeck:hub-home', spy)
    expect(spy).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Menú' })).toHaveAttribute('aria-current', 'page')
  })
})

describe('BackToHub', () => {
  const at = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <BackToHub />
      </MemoryRouter>,
    )

  it('desde una fuente vuelve a «Ocio digital» (/datos)', () => {
    at('/spotify')
    const link = screen.getByRole('link', { name: 'Volver a Ocio digital' })
    expect(link).toHaveAttribute('href', '/datos')
    expect(link).toHaveTextContent('‹ OCIO DIGITAL')
  })

  it('desde el resto de pantallas del hub vuelve al menú', () => {
    at('/goals')
    expect(screen.getByRole('link', { name: 'Volver al menú' })).toHaveAttribute('href', '/')
  })

  it('en las pestañas principales no aparece', () => {
    at('/sleep')
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
