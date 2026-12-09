import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Sidebar />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Sidebar (escritorio)', () => {
  it('lleva todas las secciones: las 5 principales, las del hub y Ajustes', () => {
    renderAt('/')
    for (const name of ['Menú', 'Agenda', 'Sueño', 'Entreno', 'Finanzas', 'Progreso', 'Metas', 'Mapa', 'Aire', 'Ocio digital', 'Ajustes']) {
      expect(screen.getByRole('link', { name: new RegExp(`^${name}`) })).toBeInTheDocument()
    }
  })

  it('la previsión se llama «Tiempo», como la página y el módulo del hub (no «Clima»)', () => {
    renderAt('/')
    expect(screen.getByRole('link', { name: /^Tiempo/ })).toHaveAttribute('href', '/weather')
    expect(screen.queryByRole('link', { name: /Clima/ })).not.toBeInTheDocument()
  })

  it('«Ocio digital» queda activo en las fuentes de Datos', () => {
    renderAt('/spotify')
    expect(screen.getByRole('link', { name: /^Ocio digital/ })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /^Menú/ })).not.toHaveAttribute('aria-current')
  })

  it('1–5 abren las secciones principales y «,» Ajustes', () => {
    renderAt('/')
    fireEvent.keyDown(window, { key: '4' })
    expect(screen.getByTestId('where')).toHaveTextContent('/training')
    fireEvent.keyDown(window, { key: ',' })
    expect(screen.getByTestId('where')).toHaveTextContent('/settings')
  })

  it('los atajos no actúan escribiendo, con modificadores ni con una hoja abierta', () => {
    renderAt('/')
    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: '2' })
    fireEvent.keyDown(window, { key: '2', ctrlKey: true })
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
    input.remove()

    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    document.body.appendChild(dialog)
    fireEvent.keyDown(window, { key: '3' })
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
    dialog.remove()
  })

  it('volver a pulsar Menú estando en Menú emite lifedeck:hub-home', () => {
    renderAt('/')
    const spy = vi.fn()
    window.addEventListener('lifedeck:hub-home', spy)
    fireEvent.click(screen.getByRole('link', { name: /^Menú/ }))
    window.removeEventListener('lifedeck:hub-home', spy)
    expect(spy).toHaveBeenCalledTimes(1)
  })
})
