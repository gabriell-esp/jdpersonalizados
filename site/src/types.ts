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
  /**
   * Quanto se cobra para gravar, por unidade. Chega ja resolvida do sistema
   * interno - produto, senao categoria, senao zero -, entao a loja nunca
   * precisa saber que existe heranca.
   */
  personalizationFee?: number;
  /** O que pode ser personalizado: nome, logo ou ambos. */
  personalizationMode?: PersonalizationMode;
  personalizationArts?: ProductPersonalizationArt[];
  predefinedPersonalizationArts?: ProductPersonalizationArt[];
  /** Variacoes publicadas pelo sistema interno (cor/tamanho com estoque proprio). */
  variants?: ProductVariant[];
  priceTiers?: ProductPriceTier[];
  available?: number;
  stock: number;
  stockQuantity?: number;
  status?: string;
  /** Indicacoes escolhidas no cadastro, ja prontas para o cartao. */
  related?: ProdutoIndicado[];
  /** Oferta que produziu o preco promocional, quando veio de uma. */
  promotion?: OfertaDoProduto | null;
  /** Acima desta quantidade o frete passa a ser cotado pela loja. 0 = automatico. */
  freightQuoteAbove?: number;
}

/**
 * Oferta por tras do preco riscado.
 *
 * O preco ja chega calculado em promotionalPrice e e ele que a loja cobra.
 * Isto aqui e so para a vitrine poder dizer o nome e ate quando vale.
 */
export interface OfertaDoProduto {
  nome: string;
  terminaEm?: string | null;
  enquantoDurarEstoque?: boolean;
}

/**
 * Retirada no balcao, publicada pelo painel.
 *
 * Quem mora perto nao quer pagar entrega. Null quando a loja nao oferece.
 */
export interface RetiradaNaLoja {
  rotulo: string;
  endereco: string;
  horarios: string;
  observacao: string;
}

/** Produto indicado na pagina de outro. Vem pronto do catalogo publicado. */
export interface ProdutoIndicado {
  name: string;
  slug: string;
  price: number;
  promotionalPrice?: number | null;
  image?: string;
}

/** nome = so texto, logo = so arte, ambos = os dois. */
export type PersonalizationMode = 'nome' | 'logo' | 'ambos';

export interface ProductVariant {
  id: string;
  color?: string;
  size?: string;
  stockQuantity?: number;
  priceDelta?: number;
  /** Uma variacao pode recusar personalizacao mesmo num produto que aceita. */
  isPersonalizable?: boolean;
  /** Vazio herda o modo do produto. */
  personalizationMode?: PersonalizationMode | '';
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
