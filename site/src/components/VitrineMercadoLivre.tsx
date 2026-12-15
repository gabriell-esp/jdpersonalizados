import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import { Menu, Filter } from 'lucide-react';
import { Product } from '../types';
import { Hero } from './Hero';
import { CategoryFilter, StoreCategory } from './CategoryFilter';
import { ProductGrid } from './ProductGrid';
import { FilterSidebar } from './FilterSidebar';
import { Pagination } from './Pagination';
import { Featured } from './Featured';
import { usePagination } from '../hooks/usePagination';
import { useFilters } from '../hooks/useFilters';
import { Aparencia } from '../App';

interface VitrineMercadoLivreProps {
  products: Product[];
  categories: StoreCategory[];
  activeCategory: string;
  onSelectCategory: (slug: string) => void;
  onSelectProduct: (product: Product) => void;
  onAddToCartQuick: (product: Product) => void;
  onSearch: (query: string) => void;
  aparencia: Aparencia;
  heroVideoUrl?: string;
  heroMobileUrl?: string;
  isLoading?: boolean;
}

/**
 * Layout principal da vitrine estilo Mercado Livre.
 * Integra todos os componentes novos: Hero, Categorias, Filtros, Grid, Paginação.
 */
export const VitrineMercadoLivre: React.FC<VitrineMercadoLivreProps> = ({
  products,
  categories,
  activeCategory,
  onSelectCategory,
  onSelectProduct,
  onAddToCartQuick,
  onSearch,
  aparencia,
  heroVideoUrl,
  heroMobileUrl,
  isLoading = false,
}) => {
  const [filterOpen, setFilterOpen] = useState(false);
  const [isMobile, setIsMobile] = React.useState(false);

  React.useEffect(() => {
    setIsMobile(window.innerWidth < 768);
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Aplica filtros e busca
  const {
    filteredProducts,
    filters,
    priceStats,
    setSearchQuery,
    setPriceRange,
    setSortBy,
    resetFilters,
  } = useFilters(products);

  // Aplica paginação com lazy load automático ao scroll
  // autoLoadOnScroll=true ativa infinite scroll: carrega próxima página quando usuário chega a 80% do scroll
  // A paginação manual fica comentada em baixo; descomente se quiser controle manual via botões
  const pagination = usePagination(filteredProducts, 20, true);

  // Produtos destacados (3 primeiros com promoção ou 3 mais caros)
  const featuredProducts = useMemo(() => {
    const withPromo = filteredProducts.filter(
      (p) => p.promotionalPrice && Number(p.promotionalPrice) < Number(p.price)
    );
    return (withPromo.length >= 3 ? withPromo : filteredProducts).slice(0, 3);
  }, [filteredProducts]);

  // Produtos visíveis (paginados)
  const displayedProducts = useMemo(() => {
    // Se está em lazy load, mostra todos carregados até agora
    return pagination.items;
  }, [pagination.items]);

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    pagination.reset();
    onSearch(query);
  };

  // Reset pagination when category changes
  React.useEffect(() => {
    pagination.reset();
  }, [activeCategory]);

  return (
    <div className="bg-brand-bg text-white">
      {/* Hero Section */}
      <Hero
        onSearch={handleSearch}
        onShopNow={() =>
          document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' })
        }
        midiaUrl={heroVideoUrl}
        midiaUrlCelular={heroMobileUrl}
      />

      {/* Categorias */}
      <CategoryFilter
        categories={categories}
        activeCategory={activeCategory}
        onSelectCategory={onSelectCategory}
      />

      {/* Layout principal: Filtros + Grid */}
      <section id="shop" className="container mx-auto px-6 py-8">
        {/* Botão de filtros mobile + Info */}
        <div className="flex justify-between items-center mb-6 md:hidden">
          <h2 className="font-bold text-lg">Produtos</h2>
          <button
            onClick={() => setFilterOpen(!filterOpen)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 border border-white/10 hover:border-brand-accent/30 transition-colors"
            aria-label="Abrir filtros"
          >
            <Filter size={18} />
            Filtros
          </button>
        </div>

        <div className="flex gap-8">
          {/* Sidebar de Filtros */}
          <FilterSidebar
            filters={filters}
            priceStats={priceStats}
            onPriceChange={setPriceRange}
            onSortChange={setSortBy}
            onReset={resetFilters}
            isOpen={filterOpen || !isMobile}
            onClose={() => setFilterOpen(false)}
          />

          {/* Grid de Produtos */}
          <div className="flex-1">
            {/* Destaques */}
            {!activeCategory && filteredProducts.length > 0 && (
              <Featured
                products={featuredProducts}
                onSelectProduct={onSelectProduct}
                onAddToCart={onAddToCartQuick}
              />
            )}

            {/* Título da seção */}
            {displayedProducts.length > 0 && (
              <div className="mb-8">
                <h2 className="text-2xl md:text-3xl font-bold">
                  {activeCategory
                    ? categories.find((c) => c.slug === activeCategory)?.name ||
                      'Produtos'
                    : 'Todos os Produtos'}
                </h2>
                <p className="text-gray-400 text-sm mt-2">
                  {displayedProducts.length} de {filteredProducts.length} produtos
                </p>
              </div>
            )}

            {/* Grid */}
            {displayedProducts.length > 0 ? (
              <>
                <ProductGrid
                  products={displayedProducts}
                  onSelectProduct={onSelectProduct}
                  onAddToCartQuick={onAddToCartQuick}
                  cardSize={aparencia.productCardSize}
                  isLoading={isLoading}
                />

                {/* Paginação (desabilitada em lazy load automático) */}
                {/* Se quiser mostrar paginação manual, descomente: */}
                {/* <Pagination
                  currentPage={pagination.currentPage}
                  totalPages={pagination.totalPages}
                  onPageChange={pagination.goToPage}
                  hasNextPage={pagination.hasNextPage}
                  hasPrevPage={pagination.hasPrevPage}
                  isLoading={isLoading}
                /> */}

                {/* Info de lazy load */}
                {pagination.isLoading && (
                  <div className="text-center py-8">
                    <div className="inline-block">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-accent" />
                    </div>
                    <p className="text-gray-400 text-sm mt-2">Carregando mais produtos...</p>
                  </div>
                )}

                {/* Mensagem de fim */}
                {!pagination.hasNextPage && displayedProducts.length > 0 && (
                  <div className="text-center py-12">
                    <p className="text-gray-400 text-sm">
                      Você já viu todos os produtos! 🎉
                    </p>
                  </div>
                )}
              </>
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-center py-16"
              >
                <p className="text-gray-400 text-lg">
                  {isLoading
                    ? 'Carregando produtos...'
                    : 'Nenhum produto encontrado'}
                </p>
              </motion.div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
