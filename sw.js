const CACHE = 'quiz-v13';

// questions.json 有 3.7MB，不预缓存；第一次联网打开时会由 fetch 事件自动存进缓存
const ASSETS = [
  './',
  'index.html',
  'manifest.json',
  'assets/app.css',
  'src/main.js',
  'src/data-loader.js',
  'src/quiz-engine.js',
  'src/exam-engine.js',
  'src/storage.js',
  'src/sync.js',
  'src/ui/dom.js',
  'src/ui/home-view.js',
  'src/ui/outline-view.js',
  'src/ui/quiz-view.js',
  'src/ui/record-view.js',
  'src/ui/result-view.js',
  'src/ui/setup-view.js',
  'src/ui/study-view.js',
  'src/ui/answer-sheet.js',
  'src/ui/exam-setup-view.js',
  'src/ui/exam-view.js',
  'src/ui/exam-record-view.js',
  'src/ui/whale.js',
  'data/outline.json',
  'data/outline.mks.json',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 页面导航：先走网络，断网时回落到缓存的首页
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match('index.html').then((cached) => cached || caches.match('./'))),
    );
    return;
  }

  // 静态资源：缓存优先，同时后台更新
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
