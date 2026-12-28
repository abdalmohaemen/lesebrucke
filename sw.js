/* LeseBrücke V14.5.3 Atomic Service Worker — Zero Split-Brain Caching + Strict Offline Reliability
   - ALL App Shell files (index.html + CSS + JS) are strictly Cache-First from the SAME active CACHE_VERSION!
   - When a new version is deployed to GitHub Pages, the new SW atomically caches EVERY critical file into the
     new cache version (failing install cleanly if offline/interrupted so broken partial caches NEVER activate),
     then swaps atomically upon user clicking "تحديث الآن ↻" (SKIP_WAITING)!
   - bundle-sources.js (~1MB duplicate) completely eliminated from precache! */
const CACHE_PREFIX = "lesebruecke-pwa-";
const CACHE_VERSION = "lesebruecke-pwa-v14.5.3";

const CRITICAL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./assets/css/theme.css",
  "./assets/css/reader.css",
  "./assets/css/components.css",
  "./assets/css/pdf.css",
  "./assets/js/core-utils.js",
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
  "./assets/js/html-exporter.js",
  "./assets/js/ai-sync.js",
  "./assets/js/cloud-sync.js",
  "./assets/js/catalog-manager.js",
  "./assets/js/ai-tutor.js",
  "./assets/js/pwa-manager.js",
  "./assets/js/app.js"
];

const OPTIONAL_ASSETS = [
  "./version.json",
  "./assets/images/favicon.svg",
  "./assets/images/icon-192.png",
  "./assets/images/icon-512.png",
  "./assets/images/icon-maskable-512.png",
  "./assets/images/apple-touch-icon.png",
  "./assets/images/story-01.svg",
  "./assets/images/story-02.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async (cache) => {
      // Strict atomic install: EVERY critical file MUST succeed (no half-baked offline cache!)
      await Promise.all(
        CRITICAL_ASSETS.map(async (relUrl) => {
          const bustUrl = `${relUrl}${relUrl.includes("?") ? "&" : "?"}_lbv=${encodeURIComponent(CACHE_VERSION)}`;
          const res = await fetch(new Request(bustUrl, { cache: "no-store" }));
          if (!res || !res.ok) throw new Error("Failed critical precache: " + relUrl);
          await cache.put(relUrl, res.clone());
        })
      );
      // Best-effort for icons & version metadata
      await Promise.allSettled(
        OPTIONAL_ASSETS.map(async (relUrl) => {
          const bustUrl = `${relUrl}${relUrl.includes("?") ? "&" : "?"}_lbv=${encodeURIComponent(CACHE_VERSION)}`;
          const res = await fetch(new Request(bustUrl, { cache: "no-store" }));
          if (res && res.ok) await cache.put(relUrl, res.clone());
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

  // NEVER intercept external APIs (GitHub Gist Sync, Groq/Gemini AI, Google Translate)
  if (url.origin !== self.location.origin) return;

  // P0 Fix: NEVER duplicate dynamic Cloud Library MP3s/timings/story JSONs inside CacheStorage!
  // They are explicitly stored offline inside IndexedDB (`LeseBrueckeAudioDB_v1` & `LeseBrueckeStateDB_v1`),
  // so bypassing CacheStorage eliminates 2x storage bloat and guarantees fresh audio after regeneration!
  if (url.pathname.includes("/content/audio/") || url.pathname.includes("/content/catalog/")) {
    return;
  }

  // Always network-first (no-store) for version.json AND content/catalog.json so new cloud stories & updates appear immediately!
  if (url.pathname.endsWith("/version.json") || url.pathname === "/version.json" || url.pathname.endsWith("/content/catalog.json")) {
    event.respondWith(
      fetch(new Request(req, { cache: "no-store" }))
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            const cacheKey = url.pathname.endsWith("/content/catalog.json") ? "./content/catalog.json" : "./version.json";
            caches.open(CACHE_VERSION).then((c) => c.put(cacheKey, copy));
          }
          return res;
        })
        .catch(() => caches.match(url.pathname.endsWith("/content/catalog.json") ? "./content/catalog.json" : "./version.json"))
    );
    return;
  }

  // ATOMIC CACHE-FIRST FOR NAVIGATION (index.html) -> NEVER mixes new HTML with old cached JS!
  if (req.mode === "navigate") {
    event.respondWith(
      caches.open(CACHE_VERSION).then((cache) =>
        cache.match("./index.html").then((cached) => {
          if (cached) return cached;
          return fetch(new Request(req.url, { cache: "no-store" })).then((res) => {
            if (res && res.ok) cache.put("./index.html", res.clone());
            return res;
          });
        })
      )
    );
    return;
  }

  // ATOMIC CACHE-FIRST FOR SAME-ORIGIN STATIC ASSETS (CSS, JS, Stories, Images)
  // Does NOT overwrite active version cache in background -> zero Split-Brain!
  event.respondWith(
    caches.open(CACHE_VERSION).then((cache) =>
      cache.match(req, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(new Request(req.url, { cache: "no-store" })).then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        });
      })
    )
  );
});
