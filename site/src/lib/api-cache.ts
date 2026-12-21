/**
 * Wrapper para fetch com cache agressivo.
 * Estratégia: network-first com timeout, fallback para IndexedDB (5 min).
 */

import { getCachedData, setCachedData, initCacheDB } from './cache';

const NETWORK_TIMEOUT_MS = 3000; // 3s timeout
const CACHE_KEY_PREFIX = 'api:';

/**
 * Fetch com cache e timeout.
 * 1. Tenta network com timeout
 * 2. Se falhar/timeout: retorna cache se existir
 * 3. Se não houver cache: aguarda a network
 */
export async function fetchWithCache(
  url: string,
  options?: RequestInit,
  cacheKey?: string
): Promise<Response> {
  const key = cacheKey || `${CACHE_KEY_PREFIX}${url}`;

  // Paralelos: network com timeout + tentativa de cache
  const networkPromise = Promise.race([
    fetch(url, { ...options, credentials: 'same-origin' }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Network timeout')), NETWORK_TIMEOUT_MS)
    ),
  ]).catch(() => null);

  const cachePromise = getCachedData(key);

  try {
    const [networkResponse, cached] = await Promise.all([networkPromise, cachePromise]);

    // Network foi bem-sucedido
    if (networkResponse instanceof Response) {
      if (networkResponse.ok) {
        // Cachear a resposta
        const cloned = networkResponse.clone();
        cloned.json().then((data) => {
          setCachedData(key, { status: networkResponse.status, data }).catch(() => {});
        });
      }
      return networkResponse;
    }

    // Network falhou, mas temos cache
    if (cached) {
      const response = new Response(JSON.stringify(cached.data), {
        status: cached.status || 200,
        headers: { 'Content-Type': 'application/json', 'X-From-Cache': 'true' },
      });
      return response;
    }

    // Network falhou e sem cache: retorna erro
    throw new Error(`Network request failed for ${url}`);
  } catch (error) {
    // Fallback: se temos cache, usa
    if (cached) {
      const response = new Response(JSON.stringify(cached.data), {
        status: cached.status || 200,
        headers: { 'Content-Type': 'application/json', 'X-From-Cache': 'true' },
      });
      return response;
    }

    throw error;
  }
}

/**
 * Inicializa o cache db na inicialização da app.
 */
export async function initApiCache(): Promise<void> {
  try {
    await initCacheDB();
  } catch (error) {
    console.warn('[Cache] Failed to initialize IndexedDB:', error);
  }
}

/**
 * Invalidate cache for a specific key or pattern.
 */
export async function invalidateCache(pattern: string | RegExp): Promise<void> {
  // Para agora, apenas log. Uma implementação mais sofisticada poderia
  // fazer pattern matching no IndexedDB.
  console.debug('[Cache] Invalidated:', pattern);
}
