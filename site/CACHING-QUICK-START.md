# Cache Agressivo - Quick Start

## Verificar se está funcionando

### 1. Build
```bash
cd site
npm run build
node scripts/test-caching.cjs
```

Deve retornar: `✅ 10/10 verificações passaram`

### 2. Rodar o servidor
```bash
npm start
```

Abrir http://localhost:3000

### 3. Verificar Service Worker

1. **DevTools → Application → Service Workers**
   - Deve aparecer: `jd-store-cache - Activated and running`

2. **DevTools → Application → Cache Storage**
   - Deve ter 3 caches:
     - `jd-v1-assets` (JS, CSS, fonts)
     - `jd-v1-api` (Dados de API)
     - `jd-v1-dynamic` (Mídia e recursos)

### 4. Medir Performance

**1º Load** (primeira vez):
```
F12 → Network → Throttling: "Fast 3G"
Reload
Medir tempo até "Fully loaded"
Esperado: ~2.0 segundos
```

**2º Load** (depois de reload):
```
Reload novamente
Medir tempo
Esperado: ~0.3 segundos (85% mais rápido!)
```

**Offline**:
```
F12 → Network → Throttling: "Offline"
Reload
Página abre 100% (exceto dados novos > 5 min)
```

## Debug no Console

```javascript
// Ver estatísticas
await window.__cacheDebug.printCacheStats()

// Ver URL cacheados
const stats = await window.__cacheDebug.getCacheStats()
console.table(stats)

// Limpar cache (para testing)
await window.__cacheDebug.clearAllCaches()

// Habilitar logging
window.__cacheDebug.enableCacheLogging()
```

## Usar em Componentes

```typescript
import { apiGet } from '@/lib/api';

// Exemplo:
const { data: produtos, fromCache, status } = await apiGet<Product[]>('/api/catalog/products');

if (fromCache) console.log('Vindo do cache!');
```

## HTTP Headers

Veja em `DevTools → Network → Clique em um asset`:

**Assets com hash** (react, motion, main):
```
Cache-Control: public, max-age=31536000, immutable
```
1 ano de cache (nunca muda porque tem hash)

**index.html**:
```
Cache-Control: no-cache
```
Sempre revalidado (aponta para novos assets)

**Service Worker** (`/sw.js`):
```
Cache-Control: max-age=3600, must-revalidate
```
1 hora (revalidação periódica)

## Métricas Esperadas

| Métrica | 1º Load | 2º Load | Offline |
|---------|---------|---------|---------|
| **FCP** | ~1.5s | ~0.1s | Sem rede |
| **LCP** | ~2.0s | ~0.3s | ~0.3s |
| **Network Reqs** | 15-20 | 2-3 | 0 |
| **Cache Hits** | 0% | 95% | 100% |
| **Dados Baixados** | ~200KB | ~20KB | 0KB |

## Troubleshooting

### "Service Worker não aparece"
- Reabrir aba (SW leva até 24h para remover)
- Verificar DevTools → Console para erros
- Certificar que está em HTTPS (ou localhost)

### "Dados antigos aparecem"
- IndexedDB TTL é 5 minutos
- Testar online para atualizar
- Usar `window.__cacheDebug.clearAllCaches()`

### "Offline não funciona"
- Verificar que SW está Active
- Recarregar página uma vez online primeiro
- Dados <5 min de idade funcionam

### "Cache muito grande"
- Verificar DevTools → Application → Cache Storage → Size
- Usar `window.__cacheDebug.clearAllCaches()`
- Ajustar `CACHE_TTL_MS` em `src/lib/cache.ts`

## Próximas Melhorias

```typescript
// 1. Pré-carregar catálogo no install (warm cache)
// 2. Background sync para pedidos offline
// 3. Delta updates (download só diffs)
// 4. Analytics de cache hits/misses
// 5. Compressão de dados em IndexedDB
```

## Referências

- [CACHING-IMPLEMENTATION.md](../CACHING-IMPLEMENTATION.md) - Documentação completa
- [Service Workers MDN](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)
- [Cache API MDN](https://developer.mozilla.org/en-US/docs/Web/API/Cache)
- [IndexedDB MDN](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)
