/**
 * Service Worker com estratégias de cache agressivo.
 *
 * Cache-first: assets (JS, CSS, fonts, imagens)
 * Network-first: APIs e dados críticos
 * Stale-while-revalidate: dados menos críticos
 */

const CACHE_VERSION = 'jd-v1';
const ASSET_CACHE = `${CACHE_VERSION}-assets`;
const API_CACHE = `${CACHE_VERSION}-api`;
const DYNAMIC_CACHE = `${CACHE_VERSION}-dynamic`;

// Assets que são baixados e cacheados no install
const ASSETS_TO_PRECACHE: string[] = [
  '/',
  '/favicon.png',
  '/inicio.js',
];

// Padrões de rotas com suas estratégias
const ROUTES = {
  // Cache-first: assets e libs (nunca mudam durante a sessão)
  cacheFirst: [
    /\.(js|css|woff2?|ttf|eot)$/,
    /^\/assets\//,
    /^\/fonts\//,
  ],

  // Network-first: APIs e dados críticos
  networkFirst: [
    /^\/api\//,
    /^\/frete/,
    /^\/pagamento/,
    /^\/conta/,
  ],

  // Stale-while-revalidate: imagens e mídia
  staleWhileRevalidate: [
    /^\/uploads\//,
    /\.(jpg|jpeg|png|gif|webp|svg|mp4|webm)$/i,
  ],
};

type FetchHandler = (request: Request) => Promise<Response>;

/**
 * Cache-first: retorna do cache se houver, senão network.
 */
const cacheFirstHandler: FetchHandler = async (request) => {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);

  if (cached) {
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response.ok) {
      const cloned = response.clone();
      cache.put(request, cloned);
    }
    return response;
  } catch (error) {
    return new Response('Offline - Asset not available', { status: 503 });
  }
};

/**
 * Network-first: tenta network, fallback para cache com timeout.
 */
const networkFirstHandler: FetchHandler = async (request) => {
  const cache = await caches.open(API_CACHE);

  try {
    // Tenta network com timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);

    const response = await fetch(request, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (response.ok) {
      const cloned = response.clone();
      cache.put(request, cloned);
    }

    return response;
  } catch (error) {
    // Network falhou, tenta cache
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }

    // Sem cache, retorna erro
    return new Response(
      JSON.stringify({ error: 'Network error and no cache available' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

/**
 * Stale-while-revalidate: retorna cache se houver e revalida em background.
 */
const staleWhileRevalidateHandler: FetchHandler = async (request) => {
  const cache = await caches.open(DYNAMIC_CACHE);
  const cached = await cache.match(request);

  // Revalida em background (fire and forget)
  fetch(request)
    .then((response) => {
      if (response.ok) {
        const cloned = response.clone();
        cache.put(request, cloned);
      }
    })
    .catch(() => {});

  // Retorna cache ou faz fetch síncrono
  if (cached) {
    return cached;
  }

  try {
    return await fetch(request);
  } catch (error) {
    return new Response('Offline - Resource not available', { status: 503 });
  }
};

/**
 * Determina qual handler usar baseado na rota.
 */
function getHandler(url: string): FetchHandler {
  for (const pattern of ROUTES.networkFirst) {
    if (pattern.test(url)) {
      return networkFirstHandler;
    }
  }

  for (const pattern of ROUTES.staleWhileRevalidate) {
    if (pattern.test(url)) {
      return staleWhileRevalidateHandler;
    }
  }

  for (const pattern of ROUTES.cacheFirst) {
    if (pattern.test(url)) {
      return cacheFirstHandler;
    }
  }

  // Padrão: network-first
  return networkFirstHandler;
}

// --- Lifecycle Events ---

self.addEventListener('install', (event: ExtendableEvent) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(ASSET_CACHE);
      await cache.addAll(ASSETS_TO_PRECACHE);
      await (self as any).skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event: ExtendableEvent) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      const toDelete = cacheNames.filter((name) => !name.startsWith(CACHE_VERSION));

      await Promise.all(toDelete.map((name) => caches.delete(name)));
      await (self as any).clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event: FetchEvent) => {
  const { request } = event;
  const url = new URL(request.url);

  // Ignora requests fora de same-origin
  if (!url.href.startsWith(self.location.origin)) {
    return;
  }

  const handler = getHandler(url.pathname);
  event.respondWith(handler(request));
});
