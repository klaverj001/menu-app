import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages serves the app from /<repo>/. VITE_BASE overrides it (e.g. "/" for a custom domain).
export default defineConfig(({ command }) => {
  const base = process.env.VITE_BASE ?? (command === 'build' ? '/menu-app/' : '/')
  return {
    base,
    // Shown at the bottom of Huishouden, so we can tell which version a phone is running.
    define: { __BUILD__: JSON.stringify(new Date().toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', dateStyle: 'short', timeStyle: 'short' })) },
    plugins: [
      react(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        devOptions: { enabled: true, type: 'module' },
        includeAssets: ['favicon.png', 'apple-touch-icon.png', 'badge-96.png'],
        manifest: {
          name: 'Hello Klaver',
          short_name: 'Hello Klaver',
          description: 'Jullie weekmenu, recepten en boodschappen, vanzelf geregeld.',
          lang: 'nl',
          theme_color: '#1e7a3a',
          background_color: '#f4f7f3',
          display: 'standalone',
          start_url: base,
          scope: base,
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
      }),
    ],
  }
})
