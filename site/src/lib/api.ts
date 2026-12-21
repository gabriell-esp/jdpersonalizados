/**
 * Cliente de API com cache automático.
 * Use fetchWithCache em vez de fetch direto para APIs.
 */

import { fetchWithCache } from './api-cache';

export interface ApiResponse<T> {
  data?: T;
  error?: string;
  status: number;
  fromCache?: boolean;
}

/**
 * Faz request GET com cache automático.
 */
export async function apiGet<T>(url: string): Promise<ApiResponse<T>> {
  try {
    const response = await fetchWithCache(url);
    const fromCache = response.headers.get('X-From-Cache') === 'true';

    if (!response.ok) {
      return {
        status: response.status,
        error: `HTTP ${response.status}`,
        fromCache,
      };
    }

    const data = (await response.json()) as T;
    return {
      status: response.status,
      data,
      fromCache,
    };
  } catch (error) {
    return {
      status: 0,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Faz request POST com body (não cacheado por padrão).
 */
export async function apiPost<T>(url: string, body: any): Promise<ApiResponse<T>> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
    });

    if (!response.ok) {
      return {
        status: response.status,
        error: `HTTP ${response.status}`,
      };
    }

    const data = (await response.json()) as T;
    return {
      status: response.status,
      data,
    };
  } catch (error) {
    return {
      status: 0,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Exemplo de uso:
 *
 * // Components que usam API devem cachear os dados
 * const { data: produtos } = await apiGet<Produto[]>('/api/catalog/products');
 *
 * // O cache é transparente: 1º load vem do server + indexeddb,
 * // 2º load (dentro de 5min) vem de indexeddb com prefetch do server.
 */
