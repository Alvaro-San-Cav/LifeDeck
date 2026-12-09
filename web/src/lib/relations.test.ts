import { describe, expect, it } from 'vitest'
import { pairs, relate, relations, spearman, strength, type FactDay, type FactVar } from './relations'

// Ruido reproducible (LCG) en [-0.5, 0.5).
function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296 - 0.5
  }
}

const VARS: FactVar[] = [
  { key: 'score', label: 'Puntuación', unit: '', group: 'sueño', better: 'up' },
  { key: 'hours', label: 'Horas', unit: 'h', group: 'sueño', better: 'up' },
  { key: 'coffee', label: 'Cafeína', unit: 'mg', group: 'consumo', better: 'none' },
  { key: 'alcohol', label: 'Alcohol', unit: 'g', group: 'consumo', better: 'down' },
  { key: 'party', label: 'Ocio', unit: 'min', group: 'ocio', better: 'none' },
  { key: 'noise', label: 'Ruido', unit: '', group: 'otro', better: 'none' },
]

/** 84 días desde un lunes. `make(i, weekend)` da las variables de cada día. */
function days(make: (i: number, weekend: boolean) => Record<string, number | null>): FactDay[] {
  return Array.from({ length: 84 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 7, 3 + i))
    const weekend = i % 7 >= 5
    return { date: d.toISOString().slice(0, 10), weekend, v: make(i, weekend) }
  })
}

describe('spearman', () => {
  it('monótona = 1 aunque no sea lineal; empates a rangos medios; constante = null', () => {
    expect(spearman([1, 2, 3, 4], [1, 4, 9, 100])).toBeCloseTo(1)
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1)
    expect(spearman([1, 1, 2, 2], [1, 1, 2, 2])).toBeCloseTo(1)
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull()
  })
  it('etiqueta de fuerza', () => {
    expect([0.6, -0.35, 0.22].map(strength)).toEqual(['fuerte', 'media', 'débil'])
  })
})

describe('relaciones', () => {
  it('encuentra el efecto del día anterior y da la diferencia en unidades del objetivo', () => {
    const r = rng(1)
    const coffee = Array.from({ length: 84 }, () => Math.round((r() + 0.5) * 300))
    const n2 = rng(2)
    const ds = days((i) => ({ score: 85 - (i > 0 ? coffee[i - 1] : 150) / 20 + n2() * 4, hours: 7, coffee: coffee[i], alcohol: 0, party: 0, noise: n2() }))
    const res = relations(ds, VARS, 'score')
    expect(res.found[0]).toMatchObject({ driver: 'coffee', lag: 1, stable: true, split: 'thirds' })
    expect(res.found[0].rho).toBeLessThan(-0.6)
    expect(res.found[0].diff).toBeLessThan(-5) // con mucha cafeína, peor puntuación
    expect(res.found.some((f) => f.driver === 'noise')).toBe(false)
    expect(res.found.some((f) => f.driver === 'hours')).toBe(false) // misma familia: no se cruza
    expect(res.targetDays).toBe(84)
  })

  it('no confunde «es fin de semana» con el factor', () => {
    // El fin de semana hay más ocio y se duerme mejor, pero dentro de cada tipo de día no hay relación.
    const n = rng(7)
    const ds = days((_, weekend) => ({ score: (weekend ? 88 : 75) + n() * 6, hours: 7, coffee: 0, alcohol: 0, party: (weekend ? 240 : 30) + n() * 20, noise: 0 }))
    expect(relations(ds, VARS, 'score').found.some((f) => f.driver === 'party')).toBe(false)
  })

  it('con muchos ceros compara «sin» frente a «con»', () => {
    const n = rng(3)
    const ds = days((i) => {
      const drink = i % 4 === 0 ? 20 + Math.round((n() + 0.5) * 30) : 0
      return { score: 82 - (drink ? 10 : 0) + n() * 3, hours: 7, coffee: 0, alcohol: drink, party: 0, noise: 0 }
    })
    const rel = relate(ds, 'alcohol', 'score', 0)!
    expect(rel.split).toBe('zero')
    expect(rel.low.upTo).toBe(0)
    expect(rel.diff).toBeLessThan(-7)
  })

  it('un mínimo repetido que no es 0 no es «sin»: escala corta por tercios, sin pisarse', () => {
    // Ánimo 3/4/5 con el 3 en el 44 % de los días: todos los días tienen ánimo.
    const n = rng(5)
    const mood = Array.from({ length: 84 }, (_, i) => (i % 9 < 4 ? 3 : i % 9 < 7 ? 4 : 5))
    const ds = days((i) => ({ score: 60 + mood[i] * 6 + n() * 3, hours: 7, coffee: mood[i], alcohol: 0, party: 0, noise: 0 }))
    const rel = relate(ds, 'coffee', 'score', 0)!
    expect(rel.split).toBe('thirds')
    expect(rel.low).toMatchObject({ upTo: 3, n: mood.filter((m) => m === 3).length })
    expect(rel.high).toMatchObject({ from: 4, n: mood.filter((m) => m > 3).length })
  })

  it('tercios con empates: un valor que llena el centro va entero a un lado', () => {
    // 3 en pocos días, 4 en la mayoría, 5 en algunos más: el corte no puede dejar el 4 en los dos grupos.
    const n = rng(6)
    const mood = Array.from({ length: 84 }, (_, i) => (i % 10 === 0 ? 3 : i % 10 >= 8 ? 5 : 4))
    const ds = days((i) => ({ score: 60 + mood[i] * 6 + n() * 3, hours: 7, coffee: mood[i], alcohol: 0, party: 0, noise: 0 }))
    const rel = relate(ds, 'coffee', 'score', 0)!
    expect(rel.low.upTo).toBe(4)
    expect(rel.high.from).toBe(5)
    expect(rel.low.n + rel.high.n).toBe(84)
  })

  it('tercios con tope: entre días con el mismo valor no decide la fecha', () => {
    // Hábitos al 100 % dos de cada tres días (+8 puntos) y el objetivo bajando con el tiempo: el tercio alto no
    // puede ser «los 100 % más recientes».
    const n = rng(4)
    const habit = Array.from({ length: 84 }, (_, i) => (i % 3 === 0 ? 50 + (i % 4) * 10 : 100))
    const ds = days((i) => ({ score: 90 - i * 0.25 + (habit[i] === 100 ? 8 : 0) + n() * 2, hours: 7, coffee: habit[i], alcohol: 0, party: 0, noise: 0 }))
    const rel = relate(ds, 'coffee', 'score', 0)!
    expect(rel.low.upTo).toBeLessThan(100)
    expect(rel.high).toMatchObject({ from: 100, n: 56 })
    expect(rel.diff).toBeGreaterThan(6)
    expect(rel.diff).toBeLessThan(10)
  })

  it('el efecto en unidades también va sin el fin de semana y no contradice al rho', () => {
    // Se bebe casi siempre en fin de semana, cuando se duerme 2,5 h más; beber quita 1 h. En bruto, «con alcohol»
    // saldría con más sueño.
    const n = rng(8)
    const drinks = (i: number) => {
      const week = Math.floor(i / 7)
      return i % 7 === 6 || (i % 7 === 5 && week % 2 === 1) || (i % 7 === 2 && week % 2 === 0)
    }
    const ds = days((i, weekend) => ({ score: 80, hours: (weekend ? 9.5 : 7) - (drinks(i) ? 1 : 0) + n() * 0.3, coffee: 0, alcohol: drinks(i) ? 30 : 0, party: 0, noise: 0 }))
    const rel = relate(ds, 'alcohol', 'hours', 0)!
    expect(rel.rho).toBeLessThan(-0.3)
    // Sin atenuar: la hora que quita beber sale entera.
    expect(rel.diff).toBeGreaterThan(-1.2)
    expect(rel.diff).toBeLessThan(-0.8)
    expect(relations(ds, VARS.filter((v) => v.key !== 'score'), 'hours').found.find((f) => f.driver === 'alcohol' && f.lag === 0)?.diff).toBeLessThan(0)
  })

  it('las medias de cada grupo son de valores reales: nunca se salen del rango del objetivo', () => {
    // Entre semana se gasta ~5 €; los fines de semana alternan «salir» (~80 €, sin juegos) y «en casa» (0 €, ~180 min
    // de juegos), más algún día de juegos entre semana. Recentrando residuos salía «gasto: −5,68 €».
    const n = rng(12)
    const ds = days((i, weekend) => {
      const home = weekend && Math.floor(i / 7) % 2 === 0
      const games = home ? 180 + Math.round(n() * 40) : !weekend && i % 7 === 2 ? 60 + Math.round(n() * 20) : 0
      const spend = weekend ? (home ? 0 : 80 + n() * 10) : 5 + n() * 2
      return { score: spend, hours: 7, coffee: 0, alcohol: 0, party: games, noise: 0 }
    })
    const rel = relate(ds, 'party', 'score', 0)!
    const ys = ds.map((d) => d.v.score!)
    expect(rel.split).toBe('zero')
    expect(rel.rho).toBeLessThan(-0.3)
    for (const m of [rel.low.mean, rel.high.mean]) {
      expect(m).toBeGreaterThanOrEqual(Math.min(...ys))
      expect(m).toBeLessThanOrEqual(Math.max(...ys))
    }
    expect(rel.high.mean).toBeLessThan(rel.low.mean) // con juegos se gasta menos, y las dos cifras son gasto de verdad
    expect(rel.diff).toBeCloseTo(rel.high.mean - rel.low.mean)

    // Lo mismo con un objetivo con tope (hábitos al 40–100 %): antes salía «102 %».
    const capped = ds.map((d) => ({ ...d, v: { ...d.v, score: 100 - (d.v.score ?? 0) * 0.6 } }))
    const c = relate(capped, 'party', 'score', 0)!
    expect(Math.max(c.low.mean, c.high.mean)).toBeLessThanOrEqual(100)
    expect(Math.min(c.low.mean, c.high.mean)).toBeGreaterThanOrEqual(40)
  })

  it('si un grupo no tiene un tipo de día, se compara solo en el que tienen los dos', () => {
    // Solo se entrena entre semana (tres de cada cinco días) y sube la puntuación 6 puntos; el fin de semana se
    // duerme mejor de por sí. «Con entreno» frente a «sin» se mira entre semana: 36 días con, 24 sin.
    const n = rng(13)
    const ds = days((i, weekend) => {
      const train = !weekend && i % 7 < 3 ? 45 : 0
      return { score: (weekend ? 88 : 74) + (train ? 6 : 0) + n() * 2, hours: 7, coffee: 0, alcohol: 0, party: train, noise: 0 }
    })
    const rel = relate(ds, 'party', 'score', 0)!
    expect(rel.split).toBe('zero')
    expect(rel.high.n).toBe(36)
    expect(rel.low.n).toBe(24) // los 24 fines de semana sin entreno no entran en la media
    expect(rel.diff).toBeGreaterThan(5)
    expect(rel.diff).toBeLessThan(7)
    expect(rel.low.mean).toBeLessThan(77) // en bruto, «sin entreno» saldría con ~81 por los fines de semana
  })

  it('si el factor solo existe en un tipo de día no hay efecto que enseñar: se descarta', () => {
    const n = rng(11)
    const ds = days((_, weekend) => {
      const g = weekend ? 10 + Math.round((n() + 0.5) * 50) : 0
      return { score: 80, hours: (weekend ? 8.5 : 7) - g / 60 + n() * 0.2, coffee: 0, alcohol: g, party: 0, noise: 0 }
    })
    // Con alcohol solo hay fines de semana y sin él solo días entre semana: no hay tipo de día en que compararlos
    // (en bruto saldría +1 h «con alcohol»).
    expect(relate(ds, 'alcohol', 'hours', 0)).toBeNull()
    const res = relations(ds, VARS, 'hours')
    expect(res.found.some((f) => f.driver === 'alcohol' && f.lag === 0)).toBe(false)
  })

  it('los huecos no cuentan: sin dato en algún lado no hay par; con pocos pares no hay relación', () => {
    const ds = days((i) => ({ score: i < 10 ? 80 + i : null, hours: 7, coffee: i % 2 ? 100 : null, alcohol: 0, party: 0, noise: 0 }))
    expect(pairs(ds, 'coffee', 'score', 0)).toHaveLength(5)
    expect(relate(ds, 'coffee', 'score', 0)).toBeNull()
    expect(relations(ds, VARS, 'score').found).toEqual([])
  })

  it('descarta lo que no se repite en las dos mitades', () => {
    // Relación fuerte solo en la primera mitad; en la segunda, al revés.
    const n = rng(9)
    const x = Array.from({ length: 84 }, () => (n() + 0.5) * 100)
    const ds = days((i) => ({ score: (i < 42 ? x[i] : -x[i]) / 10 + n(), hours: 7, coffee: x[i], alcohol: 0, party: 0, noise: 0 }))
    expect(relate(ds, 'coffee', 'score', 0)?.stable).toBe(false)
    expect(relations(ds, VARS, 'score').found.some((f) => f.driver === 'coffee' && f.lag === 0)).toBe(false)
  })
})
