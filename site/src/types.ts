export interface Product {
  id: string;
  sku?: string;
  name: string;
  slug?: string;
  description: string;
  shortDescription?: string;
  longDescription?: string;
  price: number;
  salePrice?: number;
  promotionalPrice?: number | null;
  category: string;
  categoryName?: string;
  categorySlug?: string;
  images: string[];
  mainImageUrl?: string | null;
  isPersonalizable?: boolean;
  personalizationArts?: ProductPersonalizationArt[];
  predefinedPersonalizationArts?: ProductPersonalizationArt[];
  /** Variacoes publicadas pelo sistema interno (cor/tamanho com estoque proprio). */
  variants?: ProductVariant[];
  priceTiers?: ProductPriceTier[];
  available?: number;
  stock: number;
  stockQuantity?: number;
  status?: string;
}

export interface ProductVariant {
  id: string;
  color?: string;
  size?: string;
  stockQuantity?: number;
  priceDelta?: number;
}

export interface ProductPriceTier {
  minQuantity: number;
  unitPrice: number;
}

export interface ProductPersonalizationArt {
  id?: string;
  name: string;
  url: string;
  position?: number;
}

export interface CartItem extends Product {
  quantity: number;
  /** Variacao escolhida: o servidor confere estoque e preco por ela. */
  variantId?: string;
  variantLabel?: string;
  selectedColor?: string;
  selectedType?: string;
  personalization?: {
    text?: string;
    /** Previa local (data URL): serve so para desenhar na tela. */
    imageUrl?: string;
    /** Caminho do arquivo ja gravado no servidor, em /artes. */
    artworkPath?: string;
    predefinedArtName?: string;
    imagePosition?: { x: number; y: number; scale: number };
  };
}

export interface Order {
  id: string;
  createdAt: string;
  customerName: string;
  address: string;
  phone: string;
  items: CartItem[];
  total: number;
  status: 'pending' | 'shipped' | 'delivered';
}
