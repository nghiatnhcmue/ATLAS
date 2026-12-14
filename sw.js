/**
 * GeoAtlas Interactive - Service Worker (PWA Offline Shell)
 */
const CACHE_NAME = "geoatlas-v2026.4.0";

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./favicon.svg",
  "./public/icons/icon-192.png",
  "./public/icons/icon-512.png",
  "./css/styles.css?v=2026.4.0",
  "./css/tailwind.css?v=2026.4.0",
  "./vendor/leaflet/leaflet.css",
  "./vendor/leaflet/leaflet.js",
  "./vendor/katex/katex.min.css",
  "./vendor/katex/katex.min.js",
  "./vendor/echarts/echarts.min.js",
  "./js/geo-utils.js?v=2026.4.0",
  "./js/geo-progress.js?v=2026.4.0",
  "./js/atlat-data.js?v=2026.4.0",
  "./js/atlas-engine.js?v=2026.4.0",
  "./js/chart-trainer.js?v=2026.4.0",
  "./js/geo-calculator.js?v=2026.4.0",
  "./js/geo-exam.js?v=2026.4.0",
  "./js/visitor-tracker.js?v=2026.4.0",
  "./js/geo-smart-assistant.js?v=2026.4.0",
  "./js/app.js?v=2026.4.0",
  "./public/data/vn_provinces_34.geojson",
  "./public/data/chart_questions.json",
  "./public/data/exam_bank.json"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await Promise.allSettled(
        PRECACHE_URLS.map(url => cache.add(url).catch(() => null))
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k.startsWith("geoatlas-") && k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache-First cho thư viện vendor, icon PWA và ảnh quét Atlat
  if (/^\/(vendor|public\/icons|public\/data\/atlat_pages)\//.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(cached => {
        if (cached) return cached;
        return fetch(req).then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // Network-First cho HTML, JS, CSS, JSON/GeoJSON
  event.respondWith(
    fetch(req).then(res => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req))
  );
});
