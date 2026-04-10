// Driver Portal PWA Service Worker
// Strategy: cache-first for app shell (HTML/CSS/JS), network-only for API calls
const CACHE = 'driver-v2';
const SHELL = ['/', '/driver', '/driver/login'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // Only handle same-origin requests — let cross-origin (fonts, CDN, API) go straight to network
  if (url.origin !== self.location.origin) {
    return;
  }

  // Always go to network for API calls and SSE streams
  if (url.pathname.startsWith('/api')) {
    return;
  }

  // For navigation requests (page loads) - serve from cache, fall back to network
  if (e.request.mode === 'navigate') {
    e.respondWith(
      caches.match('/').then(cached => cached || fetch(e.request))
    );
    return;
  }

  // For same-origin assets - cache first, then network
  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(res => {
        if (res.ok && e.request.method === 'GET') {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
        return res;
      });
    })
  );
});
