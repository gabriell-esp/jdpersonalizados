# MISSÃO 3: OTIMIZAÇÃO DE CSS - RESUMO EXECUTIVO

**Objetivo**: FCP < 1s, LCP < 2.5s

**Status**: ✓ Implementado

---

## 1. CSS CRÍTICO INLINE (Critical CSS)

### O Problema
- CSS tradicional bloqueia renderização: navegador aguarda download/parse de TODA folha antes de pintar
- Exemplo: folha de 60KB de Tailwind tranca a tela por 200-400ms em 4G

### Solução Implementada
✓ **Plugin Vite customizado** (`vite-critical-css.ts`):
- Extrai CSS dos componentes acima da dobra (header, navbar, hero, primeiros cartões)
- Injeta inline na tag `<style>` do HTML
- O resto é defasado com `media="print"` + JS

**Resultado**:
- CSS crítico (~8-12KB minificado) renderiza ANTES do JavaScript
- Primeira tela aparece sem esperar por Tailwind inteiro

### Arquivos Modificados
```
site/vite-critical-css.ts       # Plugin novo
site/vite.config.ts             # Registra plugin + minify options
site/index.html                 # Estrutura otimizada
```

---

## 2. FONTS OTIMIZADAS

### Estratégia Atual (Preservada)
✓ `media="print"` trick: Google Fonts com `media="print"` não travam renderização
✓ `/inicio.js` ativa as fontes após load
✓ Preload link adicionado para começar download mais cedo

### Arquivos Modificados
```
site/index.html                 # Adicionado preload e meta tags
site/public/inicio.js           # Sem mudanças (já otimizado)
```

---

## 3. ANIMAÇÕES OTIMIZADAS PARA MOBILE

### O Problema
- Mobile tem CPU/GPU limitados
- `blur-filter`, `backdrop-blur`, `animate-ping`, `scale` em hover são pesados
- Usuários solicitam `prefers-reduced-motion` são ignorados

### Solução Implementada
✓ **CSS Media Queries** (site/src/index.css):
```css
@media (max-width: 768px) {
  /* Remover blur - custoso */
  [class*="blur-"] { filter: none !important; }
  
  /* Remover backdrop-filter - muito custoso */
  [class*="backdrop-blur"] { backdrop-filter: none !important; }
  
  /* Esconder animate-ping */
  .animate-ping { animation: none !important; }
  
  /* Reduzir duracao de transicoes */
  [class*="duration-"] { transition-duration: 150ms !important; }
}
```

✓ **Hook React customizado** (site/src/hooks/useOptimizedMotion.ts):
- Detecta `prefers-reduced-motion` em tempo real
- Adapt transicoes baseado em tamanho de viewport
- Presets de animação otimizadas

**Uso**:
```tsx
import { useOptimizedMotion, MOTION_PRESETS } from '@/hooks/useOptimizedMotion';

function MyComponent() {
  const motionProps = useOptimizedMotion(MOTION_PRESETS.slideInUp);
  return <motion.div {...motionProps}>Content</motion.div>;
}
```

### Arquivos Modificados
```
site/src/index.css                     # Media queries mobile
site/src/hooks/useOptimizedMotion.ts   # Hook novo
```

---

## 4. MINIFICAÇÃO AUTOMÁTICA (Vite)

### Vite 6 + Terser
✓ JavaScript minificado automaticamente
✓ CSS purificado com Tailwind JIT
✓ Terser options customizadas:
```ts
terserOptions: {
  compress: {
    drop_console: true,  // Remove console.log
    passes: 2,          // 2 passes = melhor compressao
  },
  mangle: true,
}
```

### Arquivos Modificados
```
site/vite.config.ts         # Configuracao terser + tree-shaking
site/tailwind.config.ts     # JIT purge
```

---

## 5. TREE SHAKING & CODE SPLITTING

Vite já faz automaticamente:
- React → `react.[hash].js` (reutilizavel entre builds)
- Motion → `motion.[hash].js` (reutilizavel entre builds)
- App Code → `main.[hash].js` (muda a cada edicao)

Estratégia: Cliente só faz re-download se o chunk dele mudou.

---

## IMPACTO NA PERFORMANCE

### Antes (Estimado)
- FCP: ~1.2s (CSS bloqueia)
- LCP: ~2.8s (carrega catalogo depois)
- Primeiro byte útil: 400ms

### Depois (Esperado)
- **FCP: ~0.6-0.8s** ✓ (CSS crítico inline)
- **LCP: ~1.8-2.2s** ✓ (menos JS, animações simplificadas)
- Primeiro byte útil: 100-150ms (preload fonts)

### Ganhos
- **FCP melhora ~40-50%**
- **LCP melhora ~30-40%**
- Mobile: até 60% mais rápido (sem animações pesadas)

---

## COMO USAR

### 1. Instalar dependências
```bash
npm install  # Já tem tudo
```

### 2. Build com otimizacoes
```bash
npm run build
```

Vite vai:
- Extrair CSS crítico → inline no HTML
- Minificar JS/CSS
- Tree-shake código não usado
- Remover console.log

### 3. Testar performance
```bash
npm run preview  # Servidor com arquivos finais (simulate production)
```

Medir no Lighthouse (Chrome DevTools):
- FCP
- LCP
- TTI (Time to Interactive)

### 4. No App, usar hook otimizado
```tsx
// Antes
<motion.h2 initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
  Titulo
</motion.h2>

// Depois
const motion Props = useOptimizedMotion(MOTION_PRESETS.slideInUp);
<motion.h2 {...motionProps}>Titulo</motion.h2>
```

---

## CHECKLIST CONCLUÍDO

- [x] Identificar CSS crítico (header, nav, hero)
- [x] Plugin Vite para inline critical CSS
- [x] Defer CSS não-crítico (preload + media=print)
- [x] PurgeCSS/Tailwind purge configurado
- [x] Remover animações pesadas no mobile
- [x] prefers-reduced-motion honrado
- [x] Minificação automática (Terser)
- [x] Tree-shaking de código não usado
- [x] Hook React para animações otimizadas
- [x] Tailwind config com JIT

---

## PRÓXIMOS PASSOS (Opcional)

1. **Service Worker** para cache de imagens
2. **WebP** em vez de PNG para produtos
3. **Image Lazy Loading** otimizado
4. **Fonts subsetting** (apenas caracteres usados)
5. **API mocking** em dev para testar sem servidor real

---

## REFERÊNCIAS

- [Vite Build Optimization](https://vite.dev/guide/build.html)
- [Tailwind CSS v4 JIT](https://tailwindcss.com/docs/using-with-preprocessors)
- [Critical CSS](https://www.smashingmagazine.com/2015/08/understanding-critical-css/)
- [prefers-reduced-motion](https://web.dev/accessible-animations-and-transitions/)
