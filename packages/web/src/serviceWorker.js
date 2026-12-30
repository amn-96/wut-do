// Built into /app/sw.js by vite.hub.config.ts, which fills in FILES and VERSION. Guides are not kept here: they are in IndexedDB.
const PREFIX = 'wutdo-app-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  // Waiting for every old page to close can take forever: WebKit kept the old version through full restarts.
  // Each file is stored as it arrives: on a slow link the app is often closed mid-update, and the next try carries on from there.
  // /assets/ names carry a hash of their content, so a copy from any version is the file.
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(FILES.map(async (file) => {
    const kept = file.startsWith('/assets/') && await caches.match(file);
    return kept ? cache.put(file, kept) : cache.add(new Request(file, { cache: 'reload' }));
  }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // The version before this one stays: an app still open on it may yet load one of its chunks.
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).slice(0, -1).map((name) => caches.delete(name)))));
});

self.addEventListener('fetch', (event) => {
  const { pathname, origin } = new URL(event.request.url);
  if (event.request.method !== 'GET' || origin !== location.origin || pathname.startsWith('/api/')) return;
  const saved = event.request.mode === 'navigate' ? caches.match('/app/', { cacheName: CACHE }) : caches.match(event.request);
  event.respondWith(saved.then((hit) => hit ?? fetch(event.request)));
});
