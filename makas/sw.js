// Çevrimdışı açılış: oyunun kendi dosyaları önce ağdan (güncel kalsın), sürümü sabit CDN dosyaları önce kopyadan
const KOPYA = 'makas-v7', CDN = 'https://cdn.jsdelivr.net/';
const DOSYA = ['./', 'manifest.webmanifest', 'ikon/ikon-192.png', ...['game', 'garage', 'cars', 'cockpit', 'road', 'fx', 'audio', 'util'].map((n) => `js/${n}.js`)];

self.addEventListener('install', (e) => e.waitUntil(caches.open(KOPYA).then((c) => c.addAll(DOSYA.map((d) => new Request(d, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('makas-') && n !== KOPYA).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
// Sayfa, yüklediği CDN dosyalarını bildirir; ilk ziyarette de kopyalanmış olurlar
self.addEventListener('message', (e) => {
  if (!e.data || !Array.isArray(e.data.sakla)) return;
  e.waitUntil(caches.open(KOPYA).then((c) => Promise.all(e.data.sakla.filter((u) => u.startsWith(CDN)).map(async (u) => { if (!await c.match(u)) { try { await c.add(new Request(u, { mode: 'cors' })); } catch (h) { console.info('Kopyalanamadı', u, h.message); } } }))));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (e.request.url.startsWith(CDN)) { e.respondWith(caches.match(e.request.url).then((r) => r || fetch(e.request))); return; }
  if (u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(KOPYA);
    try { const r = await fetch(e.request.url, { cache: 'no-cache' }); if (r.ok) c.put(e.request, r.clone()); return r; } catch (h) { const r = await c.match(e.request, { ignoreSearch: true }); if (r) return r; throw h; }
  })());
});
