import { useState, useCallback, useMemo } from 'react';
import { Product } from '../types';

export interface FilterState {
  categorySlug: string | null;
  priceRange: [number, number];
  searchQuery: string;
  sortBy: 'relevance' | 'price-asc' | 'price-desc' | 'newest';
}

/**
 * Hook para gerenciar filtros e busca de produtos.
 *
 * Aplica filtros de categoria, preço, busca e ordenação.
 */
export const useFilters = (products: Product[]) => {
  const [filters, setFilters] = useState<FilterState>({
    categorySlug: null,
    priceRange: [0, 10000],
    searchQuery: '',
    sortBy: 'relevance',
  });

  // Calcula o preço mínimo e máximo dos produtos
  const priceStats = useMemo(() => {
    if (products.length === 0) return { min: 0, max: 0 };

    const prices = products.map((p) => Number(p.price || 0));
    return {
      min: Math.min(...prices),
      max: Math.max(...prices),
    };
  }, [products]);

  // Aplica todos os filtros
  const filteredProducts = useMemo(() => {
    let result = [...products];

    // Filtro por categoria
    if (filters.categorySlug) {
      result = result.filter(
        (p) =>
          p.categorySlug === filters.categorySlug ||
          p.categorySlug?.startsWith(filters.categorySlug + '/')
      );
    }

    // Filtro por preço
    result = result.filter((p) => {
      const price = Number(p.promotionalPrice || p.price || 0);
      return price >= filters.priceRange[0] && price <= filters.priceRange[1];
    });

    // Filtro por busca
    if (filters.searchQuery) {
      const q = filters.searchQuery.toLowerCase();
      result = result.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.description && p.description.toLowerCase().includes(q))
      );
    }

    // Ordenação
    switch (filters.sortBy) {
      case 'price-asc':
        result.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
        break;
      case 'price-desc':
        result.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
        break;
      case 'newest':
        // Se houver campo de data, ordena por ele; senão mantém ordem
        break;
      case 'relevance':
      default:
        // Mantém ordem original
        break;
    }

    return result;
  }, [products, filters]);

  const setCategoryFilter = useCallback((slug: string | null) => {
    setFilters((prev) => ({ ...prev, categorySlug: slug }));
  }, []);

  const setPriceRange = useCallback((range: [number, number]) => {
    setFilters((prev) => ({ ...prev, priceRange: range }));
  }, []);

  const setSearchQuery = useCallback((query: string) => {
    setFilters((prev) => ({ ...prev, searchQuery: query }));
  }, []);

  const setSortBy = useCallback((sort: FilterState['sortBy']) => {
    setFilters((prev) => ({ ...prev, sortBy: sort }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters((prev) => ({
      ...prev,
      categorySlug: null,
      priceRange: priceStats.min > 0 && priceStats.max > 0 ? [priceStats.min, priceStats.max] : [0, 10000],
      searchQuery: '',
      sortBy: 'relevance',
    }));
  }, [priceStats]);

  return {
    filters,
    filteredProducts,
    priceStats,
    setCategoryFilter,
    setPriceRange,
    setSearchQuery,
    setSortBy,
    resetFilters,
  };
};
