// 小畫桌 報名收款（示範）的離線快取
// 只管這個資料夾（scope ./），不碰官網其他頁面。
// 畫面檔先用快取、背景更新；data.json 先上網拿，拿不到才用上次存的。
const CACHE = 'xhz-app-v1';
const SHELL = ['./', './index.html', './app.js', './manifest.webmanifest', './data.json',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('xhz-app-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // 字型等外部檔案交給瀏覽器自己處理

  if (url.pathname.endsWith('/data.json')) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./data.json', copy)); }
      return res;
    }).catch(() => caches.match('./data.json')));
    return;
  }

  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => {
    const net = fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => hit || caches.match('./index.html'));
    return hit || net;
  }));
});
