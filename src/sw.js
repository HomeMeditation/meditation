// Service Worker: тримає сам плеєр (не аудіо) у пам'яті телефону, щоб він відкривався без інтернету.
// Аудіо й зображення зберігаються окремо в IndexedDB. Список файлів підставляє збірка (vite.config.js).
const CACHE = 'meditation-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  // cache: 'reload' — беремо файли з сервера, а не з пам'яті браузера
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('meditation-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return; // Google Drive і проксі — напряму
  // Файли з хешем у назві не змінюються: одразу з пам'яті
  if (url.pathname.includes('/assets/')) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req)));
    return;
  }
  // Сам застосунок (сторінка): одразу з пам'яті — з інтернетом відкривається так само швидко й рівно, як без нього.
  // Свіжа версія тихо підтягується у фоні й з'явиться з наступним запуском.
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cached = await caches.match('./');
      const fresh = fetch(req.url, { cache: 'no-cache' }).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); }
        return res;
      });
      if (cached) { e.waitUntil(fresh.catch(() => {})); return cached; }
      return fresh;
    })());
    return;
  }
  // Решта: спершу мережа, без мережі або якщо вона довго мовчить — з пам'яті.
  e.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await caches.match('./') : null);
    const fresh = (req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache' }) : fetch(req, { cache: 'no-cache' }))
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req.mode === 'navigate' ? './' : req, copy)); }
        return res;
      });
    if (!cached) return fresh;
    return Promise.race([fresh.catch(() => cached), new Promise((r) => setTimeout(() => r(cached), 3000))]);
  })());
});
