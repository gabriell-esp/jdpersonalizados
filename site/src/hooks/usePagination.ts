import { useState, useEffect, useCallback } from 'react';

export interface PaginationState {
  currentPage: number;
  pageSize: number;
  total: number;
  totalPages: number;
  items: any[];
  isLoading: boolean;
}

/**
 * Hook para paginação e lazy loading.
 *
 * Carrega `pageSize` itens de cada vez, pode fazer lazy load automático ao scroll.
 */
export const usePagination = <T,>(
  allItems: T[],
  initialPageSize: number = 20,
  autoLoadOnScroll: boolean = true
) => {
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [isLoading, setIsLoading] = useState(false);

  // Calcula o total de páginas
  const totalPages = Math.ceil(allItems.length / pageSize);

  // Pega os itens da página atual
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  const items = allItems.slice(startIndex, endIndex);

  // Auto-load quando chega a 80% do scroll
  useEffect(() => {
    if (!autoLoadOnScroll) return;

    const handleScroll = () => {
      const scrollPercentage =
        (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight;

      // Se chegou a 80% e não está carregando, carrega próxima página
      if (scrollPercentage >= 0.8 && currentPage < totalPages && !isLoading) {
        setIsLoading(true);
        // Simula delay de carregamento
        setTimeout(() => {
          setCurrentPage((prev) => Math.min(prev + 1, totalPages));
          setIsLoading(false);
        }, 300);
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, [currentPage, totalPages, autoLoadOnScroll, isLoading]);

  const goToPage = useCallback((page: number) => {
    const validPage = Math.max(1, Math.min(page, totalPages));
    setCurrentPage(validPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [totalPages]);

  const nextPage = useCallback(() => {
    goToPage(currentPage + 1);
  }, [currentPage, goToPage]);

  const prevPage = useCallback(() => {
    goToPage(currentPage - 1);
  }, [currentPage, goToPage]);

  const reset = useCallback(() => {
    setCurrentPage(1);
    setIsLoading(false);
  }, []);

  return {
    currentPage,
    pageSize,
    totalPages,
    items,
    isLoading,
    goToPage,
    nextPage,
    prevPage,
    reset,
    hasNextPage: currentPage < totalPages,
    hasPrevPage: currentPage > 1,
  };
};
