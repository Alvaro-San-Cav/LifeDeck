import { render, screen } from '@testing-library/react'
import { Sheet } from '.'

vi.mock('../../lib/sfx', () => ({ playSfx: vi.fn() }))

describe('Sheet', () => {
  it('se pinta en <body> (por encima de la barra de pestañas) y bloquea el scroll de #app-scroll', () => {
    const main = document.createElement('main')
    main.id = 'app-scroll'
    main.style.overflow = 'auto'
    document.body.appendChild(main)
    const { rerender, container } = render(
      <Sheet open onClose={() => {}} title="Prueba">
        <p>contenido</p>
      </Sheet>,
      { container: main.appendChild(document.createElement('div')) },
    )
    const dialog = screen.getByRole('dialog', { name: 'Prueba' })
    expect(dialog.parentElement).toBe(document.body)
    expect(container.contains(dialog)).toBe(false)
    expect(main.style.overflow).toBe('hidden')
    rerender(
      <Sheet open={false} onClose={() => {}} title="Prueba">
        <p>contenido</p>
      </Sheet>,
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(main.style.overflow).toBe('auto')
    main.remove()
  })
})
