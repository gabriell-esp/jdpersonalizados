/**
 * Plugin Vite que extrai CSS crítico (above-the-fold) e injeta inline no HTML
 *
 * CSS crítico = header, navbar, hero section, primeiros cartões
 * O resto é defasado com <link rel="preload"> + onload
 */

import type { Plugin } from 'vite';
import fs from 'fs';
import path from 'path';

// CSS que aparece acima da dobra (primeira tela)
const CRITICAL_CSS_PATTERNS = [
  // Base e root
  '@font-face',
  ':root',
  'body',
  'html',
  'color-scheme',

  // Navbar/Header
  'nav',
  '.fixed.*top-0',
  'header',

  // Hero section
  'section.*hero',
  'section.*min-h-',
  'h1.*font-black',

  // Primeiros cartões
  'article.*glass',
  'button.*px-6.*py-4',

  // Acessibilidade crítica
  ':focus-visible',
  ':focus',
  'outline',

  // Utilitários críticos
  '.glass',
  '.neon-glow',
  '.product-gradient',
];

export default function criticalCssPlugin(): Plugin {
  let isBuild = false;

  return {
    name: 'vite-plugin-critical-css',

    apply: 'build',

    configResolved(config) {
      isBuild = config.command === 'build';
    },

    async transformIndexHtml(html: string, ctx: any) {
      if (!isBuild) return html;

      try {
        // Encontrar o arquivo CSS gerado no dist
        const distDir = ctx.filename ? path.dirname(ctx.filename) : 'dist';
        const cssFiles = fs.readdirSync(distDir).filter(f => f.endsWith('.css'));

        if (cssFiles.length === 0) return html;

        // Ler o CSS gerado
        const cssFile = cssFiles[0];
        const cssPath = path.join(distDir, cssFile);
        let cssContent = fs.readFileSync(cssPath, 'utf-8');

        // Extrair CSS crítico (heurística simples)
        const criticalCss = extractCriticalCss(cssContent);

        // Minificar o CSS crítico
        const minifiedCritical = minifyCss(criticalCss);

        // Injetar inline no <head>
        const injected = html.replace(
          '</head>',
          `  <style>${minifiedCritical}</style>\n  </head>`
        );

        // Defer o CSS completo com preload
        const withPreload = injected.replace(
          `<link rel="stylesheet"`,
          `<link rel="preload" as="style"` // Mudar para preload
        ).replace(
          `<link rel="preload" as="style"`,
          `<link rel="stylesheet" media="print"` // Depois voltar, mas com media=print
        );

        return withPreload;
      } catch (error) {
        console.warn('[critical-css] Erro ao extrair CSS crítico:', error);
        return html;
      }
    },
  };
}

/** Extrai CSS crítico baseado em padrões de seletores */
function extractCriticalCss(css: string): string {
  const lines = css.split('\n');
  const critical: string[] = [];
  let inCriticalRule = false;
  let braceCount = 0;

  for (const line of lines) {
    // Contar chaves para detectar fim de regra
    braceCount += (line.match(/\{/g) || []).length;
    braceCount -= (line.match(/\}/g) || []).length;

    // Verificar se a linha é crítica
    const isCritical = CRITICAL_CSS_PATTERNS.some(pattern =>
      new RegExp(pattern, 'i').test(line)
    );

    if (isCritical) {
      inCriticalRule = true;
    }

    if (inCriticalRule) {
      critical.push(line);
      if (braceCount === 0 && line.includes('}')) {
        inCriticalRule = false;
      }
    }
  }

  return critical.join('\n');
}

/** Minificar CSS removendo espaços e quebras de linha desnecessários */
function minifyCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '') // Remove comentários
    .replace(/\s+/g, ' ') // Normaliza espaços
    .replace(/\s*([{}:;,])\s*/g, '$1') // Remove espaços ao redor de símbolos
    .replace(/;\}/g, '}') // Remove ponto-e-vírgula antes de }
    .trim();
}
