/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'
import { clientsClaim } from 'workbox-core'

declare const self: ServiceWorkerGlobalScope

self.skipWaiting()
clientsClaim()
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

type PushPayload = {
  title: string
  body: string
  tag?: string          // same tag replaces the earlier notification on the phone
  url?: string          // in-app route to open, e.g. "#/" or "#/shopping"
  urgent?: boolean
}

self.addEventListener('push', (event) => {
  let data: PushPayload = { title: 'Hello Klaver', body: '' }
  try {
    if (event.data) data = { ...data, ...event.data.json() }
  } catch {
    data.body = event.data?.text() ?? ''
  }
  const base = self.registration.scope
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag,
      icon: `${base}icon-192.png`,
      badge: `${base}badge-96.png`,
      requireInteraction: data.urgent ?? false,
      data: { url: base + (data.url ?? '') },
    }),
  )
})

// Where a tapped notification should take the app. iOS ignores WindowClient.navigate and often opens the
// home-screen app at its start page, so the screen is also handed over two other ways: a message to an open
// app, and a note in a cache the app reads when it starts or comes back (main.tsx).
const OPEN_CACHE = 'hk-open'   // main.tsx reads it too
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = (event.notification.data as { url?: string } | null)?.url ?? self.registration.scope
  event.waitUntil(
    (async () => {
      const cache = await caches.open(OPEN_CACHE)
      await cache.put('pending', new Response(target))
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const w of windows) {
        if (w.url.startsWith(self.registration.scope)) {
          await w.focus()
          w.postMessage({ type: 'open', url: target })
          return
        }
      }
      await self.clients.openWindow(target)
    })(),
  )
})
