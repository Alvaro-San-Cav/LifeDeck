import { friendlyPasswordError, MIN_PASSWORD, validateNewPassword } from './password'

describe('validateNewPassword', () => {
  it('exige longitud mínima', () => {
    expect(validateNewPassword('corta', 'corta')).toMatch(String(MIN_PASSWORD))
  })
  it('rechaza sólo espacios', () => {
    expect(validateNewPassword('         ', '         ')).toMatch(/espacios/)
  })
  it('exige que coincidan', () => {
    expect(validateNewPassword('contraseña1', 'contraseña2')).toBe('Las contraseñas no coinciden.')
  })
  it('acepta una válida', () => {
    expect(validateNewPassword('contraseña1', 'contraseña1')).toBeNull()
  })
})

describe('friendlyPasswordError', () => {
  it('traduce los casos conocidos', () => {
    expect(friendlyPasswordError({ code: 'same_password' })).toMatch(/distinta/)
    expect(friendlyPasswordError({ code: 'weak_password' })).toMatch(/débil/)
    expect(friendlyPasswordError({ code: 'reauthentication_needed' })).toMatch(/sesión/)
    expect(friendlyPasswordError({ name: 'AuthRetryableFetchError' })).toMatch(/conexión/)
    expect(friendlyPasswordError(null)).toMatch(/No se ha podido/)
  })
})
