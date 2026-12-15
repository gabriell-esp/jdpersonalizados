import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  isLoading?: boolean;
}

/**
 * Componente de paginação estilo ML.
 * Mostra números de página com setas prev/next.
 */
export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  onPageChange,
  hasNextPage,
  hasPrevPage,
  isLoading = false,
}) => {
  if (totalPages <= 1) return null;

  // Calcula quais números de página mostrar (máximo 5 números)
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    const maxVisible = 5;

    if (totalPages <= maxVisible) {
      for (let i = 1; i <= totalPages; i++) {
        pages.push(i);
      }
    } else {
      // Primeira página
      pages.push(1);

      // Páginas ao redor da atual
      let start = Math.max(2, currentPage - 1);
      let end = Math.min(totalPages - 1, currentPage + 1);

      if (start > 2) pages.push('...');
      for (let i = start; i <= end; i++) {
        pages.push(i);
      }
      if (end < totalPages - 1) pages.push('...');

      // Última página
      pages.push(totalPages);
    }

    return pages;
  };

  return (
    <nav
      className="flex justify-center items-center gap-2 mt-12 py-6"
      aria-label="Paginação"
    >
      {/* Botão Anterior */}
      <button
        onClick={() => onPageChange(currentPage - 1)}
        disabled={!hasPrevPage || isLoading}
        className={cn(
          'flex items-center justify-center w-10 h-10 rounded-lg border',
          'transition-all active:scale-95',
          hasPrevPage && !isLoading
            ? 'border-brand-accent/30 text-brand-accent hover:bg-brand-accent/10'
            : 'border-gray-600/30 text-gray-600 cursor-not-allowed opacity-50'
        )}
        aria-label="Página anterior"
      >
        <ChevronLeft size={18} />
      </button>

      {/* Números de página */}
      <div className="flex gap-1">
        {getPageNumbers().map((page, idx) => {
          if (page === '...') {
            return (
              <div
                key={`ellipsis-${idx}`}
                className="w-10 h-10 flex items-center justify-center text-gray-400"
              >
                ...
              </div>
            );
          }

          const isCurrentPage = page === currentPage;

          return (
            <button
              key={page}
              onClick={() => !isLoading && onPageChange(Number(page))}
              disabled={isLoading}
              className={cn(
                'w-10 h-10 rounded-lg font-bold text-sm transition-all active:scale-95',
                isCurrentPage
                  ? 'bg-brand-accent text-brand-bg border border-brand-accent'
                  : 'border border-white/10 text-white hover:border-brand-accent/50 hover:bg-brand-accent/5'
              )}
              aria-current={isCurrentPage ? 'page' : undefined}
              aria-label={`Página ${page}`}
            >
              {page}
            </button>
          );
        })}
      </div>

      {/* Botão Próximo */}
      <button
        onClick={() => onPageChange(currentPage + 1)}
        disabled={!hasNextPage || isLoading}
        className={cn(
          'flex items-center justify-center w-10 h-10 rounded-lg border',
          'transition-all active:scale-95',
          hasNextPage && !isLoading
            ? 'border-brand-accent/30 text-brand-accent hover:bg-brand-accent/10'
            : 'border-gray-600/30 text-gray-600 cursor-not-allowed opacity-50'
        )}
        aria-label="Próxima página"
      >
        <ChevronRight size={18} />
      </button>

      {/* Info de paginação */}
      <div className="ml-6 text-xs text-gray-400 hidden md:block">
        Página {currentPage} de {totalPages}
      </div>
    </nav>
  );
};
