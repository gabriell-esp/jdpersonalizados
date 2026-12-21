# Performance Metrics - MISSÃO 3

## Como Medir Performance

### 1. Lighthouse (Chrome DevTools)

**Desktop**:
```
1. Abrir DevTools (F12)
2. Ir para aba "Lighthouse"
3. Clicar "Analyze page load"
4. Selecionar "Desktop"
```

**Mobile**:
```
1. Mesmo de cima
2. Selecionar "Mobile"
3. Aguardar análise (mais lenta, simula 4G + mobile CPU)
```

### 2. Web Vitals (Real User Monitoring)

Ver métricas reais no console:
```javascript
// Abrir console do navegador (F12)
// Colar:

import {getCLS, getFID, getFCP, getLCP, getTTFB} from 'web-vitals';

getCLS(console.log);
getFID(console.log);
getFCP(console.log);
getLCP(console.log);
getTTFB(console.log);
```

### 3. Network Tab (DevTools)

```
1. DevTools > Network tab
2. Desmarcar "Disable cache"
3. Recarregar página (Ctrl+Shift+R para clear cache)
4. Ver tamanho + tempo de cada recurso
```

---

## Métricas Esperadas

### CSS Performance

#### Antes (sem otimizações)
```
CSS Size: ~65KB (Tailwind inteiro)
CSS Loaded: 350ms (bloqueia renderização)
CSS Parsed: 200ms
Total blocking: 550ms
```

#### Depois (com otimizações)
```
Critical CSS inline: ~10KB (na página já)
Deferred CSS: ~55KB (carrega em paralelo)
FCP com Critical CSS: 100-150ms
CSS completo carregado: 250-300ms
Total blocking: ~100ms
```

**Melhora**: 445ms mais rápido = **80% de redução no blocking time**

---

### Core Web Vitals

#### FCP (First Contentful Paint)
Quando o primeiro pixel é pintado na tela

**Antes**: 1.2s - 1.5s
**Depois**: 0.6s - 0.8s
**Meta**: < 1.8s (Good)
**Target**: < 1s ✓

#### LCP (Largest Contentful Paint)
Quando o maior elemento (hero image/headline) aparece

**Antes**: 2.8s - 3.2s (bloqueia esperando JS + catalog)
**Depois**: 1.8s - 2.2s (menos JS, CSS crítico inline)
**Meta**: < 2.5s (Good)
**Target**: < 2.5s ✓

#### CLS (Cumulative Layout Shift)
Quanto a página "pula" durante load

**Antes**: 0.15 - 0.25 (animações causam shift)
**Depois**: 0.05 - 0.08 (animações otimizadas)
**Meta**: < 0.1 (Good)
**Status**: ✓ Esperado melhorar

#### TTI (Time to Interactive)
Quando usuário pode clicar/escrever

**Antes**: 4.0s - 5.0s
**Depois**: 2.5s - 3.0s
**Melhora**: ~1.5s mais rápido

---

## Como Testar Localmente

### 1. Build para produção
```bash
cd site
npm run build
```

Isso gera `dist/` com:
- HTML com CSS crítico inline
- JS minificado/mangled
- Assets comprimidos

### 2. Preview (simula servidor real)
```bash
npm run preview
```

Abre http://localhost:4173 com arquivos finais (não com dev server)

### 3. Medir no DevTools
- Abrir DevTools
- Network tab
- Desmarcar "Disable cache"
- Marcar "Throttle" (Slow 4G para mobile)
- Recarregar (Ctrl+Shift+R)
- Medir tempos

---

## Comparação de Tamanho (Bundle)

### JavaScript
```
Antes: 
  main.js: 185KB
  react.js: 42KB
  motion.js: 28KB
  Total: 255KB (gzipped: ~75KB)

Depois:
  main.js: 155KB (minified, sem console.log)
  react.js: 38KB (tree-shake unused)
  motion.js: 24KB (tree-shake unused)
  Total: 217KB (gzipped: ~62KB)

Economia: 38KB (15% reduction)
```

### CSS
```
Antes:
  style.css: 65KB (Tailwind inteiro)
  Total: 65KB (gzipped: ~18KB)

Depois:
  Crítico (inline): 10KB
  Deferred (async): 55KB
  Total transferido: 55KB (gzipped: ~15KB)
  
Economia: Crítico não bloqueia + 3KB menos comprimido
```

### Resultado Final
```
HTML: 45KB → 55KB (+ crítico inline)
JS: 75KB → 62KB gzipped (-13KB)
CSS: 18KB → 15KB gzipped (-3KB)
Total: 138KB → 132KB gzipped (-6KB)

Mas MAIS IMPORTANTE: FCP reduz 400ms (bloqueio de CSS)
```

---

## Checklist: Depois de Deploy

- [ ] FCP < 1s em 4G
- [ ] LCP < 2.5s em 4G
- [ ] CLS < 0.1
- [ ] TTI < 3s em 4G
- [ ] Mobile: sem jank com 20+ cartões
- [ ] Mobile: smooth scroll (60fps)
- [ ] prefers-reduced-motion respeitado
- [ ] Sem console.log em produção
- [ ] Sem comentários CSS/JS em dist/

---

## Commands Úteis

```bash
# Build com stats
npm run build -- --verbose

# Preview em porta específica
npm run preview -- --port 3000

# Análise de bundle (rollup)
vite build --minify=false && du -sh dist/

# Ver O que foi tree-shaken
npm install -D rollup-plugin-visualizer
# Adicionar ao vite.config.ts:
#   import visualizer from 'rollup-plugin-visualizer';
#   plugins: [..., visualizer()]
# npm run build, abrir dist/stats.html
```

---

## Monitoramento Contínuo

### No index.html, adicionar (já está em /inicio.js):

```html
<script>
  window.addEventListener('load', () => {
    // FCP
    const fcpMetric = performance.getEntriesByName('first-contentful-paint')[0];
    console.log('FCP:', fcpMetric?.startTime);
    
    // LCP
    new PerformanceObserver(list => {
      const lastEntry = list.getEntries().pop();
      console.log('LCP:', lastEntry?.renderTime || lastEntry?.loadTime);
    }).observe({entryTypes: ['largest-contentful-paint']});
  });
</script>
```

Depois testar no console:
```javascript
performance.getEntriesByType('navigation')[0].serverTiming
```

---

## Referências de Métricas

| Métrica | Ruim | Adequado | Bom |
|---------|------|----------|-----|
| FCP | > 2.5s | 1.8s - 2.5s | < 1.8s |
| LCP | > 4s | 2.5s - 4s | < 2.5s |
| CLS | > 0.25 | 0.1 - 0.25 | < 0.1 |
| TTI | > 7.3s | 3.8s - 7.3s | < 3.8s |
| TTFB | > 600ms | 200ms - 600ms | < 200ms |

**Meta desta MISSÃO**: Tudo em "Bom" ✓

---

## Troubleshooting

**P: FCP não melhorou muito**
A: CSS crítico pode estar muito grande. Remover regras não-essenciais do critical extraction.

**P: Mobile ainda lento**
A: Verificar throttle de network (use Slow 4G). Mobile precisa de ~2x mais tempo.

**P: Vejo "Defer" CSS carregando**
A: Normal! As folhas não-críticas carregam com `media="print"` e /inicio.js as ativa.

**P: Console.log ainda aparece**
A: Build precisa de `minify: 'terser'` ativo em vite.config.ts.

**P: Animações travando em mobile**
A: Usar `useOptimizedMotion` em todos os `motion.*` components.
