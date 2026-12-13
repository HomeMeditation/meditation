// Service Worker: тримає сам плеєр (не аудіо) в кеші, щоб він відкривався без інтернету.
// Аудіо зберігається окремо в IndexedDB.
const CACHE = 'meditation-shell-v20';
const SHELL = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './config.js',
  './vendor/motion.js',
  './fonts/cormorant-cyrillic.woff2', './fonts/cormorant-latin.woff2',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/art.png', './icons/art-neutral.png', './icons/art-ornament.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' — при встановленні нової версії беремо файли з сервера, а не з пам'яті браузера
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Спочатку мережа (щоб отримувати оновлення), а без інтернету — з кешу.
async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const cached = (await cache.match(req, { ignoreSearch: true })) ||
    (req.mode === 'navigate' ? await cache.match('./index.html') : undefined);
  // no-cache: браузер перепитує GitHub «чи змінився файл?» (коротка відповідь 304, якщо ні),
  // інакше GitHub дозволяє 10 хв брати стару копію і оновлення приходить із запізненням
  // (запит переходу між сторінками не можна копіювати з налаштуваннями — для нього беремо лише адресу)
  const fresh = req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache' }) : fetch(req, { cache: 'no-cache' });
  const network = fresh.then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  if (!cached) return network;
  const timeout = new Promise((r) => setTimeout(() => r(cached), 3000));
  return Promise.race([network.catch(() => cached), timeout]);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(networkFirst(e.request));
});
