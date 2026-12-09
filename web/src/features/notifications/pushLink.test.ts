import { describe, expect, it } from 'vitest'
import { noticeUrl, readNotice, stripNotice } from './pushLink'

const O = 'https://app.test'

describe('enlace de un aviso', () => {
  it('lleva a su sección con el texto del aviso, y la app lo lee y lo quita', () => {
    const path = noticeUrl('/sleep', O, 'SISTEMA // Apagado en 30 min', 'Cierra pantallas.')
    expect(path.startsWith('/sleep?')).toBe(true)
    const search = path.slice(path.indexOf('?'))
    expect(readNotice(search)).toEqual({ title: 'SISTEMA // Apagado en 30 min', body: 'Cierra pantallas.' })
    expect(stripNotice(search)).toBe('')
  })
  it('conserva la query propia y descarta otros orígenes', () => {
    const path = noticeUrl('/weather?d=1', O, 'Lluvia', '')
    expect(stripNotice(path.slice(path.indexOf('?')))).toBe('?d=1')
    expect(noticeUrl('https://malo.example/x', O, '', '')).toBe('/')
    expect(noticeUrl(undefined, O, '', '')).toBe('/')
  })
  it('sin texto de aviso no hay cartel', () => {
    expect(readNotice('?d=1')).toBeNull()
  })
})
