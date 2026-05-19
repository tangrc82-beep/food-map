// Service Worker - shell 缓存 + 离线访问
const CACHE = 'food-map-v2';
const VUE_MODULE_URL = 'https://unpkg.com/vue@3.4.27/dist/vue.esm-browser.prod.js';
const ASSETS = ['./', './index.html', './main.js', './style.css', './manifest.json', VUE_MODULE_URL];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // 不缓存高德 / GitHub API 请求
  if (url.hostname.includes('amap.com') ||
      url.hostname.includes('api.github.com')) {
    return;
  }

  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put('./index.html', copy));
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  e.respondWith(cacheFirst(e.request));
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok && request.method === 'GET') {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(request, copy));
  }
  return res;
}
