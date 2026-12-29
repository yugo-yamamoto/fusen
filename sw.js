// ファイルを変更して公開するときは、必ず VERSION を上げる(上げないと端末に届かない)
const VERSION = 'fusen-v13';
const BASE = self.registration.scope;
const FILES = ['./', 'app.js'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(c =>
    c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // 同じドメインの他のページのキャッシュは消さない
    for (const key of await caches.keys()) {
      if (key.startsWith('fusen-') && key !== VERSION) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { method, url } = event.request;
  if (method !== 'GET' || !url.startsWith(BASE)) return;
  event.respondWith(caches.open(VERSION)
    .then(c => c.match(event.request, { ignoreSearch: true }))
    .then(hit => hit || fetch(event.request)));
});
