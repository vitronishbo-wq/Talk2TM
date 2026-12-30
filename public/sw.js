// Talk2TM Minimalist Shell Service Worker (auto-versioned on build)
const BUILD_ID = '__TTM_BUILD_ID__';
const CACHE_NAME = 'talk2tm-shell-' + BUILD_ID;
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-talk2tm.svg'
];

function sanitizeIncomingPushNotification(rawData) {
  let parsed = {};
  try {
    if (rawData && typeof rawData.json === 'function') {
      parsed = rawData.json() || {};
    }
  } catch {
    parsed = {};
  }

  const kind = parsed && parsed.kind === 'match' ? 'match' : 'message';
  // Privacidade rigorosa no ecrã bloqueado: nunca exibe nomes, remetentes ou conteúdo de mensagens
  const safeBody = kind === 'match' ? 'Novo Match' : 'Nova atividade na conta';

  return {
    title: 'Talk2TM',
    options: {
      body: safeBody,
      icon: '/icon-talk2tm.svg',
      badge: '/icon-talk2tm.svg',
      tag: kind === 'match' ? 'talk2tm-match' : 'talk2tm-activity',
      renotify: false,
      silent: false,
      data: { url: '/' },
    },
  };
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        SHELL_ASSETS.map(async (assetUrl) => {
          try {
            const response = await fetch(new Request(assetUrl, { cache: 'no-store' }));
            if (response && response.ok) {
              await cache.put(assetUrl, response.clone());
            }
          } catch {
            // Falha transitória num asset opcional não aborta instalação se rede oscilar
          }
        })
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('push', (event) => {
  const sanitized = sanitizeIncomingPushNotification(event.data);
  event.waitUntil(self.registration.showNotification(sanitized.title, sanitized.options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification && event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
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

const EXCLUDED_CACHE_PREFIXES = [
  '/__/',
  '/api/',
  '/auth/',
  '/firestore/',
  '/functions/',
  '/supabase/',
  '/firebase-applet-config.json',
];
const ALLOWLISTED_STATIC_EXT_RE = /\.(svg|png|jpe?g|webp|ico|woff2?|css|js)$/i;

function isExcludedFromCache(url) {
  const path = url.pathname || '';
  if (path === '/sw.js') return true;
  if (EXCLUDED_CACHE_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix))) {
    return true;
  }
  return false;
}

function isAllowlistedStaticAsset(url) {
  const path = url.pathname || '';
  if (path === '/manifest.json') return true;
  if (url.search && url.search.length > 0) return false;
  return ALLOWLISTED_STATIC_EXT_RE.test(path);
}

function isResponseCacheable(response) {
  if (!response || !response.ok || response.status !== 200) return false;
  if (response.type !== 'basic') return false;
  const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
  if (cacheControl.includes('no-store') || cacheControl.includes('private')) return false;
  return true;
}

self.addEventListener('fetch', (event) => {
  // Only handle GET navigation/static shell requests. NEVER cache config JSON, APIs, Auth, Firestore, or /sw.js.
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;
  if (isExcludedFromCache(url)) return;

  // 11.2 Para requisições de navegação (/ ou /index.html): Network-first com no-store e fallback para cache
  if (event.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match('/index.html').then((cached) => cached || new Response('Offline', { status: 503 }));
        })
    );
    return;
  }

  // 11.5 Para assets versionados por hash (/assets/): Cache-first
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((networkResponse) => {
          if (isResponseCacheable(networkResponse)) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // Somente recursos estáticos explicitamente permitidos (exclui configs JSON dinâmicas e rotas de API)
  if (!isAllowlistedStaticAsset(url)) {
    return;
  }

  event.respondWith(
    fetch(event.request, { cache: 'no-store' })
      .then((networkResponse) => {
        if (isResponseCacheable(networkResponse)) {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || new Response('Offline', { status: 503 })))
  );
});
