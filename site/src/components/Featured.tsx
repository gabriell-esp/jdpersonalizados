import React from 'react';
import { motion } from 'motion/react';
import { Product } from '../types';
import { cn } from '../lib/utils';

interface FeaturedProps {
  /**
   * Produtos destacados (máximo 3-4)
   */
  products: Product[];
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product) => void;
}

const moeda = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

/**
 * Seção de destaques/promoções.
 * Mostra produtos em destaque com visual mais chamativo.
 */
export const Featured: React.FC<FeaturedProps> = ({
  products,
  onSelectProduct,
  onAddToCart,
}) => {
  if (products.length === 0) return null;

  return (
    <section className="container mx-auto px-6 py-24 mb-12">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        className="mb-12"
      >
        <h2 className="text-4xl md:text-5xl font-bold mb-4">Destaques</h2>
        <p className="text-gray-400 text-lg max-w-2xl">
          Produtos selecionados com as melhores ofertas e os mais populares
        </p>
      </motion.div>

      <div className="grid gap-6 md:gap-8 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
        {products.map((product, idx) => {
          const hasPromo =
            product.promotionalPrice &&
            Number(product.promotionalPrice) < Number(product.price);

          return (
            <motion.div
              key={product.id}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: idx * 0.1 }}
              className="group cursor-pointer"
            >
              <div
                className={cn(
                  'relative overflow-hidden rounded-2xl h-72',
                  'bg-gradient-to-br border border-white/10',
                  'hover:border-brand-accent/50 transition-all',
                  hasPromo
                    ? 'from-brand-accent/20 to-transparent'
                    : 'from-white/5 to-white/[0.02]'
                )}
                onClick={() => onSelectProduct(product)}
              >
                {/* Imagem de fundo */}
                {product.image && (
                  <img
                    src={product.image}
                    alt={product.name}
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                  />
                )}

                {/* Overlay escuro */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />

                {/* Badge de promoção */}
                {hasPromo && (
                  <motion.div
                    initial={{ scale: 0, rotate: -180 }}
                    animate={{ scale: 1, rotate: 0 }}
                    className="absolute top-4 right-4 bg-brand-accent text-brand-bg px-4 py-2 rounded-full font-bold text-sm shadow-lg"
                  >
                    -
                    {Math.round(
                      ((Number(product.price) - Number(product.promotionalPrice)) /
                        Number(product.price)) *
                        100
                    )}
                    %
                  </motion.div>
                )}

                {/* Conteúdo */}
                <div className="absolute inset-0 p-6 flex flex-col justify-end">
                  {/* Nome */}
                  <h3 className="text-xl md:text-2xl font-black mb-2 line-clamp-2">
                    {product.name}
                  </h3>

                  {/* Descrição */}
                  {product.description && (
                    <p className="text-sm text-gray-200 mb-4 line-clamp-2">
                      {product.description}
                    </p>
                  )}

                  {/* Preço */}
                  <div className="flex items-baseline gap-2 mb-4">
                    <span className="text-2xl md:text-3xl font-black text-brand-accent">
                      {moeda.format(
                        Number(product.promotionalPrice || product.price)
                      )}
                    </span>
                    {hasPromo && (
                      <span className="text-sm text-gray-300 line-through">
                        {moeda.format(Number(product.price))}
                      </span>
                    )}
                  </div>

                  {/* Botões */}
                  <div className="flex gap-3 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToCart(product);
                      }}
                      className={cn(
                        'flex-1 bg-brand-accent text-brand-bg py-3 rounded-xl',
                        'font-bold uppercase text-sm hover:brightness-110',
                        'transition-all active:scale-95'
                      )}
                    >
                      Comprar
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectProduct(product);
                      }}
                      className={cn(
                        'flex-1 border-2 border-white text-white py-3 rounded-xl',
                        'font-bold uppercase text-sm hover:bg-white/10',
                        'transition-all active:scale-95'
                      )}
                    >
                      Personalizar
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
};
