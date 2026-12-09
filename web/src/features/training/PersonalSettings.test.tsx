import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AthleteProfile } from './vo2'

let query: { data: AthleteProfile | undefined; isError: boolean }

vi.mock('./api', () => ({
  useAthleteProfile: () => query,
  useSaveAthleteProfile: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, isError: false }),
}))

import { PersonalSettings } from './PersonalSettings'
import { EMPTY_PROFILE } from './vo2'

describe('Ajustes · Datos personales', () => {
  it('si el perfil no se pudo cargar lo dice y no monta un formulario en blanco', () => {
    query = { data: undefined, isError: true }
    render(<PersonalSettings />)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudieron cargar tus datos')
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
  })

  it('mientras carga no pinta nada; con perfil, el formulario con sus valores', () => {
    query = { data: undefined, isError: false }
    const { container, unmount } = render(<PersonalSettings />)
    expect(container).toBeEmptyDOMElement()
    unmount()
    query = { data: { ...EMPTY_PROFILE, weight_kg: 74.5 }, isError: false }
    render(<PersonalSettings />)
    expect(screen.getByLabelText('Peso (kg)')).toHaveValue('74,5')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
