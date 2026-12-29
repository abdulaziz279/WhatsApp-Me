const CACHE_NAME = 'whatsapp-me-shell-v6';

const SHELL_ASSETS = [
  './',
  './index.html',
  './icon.svg',
  './manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(SHELL_ASSETS).catch(() => undefined);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept Vite dev server modules or preview dev host assets (prevents mixed React / stale module errors)
  const isDevHost =
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname.startsWith('ais-dev-');
  const isDevPath =
    url.pathname.includes('/node_modules/') ||
    url.pathname.includes('/@vite/') ||
    url.pathname.includes('/@id/') ||
    url.pathname.includes('/@fs/') ||
    url.pathname.includes('/@react-refresh') ||
    url.pathname.includes('/src/') ||
    url.searchParams.has('v') ||
    url.searchParams.has('t');

  if (isDevHost || isDevPath) {
    return;
  }

  // Bypass Firestore / Auth / Storage / Google APIs so Firebase SDK manages its own persistence
  if (
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('firebaseapp.com') ||
    url.hostname.includes('firebasestorage.app') ||
    url.hostname.includes('gstatic.com') ||
    url.hostname.includes('identitytoolkit') ||
    url.hostname.includes('securetoken')
  ) {
    return;
  }

  // Only cache same-origin requests
  if (url.origin !== self.location.origin) return;

  // Never cache the service worker script itself so updates apply promptly
  if (url.pathname.endsWith('/sw.js')) return;

  // Navigation requests: network first with no-cache so GitHub Pages redeploys always pick up fresh chunk hashes
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', clone)).catch(() => undefined);
          }
          return res;
        })
        .catch(() =>
          caches
            .match('./index.html')
            .then((r) => r || caches.match('./'))
            .then((r) => r || Response.error())
        )
    );
    return;
  }

  // Never serve/cache HTML 404 fallback pages for JS/CSS/media assets
  const isCodeAsset = /\.(js|mjs|css|json|webmanifest|svg|png|jpg|jpeg|webp|woff2?)(\?.*)?$/i.test(url.pathname);

  // Static assets: stale-while-revalidate with content-type validation & safe Response.error() fallback
  event.respondWith(
    caches.match(req).then((cached) => {
      const cachedIsBadHtml =
        cached && isCodeAsset && (cached.headers.get('content-type') || '').includes('text/html');
      const safeCached = cachedIsBadHtml ? undefined : cached;

      const networkFetch = fetch(req)
        .then((res) => {
          const contentType = res.headers.get('content-type') || '';
          const isBadHtmlForAsset = isCodeAsset && contentType.includes('text/html');
          if (isBadHtmlForAsset) {
            return Response.error();
          }
          if (res && res.ok && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => safeCached || Response.error());

      return safeCached || networkFetch;
    })
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'WhatsApp Me',
    body: 'New message received',
    chatId: '',
    tag: 'whatsapp-me-msg',
  };
  if (event.data) {
    try {
      const json = event.data.json();
      payload = {
        title: json.title || payload.title,
        body: json.body || payload.body,
        chatId: json.chatId || '',
        tag: json.tag || (json.chatId ? `chat-${json.chatId}` : payload.tag),
      };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }
  const targetUrl = payload.chatId ? `./#/chat/${payload.chatId}` : './';
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: './pwa-192x192.png',
      badge: './pwa-192x192.png',
      tag: payload.tag,
      renotify: true,
      vibrate: [120, 60, 120],
      data: { chatId: payload.chatId, url: targetUrl },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const chatId = typeof data.chatId === 'string' ? data.chatId : '';
  const targetHash = chatId ? `#/chat/${chatId}` : '';
  const targetUrl = new URL(chatId ? `./#/chat/${chatId}` : './', self.registration.scope).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if (chatId) {
            client.postMessage({ type: 'OPEN_CHAT', chatId });
          } else if (data.openCalls) {
            client.postMessage({ type: 'OPEN_CALLS' });
          }
          if (targetHash && 'navigate' in client && !client.url.includes(targetHash)) {
            return client.focus();
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
