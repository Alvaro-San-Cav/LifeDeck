import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { Input, Segmented, Sheet, Toggle } from '.'

vi.mock('../../lib/sfx', () => ({ playSfx: vi.fn() }))

describe('Segmented', () => {
  function Harness() {
    const [v, setV] = useState<'a' | 'b' | 'c'>('a')
    return (
      <Segmented
        label="Periodo"
        value={v}
        onChange={setV}
        options={[
          { value: 'a', label: 'Semana' },
          { value: 'b', label: 'Mes' },
          { value: 'c', label: 'Año' },
        ]}
      />
    )
  }

  it('las flechas mueven la selección y solo la activa es tabulable', () => {
    render(<Harness />)
    const [a, b, c] = screen.getAllByRole('radio')
    expect(a).toHaveAttribute('tabindex', '0')
    expect(b).toHaveAttribute('tabindex', '-1')
    fireEvent.keyDown(a, { key: 'ArrowRight' })
    expect(b).toHaveAttribute('aria-checked', 'true')
    expect(b).toHaveFocus()
    fireEvent.keyDown(b, { key: 'End' })
    expect(c).toHaveAttribute('aria-checked', 'true')
    fireEvent.keyDown(c, { key: 'ArrowRight' })
    expect(a).toHaveAttribute('aria-checked', 'true')
  })
})

describe('Input', () => {
  it('enlaza la pista con el campo', () => {
    render(<Input label="Importe" hint="En euros" />)
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription('En euros')
  })
})

describe('Sheet', () => {
  it('Escape cierra solo la hoja de encima', () => {
    const closeA = vi.fn()
    const closeB = vi.fn()
    render(
      <>
        <Sheet open onClose={closeA} title="Abajo">
          <p>a</p>
        </Sheet>
        <Sheet open onClose={closeB} title="Encima">
          <p>b</p>
        </Sheet>
      </>,
    )
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(closeB).toHaveBeenCalledTimes(1)
    expect(closeA).not.toHaveBeenCalled()
  })

  it('lleva el foco al diálogo y lo devuelve al cerrar', () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Abrir</button>
          <Sheet open={open} onClose={() => setOpen(false)} title="Detalle">
            <p>contenido</p>
          </Sheet>
        </>
      )
    }
    render(<Harness />)
    const opener = screen.getByRole('button', { name: 'Abrir' })
    opener.focus()
    fireEvent.click(opener)
    expect(screen.getByRole('dialog', { name: 'Detalle' }).contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('retiene el foco: Tab y Mayús+Tab dan la vuelta dentro de la hoja', () => {
    render(
      <>
        <button>Detrás</button>
        <Sheet open onClose={() => {}} title="Nuevo evento" action={<button>Guardar</button>}>
          <input aria-label="Título" />
          <button disabled>Borrar</button>
          <Segmented
            label="Tipo"
            value="a"
            onChange={() => {}}
            options={[
              { value: 'a', label: 'Uno' },
              { value: 'b', label: 'Dos' },
            ]}
          />
        </Sheet>
      </>,
    )
    const first = screen.getByRole('button', { name: 'Guardar' })
    // Último tabulable real: la opción elegida (la otra lleva tabIndex −1 y «Borrar» está deshabilitado).
    const last = screen.getByRole('radio', { name: 'Uno' })
    const middle = screen.getByRole('textbox', { name: 'Título' })
    const panel = screen.getByRole('dialog', { name: 'Nuevo evento' }).querySelector<HTMLElement>('.sheet-panel')!

    // Recién abierta el foco está en el panel: Mayús+Tab va al último, no a la página de detrás.
    expect(panel).toHaveFocus()
    expect(fireEvent.keyDown(panel, { key: 'Tab', shiftKey: true })).toBe(false)
    expect(last).toHaveFocus()

    expect(fireEvent.keyDown(last, { key: 'Tab' })).toBe(false)
    expect(first).toHaveFocus()

    expect(fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })).toBe(false)
    expect(last).toHaveFocus()

    // En medio no se toca nada: el navegador mueve el foco como siempre.
    middle.focus()
    expect(fireEvent.keyDown(middle, { key: 'Tab' })).toBe(true)
    expect(middle).toHaveFocus()

    // Si el foco se ha quedado fuera (p. ej. se borró el control enfocado), Tab lo devuelve a la hoja.
    const behind = screen.getByRole('button', { name: 'Detrás' })
    behind.focus()
    expect(fireEvent.keyDown(behind, { key: 'Tab' })).toBe(false)
    expect(first).toHaveFocus()
  })

  it('con hojas apiladas solo la de encima retiene el foco', () => {
    render(
      <>
        <Sheet open onClose={() => {}} title="Abajo">
          <button>De abajo</button>
        </Sheet>
        <Sheet open onClose={() => {}} title="Encima">
          <button>De encima</button>
        </Sheet>
      </>,
    )
    const top = screen.getByRole('dialog', { name: 'Encima' })
    const lastTop = screen.getByRole('button', { name: 'De encima' })
    lastTop.focus()
    expect(fireEvent.keyDown(lastTop, { key: 'Tab' })).toBe(false)
    // Da la vuelta al primer control de la de encima (su «Cerrar»), no al de la hoja de abajo.
    expect(top.contains(document.activeElement)).toBe(true)
    expect(lastTop).not.toHaveFocus()
  })

  it('no intercepta Tab en un campo de fecha u hora del borde: la vuelta la cierran los centinelas', () => {
    render(
      <Sheet open onClose={() => {}} title="Editar hora">
        <input type="datetime-local" aria-label="Hora" />
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Editar hora' })
    const close = screen.getByRole('button', { name: 'Cerrar' })
    const field = screen.getByLabelText('Hora')
    const [before, after] = dialog.querySelectorAll<HTMLElement>('[data-sheet-guard]')

    // Último control, pero con paradas internas (día, mes, año, hora…): el Tab es del navegador.
    field.focus()
    expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(true)
    expect(field).toHaveFocus()
    // Cuando de verdad sale del campo cae en el centinela del final, que lo lleva al primero.
    after.focus()
    expect(close).toHaveFocus()

    // Los centinelas quedan fuera del panel: no cuentan como primero ni como último.
    expect(fireEvent.keyDown(close, { key: 'Tab', shiftKey: true })).toBe(false)
    expect(field).toHaveFocus()
    before.focus()
    expect(field).toHaveFocus()
  })

  it('con Mayús+Tab tampoco intercepta un campo de fecha que sea el primero', () => {
    render(
      <Sheet open onClose={() => {}} title="Fecha">
        <button>Hecho</button>
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Fecha' })
    const close = screen.getByRole('button', { name: 'Cerrar' })
    // «Cerrar» va el primero en todas las hojas; se pone un campo de fecha delante para probar ese borde.
    const field = document.createElement('input')
    field.type = 'date'
    close.before(field)
    field.focus()
    expect(fireEvent.keyDown(field, { key: 'Tab', shiftKey: true })).toBe(true)
    expect(field).toHaveFocus()
    dialog.querySelector<HTMLElement>('[data-sheet-guard]')!.focus()
    expect(screen.getByRole('button', { name: 'Hecho' })).toHaveFocus()
  })

  describe('contenido que desborda', () => {
    const overflow = (el: HTMLElement) => {
      Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 900 })
      Object.defineProperty(el, 'clientHeight', { configurable: true, value: 400 })
    }
    const scrollerOf = (name: string) => screen.getByRole('dialog', { name }).querySelector<HTMLElement>('.overflow-y-auto')!

    it('sin controles dentro, el contenido es una parada de Tab para poder desplazarlo con el teclado', () => {
      render(
        <Sheet open onClose={() => {}} title="VO2 máx">
          <p>texto largo</p>
        </Sheet>,
      )
      const close = screen.getByRole('button', { name: 'Cerrar' })
      const scroller = scrollerOf('VO2 máx')
      overflow(scroller)

      // «Cerrar» ya no es el último: Tab sigue hasta el contenido en vez de quedarse en él.
      close.focus()
      expect(fireEvent.keyDown(close, { key: 'Tab' })).toBe(true)
      expect(scroller).toHaveAttribute('tabindex', '0')

      scroller.focus()
      expect(fireEvent.keyDown(scroller, { key: 'Tab' })).toBe(false)
      expect(close).toHaveFocus()
      expect(fireEvent.keyDown(close, { key: 'Tab', shiftKey: true })).toBe(false)
      expect(scroller).toHaveFocus()
    })

    it('si cabe entero no se añade ninguna parada', () => {
      render(
        <Sheet open onClose={() => {}} title="Corta">
          <p>texto</p>
        </Sheet>,
      )
      const close = screen.getByRole('button', { name: 'Cerrar' })
      close.focus()
      expect(fireEvent.keyDown(close, { key: 'Tab' })).toBe(false)
      expect(close).toHaveFocus()
      expect(scrollerOf('Corta')).not.toHaveAttribute('tabindex')
    })

    it('con controles dentro tampoco: el foco ya entra en el contenido', () => {
      render(
        <Sheet open onClose={() => {}} title="Larga">
          <button>Dentro</button>
        </Sheet>,
      )
      const inside = screen.getByRole('button', { name: 'Dentro' })
      const scroller = scrollerOf('Larga')
      overflow(scroller)
      inside.focus()
      expect(fireEvent.keyDown(inside, { key: 'Tab' })).toBe(false)
      expect(screen.getByRole('button', { name: 'Cerrar' })).toHaveFocus()
      expect(scroller).not.toHaveAttribute('tabindex')
    })
  })
})

describe('Toggle', () => {
  it('amplía la zona táctil a 44 px de alto sin cambiar el dibujo', () => {
    render(<Toggle label="Todo el día" checked={false} onChange={() => {}} />)
    expect(screen.getByRole('switch', { name: 'Todo el día' })).toHaveClass('h-[28px]', 'before:absolute', 'before:-inset-y-2')
  })
})
