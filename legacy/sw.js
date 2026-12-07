// Offline-Cache für die Solitär Kollektion.
// Bei jeder Änderung an Dateien VERSION erhöhen, damit Geräte die neue Fassung holen.
const VERSION = 'v3';
const CACHE = 'solitaer-' + VERSION;
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'klondike/',
  'klondike/index.html',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png'
];
const SCOPE = self.registration.scope;
// Eine spätere Testversion unter next/ bekommt ihren eigenen Service Worker – hier nie zwischenspeichern.
const NEXT = new URL('next/', SCOPE).href;

self.addEventListener('install', e => {
  // cache:'reload' umgeht den HTTP-Cache des Browsers (GitHub Pages: max-age=600),
  // damit der neue Cache wirklich die neuen Dateien enthält.
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('solitaer-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Anfrage am HTTP-Cache vorbei beim Server nachprüfen.
function fresh(req) {
  if (req.mode === 'navigate') return new Request(req.url, { cache: 'no-cache', credentials: 'include', redirect: 'manual' });
  return new Request(req, { cache: 'no-cache' });
}

// Erst aus dem Cache antworten (sofort, auch offline), im Hintergrund aktualisieren.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !url.href.startsWith(SCOPE) || url.href.startsWith(NEXT)) return;
  if (req.headers.has('range')) return;
  const key = url.origin + url.pathname;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key);
    const net = fetch(fresh(req)).then(res => {
      if (res.status === 200 && res.type === 'basic' && !res.redirected) cache.put(key, res.clone()).catch(() => {});
      return res;
    });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    try {
      return await net;
    } catch (err) {
      if (req.mode === 'navigate') {
        const home = await cache.match(SCOPE);
        if (home) return home;
      }
      throw err;
    }
  })());
});
