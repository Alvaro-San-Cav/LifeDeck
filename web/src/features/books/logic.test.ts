import { describe, expect, it } from 'vitest'
import {
  avgPagesPerDay,
  bookPct,
  daysToFinish,
  fmtBookDate,
  fmtPerDay,
  goalAria,
  goalLabel,
  goalPace,
  olSearchUrl,
  pagePatch,
  pagesByDay,
  parseOlSearch,
  readByYear,
  readInYear,
  sortLibrary,
  statusPatch,
  type Book,
} from './logic'

const book = (o: Partial<Book>): Book => ({
  id: 'x',
  title: 'T',
  author: null,
  cover_url: null,
  ol_key: null,
  pages: 300,
  status: 'reading',
  current_page: 0,
  started_on: null,
  finished_on: null,
  rating: null,
  note: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  ...o,
})

describe('progreso', () => {
  it('porcentaje, leído = 100 %, sin páginas = null', () => {
    expect(bookPct(book({ current_page: 150 }))).toBe(0.5)
    expect(bookPct(book({ status: 'read', current_page: 0 }))).toBe(1)
    expect(bookPct(book({ pages: null }))).toBeNull()
    expect(bookPct(book({ current_page: 999 }))).toBe(1)
  })
  it('días para acabar', () => {
    expect(daysToFinish(book({ current_page: 100 }), 20)).toBe(10)
    expect(daysToFinish(book({ current_page: 100 }), 0)).toBeNull()
    expect(daysToFinish(book({ current_page: 300 }), 5)).toBe(0)
  })
})

describe('páginas por día', () => {
  it('el primer registro de cada libro es la base; suma avances; ignora retrocesos', () => {
    const s = pagesByDay(
      [
        { book_id: 'a', date: '2026-11-10', page: 150 },
        { book_id: 'a', date: '2026-11-11', page: 170 },
        { book_id: 'b', date: '2026-11-11', page: 10 },
        { book_id: 'b', date: '2026-11-12', page: 40 },
        { book_id: 'a', date: '2026-11-12', page: 160 },
      ],
      '2026-11-12',
      3,
    )
    expect(s).toEqual([
      { date: '2026-11-10', pages: 0 },
      { date: '2026-11-11', pages: 20 },
      { date: '2026-11-12', pages: 30 },
    ])
    expect(avgPagesPerDay(s)).toBeCloseTo(50 / 3)
  })
  it('base antes de la ventana cuenta como referencia', () => {
    const s = pagesByDay(
      [
        { book_id: 'a', date: '2026-10-01', page: 50 },
        { book_id: 'a', date: '2026-11-12', page: 80 },
      ],
      '2026-11-12',
      2,
    )
    expect(s.at(-1)?.pages).toBe(30)
  })
})

describe('meta anual', () => {
  it('a mitad de año con la mitad hecha va en hora', () => {
    const g = goalPace(12, 24, '2026-07-02')
    expect(g.expected).toBeCloseTo(12, 0)
    expect(Math.abs(g.diff)).toBeLessThan(0.2)
    expect(g.perMonthLeft).toBeCloseTo(2, 0)
  })
  it('meta cumplida: nada por mes', () => {
    expect(goalPace(30, 24, '2026-03-01').perMonthLeft).toBe(0)
  })
  it('libros por año y del año', () => {
    const bs = [
      book({ id: '1', status: 'read', finished_on: '2026-02-01' }),
      book({ id: '2', status: 'read', finished_on: '2026-05-01' }),
      book({ id: '3', status: 'read', finished_on: '2025-05-01' }),
      book({ id: '4', status: 'reading', finished_on: null }),
      book({ id: '5', status: 'read', finished_on: null }),
    ]
    expect(readInYear(bs, 2026).map((b) => b.id)).toEqual(['2', '1'])
    expect(readByYear(bs)).toEqual([
      { year: 2026, count: 2 },
      { year: 2025, count: 1 },
    ])
  })
})

describe('patches', () => {
  it('llegar a la última página marca leído', () => {
    expect(pagePatch(book({ started_on: '2026-11-01' }), 300, '2026-11-17')).toEqual({
      current_page: 300,
      status: 'read',
      finished_on: '2026-11-17',
    })
  })
  it('guardar la página de un libro ya leído no le cambia las fechas', () => {
    const read = book({ status: 'read', current_page: 300, started_on: '2025-05-01', finished_on: '2025-06-01' })
    expect(pagePatch(read, 300, '2026-11-26')).toEqual({ current_page: 300 })
    // Tampoco inventa una fecha de inicio si no la tenía.
    expect(pagePatch(book({ status: 'read', finished_on: '2025-06-01' }), 300, '2026-11-26')).toEqual({ current_page: 300 })
  })
  it('empezar un pendiente lo pasa a leyendo con fecha de inicio', () => {
    expect(pagePatch(book({ status: 'want' }), 12, '2026-11-17')).toEqual({ current_page: 12, started_on: '2026-11-17', status: 'reading' })
  })
  it('marcar leído rellena final y páginas; volver a leyendo limpia final', () => {
    expect(statusPatch(book({ current_page: 40 }), 'read', '2026-11-17')).toEqual({ status: 'read', finished_on: '2026-11-17', current_page: 300 })
    expect(statusPatch(book({ finished_on: '2026-01-01', started_on: '2025-12-01' }), 'reading', '2026-11-17')).toEqual({
      status: 'reading',
      started_on: '2025-12-01',
      finished_on: null,
    })
  })
  it('orden de biblioteca', () => {
    const bs = [book({ id: 'r', status: 'read', finished_on: '2026-01-01' }), book({ id: 'w', status: 'want' }), book({ id: 'l', status: 'reading' })]
    expect(sortLibrary(bs).map((b) => b.id)).toEqual(['l', 'w', 'r'])
  })
})

describe('Open Library', () => {
  it('url con campos y query codificada', () => {
    const u = new URL(olSearchUrl(' el hobbit '))
    expect(u.origin).toBe('https://openlibrary.org')
    expect(u.searchParams.get('q')).toBe('el hobbit')
    expect(u.searchParams.get('fields')).toContain('cover_i')
  })
  it('parsea y descarta basura', () => {
    const r = parseOlSearch({
      docs: [
        { key: '/works/OL1W', title: 'The Hobbit', author_name: ['J.R.R. Tolkien'], cover_i: 123, number_of_pages_median: 310, first_publish_year: 1937 },
        { key: '/works/OL2W', title: 'Sin portada', cover_i: 'x', number_of_pages_median: -3 },
        { title: 'Sin clave' },
        'basura',
      ],
    })
    expect(r).toEqual([
      { ol_key: '/works/OL1W', title: 'The Hobbit', author: 'J.R.R. Tolkien', pages: 310, cover_url: 'https://covers.openlibrary.org/b/id/123-M.jpg', year: 1937 },
      { ol_key: '/works/OL2W', title: 'Sin portada', author: null, pages: null, cover_url: null, year: null },
    ])
    expect(parseOlSearch(null)).toEqual([])
  })
  it('busca en español y prefiere título y portada de la edición', () => {
    expect(new URL(olSearchUrl('colapso')).searchParams.get('lang')).toBe('es')
    const [r] = parseOlSearch({
      docs: [
        {
          key: '/works/OL3W',
          title: 'Collapse',
          author_name: ['Jared Diamond'],
          cover_i: 111,
          number_of_pages_median: 575,
          editions: { docs: [{ title: 'Colapso', cover_i: 222, number_of_pages: 744 }] },
        },
      ],
    })
    expect(r).toMatchObject({ title: 'Colapso', pages: 744, cover_url: 'https://covers.openlibrary.org/b/id/222-M.jpg' })
    const [s] = parseOlSearch({ docs: [{ key: '/works/OL4W', title: 'Collapse', cover_i: 111, editions: { docs: [{ title: 'Colapso' }] } }] })
    expect(s.cover_url).toBe('https://covers.openlibrary.org/b/id/111-M.jpg')
  })

  it('fechas en español sin desfase de zona', () => {
    expect(fmtBookDate('2026-01-01')).toBe('1 ene 2026')
    expect(fmtBookDate('2026-12-31')).toBe('31 dic 2026')
    expect(fmtBookDate(null)).toBeNull()
    expect(fmtBookDate('mal')).toBeNull()
  })

  it('páginas al día con coma decimal', () => {
    expect(fmtPerDay(0)).toBe('0')
    expect(fmtPerDay(Number.NaN)).toBe('0')
    expect(fmtPerDay(2.46)).toBe('2,5')
    expect(fmtPerDay(3)).toBe('3')
    expect(fmtPerDay(12.6)).toBe('13')
  })

  it('texto de la meta', () => {
    expect(goalLabel(null)).toBe('fijar meta ›')
    expect(goalLabel(goalPace(24, 24, '2026-06-01'))).toBe('cumplida')
    expect(goalLabel(goalPace(12, 24, '2026-07-02'))).toBe('en camino')
    expect(goalLabel(goalPace(2, 24, '2026-07-02'))).toBe('11 por detrás')
  })

  it('etiqueta accesible de la meta concuerda «libro/libros» con el número', () => {
    expect(goalAria(2026, 3, 24)).toBe('Meta 2026: 3 de 24 libros. Cambiar meta')
    expect(goalAria(2026, 1, 24)).toBe('Meta 2026: 1 de 24 libros. Cambiar meta')
    expect(goalAria(2026, 0, 1)).toBe('Meta 2026: 0 de 1 libro. Cambiar meta')
    // Sin meta fijada manda el número de leídos.
    expect(goalAria(2026, 1, null)).toBe('Meta 2026: 1 libro. Cambiar meta')
    expect(goalAria(2026, 0, null)).toBe('Meta 2026: 0 libros. Cambiar meta')
    expect(goalAria(2026, 5, null)).toBe('Meta 2026: 5 libros. Cambiar meta')
  })
})
