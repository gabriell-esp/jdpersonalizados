import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {visualizer} from 'rollup-plugin-visualizer';
import criticalCssPlugin from './vite-critical-css';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  const isProd = mode === 'production';
  return {
    plugins: [
      react(),
      tailwindcss(),
      criticalCssPlugin(),
      visualizer({
        open: false,
        filename: 'dist/stats.html',
      }),
    ],
    esbuild: isProd ? {
      drop: ['console'],
    } : {},
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      // Minificacao otimizada para performance
      minify: 'esbuild',
      reportCompressedSize: true,
      rollupOptions: {
        treeshake: {
          moduleSideEffects: false,
          propertyReadSideEffects: false,
          tryCatchDeoptimization: false,
        },
        input: {
          main: path.resolve(__dirname, 'index.html'),
          sw: path.resolve(__dirname, 'service-worker.ts'),
        },
        output: {
          entryFileNames: (chunkInfo) => {
            return chunkInfo.name === 'sw' ? '[name].js' : 'assets/[name].[hash].js';
          },
          chunkFileNames: 'assets/[name].[hash].js',
          assetFileNames: (assetInfo) => {
            const info = assetInfo.name.split('.');
            const ext = info[info.length - 1];
            if (/png|jpe?g|gif|svg/.test(ext)) {
              return `assets/images/[name].[hash][extname]`;
            } else if (/woff|woff2|eot|ttf|otf/.test(ext)) {
              return `assets/fonts/[name].[hash][extname]`;
            } else if (ext === 'css') {
              return `assets/[name].[hash][extname]`;
            }
            return `assets/[name].[hash][extname]`;
          },
          // Estrategia de code splitting para otimizacao de bundle:
          // - Service worker isolado (nao precisa na primeira carga)
          // - React isolado (mudanca rara)
          // - Motion + componentes animados em chunk separado (lazy loaded)
          // - Confetti isolado (lazy loaded, so na confirmacao)
          manualChunks: (id) => {
            if (id.includes('service-worker')) return 'sw';
            if (id.includes('node_modules/react')) return 'react';
            if (id.includes('AnimatedComponents') || id.includes('node_modules/motion')) return 'animated';
            if (id.includes('canvas-confetti')) return 'confetti';
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
