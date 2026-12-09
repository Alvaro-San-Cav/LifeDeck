import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Explore } from './Explore'
import { project } from './mapProject'

describe('Explore', () => {
  it('diez fichas a las páginas secundarias', () => {
    render(
      <MemoryRouter>
        <Explore />
      </MemoryRouter>,
    )
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual(['/week', '/dia', '/cambios', '/relaciones', '/progress', '/contacts', '/consumo', '/ordenador', '/aire', '/datos'])
  })
})

describe('MapCard · project', () => {
  it('ajusta el trazo dentro de la caja', () => {
    const d = project([
      { lat: 40.41, lon: -3.71 },
      { lat: 40.42, lon: -3.7 },
    ])
    expect(d.startsWith('M')).toBe(true)
    const nums = d.match(/[\d.]+/g)!.map(Number)
    expect(Math.max(...nums)).toBeLessThanOrEqual(320)
    expect(project([{ lat: 1, lon: 1 }])).toBe('')
  })
})
