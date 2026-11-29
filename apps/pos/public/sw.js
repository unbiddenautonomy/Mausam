// POS service worker: lets the counter open and bill with no internet.
// The app shell is cached; pages are network-first (so updates arrive), assets cache-first (their names change per build).
// "v1" is replaced with this build's version at build time (vite.config.ts), so each build gets a fresh cache.
const CACHE = "mausam-pos-v1";
const SHELL = ["/pos/", "/pos/manifest.webmanifest", "/icon.svg", "/icon-192.png"];
// This build's code and styles, filled in at build time (vite.config.ts). They are saved before this worker takes over
// (and the last build's cache is deleted), so the POS opens with no internet straight after its first visit or an update.
const ASSETS = [];
self.addEventListener("install", (e) => {
  // "reload" skips the browser's own cache, so the page saved here is this build's.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...SHELL, ...ASSETS].map((u) => new Request(u, { cache: "reload" })))));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("mausam-pos-") && k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/pos/assets/")) {
    e.respondWith(
      caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })),
    );
    return;
  }
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("/pos/"))),
  );
});
