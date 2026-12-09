import { fireEvent, render, screen } from '@testing-library/react'
import { DEFAULT_SLEEP_SETTINGS, type SleepSettings } from '../sleep/types'

const updateMutate = vi.fn()
let settings: SleepSettings = { ...DEFAULT_SLEEP_SETTINGS, user_id: 'u', updated_at: '' }
/** false = los ajustes aún no han cargado (o falló la carga): `data` es undefined. */
let settingsLoaded = true

vi.mock('../sleep/api', () => ({
  useSleepSettings: () => ({ data: settingsLoaded ? settings : undefined }),
  useUpdateSleepSettings: () => ({ mutate: updateMutate, error: null }),
}))
// Solo hace falta el campo de hora: el módulo real arrastra entreno y calendario.
vi.mock('../sleep/SleepSettings', () => ({
  TimeInput: ({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) => (
    <input type="time" aria-label={label} defaultValue={value} onBlur={(e) => onCommit(e.target.value)} />
  ),
}))

import { StandUpSettings } from './StandUpSettings'

beforeEach(() => {
  updateMutate.mockReset()
  settings = { ...DEFAULT_SLEEP_SETTINGS, user_id: 'u', updated_at: '', stand_up_alert: true, stand_up_days: [0, 1, 2, 3, 4] }
  settingsLoaded = true
})

describe('StandUpSettings', () => {
  it('guarda solo la columna tocada, con los días calculados sobre los ajustes reales', () => {
    settings = { ...settings, stand_up_days: [5, 6] }
    render(<StandUpSettings />)
    fireEvent.click(screen.getByRole('button', { name: 'Lunes' }))
    expect(updateMutate).toHaveBeenCalledWith({ stand_up_days: [0, 5, 6] })
    fireEvent.click(screen.getByRole('switch', { name: 'Recordar levantarme' }))
    expect(updateMutate).toHaveBeenLastCalledWith({ stand_up_alert: false })
  })

  it('sin ajustes cargados no guarda nada (los controles enseñan valores por defecto, no los reales)', () => {
    settingsLoaded = false
    render(<StandUpSettings />)
    fireEvent.click(screen.getByRole('switch', { name: 'Recordar levantarme' }))
    for (const day of screen.queryAllByRole('button', { name: 'Lunes' })) fireEvent.click(day)
    expect(updateMutate).not.toHaveBeenCalled()
  })
})
