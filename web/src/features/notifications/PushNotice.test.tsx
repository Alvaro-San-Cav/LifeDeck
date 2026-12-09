import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { PushNotice } from './PushNotice'
import { noticeUrl } from './pushLink'

function Where() {
  const l = useLocation()
  return <span data-testid="where">{l.pathname + l.search}</span>
}

describe('PushNotice', () => {
  it('enseña el aviso pulsado y deja la URL limpia', async () => {
    const path = noticeUrl('/sleep', 'https://app.test', 'SISTEMA // Apagado en 30 min', 'Cierra pantallas.')
    render(
      <MemoryRouter initialEntries={[path]}>
        <PushNotice />
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('SISTEMA // Apagado en 30 min')).toBeTruthy()
    expect(screen.getByText('Cierra pantallas.')).toBeTruthy()
    expect(screen.getByTestId('where').textContent).toBe('/sleep')
  })
})
