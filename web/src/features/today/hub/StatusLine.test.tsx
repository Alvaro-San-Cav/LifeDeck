import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { StatusLine } from './StatusLine'

// El tiempo pide la última ubicación (Supabase): fuera de este test.
vi.mock('../../weather/WeatherNow', () => ({ WeatherNow: () => null }))

function renderLine() {
  const qc = new QueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <StatusLine />
    </QueryClientProvider>,
  )
}

describe('StatusLine', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('muestra red, sincronización y reloj', () => {
    renderLine()
    expect(screen.getByText('NET:ONLINE')).toBeInTheDocument()
    expect(screen.getByText('SYNC:OK')).toBeInTheDocument()
    expect(screen.getByText(/^\d{2}\.\d{2}\.\d{2} \d{2}:\d{2}$/)).toBeInTheDocument()
  })

  it('sin red: NET:OFFLINE y punto apagado', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const { container } = renderLine()
    act(() => {
      window.dispatchEvent(new Event('offline'))
    })
    expect(screen.getByText('NET:OFFLINE')).toBeInTheDocument()
    expect(container.querySelector('.status-dot.is-off')).not.toBeNull()
  })
})
