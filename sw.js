// Offline support: the whole app is cached on install and served from the cache.
// Bump VERSION whenever you deploy a change, or phones keep the old copy.

const VERSION = 'v2';
const PREFIX = 'breath-table-trainer-';
const CACHE = PREFIX + VERSION;

const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/styles.css',
  'js/app.js',
  'js/cues.js',
  'js/engine.js',
  'js/history.js',
  'js/record.js',
  'js/session.js',
  'js/settings.js',
  'js/stats.js',
  'js/storage.js',
  'js/store.js',
  'js/tables.js',
  'js/ui.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // 'reload' skips the HTTP cache so a new version never stores stale files.
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

// A new version takes over once the app has been fully closed, never mid-session.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch (error) {
        if (request.mode === 'navigate') return cache.match('index.html');
        throw error;
      }
    }),
  );
});
