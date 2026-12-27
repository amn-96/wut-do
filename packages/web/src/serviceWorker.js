// Built into /app/sw.js by vite.hub.config.ts, which fills in FILES and VERSION. Guides are not kept here: they are in IndexedDB.
const PREFIX = 'wutdo-app-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  // No skipWaiting: an open app may still load a chunk of the version it started with.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.delete(name)))));
});

self.addEventListener('fetch', (event) => {
  const { pathname, origin } = new URL(event.request.url);
  if (event.request.method !== 'GET' || origin !== location.origin || pathname.startsWith('/api/')) return;
  event.respondWith(caches.match(event.request.mode === 'navigate' ? '/app/' : event.request).then((hit) => hit ?? fetch(event.request)));
});
