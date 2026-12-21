/**
 * Hook customizado que adapta animacoes motion baseado em preferencias do usuario
 * e tamanho de tela, para melhorar performance em mobile.
 *
 * FCP: First Contentful Paint
 * LCP: Largest Contentful Paint
 */

import { useMemo } from 'react';

export interface OptimizedMotionVariant {
  initial?: unknown;
  animate?: unknown;
  exit?: unknown;
  whileHover?: unknown;
  whileInView?: unknown;
  viewport?: unknown;
  transition?: unknown;
}

/**
 * Reduz animacoes pesadas em mobile e honra prefers-reduced-motion
 */
export function useOptimizedMotion(
  fullVariant: OptimizedMotionVariant,
  skipHover = false // Em mobile, hover nao existe - usar false
): OptimizedMotionVariant {
  const prefersReducedMotion = useReducedMotion();
  const isMobile = useIsMobile();

  return useMemo(() => {
    // Usuario pediu menos animacoes: retornar o minimo
    if (prefersReducedMotion) {
      return {
        initial: fullVariant.initial,
        animate: fullVariant.animate,
        exit: fullVariant.exit,
        transition: { duration: 0 },
      };
    }

    // Mobile: remover hover, simplificar transicoes
    if (isMobile) {
      return {
        initial: fullVariant.initial,
        animate: fullVariant.animate,
        exit: fullVariant.exit,
        whileInView: fullVariant.whileInView,
        viewport: fullVariant.viewport,
        transition: {
          ...fullVariant.transition,
          duration: ((fullVariant.transition as any)?.duration || 0.3) * 0.5,
        },
        // Sem hover em mobile: o toque nao mantem estado
        whileHover: skipHover ? undefined : fullVariant.whileHover,
      };
    }

    // Desktop: animacoes completas
    return fullVariant;
  }, [prefersReducedMotion, isMobile, fullVariant, skipHover]);
}

/**
 * Detecta se usuario pediu menos animacoes no SO
 */
function useReducedMotion(): boolean {
  // SSR: sempre false na primeira renderizacao
  if (typeof window === 'undefined') return false;

  // Check media query on client
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Detecta se a viewport e mobile
 */
function useIsMobile(): boolean {
  // SSR: mobile-first assumption
  if (typeof window === 'undefined') return true;

  try {
    return window.matchMedia('(max-width: 768px)').matches;
  } catch {
    return false;
  }
}

/**
 * Variantes de animacao pre-definidas para reusar
 */
export const MOTION_PRESETS = {
  fadeIn: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: 0.3 },
  } as OptimizedMotionVariant,

  slideInUp: {
    initial: { opacity: 0, y: 20 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.4, ease: 'easeOut' },
  } as OptimizedMotionVariant,

  slideInDown: {
    initial: { opacity: 0, y: -20 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.4, ease: 'easeOut' },
  } as OptimizedMotionVariant,

  scaleIn: {
    initial: { opacity: 0, scale: 0.95 },
    animate: { opacity: 1, scale: 1 },
    transition: { duration: 0.3 },
  } as OptimizedMotionVariant,

  stagger: (delayMs: number) => ({
    transition: { delay: delayMs / 1000, duration: 0.3 },
  }),
};
