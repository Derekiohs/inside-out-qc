// Inside Out QC service worker: lets the app open with no signal on a job site.
// Same-origin files: network first, cached copy when offline.
// Firebase traffic (database, sign-in, uploads) is never touched here.
const CACHE = 'io-shell-v42';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png', './favicon.ico', './app.css', './brand-layout.css', './crm.css', './inventory.css', './iohs-horizontal.webp', './logo-color.png', './mark-white.png',
  './firebase-config.js', './templates-data.js', './templates-model.js', './calendar-model.js', './jobs-model.js',
  './crm-model.js', './crm-store.js', './inventory-store.js', './store.js', './media.js', './ui-common.js', './field-ui.js', './owner-ui.js', './activity-presence.js', './activity-push.js', './activity-badge.js', './team-ui.js',
  './calendar-ui.js', './templates-ui.js', './crm-ui.js', './inventory-ui.js', './app.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map(path => new Request(path, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('io-shell-') && k !== CACHE).map((k) => caches.delete(k))))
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
  e.respondWith(fetch(e.request, {cache: 'no-store'}).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.open(CACHE).then(c => c.match(e.request).then(hit => hit || c.match(e.request,{ignoreSearch:true})).then(hit => hit || (e.request.mode === 'navigate' ? c.match('./index.html') : Response.error())))));
});

// Activity push has an independent FCM worker.









