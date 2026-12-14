const CACHE = 'recep-cansu-mini-oyunlar-v20';
const FILES = [
  './', './index.html', './styles.css', './effects.css', './rescue.css', './couple.css', './polish.css', './battleship.css', './app.js', './manifest.webmanifest',
  './assets/icon.svg', './assets/icon-192.png', './assets/icon-512.png',
  './assets/recep-yedek.svg', './assets/cansu-yedek.svg',
  './assets/recep-kafa.jpeg', './assets/cansu-opucuk.jpeg',
  './assets/benidov-kayit-1.m4a', './assets/benidov-kayit-2.m4a',
  './assets/benidov-omrum.m4a', './assets/benidov-yavrum.m4a', './assets/benidov-vurma.m4a',
  './assets/flappy-death.m4a'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('recep-cansu-mini-') && name !== CACHE).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(event.request);
    if (saved) return saved;
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    } catch {
      return cache.match('./index.html');
    }
  })());
});
