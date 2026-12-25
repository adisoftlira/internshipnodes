/* InternshipNode service worker. No third-party scripts or credentials are cached. */
const VERSION = '2026-12-25-1';
const STATIC_CACHE = `internshipnode-static-${VERSION}`;
const PAGES_CACHE = `internshipnode-pages-${VERSION}`;
const IMAGE_CACHE = `internshipnode-images-${VERSION}`;
const FONT_CACHE = `internshipnode-fonts-${VERSION}`;
const RUNTIME_CACHE = `internshipnode-runtime-${VERSION}`;
const CURRENT_CACHES = new Set([STATIC_CACHE, PAGES_CACHE, IMAGE_CACHE, FONT_CACHE, RUNTIME_CACHE]);
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/offline.html',
  '/offline.css',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

const PRIVATE_PATH = /^\/(functions|rest|auth|storage|realtime)(\/|$)/;
const STATIC_PATH = /^\/assets\//;
const IMAGE_PATH = /\.(?:png|jpe?g|webp|avif|gif|svg|ico)$/i;
const FONT_PATH = /\.(?:woff2?|ttf|otf)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await precacheShell();
    // A first install should activate immediately. An update waits for the
    // page to offer the user a reload, so no tab is trapped on stale code.
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('internshipnode-') && !CURRENT_CACHES.has(key)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag !== 'internshipnode-sync') return;
  event.waitUntil(notifyClients({ type: 'FLUSH_QUEUE' }));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch { return; }

  // Authenticated Supabase traffic is never cached by the service worker.
  if (PRIVATE_PATH.test(url.pathname) || url.hostname.endsWith('.supabase.co')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.origin === self.location.origin && (STATIC_PATH.test(url.pathname) || /\.(?:js|css)$/i.test(url.pathname))) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (url.origin === self.location.origin && IMAGE_PATH.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request, IMAGE_CACHE));
    return;
  }

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com' || FONT_PATH.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request, FONT_CACHE));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
  }
});

async function precacheShell() {
  const cache = await caches.open(STATIC_CACHE);
  await Promise.allSettled(APP_SHELL.map((path) => cache.add(new Request(path, { cache: 'reload' }))));

  // Vite fingerprints the entry scripts and styles. Read the built HTML and
  // cache those exact URLs so the first offline launch still has the app shell.
  try {
    const response = await fetch('/index.html', { cache: 'reload' });
    if (!response.ok) return;
    const html = await response.clone().text();
    await cache.put('/index.html', response);
    const urls = new Set();
    for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const value = match[1];
      if (value.startsWith('/assets/')) urls.add(value);
    }
    await Promise.allSettled([...urls].map((path) => cache.add(new Request(path, { cache: 'reload' }))));
  } catch {
    // A failed shell parse must not block installation; runtime caching still applies.
  }
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(PAGES_CACHE);
  try {
    const response = await fetchWithTimeout(request, 5000);
    if (response && response.ok) {
      // Only cache an app-shell navigation. Visiting the standalone offline
      // page must not replace the shell used for offline app routes.
      const path = new URL(request.url).pathname;
      if (path !== '/offline.html' && path !== '/offline.css') await cache.put('/index.html', response.clone());
      return response;
    }
    throw new Error('Navigation response was not successful');
  } catch {
    return (await cache.match('/index.html')) || (await caches.match('/index.html')) || (await caches.match('/offline.html')) || new Response('You are offline.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return cached || new Response('', { status: 504 });
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request).then(async (response) => {
    if (response && (response.ok || response.type === 'opaque')) await cache.put(request, response.clone());
    return response;
  }).catch(() => null);
  if (cached) {
    void network;
    return cached;
  }
  return (await network) || new Response('', { status: 504 });
}

function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function notifyClients(message) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) client.postMessage(message);
}
