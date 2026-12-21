import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initApiCache } from './lib/api-cache';

// Registra Service Worker para caching agressivo
// No desenvolvimento, vite serve como /service-worker.ts
// Na produção, está em /sw.js (compilado separadamente)
if ('serviceWorker' in navigator) {
  const swPath = import.meta.env.PROD ? '/sw.js' : '/service-worker.ts';
  navigator.serviceWorker
    .register(swPath, {
      scope: '/',
    })
    .then((registration) => {
      console.log('[SW] Registered:', registration);
    })
    .catch((error) => {
      console.warn('[SW] Registration failed:', error);
    });
}

// Inicializa cache IndexedDB
initApiCache().catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
