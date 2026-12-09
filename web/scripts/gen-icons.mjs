// Genera los iconos de la PWA desde public/favicon.svg, a sangre (fondo oscuro de borde a borde).
// El preset de @vite-pwa/assets-generator rellenaba con blanco el de iOS y el maskable.
// Uso: npm run icons
import sharp from 'sharp'
import { readFileSync, writeFileSync } from 'node:fs'

const svg = readFileSync('public/favicon.svg')
const out = (name, size) => sharp(svg, { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toFile(`public/${name}`)

await Promise.all([
  out('pwa-64x64.png', 64),
  out('pwa-192x192.png', 192),
  out('pwa-512x512.png', 512),
  out('maskable-icon-512x512.png', 512),
  out('apple-touch-icon-180x180.png', 180),
])

// favicon.ico con un PNG de 48 px dentro (formato ICO con imagen PNG, válido en todos los navegadores).
const png = await sharp(svg, { density: 384 }).resize(48, 48).png().toBuffer()
const head = Buffer.alloc(22)
head.writeUInt16LE(0, 0)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(1, 4)
head.writeUInt8(48, 6)
head.writeUInt8(48, 7)
head.writeUInt8(0, 8)
head.writeUInt8(0, 9)
head.writeUInt16LE(1, 10)
head.writeUInt16LE(32, 12)
head.writeUInt32LE(png.length, 14)
head.writeUInt32LE(22, 18)
writeFileSync('public/favicon.ico', Buffer.concat([head, png]))
console.log('iconos generados')
