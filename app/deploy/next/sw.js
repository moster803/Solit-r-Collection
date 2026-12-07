// Abschaltung der früheren Testversion unter next/.
// Browser, die deren Service Worker noch haben, laden diese Datei bei der nächsten
// Update-Prüfung (sie ist anders als die alte). Sie übernimmt sofort, löscht die Caches der
// Testversion (solitaire-next-*), meldet sich selbst ab und schickt offene Seiten zur
// Hauptadresse. Kein fetch-Handler: alles geht ans Netz. Die gespeicherten Daten der
// Testversion (localStorage solitaire-beta/) bleiben unberührt.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.filter(function (k) { return k.indexOf('solitaire-next') === 0; }).map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
    var home = new URL('../', self.registration.scope).href;
    var wins = await self.clients.matchAll({ type: 'window' });
    await self.registration.unregister();
    // nicht abwarten: die Navigation geht an den Service Worker der Hauptadresse
    wins.forEach(function (c) { c.navigate(home).catch(function () {}); });
  })());
});
