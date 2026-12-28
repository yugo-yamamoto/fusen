importScripts('shared.js');

const CACHE = 'fusen-test-1';
const BASE = self.registration.scope;
const FILES = ['./', 'app.js', 'shared.js'];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(c =>
    c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // 同じドメインの他のページのキャッシュは消さない
    for (const key of await caches.keys()) {
      if (key.startsWith('fusen-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || !url.href.startsWith(BASE)) return;
  const m = url.pathname.match(/\/m\/([\w-]+)\.webmanifest$/);
  event.respondWith(m ? manifestResponse(m[1]) : networkFirst(event.request));
});

async function manifestResponse(id) {
  const note = await getNote(id);
  const found = Boolean(note && note.icons);
  for (const client of await self.clients.matchAll()) {
    client.postMessage(`SW: manifest要求 ${id.slice(0, 8)} ${found ? '返却' : 'メモなし'}`);
  }
  if (!found) return new Response('not found', { status: 404 });
  return new Response(JSON.stringify(buildManifest(note, BASE)), {
    headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-store' },
  });
}

// 検証中は新しい版をすぐ反映したいので、通信を優先し、だめなら端末内のコピーを使う
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(request, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(request, { ignoreSearch: true });
    return hit || Response.error();
  }
}
