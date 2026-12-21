/**
 * Utilities para debug e monitoramento de cache.
 * Use em desenvolvimento para entender o comportamento de cache.
 */

export interface CacheStats {
  swRegistered: boolean;
  swActive: boolean;
  cacheSize: number;
  cacheEntries: string[];
  indexedDbSize: number;
}

/**
 * Coleta estatísticas de cache para debug.
 */
export async function getCacheStats(): Promise<CacheStats> {
  const stats: CacheStats = {
    swRegistered: false,
    swActive: false,
    cacheSize: 0,
    cacheEntries: [],
    indexedDbSize: 0,
  };

  // Check Service Worker
  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    stats.swRegistered = registrations.length > 0;
    stats.swActive = registrations.some((reg) => reg.active);
  }

  // Check Cache API
  if ('caches' in window) {
    const cacheNames = await caches.keys();
    for (const name of cacheNames) {
      const cache = await caches.open(name);
      const keys = await cache.keys();
      stats.cacheEntries.push(...keys.map((r) => r.url));
      stats.cacheSize += keys.length;
    }
  }

  // Estimar IndexedDB size
  if ('indexedDB' in window && 'estimate' in navigator.storage) {
    const estimate = await navigator.storage.estimate();
    stats.indexedDbSize = estimate.usage || 0;
  }

  return stats;
}

/**
 * Limpa todos os caches (para testing/debugging).
 */
export async function clearAllCaches(): Promise<void> {
  if ('caches' in window) {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames.map((name) => caches.delete(name)));
  }

  // Limpar IndexedDB também
  if ('indexedDB' in window) {
    indexedDB.databases?.().then((dbs) => {
      dbs.forEach((db) => {
        indexedDB.deleteDatabase(db.name);
      });
    });
  }
}

/**
 * Monitora requests no Service Worker e log de cache hits.
 */
export function enableCacheLogging(): void {
  if (!('serviceWorker' in navigator)) return;

  // Interceptar responses para logging
  const originalFetch = window.fetch;
  window.fetch = function (...args: any[]) {
    const request = args[0];
    const promise = originalFetch.apply(this, args);

    promise
      .then((response: Response) => {
        const fromCache = response.headers.get('X-From-Cache') === 'true';
        if (fromCache) {
          console.log(
            `[Cache HIT] ${request instanceof Request ? request.url : request}`,
            `Status: ${response.status}`
          );
        }
      })
      .catch(() => {});

    return promise;
  };
}

/**
 * Print cache stats no console (para debugging).
 */
export async function printCacheStats(): Promise<void> {
  const stats = await getCacheStats();
  console.table({
    'Service Worker Registered': stats.swRegistered,
    'Service Worker Active': stats.swActive,
    'Total Cached Entries': stats.cacheSize,
    'IndexedDB Size (bytes)': stats.indexedDbSize,
  });

  if (stats.cacheEntries.length > 0) {
    console.log('Cached URLs:');
    stats.cacheEntries.forEach((url) => console.log(`  - ${url}`));
  }
}

// Auto-enable logging em desenvolvimento
if (process.env.NODE_ENV === 'development') {
  if (typeof window !== 'undefined') {
    // Adiciona função global para debugging
    (window as any).__cacheDebug = {
      getCacheStats,
      clearAllCaches,
      printCacheStats,
      enableCacheLogging,
    };

    console.log(
      'Cache debug available: window.__cacheDebug.getCacheStats(), .clearAllCaches(), .printCacheStats()'
    );
  }
}
