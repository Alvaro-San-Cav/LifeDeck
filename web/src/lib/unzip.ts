// Lector mínimo de .zip en el navegador (sin dependencias): directorio central + DecompressionStream.
// Solo descomprime los archivos que acepta `want`; el resto ni se lee.

const EOCD = 0x06054b50
const CEN = 0x02014b50
const MAX_FILE = 120 * 1024 * 1024

export async function unzipText(buf: ArrayBuffer, want: (path: string) => boolean): Promise<Map<string, string>> {
  const dv = new DataView(buf)
  let end = -1
  // El registro final va al fondo, tras un comentario de como mucho 64 KB.
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65_557); i--) {
    if (dv.getUint32(i, true) === EOCD) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error('zip')
  const count = dv.getUint16(end + 10, true)
  let p = dv.getUint32(end + 16, true)
  const out = new Map<string, string>()
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.byteLength || dv.getUint32(p, true) !== CEN) throw new Error('zip')
    const method = dv.getUint16(p + 10, true)
    const csize = dv.getUint32(p + 20, true)
    const usize = dv.getUint32(p + 24, true)
    const nameLen = dv.getUint16(p + 28, true)
    const extraLen = dv.getUint16(p + 30, true)
    const commentLen = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const path = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (path.endsWith('/') || !want(path) || usize > MAX_FILE) continue
    const data = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true)
    const raw = new Uint8Array(buf, data, csize)
    if (method === 0) out.set(path, new TextDecoder().decode(raw))
    else if (method === 8) {
      const source = new ReadableStream<BufferSource>({
        start(c) {
          c.enqueue(raw)
          c.close()
        },
      })
      out.set(path, await new Response(source.pipeThrough(new DecompressionStream('deflate-raw'))).text())
    }
  }
  return out
}
