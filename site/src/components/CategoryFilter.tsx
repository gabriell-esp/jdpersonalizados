import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';

export type StoreCategory = { name: string; slug: string; children?: StoreCategory[] };

interface CategoryFilterProps {
  categories: StoreCategory[];
  activeCategory: string;
  onSelectCategory: (slug: string) => void;
  compact?: boolean;
}

/**
 * Filtro de categorias tipo abas/dropdown.
 * Em desktop: scroll horizontal de abas
 * Em mobile: dropdown ou scroll horizontal compacto
 */
export const CategoryFilter: React.FC<CategoryFilterProps> = ({
  categories,
  activeCategory,
  onSelectCategory,
  compact = false,
}) => {
  const [openDropdown, setOpenDropdown] = useState(false);

  if (categories.length === 0) return null;

  const handleCategorySelect = (slug: string) => {
    onSelectCategory(slug);
    setOpenDropdown(false);
  };

  return (
    <div className="bg-brand-bg border-b border-white/10 sticky top-20 z-30 backdrop-blur-sm">
      <div className="container mx-auto px-6">
        {/* Desktop - Abas horizontais */}
        <div className="hidden md:flex overflow-x-auto gap-6 py-4 scrollbar-hide">
          {/* Botão "Todos" */}
          <button
            onClick={() => handleCategorySelect('')}
            className={cn(
              'whitespace-nowrap px-4 py-2 rounded-lg font-bold text-sm uppercase tracking-wider transition-all',
              activeCategory === ''
                ? 'text-brand-accent border-b-2 border-brand-accent'
                : 'text-white/70 hover:text-white'
            )}
          >
            Todos
          </button>

          {/* Categorias */}
          {categories.map((category) => {
            const isActive =
              activeCategory === category.slug ||
              (category.children || []).some((c) => c.slug === activeCategory);

            return (
              <div key={category.slug} className="relative group">
                <button
                  onClick={() => handleCategorySelect(category.slug)}
                  className={cn(
                    'whitespace-nowrap px-4 py-2 rounded-lg font-bold text-sm uppercase tracking-wider transition-all flex items-center gap-1',
                    isActive
                      ? 'text-brand-accent border-b-2 border-brand-accent'
                      : 'text-white/70 hover:text-white'
                  )}
                >
                  {category.name}
                  {(category.children || []).length > 0 && (
                    <ChevronDown size={14} className="group-hover:rotate-180 transition-transform" />
                  )}
                </button>

                {/* Dropdown de subcategorias */}
                {(category.children || []).length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    whileHover={{ opacity: 1, y: 0 }}
                    className="invisible absolute left-0 top-full pt-2 group-hover:visible group-hover:opacity-100 opacity-0 transition-opacity"
                  >
                    <div className="bg-black/90 border border-white/10 rounded-lg shadow-lg backdrop-blur-md p-2 min-w-[180px]">
                      {category.children?.map((child) => (
                        <button
                          key={child.slug}
                          onClick={() => handleCategorySelect(child.slug)}
                          className={cn(
                            'w-full text-left px-4 py-2 rounded text-sm font-semibold transition-all',
                            activeCategory === child.slug
                              ? 'bg-brand-accent/20 text-brand-accent'
                              : 'text-white/70 hover:bg-white/10 hover:text-white'
                          )}
                        >
                          {child.name}
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </div>
            );
          })}
        </div>

        {/* Mobile - Dropdown compacto */}
        <div className="md:hidden py-3">
          <div className="relative">
            <button
              onClick={() => setOpenDropdown(!openDropdown)}
              className={cn(
                'w-full px-4 py-2 rounded-lg border flex items-center justify-between',
                'bg-white/5 border-white/10 text-white font-semibold text-sm'
              )}
            >
              <span>
                {activeCategory === ''
                  ? 'Todas as categorias'
                  : categories
                      .flatMap((c) => [c, ...(c.children || [])])
                      .find((c) => c.slug === activeCategory)?.name || 'Selecione'}
              </span>
              <ChevronDown
                size={16}
                className={cn('transition-transform', openDropdown && 'rotate-180')}
              />
            </button>

            {/* Dropdown Menu */}
            {openDropdown && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="absolute top-full left-0 right-0 mt-2 bg-black/95 border border-white/10 rounded-lg shadow-lg backdrop-blur-md p-2 z-50 max-h-64 overflow-y-auto"
              >
                {/* Todos */}
                <button
                  onClick={() => handleCategorySelect('')}
                  className={cn(
                    'w-full text-left px-4 py-2 rounded text-sm font-semibold transition-all',
                    activeCategory === ''
                      ? 'bg-brand-accent/20 text-brand-accent'
                      : 'text-white/70'
                  )}
                >
                  Todas as categorias
                </button>

                {/* Categorias e Subcategorias */}
                {categories.map((category) => (
                  <div key={category.slug}>
                    <button
                      onClick={() => handleCategorySelect(category.slug)}
                      className={cn(
                        'w-full text-left px-4 py-2 rounded text-sm font-semibold transition-all',
                        activeCategory === category.slug
                          ? 'bg-brand-accent/20 text-brand-accent'
                          : 'text-white/70'
                      )}
                    >
                      {category.name}
                    </button>

                    {/* Subcategorias indentadas */}
                    {(category.children || []).map((child) => (
                      <button
                        key={child.slug}
                        onClick={() => handleCategorySelect(child.slug)}
                        className={cn(
                          'w-full text-left px-7 py-2 rounded text-xs transition-all',
                          activeCategory === child.slug
                            ? 'bg-brand-accent/20 text-brand-accent'
                            : 'text-white/50 hover:text-white/70'
                        )}
                      >
                        {child.name}
                      </button>
                    ))}
                  </div>
                ))}
              </motion.div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
