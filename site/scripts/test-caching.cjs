#!/usr/bin/env node

/**
 * Script de teste de caching
 * Uso: node scripts/test-caching.js
 *
 * Valida se a build tem todos os componentes de caching corretos.
 */

const fs = require('fs');
const path = require('path');

const CHECKS = [
  {
    name: 'Service Worker existe em dist/sw.js',
    check: () => fs.existsSync(path.join(__dirname, '../dist/sw.js')),
  },
  {
    name: 'Service Worker é arquivo separado',
    check: () => {
      const sw = fs.readFileSync(path.join(__dirname, '../dist/sw.js'), 'utf8');
      return sw.includes('addEventListener');
    },
  },
  {
    name: 'Main bundle não inclui Service Worker',
    check: () => {
      const main = fs.readdirSync(path.join(__dirname, '../dist/assets')).find(f => f.startsWith('main.'));
      if (!main) return false;
      const content = fs.readFileSync(path.join(__dirname, '../dist/assets', main), 'utf8');
      return !content.includes('ASSET_CACHE');
    },
  },
  {
    name: 'Assets possuem hash no nome',
    check: () => {
      const assets = fs.readdirSync(path.join(__dirname, '../dist/assets'));
      const withHash = assets.filter(f => /\.[a-zA-Z0-9]{8}\.[a-z0-9]+$/.test(f));
      return withHash.length > 2; // react, motion, main, etc
    },
  },
  {
    name: 'index.html tem Cache-Control no servidor',
    check: () => {
      const server = fs.readFileSync(path.join(__dirname, '../server.ts'), 'utf8');
      return server.includes("'Cache-Control', 'no-cache'");
    },
  },
  {
    name: 'HTTP headers para assets com cache agressivo',
    check: () => {
      const server = fs.readFileSync(path.join(__dirname, '../server.ts'), 'utf8');
      return server.includes('max-age=31536000');
    },
  },
  {
    name: 'Service Worker build config no vite.config.ts',
    check: () => {
      const vite = fs.readFileSync(path.join(__dirname, '../vite.config.ts'), 'utf8');
      return vite.includes("'sw': path.resolve") || vite.includes('service-worker');
    },
  },
  {
    name: 'Service Worker registrado no main.tsx',
    check: () => {
      const main = fs.readFileSync(path.join(__dirname, '../src/main.tsx'), 'utf8');
      return main.includes('.register(') && main.includes('serviceWorker');
    },
  },
  {
    name: 'Cache TypeScript helpers existem',
    check: () => {
      return (
        fs.existsSync(path.join(__dirname, '../src/lib/cache.ts')) &&
        fs.existsSync(path.join(__dirname, '../src/lib/api-cache.ts')) &&
        fs.existsSync(path.join(__dirname, '../src/lib/api.ts')) &&
        fs.existsSync(path.join(__dirname, '../src/lib/cache-debug.ts'))
      );
    },
  },
  {
    name: 'IndexedDB suporta TTL de 5 minutos',
    check: () => {
      const cache = fs.readFileSync(path.join(__dirname, '../src/lib/cache.ts'), 'utf8');
      return cache.includes('CACHE_TTL_MS') && cache.includes('5 * 60 * 1000');
    },
  },
];

console.log('\n=== Teste de Configuração de Caching ===\n');

let passed = 0;
let failed = 0;

for (const check of CHECKS) {
  try {
    const result = check.check();
    if (result) {
      console.log(`✅ ${check.name}`);
      passed++;
    } else {
      console.log(`❌ ${check.name}`);
      failed++;
    }
  } catch (error) {
    console.log(`⚠️  ${check.name} - ${error.message}`);
    failed++;
  }
}

console.log(`\n=== Resultado: ${passed}/${CHECKS.length} verificações passaram ===\n`);

if (failed > 0) {
  process.exit(1);
}

console.log('✨ Caching configuration está correta!\n');
console.log('Próximos passos:');
console.log('1. npm run build');
console.log('2. npm start');
console.log('3. Abrir DevTools → Application → Service Workers');
console.log('4. Recarregar página 2x e verificar tempo de load\n');

process.exit(0);
