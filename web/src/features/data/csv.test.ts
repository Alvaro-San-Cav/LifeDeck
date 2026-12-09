import { csvCell, habitLogsToCsv } from './csv'

describe('csvCell', () => {
  it('deja tal cual los valores simples', () => {
    expect(csvCell('hola')).toBe('hola')
    expect(csvCell(2.5)).toBe('2.5')
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
  })
  it('entrecomilla comas, comillas y saltos de línea', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('dijo "hola"')).toBe('"dijo ""hola"""')
    expect(csvCell('línea1\nlínea2')).toBe('"línea1\nlínea2"')
    expect(csvCell(' borde ')).toBe('" borde "')
  })
  it('neutraliza fórmulas sólo en celdas de texto', () => {
    expect(csvCell('=SUM(A1)', { text: true })).toBe("'=SUM(A1)")
    expect(csvCell('-3', { text: true })).toBe("'-3")
    expect(csvCell(-3)).toBe('-3')
  })
})

describe('habitLogsToCsv', () => {
  const habits = [
    { id: 'h1', name: 'Leer', target_qty: 1, unit: null },
    { id: 'h2', name: 'Agua', target_qty: 8, unit: 'vasos' },
  ]
  it('genera cabecera, BOM, CRLF y filas ordenadas', () => {
    const csv = habitLogsToCsv(
      [
        { habit_id: 'h1', date: '2026-01-02', value: 1, note: 'capítulo 3, genial', skipped: false },
        { habit_id: 'h2', date: '2026-01-01', value: 5, note: null, skipped: false },
        { habit_id: 'h1', date: '2026-01-01', value: 0, note: null, skipped: true },
      ],
      habits,
    )
    expect(csv.startsWith('﻿')).toBe(true)
    const lines = csv.slice(1).split('\r\n')
    expect(lines[0]).toBe('fecha,hábito,valor,objetivo,unidad,saltado,nota')
    expect(lines[1]).toBe('2026-01-01,Agua,5,8,vasos,no,')
    expect(lines[2]).toBe('2026-01-01,Leer,0,1,,sí,')
    expect(lines[3]).toBe('2026-01-02,Leer,1,1,,no,"capítulo 3, genial"')
    expect(lines[4]).toBe('')
  })
  it('marca hábitos inexistentes', () => {
    const csv = habitLogsToCsv([{ habit_id: 'x', date: '2026-01-01', value: 1 }], habits)
    expect(csv).toContain('(hábito eliminado)')
  })
})
