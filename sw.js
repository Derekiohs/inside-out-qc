// Inside Out QC service worker: lets the app open with no signal on a job site.
// Same-origin files: network first, cached copy when offline.
// Firebase traffic (database, sign-in, uploads) is never touched here.
const CACHE = 'io-shell-v9';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './styles/app.css', './img/logo-color.png', './img/mark-white.png',
  './scripts/firebase-config.js', './scripts/templates-data.js', './scripts/templates-model.js', './scripts/calendar-model.js', './scripts/jobs-model.js',
  './scripts/store.js', './scripts/media.js', './scripts/ui-common.js', './scripts/field-ui.js', './scripts/owner-ui.js',
  './scripts/calendar-ui.js', './scripts/templates-ui.js', './scripts/app.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'www.gstatic.com') {
    // Versioned Firebase SDK files never change: cache first.
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))));
});
