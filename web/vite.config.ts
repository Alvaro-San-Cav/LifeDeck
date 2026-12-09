/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/** Publica scriptable/widget.js en /scriptable/widget.js: lo descarga el cargador de Scriptable. */
/** "x.y.z" o "x.y.z (sha)" con el commit de Vercel. Misma lógica que formatAppVersion (features/pwa). */
function appVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
  const sha = (process.env.VERCEL_GIT_COMMIT_SHA ?? '').trim().slice(0, 7)
  return sha ? `${pkg.version} (${sha})` : pkg.version
}

function scriptableWidget(): Plugin {
  return {
    name: 'scriptable-widget',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'scriptable/widget.js',
        source: readFileSync(new URL('../scriptable/widget.js', import.meta.url), 'utf8'),
      })
    },
  }
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  // scriptable/widget.js (fuera de web/) se importa con ?raw en Ajustes
  server: { fs: { allow: [".."] } },
  plugins: [
    react(),
    tailwindcss(),
    scriptableWidget(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      // autoUpdate: el SW nuevo se activa solo (skipWaiting en sw.ts); features/pwa/PwaShell registra el
      // SW con virtual:pwa-register/react, avisa de la versión nueva y fuerza update() al volver a la app.
      registerType: 'autoUpdate',
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
        globIgnores: ['scriptable/**'],
      },
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'LifeDeck',
        short_name: 'LifeDeck',
        description: 'Hábitos, agenda, sueño, entreno y finanzas',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#07080c',
        theme_color: '#07080c',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      devOptions: { enabled: false, type: 'module' },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'api/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
})
