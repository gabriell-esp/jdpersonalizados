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
  images: string[];
  mainImageUrl?: string | null;
  isPersonalizable?: boolean;
  personalizationArts?: ProductPersonalizationArt[];
  predefinedPersonalizationArts?: ProductPersonalizationArt[];
  variations?: {
    colors?: string[];
    types?: string[];
  };
  stock: number;
  stockQuantity?: number;
  status?: string;
}

export interface ProductPersonalizationArt {
  id?: string;
  name: string;
  url: string;
  position?: number;
}

export interface CartItem extends Product {
  quantity: number;
  selectedColor?: string;
  selectedType?: string;
  personalization?: {
    text?: string;
    imageUrl?: string;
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
