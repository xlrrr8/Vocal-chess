// Vocal Chess 3.0 — Safe Offline-First Service Worker
// SECURITY RULES:
//   - NEVER cache /api/*, /auth/v1/*, /rest/v1/*, or any request with Authorization header.
//   - Only cache same-origin static app shell & Stockfish WASM assets.

const CACHE_NAME = "vocal-chess-v4-static-3";
const PRECACHE_URLS = [
  "/",
  "/index.html",
  "/favicon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
  "/manifest.webmanifest",
  "/stockfish/stockfish-19-lite-single.js",
  "/stockfish/stockfish-19-lite-single.wasm",
  "/stockfish/Copying.txt",
];

function isSensitiveOrDynamic(request) {
  if (request.method !== "GET") return true;
  if (request.headers.has("authorization")) return true;
  try {
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return true;
    const p = url.pathname;
    if (
      p.startsWith("/api/") ||
      p.startsWith("/auth/") ||
      p.startsWith("/rest/") ||
      p === "/sw.js"
    ) {
      return true;
    }
  } catch {
    return true;
  }
  const url = new URL(request.url);
  const staticPath = PRECACHE_URLS.includes(url.pathname) ||
    url.pathname.startsWith("/assets/") || url.pathname.startsWith("/stockfish/");
  return request.mode !== "navigate" && !staticPath;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Cache the current hashed entry JS/CSS on the first visit so an offline
    // relaunch does not depend on those assets being fetched after SW activation.
    const response = await fetch("/index.html", { cache: "reload" });
    if (!response.ok) throw new Error("App shell unavailable");
    const html = await response.clone().text();
    const entryAssets = Array.from(html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g), match => match[1]);
    await cache.addAll([...new Set([...PRECACHE_URLS, ...entryAssets])]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith("vocal-chess-") && k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (isSensitiveOrDynamic(event.request)) {
    return;
  }

  // Network-first for HTML navigations so updates propagate promptly.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok && new URL(event.request.url).pathname === "/") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((c) => c.put("/index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("/index.html").then((hit) => hit || Response.error()))
    );
    return;
  }

  // Cache-first for static immutable assets (JS, CSS, WASM, PNG, SVG).
  // Vite may add Vary: Origin; module requests after reload include Origin
  // while precache requests do not. Ignore Vary only for these same-origin
  // static URLs, never for authenticated or dynamic requests.
  event.respondWith(
    caches.open(CACHE_NAME).then(cache => cache.match(event.request, { ignoreVary: true })).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
        }
        return response;
      });
    })
  );
});
