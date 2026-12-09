import { describe, expect, it } from 'vitest'
import { placeAlertPayload, shouldRelease } from '../../../../supabase/functions/place-alerts/logic.ts'

describe('aviso «Estás cerca de…»', () => {
  it('con contacto: su nombre y dónde vive', () => {
    expect(placeAlertPayload({ id: 'p1', name: 'Casa de Óscar' }, { name: 'Óscar Navarro', address: '3º B, al lado de Chamberí' })).toEqual({
      title: 'Estás cerca de casa de Óscar',
      body: 'Óscar Navarro · 3º B, al lado de Chamberí',
      url: '/map',
      tag: 'place-p1',
    })
  })
  it('sin contacto ni dirección', () => {
    expect(placeAlertPayload({ id: 'p2', name: 'Mercadona' }, null)).toMatchObject({ title: 'Estás cerca de Mercadona', body: '' })
    expect(placeAlertPayload({ id: 'p3', name: 'Casa Ana' }, { name: 'Ana', address: null }).body).toBe('Ana')
  })
  it('solo se reintenta si todos fallan por algo pasajero', () => {
    expect(shouldRelease([{ ok: false, status: 500 }])).toBe(true)
    expect(shouldRelease([{ ok: false, status: 410 }])).toBe(false)
    expect(shouldRelease([{ ok: true }, { ok: false, status: 500 }])).toBe(false)
    expect(shouldRelease([])).toBe(false)
  })
})
