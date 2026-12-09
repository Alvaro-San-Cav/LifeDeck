import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { useLongPress, useUndo } from './hooks'

function Pressable({ onTap, onLong }: { onTap: () => void; onLong?: () => void }) {
  const press = useLongPress(onTap, onLong)
  return (
    <button type="button" {...press}>
      fila
    </button>
  )
}

describe('useLongPress', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('un toque normal llama a onTap', () => {
    const onTap = vi.fn()
    const onLong = vi.fn()
    render(<Pressable onTap={onTap} onLong={onLong} />)
    const b = screen.getByRole('button')
    fireEvent.pointerDown(b, { pointerType: 'touch', clientX: 0, clientY: 0 })
    act(() => void vi.advanceTimersByTime(200))
    fireEvent.pointerUp(b)
    fireEvent.click(b)
    expect(onTap).toHaveBeenCalledTimes(1)
    expect(onLong).not.toHaveBeenCalled()
  })

  it('mantener ~500 ms llama a onLongPress y suprime el click siguiente', () => {
    const onTap = vi.fn()
    const onLong = vi.fn()
    render(<Pressable onTap={onTap} onLong={onLong} />)
    const b = screen.getByRole('button')
    fireEvent.pointerDown(b, { pointerType: 'touch', clientX: 0, clientY: 0 })
    act(() => void vi.advanceTimersByTime(550))
    fireEvent.pointerUp(b)
    fireEvent.click(b)
    expect(onLong).toHaveBeenCalledTimes(1)
    expect(onTap).not.toHaveBeenCalled()
    // El siguiente toque vuelve a funcionar.
    fireEvent.pointerDown(b, { pointerType: 'touch', clientX: 0, clientY: 0 })
    fireEvent.pointerUp(b)
    fireEvent.click(b)
    expect(onTap).toHaveBeenCalledTimes(1)
  })

  it('mover el dedo más de 10 px cancela el long-press (scroll)', () => {
    const onLong = vi.fn()
    render(<Pressable onTap={vi.fn()} onLong={onLong} />)
    const b = screen.getByRole('button')
    fireEvent.pointerDown(b, { pointerType: 'touch', clientX: 0, clientY: 0 })
    fireEvent.pointerMove(b, { pointerType: 'touch', clientX: 0, clientY: 20 })
    act(() => void vi.advanceTimersByTime(800))
    expect(onLong).not.toHaveBeenCalled()
  })

  it('el clic derecho / menú contextual abre el long-press una sola vez', () => {
    const onLong = vi.fn()
    render(<Pressable onTap={vi.fn()} onLong={onLong} />)
    const b = screen.getByRole('button')
    fireEvent.pointerDown(b, { pointerType: 'touch', clientX: 0, clientY: 0 })
    act(() => void vi.advanceTimersByTime(550))
    fireEvent.contextMenu(b)
    expect(onLong).toHaveBeenCalledTimes(1)
    fireEvent.pointerDown(b, { pointerType: 'mouse', button: 2, clientX: 0, clientY: 0 })
    fireEvent.contextMenu(b)
    expect(onLong).toHaveBeenCalledTimes(2)
  })
})

describe('useUndo', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('se oculta solo pasado el tiempo', () => {
    const { result } = renderHook(() => useUndo(1000))
    act(() => result.current.show('hecho', vi.fn()))
    expect(result.current.state?.message).toBe('hecho')
    act(() => void vi.advanceTimersByTime(1100))
    expect(result.current.state).toBeNull()
  })

  it('un aviso nuevo sustituye al pendiente y reinicia el tiempo', () => {
    const first = vi.fn()
    const second = vi.fn()
    const { result } = renderHook(() => useUndo(1000))
    act(() => result.current.show('uno', first))
    act(() => void vi.advanceTimersByTime(800))
    act(() => result.current.show('dos', second))
    act(() => void vi.advanceTimersByTime(800))
    expect(result.current.state?.message).toBe('dos')
    result.current.state?.undo()
    expect(second).toHaveBeenCalled()
    expect(first).not.toHaveBeenCalled()
    act(() => result.current.dismiss())
    expect(result.current.state).toBeNull()
  })
})
