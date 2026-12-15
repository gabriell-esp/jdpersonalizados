import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { Search } from 'lucide-react';
import { cn } from '../lib/utils';

interface HeroProps {
  onSearch: (query: string) => void;
  onShopNow: () => void;
  midiaUrl?: string | null;
  midiaUrlCelular?: string | null;
}

/**
 * Seção Hero com search box prominent e CTA.
 * Inspirado em Mercado Livre com enfoque em conversão.
 */
export const Hero: React.FC<HeroProps> = ({
  onSearch,
  onShopNow,
  midiaUrl,
  midiaUrlCelular,
}) => {
  const [searchValue, setSearchValue] = useState('');
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    // Set initial value
    setIsMobile(window.innerWidth < 768);

    // Listen for resize
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchValue.trim()) {
      onSearch(searchValue);
    }
  };

  const backgroundImage = {
    backgroundImage: `linear-gradient(135deg, rgba(0, 21, 41, 0.9) 0%, rgba(255, 194, 0, 0.1) 100%), url('${
      isMobile ? midiaUrlCelular || midiaUrl : midiaUrl
    }')`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
  };

  return (
    <section
      className="relative min-h-[500px] md:min-h-[600px] w-full flex items-center justify-center px-6 py-24 overflow-hidden"
      style={backgroundImage}
    >
      {/* Overlay gradient */}
      <div className="absolute inset-0 bg-gradient-to-r from-black/60 via-black/40 to-transparent" />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8 }}
        className="relative z-10 max-w-2xl w-full text-center"
      >
        {/* Heading */}
        <h1 className="text-4xl md:text-6xl font-black mb-6 text-white drop-shadow-lg">
          Personalize à sua maneira
        </h1>

        {/* Subheading */}
        <p className="text-lg md:text-xl text-gray-200 mb-12 drop-shadow-md">
          Produtos feitos sob medida para o seu nome, marca ou história
        </p>

        {/* Search Box */}
        <motion.form
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.6 }}
          onSubmit={handleSearchSubmit}
          className="mb-8"
        >
          <div className="relative flex items-center bg-white rounded-full shadow-2xl overflow-hidden hover:shadow-[0_0_40px_rgba(255,194,0,0.4)] transition-shadow">
            <Search className="absolute left-5 text-gray-400" size={20} />
            <input
              type="text"
              placeholder="Buscar por nome, categoria..."
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              className="flex-1 pl-14 pr-6 py-4 text-gray-800 placeholder-gray-500 focus:outline-none text-sm md:text-base"
            />
            <button
              type="submit"
              className={cn(
                'hidden sm:block px-8 py-4 bg-brand-accent text-brand-bg font-bold uppercase text-sm',
                'hover:brightness-110 transition-all active:scale-95'
              )}
            >
              Buscar
            </button>
          </div>
        </motion.form>

        {/* CTA Buttons */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4, duration: 0.6 }}
          className="flex flex-col sm:flex-row gap-4 justify-center items-center"
        >
          <button
            onClick={onShopNow}
            className={cn(
              'px-8 py-4 bg-brand-accent text-brand-bg font-bold uppercase text-sm rounded-xl',
              'hover:brightness-110 transition-all active:scale-95 shadow-lg'
            )}
          >
            Ver Catálogo
          </button>
          <button
            onClick={onShopNow}
            className={cn(
              'px-8 py-4 border-2 border-brand-accent text-brand-accent font-bold uppercase text-sm rounded-xl',
              'hover:bg-brand-accent/10 transition-all active:scale-95'
            )}
          >
            Explorar Categorias
          </button>
        </motion.div>

        {/* Trust badges */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6, duration: 0.6 }}
          className="mt-12 flex justify-center gap-6 text-sm text-gray-300 flex-wrap"
        >
          <div className="flex items-center gap-2">
            <span className="text-brand-accent font-bold">✓</span>
            <span>Frete Grátis</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-brand-accent font-bold">✓</span>
            <span>Personalização Rápida</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-brand-accent font-bold">✓</span>
            <span>Satisfação Garantida</span>
          </div>
        </motion.div>
      </motion.div>
    </section>
  );
};
