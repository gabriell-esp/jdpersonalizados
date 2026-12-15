import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { FilterState } from '../hooks/useFilters';

interface FilterSidebarProps {
  filters: FilterState;
  priceStats: { min: number; max: number };
  onPriceChange: (range: [number, number]) => void;
  onSortChange: (sort: FilterState['sortBy']) => void;
  onReset: () => void;
  isOpen?: boolean;
  onClose?: () => void;
}

const moeda = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

/**
 * Painel de filtros lateral - estilo ML.
 * Filtros de preço, ordenação, e opção de limpar.
 */
export const FilterSidebar: React.FC<FilterSidebarProps> = ({
  filters,
  priceStats,
  onPriceChange,
  onSortChange,
  onReset,
  isOpen = true,
  onClose,
}) => {
  const [expandedSections, setExpandedSections] = useState({
    price: true,
    sort: true,
  });

  const toggleSection = (section: keyof typeof expandedSections) => {
    setExpandedSections((prev) => ({
      ...prev,
      [section]: !prev[section],
    }));
  };

  const handlePriceChange = (index: 0 | 1, value: number) => {
    const newRange: [number, number] = [filters.priceRange[0], filters.priceRange[1]];
    newRange[index] = value;
    if (newRange[0] <= newRange[1]) {
      onPriceChange(newRange);
    }
  };

  if (!isOpen) return null;

  return (
    <>
      {/* Mobile overlay */}
      <div
        className="fixed inset-0 bg-black/50 z-30 md:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <motion.aside
        initial={{ x: -300 }}
        animate={{ x: 0 }}
        exit={{ x: -300 }}
        className={cn(
          'fixed md:static left-0 top-0 h-screen md:h-auto w-64 md:w-56',
          'bg-brand-bg border-r border-white/10 overflow-y-auto z-40',
          'md:border-r md:border-white/5 md:sticky md:top-32'
        )}
      >
        <div className="p-6 space-y-6">
          {/* Header com botão fechar (mobile) */}
          <div className="flex justify-between items-center md:hidden">
            <h2 className="text-lg font-bold">Filtros</h2>
            <button
              onClick={onClose}
              className="p-1 hover:bg-white/10 rounded"
              aria-label="Fechar filtros"
            >
              <X size={20} />
            </button>
          </div>

          {/* Seção de Ordenação */}
          <div>
            <button
              onClick={() => toggleSection('sort')}
              className="w-full flex justify-between items-center py-3 px-0 font-semibold text-sm uppercase tracking-wide hover:text-brand-accent transition-colors"
            >
              Ordenar
              <ChevronDown
                size={16}
                className={cn(
                  'transition-transform',
                  expandedSections.sort && 'rotate-180'
                )}
              />
            </button>

            {expandedSections.sort && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="space-y-2"
              >
                {[
                  { value: 'relevance', label: 'Mais Relevante' },
                  { value: 'price-asc', label: 'Menor Preço' },
                  { value: 'price-desc', label: 'Maior Preço' },
                  { value: 'newest', label: 'Mais Novo' },
                ].map(({ value, label }) => (
                  <label
                    key={value}
                    className="flex items-center gap-2 cursor-pointer p-2 rounded hover:bg-white/5"
                  >
                    <input
                      type="radio"
                      name="sort"
                      value={value}
                      checked={filters.sortBy === value}
                      onChange={(e) =>
                        onSortChange(e.target.value as FilterState['sortBy'])
                      }
                      className="w-4 h-4 cursor-pointer"
                    />
                    <span className="text-sm">{label}</span>
                  </label>
                ))}
              </motion.div>
            )}
          </div>

          {/* Divisor */}
          <div className="h-px bg-white/10" />

          {/* Seção de Preço */}
          <div>
            <button
              onClick={() => toggleSection('price')}
              className="w-full flex justify-between items-center py-3 px-0 font-semibold text-sm uppercase tracking-wide hover:text-brand-accent transition-colors"
            >
              Preço
              <ChevronDown
                size={16}
                className={cn(
                  'transition-transform',
                  expandedSections.price && 'rotate-180'
                )}
              />
            </button>

            {expandedSections.price && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="space-y-4 mt-4"
              >
                {/* Preço Mínimo */}
                <div>
                  <label className="text-xs text-gray-400 uppercase font-semibold">
                    Mínimo
                  </label>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-sm font-bold">
                      {moeda.format(filters.priceRange[0])}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={priceStats.min}
                    max={priceStats.max}
                    value={filters.priceRange[0]}
                    onChange={(e) =>
                      handlePriceChange(0, Number(e.target.value))
                    }
                    className="w-full mt-2"
                  />
                </div>

                {/* Preço Máximo */}
                <div>
                  <label className="text-xs text-gray-400 uppercase font-semibold">
                    Máximo
                  </label>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-sm font-bold">
                      {moeda.format(filters.priceRange[1])}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={priceStats.min}
                    max={priceStats.max}
                    value={filters.priceRange[1]}
                    onChange={(e) =>
                      handlePriceChange(1, Number(e.target.value))
                    }
                    className="w-full mt-2"
                  />
                </div>
              </motion.div>
            )}
          </div>

          {/* Divisor */}
          <div className="h-px bg-white/10" />

          {/* Botão Limpar Filtros */}
          <button
            onClick={onReset}
            className={cn(
              'w-full py-2 px-4 rounded-lg text-sm font-semibold uppercase',
              'border border-brand-accent/30 text-brand-accent',
              'hover:bg-brand-accent/10 transition-colors'
            )}
          >
            Limpar Filtros
          </button>
        </div>
      </motion.aside>
    </>
  );
};
