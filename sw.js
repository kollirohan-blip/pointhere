// Offline cache. Pages and app code: network first (3 s), then the cache. Libraries: cache first.
// Bump CACHE when vendor/ changes.
const CACHE = 'ph-v1';
const FILES = [
  './',
  'css/app.css',
  'src/audio/clips.js',
  'src/geom.js',
  'src/log.js',
  'src/net/config.js',
  'src/net/link.js',
  'src/net/protocol.js',
  'src/net/session.js',
  'src/store/guides.js',
  'src/sw-register.js',
  'src/ui/arrow.js',
  'src/ui/helper.js',
  'src/ui/home.js',
  'src/ui/relative.js',
  'src/ui/replay.js',
  'src/ui/saver.js',
  'src/ui/steps.js',
  'src/ui/text.js',
  'src/vision/core.js',
  'src/vision/engine.js',
  'src/vision/patch.js',
  'src/vision/pump.js',
  'src/vision/worker.js',
  'vendor/opencv.js',
  'vendor/peerjs.min.js',
  'vendor/qrcode.js',
  'index.html',
  'help.html',
  'join.html',
  'guide.html',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function timeout(ms) { return new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), ms)); }

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req), timeout(3000)]);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw new Error('offline and not cached');
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(url.pathname.includes('/vendor/') ? cacheFirst(e.request) : networkFirst(e.request));
});
