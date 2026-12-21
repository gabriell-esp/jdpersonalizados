import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initApiCache } from './lib/api-cache';

// Registra Service Worker para caching agressivo
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register(new URL('../service-worker.ts', import.meta.url), {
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
