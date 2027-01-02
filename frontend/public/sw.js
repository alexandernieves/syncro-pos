const SHELL_CACHE = 'syncro-shell-v4';
const STATIC_CACHE = 'syncro-static-v4';
const MEDIA_CACHE = 'syncro-media-v1';
const CONFIG_CACHE = 'syncro-config';
const MAX_MEDIA_ENTRIES = 600;

const CORE_ROUTES = [
  '/login/',
  '/pos/',
  '/pos-antd/',
  '/dashboard/',
  '/dashboard/productos/todos/',
  '/dashboard/productos/nuevo/',
  '/dashboard/productos/editar/',
  '/dashboard/productos/categorias/',
  '/dashboard/clientes/',
  '/dashboard/clientes/creditos/',
  '/dashboard/inventario/',
  '/dashboard/inventario/almacen/',
  '/dashboard/inventario/conteo/',
  '/dashboard/inventario/ingreso/',
  '/dashboard/inventario/alertas/',
  '/dashboard/inventario/movimientos/',
  '/dashboard/inventario/compras/',
  '/dashboard/proveedores/',
  '/dashboard/contabilidad/',
  '/dashboard/contabilidad/tesoreria/',
  '/dashboard/contabilidad/movimientos/',
  '/dashboard/contabilidad/cuentas/',
  '/dashboard/contabilidad/turnos/',
  '/dashboard/contabilidad/exportar/',
  '/dashboard/contabilidad/tasas/',
  '/dashboard/reportes/',
  '/dashboard/historial/',
  '/dashboard/configuracion/',
];

const STATIC_EXT_RE = /\.(?:js|css|woff2?|ttf|png|jpg|jpeg|webp|svg|ico|mp3|wav)$/i;
const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|avif|svg)(?:$|\?)/i;

function isCacheableImageRequest(req, url) {
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io')) return false;
  return req.destination === 'image' || IMAGE_EXT_RE.test(url.pathname);
}

async function trimMediaCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_MEDIA_ENTRIES) return;
    const excess = keys.length - MAX_MEDIA_ENTRIES;
    await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
  } catch {
    /* ignore trim errors */
  }
}

function normalizeRouteKey(url) {
  try {
    const u = new URL(url, self.location.origin);
    let p = u.pathname || '/';
    if (p !== '/' && !p.endsWith('/') && !/\.[a-z0-9]+$/i.test(p)) p += '/';
    return u.origin + p;
  } catch {
    return url;
  }
}

async function precacheRoute(url) {
  try {
    const req = new Request(url, { credentials: 'same-origin', cache: 'no-cache' });
    const res = await fetch(req);
    if (!res || !res.ok) return;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html')) return;

    const shellCache = await caches.open(SHELL_CACHE);
    const key = normalizeRouteKey(url);
    await shellCache.put(key, res.clone());

    const html = await res.text();
    const assetMatches = new Set();
    const re = /\/_next\/static\/[^"'\s<>]+\.(?:js|css|woff2?)/g;
    let m;
    while ((m = re.exec(html)) !== null) {
      assetMatches.add(self.location.origin + m[0]);
    }
    if (assetMatches.size > 0) {
      const staticCache = await caches.open(STATIC_CACHE);
      await Promise.allSettled(
        Array.from(assetMatches).map(async (assetUrl) => {
          const hit = await staticCache.match(assetUrl);
          if (hit) return;
          const assetRes = await fetch(assetUrl);
          if (assetRes && assetRes.ok) await staticCache.put(assetUrl, assetRes);
        }),
      );
    }
  } catch {
    /* ignore offline/partial precache failures */
  }
}

async function warmCoreShell() {
  // Batch in groups of 3 so slow connections never saturate during background warming
  for (let i = 0; i < CORE_ROUTES.length; i += 3) {
    await Promise.allSettled(CORE_ROUTES.slice(i, i + 3).map((route) => precacheRoute(self.location.origin + route)));
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(warmCoreShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k !== SHELL_CACHE && k !== STATIC_CACHE && k !== MEDIA_CACHE && k !== CONFIG_CACHE)
        .map((k) => caches.delete(k)),
    );
    await clients.claim();
    void warmCoreShell();
  })());
});

async function networkFirstWithTimeout(request, cacheKey, timeoutMs) {
  const shellCache = await caches.open(SHELL_CACHE);
  const cached = (await shellCache.match(cacheKey)) || (await shellCache.match(request));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(request, { signal: controller.signal, cache: 'no-cache' });
    clearTimeout(timer);
    if (res && res.ok) {
      void shellCache.put(cacheKey, res.clone());
    }
    return res;
  } catch {
    clearTimeout(timer);
    if (cached) return cached;
    // Try alternate slash form if needed
    const altKey = cacheKey.endsWith('/') ? cacheKey.slice(0, -1) : `${cacheKey}/`;
    const altCached = await shellCache.match(altKey);
    if (altCached) return altCached;
    return new Response(
      '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión · Nubi</title><style>body{font-family:system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100dvh;margin:0;background:#f6f4f0;color:#141414;padding:24px;text-align:center}button{margin-top:16px;background:#F26B3A;color:#fff;border:0;border-radius:999px;padding:12px 24px;font-weight:700;font-size:15px;cursor:pointer}</style></head><body><main><h1>Esta pantalla aún no se guardó offline</h1><p>Abre primero la pantalla con internet una vez, o vuelve al POS.</p><button onclick="location.href=\'/pos/\'">Ir al POS</button></main></body></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Product & UI images (including cross-origin S3/CDN): Cache-First with fast 4.5s timeout for slow/offline terminals
  if (isCacheableImageRequest(req, url)) {
    event.respondWith((async () => {
      const mediaCache = await caches.open(MEDIA_CACHE);
      const cached = await mediaCache.match(req);
      if (cached) return cached;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch(req, { signal: controller.signal });
        clearTimeout(timer);
        if (res && (res.ok || res.type === 'opaque')) {
          void mediaCache.put(req, res.clone()).then(() => trimMediaCache(mediaCache));
        }
        return res;
      } catch {
        clearTimeout(timer);
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  // Never intercept other cross-origin or API requests (API uses IndexedDB offline layer)
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io')) return;

  // Navigation requests (HTML routes + Next RSC / prefetch): fast 5s timeout -> cached shell
  if (req.mode === 'navigate') {
    event.respondWith(networkFirstWithTimeout(req, normalizeRouteKey(req.url), 5000));
    return;
  }

  // Next static bundles + media/fonts/icons: Cache-First so route transitions work instantaneously offline
  if (url.pathname.startsWith('/_next/static/') || STATIC_EXT_RE.test(url.pathname)) {
    event.respondWith((async () => {
      const staticCache = await caches.open(STATIC_CACHE);
      const cached = await staticCache.match(req);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.ok) void staticCache.put(req, res.clone());
        return res;
      } catch {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  // Next RSC/data txt payloads inside exported static routes: Network with quick timeout -> cache
  if (url.searchParams.has('_rsc') || url.pathname.endsWith('.txt')) {
    event.respondWith((async () => {
      const shellCache = await caches.open(SHELL_CACHE);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      try {
        const res = await fetch(req, { signal: controller.signal });
        clearTimeout(timer);
        if (res && res.ok) void shellCache.put(req, res.clone());
        return res;
      } catch {
        clearTimeout(timer);
        const cached = await shellCache.match(req);
        return cached || new Response('', { status: 504 });
      }
    })());
  }
});

// Where the API is (the pages tell it; kept in the cache so it survives the worker restarting)
self.addEventListener('message', (event) => {
  const d = event.data;
  if (d && d.type === 'syncro-api' && typeof d.api === 'string') {
    event.waitUntil(caches.open(CONFIG_CACHE).then((c) => c.put('/__api', new Response(d.api))));
  } else if (d && d.type === 'syncro-warm-shell') {
    event.waitUntil(warmCoreShell());
  }
});

async function apiBase() {
  try {
    const r = await (await caches.open(CONFIG_CACHE)).match('/__api');
    return r ? (await r.text()).replace(/\/+$/, '') : null;
  } catch (e) {
    return null;
  }
}

self.addEventListener('push', (event) => {
  let data = { title: 'Syncro', body: 'Nueva notificación' };
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: 'Syncro', body: event.data.text() };
    }
  }

  const options = {
    body: data.body,
    icon: data.icon || '/syncro.png',
    badge: '/syncro.png',
    vibrate: [100, 50, 100],
    // The same notification arriving twice (push + open screen) replaces itself
    tag: data.tag || undefined,
    renotify: !!data.tag,
    data: { url: data.url || '/dashboard' },
  };

  const tasks = [self.registration.showNotification(data.title || 'Syncro', options)];
  // A support message reached this device: the sender sees the gray double check
  if (data.ack) {
    tasks.push(apiBase().then((base) => base && fetch(base + '/chat-delivery/' + encodeURIComponent(data.ack), { method: 'POST' })).catch(() => undefined));
  }
  event.waitUntil(Promise.all(tasks));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || '/dashboard';
  const url = new URL(target, self.location.origin);

  event.waitUntil((async () => {
    // A link to another site opens in a new window
    if (url.origin !== self.location.origin) return clients.openWindow(url.href);
    const list = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Already on that screen: just bring it forward
    const exact = list.find((c) => new URL(c.url).pathname === url.pathname);
    if (exact) return exact.focus();
    // Syncro is open on another screen: take it there
    const any = list.find((c) => new URL(c.url).origin === self.location.origin);
    if (any) {
      await any.focus();
      if ('navigate' in any) return any.navigate(url.href).catch(() => clients.openWindow(url.href));
      return undefined;
    }
    return clients.openWindow(url.href);
  })());
});
