/**
 * Tailwind CSS v4 configuration
 *
 * @tailwindcss/vite v4+ faz JIT (Just-In-Time) compilation automaticamente,
 * removendo CSS nao usado. Este arquivo customiza o comportamento.
 */

import type { Config } from 'tailwindcss';

export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],

  theme: {
    extend: {
      // Temas ja definidos em src/index.css via @theme
      // Aqui apenas extensoes adicionais, se necessario
    },
  },

  plugins: [],

  // Otimizacoes de performance
  corePlugins: {
    // Desabilitar plugins que nao usamos para reduzir CSS final
    // (mantenha se usar, remova se nao usar)
  },
} satisfies Config;
