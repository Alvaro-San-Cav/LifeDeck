import { describe, expect, it } from 'vitest'
import { dayMonthText, daysInMonth, due, emptyInput, importSummary, nextOccurrence, overdueText, parseVcf, parseVDate, search, sinceText, tags, toVcf, upcoming, validBirthday } from './logic'
import type { Contact } from './types'

const c = (over: Partial<Contact>): Contact => ({ id: over.name ?? 'x', ...emptyInput('X'), ...over }) as Contact

describe('contactos: fechas', () => {
  it('próximo cumpleaños, incluido hoy, y 29 de febrero', () => {
    expect(nextOccurrence(11, 16, '2026-11-16')).toEqual({ date: '2026-11-16', inDays: 0, year: 2026 })
    expect(nextOccurrence(1, 5, '2026-11-16')).toMatchObject({ date: '2027-01-05', inDays: 50, year: 2027 })
    expect(nextOccurrence(2, 29, '2026-11-16').date).toBe('2027-02-28')
    expect(nextOccurrence(2, 29, '2027-11-16').date).toBe('2028-02-29')
  })
  it('próximos 30 días con edad y otras fechas', () => {
    const list = upcoming(
      [
        c({ name: 'Ana', birth_month: 11, birth_day: 20, birth_year: 1990 }),
        c({ name: 'Pablo', birth_month: 3, birth_day: 1 }),
        c({ name: 'Eva', dates: [{ label: 'Aniversario', month: 11, day: 17, year: 2020 }] }),
      ],
      '2026-11-16',
    )
    expect(list.map((u) => [u.contact.name, u.inDays, u.years])).toEqual([
      ['Eva', 1, 6],
      ['Ana', 4, 36],
    ])
  })
  it('a quién toca escribir', () => {
    const list = due(
      [
        c({ name: 'A', every_days: 30, last_contact: '2026-09-01' }),
        c({ name: 'B', every_days: 30, last_contact: '2026-11-10' }),
        c({ name: 'C', every_days: 7, last_contact: null }),
        c({ name: 'D' }),
      ],
      '2026-11-16',
    )
    expect(list.map((d) => d.contact.name)).toEqual(['A', 'C'])
    expect(list[0].overdue).toBe(46)
    expect(sinceText('2026-11-15', '2026-11-16')).toBe('ayer')
    expect(sinceText('2026-05-16', '2026-11-16')).toBe('hace 6 meses')
  })
  it('el retraso solo se pinta si hay una fecha desde la que contarlo', () => {
    const list = due(
      [
        c({ name: 'A', every_days: 30, last_contact: '2026-09-01' }),
        c({ name: 'C', every_days: 30, last_contact: null }),
        c({ name: 'E', every_days: 30, last_contact: '2026-10-16' }),
        c({ name: 'F', every_days: 30, last_contact: '2026-10-17' }),
      ],
      '2026-11-16',
    )
    const text = Object.fromEntries(list.map((d) => [d.contact.name, overdueText(d)]))
    expect(text.A).toBe(' · 46 días de retraso')
    // Sin registros: «sin registros» a secas, no «30 días de retraso».
    expect(text.C).toBe('')
    expect(text.E).toBe(' · 1 día de retraso')
    // Toca hoy: sin retraso todavía.
    expect(text.F).toBe('')
  })
})

describe('contactos: texto', () => {
  it('etiquetas y búsqueda sin tildes', () => {
    expect(tags('café, Jazz ,, cafe\nvino')).toEqual(['café', 'Jazz', 'vino'])
    const list = [c({ name: 'Ana', likes: ['Café'] }), c({ name: 'Pablo', gifts: ['libro de cocina'] })]
    expect(search(list, 'cafe').map((x) => x.name)).toEqual(['Ana'])
    expect(search(list, 'COCINA').map((x) => x.name)).toEqual(['Pablo'])
  })
  it('vCard de iPhone/Google', () => {
    expect(parseVDate('1604-03-15')).toEqual({ month: 3, day: 15, year: null })
    expect(parseVDate('--0315')).toEqual({ month: 3, day: 15, year: null })
    expect(parseVDate('19900315')).toEqual({ month: 3, day: 15, year: 1990 })
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:García;Ana;;;',
      'FN:Ana García',
      'TEL;type=CELL:+34 600 000 000',
      'item1.EMAIL;type=INTERNET:ana@example.com',
      'BDAY;X-APPLE-OMIT-YEAR=1604:1604-03-15',
      'NOTE:Le encanta el café\\, mucho',
      'END:VCARD',
      'BEGIN:VCARD',
      'N:Pérez;Pablo;;;',
      'BDAY:1985-12-0',
      ' 1',
      'END:VCARD',
    ].join('\r\n')
    const r = parseVcf(vcf)
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ name: 'Ana García', phone: '+34 600 000 000', email: 'ana@example.com', birth_month: 3, birth_day: 15, birth_year: null, notes: 'Le encanta el café, mucho' })
    expect(r[1]).toMatchObject({ name: 'Pablo Pérez', birth_month: 12, birth_day: 1, birth_year: 1985 })
  })
})

describe('contactos: vCard con clasificación', () => {
  it('lee etiquetas, empresa, relación, círculo y vínculo', () => {
    const vcf = [
      'BEGIN:VCARD', 'VERSION:3.0', 'FN:Clara', 'TEL:+34 600 000 000', 'ORG:Banco Norte;Soria', 'TITLE:Analista',
      'CATEGORIES:uni,Erasmus,uni', 'X-LIFEDECK-RELATION:familia', 'X-LIFEDECK-CIRCLE:cercano',
      'X-LIFEDECK-VIA:Nora', 'X-LIFEDECK-STUDY:UNED', 'X-LIFEDECK-VIA-LABEL:madre',
      'X-LIFEDECK-PARTNER:Pablo', 'X-LIFEDECK-KIDS:Hugo\\, Alba', 'X-LIFEDECK-PETS:Rex (perro)', 'END:VCARD',
      'BEGIN:VCARD', 'FN:Otro', 'X-LIFEDECK-RELATION:inventada', 'X-LIFEDECK-CIRCLE:mejor', 'END:VCARD',
    ].join('\r\n')
    const [a, b] = parseVcf(vcf)
    expect(a).toMatchObject({ name: 'Clara', work: 'Banco Norte · Soria · Analista', tags: ['uni', 'Erasmus'], relation: 'familia', circle: 'cercano', via_name: 'Nora', via_label: 'madre', study: 'UNED', partner: 'Pablo', kids: ['Hugo', 'Alba'], pets: ['Rex (perro)'] })
    expect(b).toMatchObject({ relation: 'amigos', circle: null, tags: [], work: null, partner: null, kids: [], pets: [] })
    expect(b.via_name).toBeUndefined()
  })
  it('busca por etiqueta y trabajo', () => {
    const list = [c({ name: 'Ana', tags: ['uni'] }), c({ name: 'Pablo', work: 'Acme' })]
    expect(search(list, 'uni').map((x) => x.name)).toEqual(['Ana'])
    expect(search(list, 'acme').map((x) => x.name)).toEqual(['Pablo'])
  })
})

describe('toVcf', () => {
  const A = '11111111-1111-4111-8111-111111111111'
  const B = '22222222-2222-4222-8222-222222222222'
  it('ida y vuelta conserva todos los campos que se pueden retocar', () => {
    const list = [
      c({ id: A, name: 'Nora', relation: 'pareja', circle: 'intimo', birth_month: 4, birth_day: 5, birth_year: 1996 }),
      c({
        id: B, name: 'Meri; trabajo, móvil', relation: 'trabajo', circle: 'conocido', phone: '+34 600', email: 'a@b.c',
        birth_month: 11, birth_day: 2, tags: ['uni', 'acme'], work: 'Acme · soporte', study: 'UNED', via_id: A, via_label: 'móvil',
        partner: 'Pablo', kids: ['Hugo', 'Alba'], pets: ['Rex (perro)'], likes: ['café'], dislikes: ['ajo'], gifts: ['libro'],
        topics: ['viaje'], every_days: 30, notes: 'línea 1\nlínea 2; con \\ barra',
      }),
    ]
    const [m, x] = parseVcf(toVcf(list))
    expect(m).toMatchObject({ id: A, name: 'Nora', relation: 'pareja', circle: 'intimo', birth_month: 4, birth_day: 5, birth_year: 1996 })
    expect(x).toMatchObject({
      id: B, name: 'Meri; trabajo, móvil', relation: 'trabajo', circle: 'conocido', phone: '+34 600', email: 'a@b.c',
      birth_month: 11, birth_day: 2, birth_year: null, tags: ['uni', 'acme'], work: 'Acme · soporte', study: 'UNED', via_name: 'Nora',
      via_label: 'móvil', partner: 'Pablo', kids: ['Hugo', 'Alba'], pets: ['Rex (perro)'], likes: ['café'], dislikes: ['ajo'],
      gifts: ['libro'], topics: ['viaje'], every_days: 30, notes: 'línea 1\nlínea 2; con \\ barra',
    })
  })
  it('ignora IDs que no son UUID', () => {
    const [x] = parseVcf('BEGIN:VCARD\r\nFN:Ana\r\nX-LIFEDECK-ID:hola\r\nX-LIFEDECK-EVERY:0\r\nEND:VCARD')
    expect(x.id).toBeUndefined()
    expect(x.every_days).toBeNull()
  })
})

describe('contactos: validación y textos', () => {
  it('cumpleaños válido: día que exista en el mes, año entre 1900 y hoy', () => {
    const t = '2026-11-19'
    expect(validBirthday(null, null, null, t)).toBe(true)
    expect(validBirthday(15, 3, null, t)).toBe(true)
    expect(validBirthday(29, 2, null, t)).toBe(true)
    expect(validBirthday(29, 2, 2001, t)).toBe(false)
    expect(validBirthday(29, 2, 2000, t)).toBe(true)
    expect(validBirthday(31, 4, null, t)).toBe(false)
    expect(validBirthday(45, 1, null, t)).toBe(false)
    expect(validBirthday(15, null, null, t)).toBe(false)
    expect(validBirthday(15, 3, 19, t)).toBe(false)
    expect(validBirthday(15, 3, 2030, t)).toBe(false)
    expect(validBirthday(null, null, 1990, t)).toBe(false)
    expect(daysInMonth(2)).toBe(29)
    expect(daysInMonth(2, 2026)).toBe(28)
  })
  it('fechas vCard imposibles se descartan', () => {
    expect(parseVDate('1990-02-30')).toBeNull()
    expect(parseVDate('--0431')).toBeNull()
    expect(parseVDate('--0229')).toEqual({ month: 2, day: 29, year: null })
  })
  it('mes fuera de rango no pinta «undefined»', () => {
    expect(dayMonthText(3, 15, 1990)).toBe('15 de marzo de 1990')
    expect(dayMonthText(13, 1)).not.toContain('undefined')
  })
  it('resumen de importación con singulares', () => {
    expect(importSummary({ added: 1, updated: 1, linked: 0 }, 1)).toBe('1 contacto nuevo, 1 actualizado (1 traía cumpleaños). Los que ya tenías no se duplican.')
    expect(importSummary({ added: 3, updated: 0, linked: 2 }, 0)).toBe('3 contactos nuevos, 2 vinculados. Los que ya tenías no se duplican.')
    expect(importSummary({ added: 0, updated: 0, linked: 0 }, 4)).toMatch(/^Nada nuevo/)
  })
})
