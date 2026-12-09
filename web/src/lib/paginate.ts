// Sin imports: se usa también desde web/api (runtime de Vercel).

/**
 * PostgREST devuelve como mucho `max-rows` filas por petición (1000 por defecto en Supabase).
 * Con la ventana de rachas (365 días × varios hábitos) los logs pueden superarlo, así que
 * pedimos por páginas con `.range(from, to)` hasta recibir una página incompleta.
 * `fetchPage` debe aplicar un orden estable para que las páginas no se solapen.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = 1000,
): Promise<T[]> {
  pageSize = Math.max(1, Math.floor(pageSize)) // 0 o negativo sería un bucle infinito
  const out: T[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1)
    if (error) throw error
    const rows = data ?? []
    out.push(...rows)
    if (rows.length < pageSize) return out
  }
}

/**
 * Como fetchAllPages, pero la primera página trae el total (`count: 'exact'`) y el resto se pide
 * en paralelo (de `concurrency` en `concurrency`). Para tablas grandes: 10 páginas en serie son
 * 10 viajes de ida y vuelta; así son ~2.
 */
export async function fetchPagesParallel<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown; count?: number | null }>,
  pageSize = 1000,
  concurrency = 6,
): Promise<T[]> {
  pageSize = Math.max(1, Math.floor(pageSize))
  concurrency = Math.max(1, Math.floor(concurrency))
  const first = await fetchPage(0, pageSize - 1)
  if (first.error) throw first.error
  const head = first.data ?? []
  const total = first.count
  if (total == null) {
    // Sin total: vuelta al modo en serie desde la segunda página.
    if (head.length < pageSize) return head
    const rest = await fetchAllPages((f, t) => fetchPage(f + pageSize, t + pageSize), pageSize)
    return [...head, ...rest]
  }
  // Si el servidor recorta las páginas (max-rows < pageSize), seguir a saltos de pageSize dejaría
  // huecos: se continúa con el tamaño que de verdad devuelve.
  const size = head.length > 0 && head.length < pageSize && head.length < total ? head.length : pageSize
  const starts: number[] = []
  for (let from = size; from < total; from += size) starts.push(from)
  const pages: T[][] = new Array(starts.length)
  for (let k = 0; k < starts.length; k += concurrency) {
    const batch = starts.slice(k, k + concurrency)
    const res = await Promise.all(batch.map((from) => fetchPage(from, from + size - 1)))
    res.forEach((r, x) => {
      if (r.error) throw r.error
      pages[k + x] = r.data ?? []
    })
  }
  return head.concat(...pages)
}
