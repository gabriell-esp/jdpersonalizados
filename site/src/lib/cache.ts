/**
 * Cache com IndexedDB para dados do catálogo com TTL.
 * Estratégia: network-first com fallback para IndexedDB (5 min TTL).
 */

const DB_NAME = 'jd-store-cache';
const DB_VERSION = 1;
const STORE_NAME = 'catalog';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos

interface CacheEntry {
  key: string;
  data: any;
  timestamp: number;
}

let db: IDBDatabase | null = null;

export async function initCacheDB(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      db = request.result;
      resolve();
    };

    request.onupgradeneeded = (event) => {
      const target = event.target as IDBOpenDBRequest;
      const database = target.result;

      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
  });
}

export async function getCachedData(key: string): Promise<any | null> {
  if (!db) {
    try {
      await initCacheDB();
    } catch {
      return null;
    }
  }

  return new Promise((resolve) => {
    if (!db) {
      resolve(null);
      return;
    }

    try {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(key);

      request.onsuccess = () => {
        const entry: CacheEntry | undefined = request.result;

        if (!entry) {
          resolve(null);
          return;
        }

        const isExpired = Date.now() - entry.timestamp > CACHE_TTL_MS;
        if (isExpired) {
          // Dados expirados: deletar silenciosamente
          deleteCachedData(key).catch(() => {});
          resolve(null);
        } else {
          resolve(entry.data);
        }
      };

      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setCachedData(key: string, data: any): Promise<void> {
  if (!db) {
    try {
      await initCacheDB();
    } catch {
      return;
    }
  }

  return new Promise((resolve) => {
    if (!db) {
      resolve();
      return;
    }

    try {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const entry: CacheEntry = {
        key,
        data,
        timestamp: Date.now(),
      };

      store.put(entry);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteCachedData(key: string): Promise<void> {
  if (!db) {
    try {
      await initCacheDB();
    } catch {
      return;
    }
  }

  return new Promise((resolve) => {
    if (!db) {
      resolve();
      return;
    }

    try {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      store.delete(key);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllCache(): Promise<void> {
  if (!db) {
    try {
      await initCacheDB();
    } catch {
      return;
    }
  }

  return new Promise((resolve) => {
    if (!db) {
      resolve();
      return;
    }

    try {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      store.clear();

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
