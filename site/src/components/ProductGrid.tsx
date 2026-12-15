import React from 'react';
import { motion } from 'motion/react';
import { Product } from '../types';
import { Aparencia } from '../App';

interface ProductGridProps {
  products: Product[];
  onSelectProduct: (product: Product) => void;
  onAddToCartQuick: (product: Product) => void;
  cardSize?: Aparencia['productCardSize'];
  isLoading?: boolean;
}

const moeda = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

/**
 * Grid de produtos com responsividade.
 * 2 colunas mobile, 3 tablet, 4-6 desktop (configurável).
 */
export const ProductGrid: React.FC<ProductGridProps> = ({
  products,
  onSelectProduct,
  onAddToCartQuick,
  cardSize = 'normal',
  isLoading = false,
}) => {
  const getGridClass = () => {
    if (cardSize === 'compacto') return 'grid gap-3 grid-cols-2 sm:gap-5 md:grid-cols-3 lg:grid-cols-5';
    if (cardSize === 'grande') return 'grid gap-10 md:grid-cols-2 lg:grid-cols-3';
    return 'grid gap-8 md:grid-cols-2 lg:grid-cols-4';
  };

  if (products.length === 0) {
    return (
      <div className="text-center py-16">
        <p className="text-gray-400 text-lg">
          {isLoading ? 'Carregando produtos...' : 'Nenhum produto encontrado'}
        </p>
      </div>
    );
  }

  return (
    <div className={getGridClass()}>
      {products.map((product) => (
        <motion.div
          key={product.id}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <ProductCardSimplified
            product={product}
            onSelect={onSelectProduct}
            onAddToCart={onAddToCartQuick}
          />
        </motion.div>
      ))}
    </div>
  );
};

/**
 * Card do produto simplificado para o grid.
 * Mostra: imagem, nome, preço, botões CTA.
 */
interface ProductCardSimplifiedProps {
  product: Product;
  onSelect: (product: Product) => void;
  onAddToCart: (product: Product) => void;
}

const ProductCardSimplified: React.FC<ProductCardSimplifiedProps> = ({
  product,
  onSelect,
  onAddToCart,
}) => {
  const displayPrice = product.promotionalPrice
    ? Number(product.promotionalPrice)
    : Number(product.price);

  const hasPromo = product.promotionalPrice && Number(product.promotionalPrice) < Number(product.price);

  return (
    <motion.div
      whileHover={{ y: -4 }}
      transition={{ duration: 0.2 }}
      className="group cursor-pointer"
      onClick={() => onSelect(product)}
    >
      <div className="bg-gradient-to-br from-white/[0.05] to-white/[0.02] border border-white/10 rounded-2xl overflow-hidden hover:border-brand-accent/30 transition-all">
        {/* Imagem */}
        <div className="relative overflow-hidden h-48 md:h-56 bg-white/5">
          {product.image && (
            <img
              src={product.image}
              alt={product.name}
              className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
            />
          )}

          {/* Badge de promoção */}
          {hasPromo && (
            <div className="absolute top-3 right-3 bg-brand-accent/90 text-brand-bg px-3 py-1 rounded-full text-xs font-bold">
              -
              {Math.round(
                ((Number(product.price) - displayPrice) / Number(product.price)) * 100
              )}
              %
            </div>
          )}

          {/* Overlay ao hover */}
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(product);
              }}
              className="bg-brand-accent text-brand-bg px-6 py-2 rounded-lg font-bold uppercase text-sm hover:brightness-110 transition-all active:scale-95"
            >
              Ver Detalhes
            </button>
          </div>
        </div>

        {/* Conteúdo */}
        <div className="p-4 md:p-5">
          {/* Nome */}
          <h3 className="font-bold text-sm md:text-base line-clamp-2 group-hover:text-brand-accent transition-colors mb-2">
            {product.name}
          </h3>

          {/* Descrição curta */}
          {product.description && (
            <p className="text-xs text-gray-400 line-clamp-1 mb-3">
              {product.description}
            </p>
          )}

          {/* Preço */}
          <div className="flex items-baseline gap-2 mb-4">
            <span className="text-lg md:text-xl font-black text-brand-accent">
              {moeda.format(displayPrice)}
            </span>
            {hasPromo && (
              <span className="text-xs text-gray-400 line-through">
                {moeda.format(Number(product.price))}
              </span>
            )}
          </div>

          {/* Botões CTA */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddToCart(product);
              }}
              className="flex-1 bg-brand-accent text-brand-bg py-2 rounded-lg font-bold text-xs md:text-sm uppercase hover:brightness-110 transition-all active:scale-95"
            >
              Comprar
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(product);
              }}
              className="flex-1 border border-brand-accent/30 text-brand-accent py-2 rounded-lg font-bold text-xs md:text-sm uppercase hover:bg-brand-accent/10 transition-all active:scale-95"
            >
              Personalizar
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

export { ProductCardSimplified };
