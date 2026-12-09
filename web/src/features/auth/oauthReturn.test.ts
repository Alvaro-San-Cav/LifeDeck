import { readOAuthReturn } from './oauthReturn'

describe('readOAuthReturn', () => {
  it('sin parámetros no hay nada que hacer', () => {
    expect(readOAuthReturn('')).toEqual({ code: null, error: null })
  })

  it('lee el código de vuelta', () => {
    expect(readOAuthReturn('?code=abc')).toEqual({ code: 'abc', error: null })
  })

  it('prefiere error_description a error', () => {
    expect(readOAuthReturn('?error=access_denied&error_description=Signups+not+allowed')).toEqual({
      code: null,
      error: 'Signups not allowed',
    })
    expect(readOAuthReturn('?error=access_denied')).toEqual({ code: null, error: 'access_denied' })
  })

  it('con error no canjea el código aunque venga', () => {
    expect(readOAuthReturn('?code=abc&error=server_error').code).toBeNull()
  })

  it('un código vacío cuenta como ausente', () => {
    expect(readOAuthReturn('?code=').code).toBeNull()
  })
})
