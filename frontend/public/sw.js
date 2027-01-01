const CACHE_NAME = "linguatube-v6";
// The audio engine (ffmpeg) and speech runtime: large files with a hash in the name, kept so
// subtitles can be made with no internet.
const ENGINE_CACHE = "linguatube-engine-v1";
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
          // Only this app's old page caches. NEVER the others: "transformers-cache" holds the
          // downloaded speech models, and deleting it forced a new download after every update.
          .filter((name) => /^linguatube-v\d+$/.test(name) && name !== CACHE_NAME)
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

  if (request.method === "GET" && url.origin === self.location.origin && url.pathname.startsWith("/assets/") && url.pathname.endsWith(".wasm")) {
    event.respondWith(
      caches.open(ENGINE_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.status === 200) cache.put(request, response.clone()).catch(() => {});
        return response;
      }),
    );
    return;
  }

  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/models/") || // speech models are kept by the app itself, never twice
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
