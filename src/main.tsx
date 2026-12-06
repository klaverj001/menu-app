import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// A new version takes over as soon as it is downloaded (sw.ts: skipWaiting + clientsClaim);
// reload once so the screen runs the new code too. Also check for a new version whenever
// the app comes back to the foreground, since a home-screen app is rarely closed.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller
  let reloaded = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload() }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then((r) => r?.update())
  })

  // A tapped notification: go to its screen (see notificationclick in sw.ts).
  const go = (url: string) => { const hash = new URL(url).hash; if (hash && hash !== location.hash) location.hash = hash }
  const pending = async () => {
    const cache = await caches.open('hk-open')
    const r = await cache.match('pending')
    if (!r) return
    await cache.delete('pending')
    go(await r.text())
  }
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open') { caches.open('hk-open').then((c) => c.delete('pending')); go(e.data.url) }
  })
  // Opening the app counts as reading: the number on the icon goes away (sw.ts bumpBadge).
  const seen = () => {
    caches.open('hk-badge').then((c) => c.delete('count'))
    if ('clearAppBadge' in navigator) navigator.clearAppBadge().catch(() => {})
  }
  pending(); seen()
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { pending(); seen() } })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
