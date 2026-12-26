// Inside Out QC service worker: lets the app open with no signal on a job site.
// Same-origin files: network first, cached copy when offline.
// Firebase traffic (database, sign-in, uploads) is never touched here.
const CACHE = 'io-shell-v19';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './app.css', './brand-layout.css', './iohs-horizontal.webp', './logo-color.png', './mark-white.png',
  './firebase-config.js', './templates-data.js', './templates-model.js', './calendar-model.js', './jobs-model.js',
  './store.js', './media.js', './ui-common.js', './field-ui.js', './owner-ui.js', './activity-presence.js', './team-ui.js',
  './calendar-ui.js', './templates-ui.js', './app.js'];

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

// Activity alerts are data-only FCM messages sent by the trusted backend.
self.addEventListener('push', function (event) {
  if (!event.data) return;
  let payload;
  try { payload=event.data.json(); } catch (e) { return; }
  const d=payload.data;
  if (!d || d.activity !== '1') return;
  event.waitUntil(self.registration.showNotification(String(d.title || 'IOHS activity').slice(0,100), {
    body:String(d.body || 'Open Inside Out QC for details.').slice(0,240),
    icon:'./icon-192.png',tag:'io-activity-'+String(d.eventId||'alert').slice(0,120),
    data:{activity:true}
  }));
});
self.addEventListener('notificationclick', function(event) {
  if (!event.notification.data || !event.notification.data.activity) return;
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(clients){
    const scope=self.registration.scope;
    const client=clients.find(function(c){return c.url.startsWith(scope);});
    return client ? client.focus() : self.clients.openWindow(scope);
  }));
});
