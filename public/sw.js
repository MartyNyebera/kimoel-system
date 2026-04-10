// Driver Portal PWA Service Worker
// Strategy: network-first for everything except offline fallback for navigation
// JS/CSS bundles are NOT cached — they have content hashes and must always be fresh

self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  // Clear ALL old caches on activate
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // Skip cross-origin requests entirely (fonts, CDN, Render API)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Skip API calls — always network
  if (url.pathname.startsWith('/api')) {
    return;
  }

  // Skip hashed JS/CSS bundles — always network so deploys take effect immediately
  if (url.pathname.match(/\.(js|css)$/) && url.pathname.includes('.')) {
    return;
  }

  // For navigation (page loads) — network first, no caching
  // This ensures users always get the latest HTML/app on every visit
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/')));
    return;
  }
});
