const CACHE_NAME = "linguatube-v3";
const STATIC_ASSETS = ["/", "/index.html"];

// On install, keep the app shell AND the scripts/styles it needs, so the very first visit already works offline.
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(STATIC_ASSETS);
      try {
        const html = await (await fetch("/index.html", { cache: "no-store" })).text();
        const urls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]).filter((u) => !u.endsWith(".wasm"));
        await Promise.all(urls.map((u) => cache.add(u).catch(() => {})));
      } catch {
        /* offline while installing: the fetch handler fills the cache later */
      }
    })(),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
    )
  );
  self.clients.claim();
});

// Network first (so new deploys show up right away), cache as offline fallback.
// Cross-origin requests (YouTube, model files) and the API are left to the browser.
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.endsWith(".wasm")
  ) {
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match("/index.html")))
  );
});
