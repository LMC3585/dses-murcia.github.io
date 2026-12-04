/* Jarvis service worker: caches the app shell only.
 * Home Assistant and Supabase calls are cross-origin and never cached. */
const CACHE = 'jarvis-shell-v3';
const SHELL = [
  './', './index.html', './app.js', './style.css', './manifest.webmanifest',
  './lib/store.js', './lib/ha.js', './lib/demo.js', './lib/ui.js',
  './lib/agents.js', './lib/skills.js', './lib/goals.js', './lib/team.js',
  './lib/actions.js', './lib/docx.js',
  './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Network first so updates land immediately; fall back to cache when offline.
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(event.request, copy));
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
