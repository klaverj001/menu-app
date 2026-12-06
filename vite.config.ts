import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages serves the app from /<repo>/. VITE_BASE overrides it (e.g. "/" for a custom domain).
export default defineConfig(({ command }) => {
  const base = process.env.VITE_BASE ?? (command === 'build' ? '/menu-app/' : '/')
  return {
    base,
    plugins: [
      react(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        devOptions: { enabled: true, type: 'module' },
        includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'badge-96.png'],
        manifest: {
          name: 'Hello Klaver',
          short_name: 'Hello Klaver',
          description: 'Your weekly menu, recipes and groceries, planned by Claude.',
          theme_color: '#1f3a2e',
          background_color: '#f6f2ea',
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
