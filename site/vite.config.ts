import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import criticalCssPlugin from './vite-critical-css';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss(), criticalCssPlugin()],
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
      minify: 'terser',
      terserOptions: {
        compress: {
          drop_console: true, // Remove console.log em producao
          drop_debugger: true,
          passes: 2, // Mais uma passagem = melhor compressao
        },
        mangle: true,
        output: {
          comments: false, // Remove comentarios
        },
      },
      rollupOptions: {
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
          // React e a biblioteca de animacao quase nunca mudam; o codigo da
          // loja muda a cada ajuste. Separados, uma atualizacao do site nao
          // obriga o cliente a rebaixar tudo de novo - so o pedaco que mudou.
          manualChunks: (id) => {
            if (id.includes('service-worker')) return 'sw';
            if (id.includes('node_modules/react')) return 'react';
            if (id.includes('node_modules/motion')) return 'motion';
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
