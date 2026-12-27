/* LeseBrücke V12.0 Service Worker — GitHub Pages & Full Offline PWA Engine
   - Bump CACHE_VERSION whenever deploying a new version to GitHub Pages!
   - Uses relative URLs so sub-path hosting (username.github.io/lesebruecke/) works identically to root. */
const CACHE_PREFIX = "lesebruecke-pwa-";
const CACHE_VERSION = "lesebruecke-pwa-v12.0.0";

const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./version.json",
  "./assets/css/theme.css",
  "./assets/css/reader.css",
  "./assets/css/components.css",
  "./assets/css/pdf.css",
  "./assets/images/favicon.svg",
  "./assets/images/icon-192.png",
  "./assets/images/icon-512.png",
  "./assets/images/icon-maskable-512.png",
  "./assets/images/apple-touch-icon.png",
  "./assets/images/story-01.svg",
  "./assets/images/story-02.svg",
  "./content/registry.js",
  "./content/stories/story-01.js",
  "./content/stories/story-02.js",
  "./assets/js/history-nav.js",
  "./assets/js/storage.js",
  "./assets/js/sfx-engine.js",
  "./assets/js/insights-tracker.js",
  "./assets/js/reader-engine.js",
  "./assets/js/audio-reader.js",
  "./assets/js/labs-engine.js",
  "./assets/js/open-tools.js",
  "./assets/js/science-engine.js",
  "./assets/js/flow-engine.js",
  "./assets/js/quiz-engine.js",
  "./assets/js/built-in-anki.js",
  "./assets/js/vocab-vault.js",
  "./assets/js/anki-exporter.js",
  "./assets/js/pdf-exporter.js",
  "./assets/js/bundle-sources.js",
  "./assets/js/html-exporter.js",
  "./assets/js/ai-sync.js",
  "./assets/js/cloud-sync.js",
  "./assets/js/pwa-manager.js",
  "./assets/js/app.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async (cache) => {
      // Cache each asset individually with reload bypass so fresh GitHub Pages files are always fetched
      await Promise.allSettled(
        PRECACHE_ASSETS.map((relUrl) => {
          const req = new Request(relUrl, { cache: "reload" });
          return fetch(req).then((res) => {
            if (res && res.ok) return cache.put(relUrl, res.clone());
          });
        })
      );
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_VERSION)
          .map((oldKey) => caches.delete(oldKey))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event && event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (!req || req.method !== "GET") return;

  const url = new URL(req.url);

  // NEVER intercept external APIs (GitHub Gist Sync, MP3 TTS servers, Google Translate)
  if (url.origin !== self.location.origin) return;

  // Always network-first for version.json so manual update checks see the latest GitHub deploy immediately
  if (url.pathname.endsWith("/version.json") || url.pathname === "/version.json") {
    event.respondWith(
      fetch(new Request(req, { cache: "no-store" }))
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Navigation requests (index.html): Network-First with fast Offline Cache Fallback
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put("./index.html", copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html").then((cached) => cached || caches.match("./")))
    );
    return;
  }

  // Same-origin static assets (CSS, JS, Icons, Stories): Cache-First + Background Revalidation
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
