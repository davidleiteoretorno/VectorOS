const CACHE = 'calendario-produtividade-v29';
const files = ['./', './index.html', './styles.css?v=25', './appearance.js?v=3', './app.js?v=22', './today.js?v=24', './projects.js?v=21', './offline-queue.js?v=12', './workspace.js?v=3',
  './trajectory.css', './trajectory-store.js', './trajectory.mjs', './trajectory-metrics.mjs', './trajectory-insights.mjs',
  './manifest.webmanifest', './vectoros-icon.png', './vectoros-icon-large.png', './geist.woff2', './geist-mono.woff2'];
const allowed = new Set(files.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(files.map(path => new Request(path, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names
    .filter(name => name.startsWith('calendario-produtividade-') && name !== CACHE)
    .map(name => caches.delete(name)))));
});

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const page = request.mode === 'navigate' && [ './', './index.html' ]
    .some(path => new URL(path, self.registration.scope).href === url.origin + url.pathname);
  if (!page && !allowed.has(request.url)) return;
  event.respondWith((async () => {
    let response;
    try {
      response = await fetch(request, {cache: 'no-cache'});
      if (response.status < 500) return response;
    } catch {
      // The application shell remains available when the server is offline.
    }
    const cached = await caches.match(page ? new URL('./', self.registration.scope).href : request, {cacheName: CACHE});
    return cached || response || Response.error();
  })());
});
