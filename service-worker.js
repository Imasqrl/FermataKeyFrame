const CACHE_PREFIX = `fermata-keyframe:${self.registration.scope}:`;
const CACHE_NAME = `${CACHE_PREFIX}v-playlist-1`;
const ASSETS = [
  "./", "./index.html", "./style.css", "./app.mjs", "./logic.mjs",
  "./audio-analysis.mjs", "./audio-worker.mjs", "./playlist.mjs", "./pwa.mjs", "./manifest.webmanifest",
  "./icons/icon-180.png", "./icons/icon-192.png", "./icons/icon-512.png"
];
const ASSET_URLS = new Set(ASSETS.map(asset => new URL(asset, self.registration.scope).href));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(ASSETS.map(asset => new Request(asset, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (event.request.mode === "navigate" &&
      (url.href === self.registration.scope || url.href === new URL("index.html", self.registration.scope).href)) {
    event.respondWith(caches.open(CACHE_NAME).then(cache => cache.match("./index.html")).then(response => response || fetch(event.request)));
  } else if (ASSET_URLS.has(url.href)) {
    event.respondWith(caches.open(CACHE_NAME).then(cache => cache.match(event.request)).then(response => response || fetch(event.request)));
  }
});
