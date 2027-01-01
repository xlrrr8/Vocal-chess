// Vocal Chess 3.0 — Safe Offline-First Service Worker
// SECURITY RULES:
//   - NEVER cache /api/*, /auth/v1/*, /rest/v1/*, or any request with Authorization header.
//   - Only cache same-origin static app shell & Stockfish WASM assets.

const CACHE_NAME = "vocal-chess-v3-static-2";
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
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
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
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match("/index.html").then((hit) => hit || Response.error()))
    );
    return;
  }

  // Cache-first for static immutable assets (JS, CSS, WASM, PNG, SVG).
  event.respondWith(
    caches.match(event.request).then((cached) => {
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
