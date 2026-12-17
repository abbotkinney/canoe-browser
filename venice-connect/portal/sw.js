const CACHE = "venice-connect-shell-v2";
const SHELL = [
  "./",
  "./index.html",
  "./portal.css",
  "./portal.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./core/stateless.js",
  "./atlas/atlas.js",
  "./adapters/android.js",
  "./adapters/passpoint.js",
  "./adapters/openroaming.js",
  "../adapters/lweb-topology.js",
  "./demo-feed.json"
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok && response.type === "basic") {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(request, copy));
    }
    return response;
  }).catch(() => caches.match("./index.html"))));
});
