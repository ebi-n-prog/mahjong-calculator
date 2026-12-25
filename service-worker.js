const CACHE_NAME = "mahjong-calculator-v10-1";
const APP_FILES = [
  "./",
  "./index.html",
  "./manifest.json",
  "./assets/css/style.css",
  "./assets/js/main.js",
  "./assets/js/python_bridge.js",
  "./python/hand_validator.py",
  "./assets/tiles/1m.svg",
  "./assets/tiles/1p.svg",
  "./assets/tiles/1s.svg",
  "./assets/tiles/1z.svg",
  "./assets/tiles/2m.svg",
  "./assets/tiles/2p.svg",
  "./assets/tiles/2s.svg",
  "./assets/tiles/2z.svg",
  "./assets/tiles/3m.svg",
  "./assets/tiles/3p.svg",
  "./assets/tiles/3s.svg",
  "./assets/tiles/3z.svg",
  "./assets/tiles/4m.svg",
  "./assets/tiles/4p.svg",
  "./assets/tiles/4s.svg",
  "./assets/tiles/4z.svg",
  "./assets/tiles/5m.svg",
  "./assets/tiles/5mr.svg",
  "./assets/tiles/5p.svg",
  "./assets/tiles/5pr.svg",
  "./assets/tiles/5s.svg",
  "./assets/tiles/5sr.svg",
  "./assets/tiles/5z.svg",
  "./assets/tiles/6m.svg",
  "./assets/tiles/6p.svg",
  "./assets/tiles/6s.svg",
  "./assets/tiles/6z.svg",
  "./assets/tiles/7m.svg",
  "./assets/tiles/7p.svg",
  "./assets/tiles/7s.svg",
  "./assets/tiles/7z.svg",
  "./assets/tiles/8m.svg",
  "./assets/tiles/8p.svg",
  "./assets/tiles/8s.svg",
  "./assets/tiles/9m.svg",
  "./assets/tiles/9p.svg",
  "./assets/tiles/9s.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES))
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // アプリ本体・牌画像はキャッシュ優先（オフライン対応）
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(response => {
        if (!response || response.status !== 200 || response.type !== "basic") {
          return response;
        }
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        return response;
      }).catch(() => {
        if (event.request.mode === "navigate") {
          return caches.match("./index.html");
        }
        return new Response("Offline", { status: 503, statusText: "Offline" });
      });
    })
  );
});
