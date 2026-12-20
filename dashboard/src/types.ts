export interface Product {
  id: string;
  sku: string;
  name: string;
  slug: string;
  shortDescription: string;
  longDescription: string;
  description: string;
  price: number;
  salePrice: number;
  costPrice?: number | null;
  promotionalPrice?: number | null;
  priceTiers?: ProductPriceTier[];
  grossWeight: number;
  weight: number;
  length?: number | null;
  width?: number | null;
  height?: number | null;
  unit: string;
  ncm: string;
  cest?: string | null;
  origin: string;
  category: string;
  categoryName?: string;
  images: string[];
  mainImageUrl?: string | null;
  imageGallery?: ProductImage[];
  isPersonalizable?: boolean;
  /** Taxa de gravacao por peca, como esta cadastrada. Nulo: usa o da categoria. */
  personalizationFee?: number | null;
  /** A taxa que de fato vale, com a heranca ja resolvida. Para cobrar, nao para editar. */
  personalizationFeeEfetiva?: number;
  personalizationMode?: string;
  personalizationArts?: ProductPersonalizationArt[];
  predefinedPersonalizationArts?: ProductPersonalizationArt[];
  variants?: ProductVariant[];
  variations?: {
    colors?: string[];
    types?: string[];
  };
  stock: number;
  stockQuantity: number;
  minimumStock: number;
  status: 'active' | 'inactive' | 'out_of_stock';
  metaTitle?: string;
  metaDescription?: string;
  tags?: string[];
  ibptNationalTax?: number | null;
  ibptImportedTax?: number | null;
  ibptStateTax?: number | null;
  ibptMunicipalTax?: number | null;
  ibptSource?: string | null;
  ibptVersion?: string | null;
  ibptValidFrom?: string | null;
  ibptValidUntil?: string | null;
  ibptFetchedAt?: string | null;
  /** Acima desta quantidade o frete passa a ser cotado pela loja. 0 = sempre automatico. */
  freightQuoteAbove?: number;
  /** O que este produto indica na pagina dele, na ordem de exibicao. */
  relacionados?: ProdutoIndicado[];
}

/** Produto indicado na pagina de outro: so o que o cartao precisa mostrar. */
export interface ProdutoIndicado {
  id: string;
  name: string;
  slug: string;
  sku: string;
  mainImageUrl?: string | null;
  salePrice: number;
}

/** Faixa de atacado: a partir de `minQuantity` unidades, cada uma sai por `unitPrice`. */
export interface ProductPriceTier {
  id?: string;
  minQuantity: number;
  unitPrice: number;
  position?: number;
}

/** Linha da grade de variacoes: combinacao cor/tamanho com estoque proprio. */
export interface ProductVariant {
  id?: string;
  color: string;
  size: string;
  sku?: string | null;
  stockQuantity: number;
  priceDelta: number;
  imageUrl?: string | null;
  position?: number;
  isPersonalizable?: boolean;
  personalizationMode?: string;
}

/** Imposto configuravel pelo suporte. */
export interface TaxRule {
  id: string;
  name: string;
  acronym: string;
  rate: number;
  scope: 'all' | 'category' | 'ncm' | 'origin';
  scopeValue: string;
  isActive: boolean;
  validFrom?: string | null;
  validUntil?: string | null;
  notes: string;
  position: number;
}

/** Parametros fiscais gerais (registro unico). */
export interface TaxSettings {
  id: string;
  regime: 'simples' | 'presumido' | 'real';
  defaultCst: string;
  defaultCsosn: string;
  notes: string;
}

/** Campo proprio de um provedor de integracao. */
export interface IntegrationField {
  key: string;
  label: string;
  type: string;
}

/** Rotas do fluxo OAuth de um provedor que exige autorizacao, nao so chave. */
export interface IntegrationOAuth {
  base: string;
}

/** Situacao da autorizacao OAuth. Nao traz token: so se existe um guardado. */
export interface IntegrationOAuthStatus {
  configurado: boolean;
  conectado: boolean;
  ambiente?: 'sandbox' | 'production';
  conta?: string;
  expiraEm?: string | null;
  cepDeOrigem?: string;
}

/** Credencial de servico externo. O segredo nunca chega inteiro: so `secretHint`. */
export interface Integration {
  provider: string;
  label: string;
  description: string;
  secretLabel: string;
  docsUrl?: string;
  inheritsFrom?: string | null;
  /** Conecta pela configuracao do servidor: nao pede credencial nem ambiente. */
  conexaoNoServidor?: boolean;
  oauth?: IntegrationOAuth | null;
  fields: IntegrationField[];
  isActive: boolean;
  environment: 'sandbox' | 'production';
  hasSecret: boolean;
  secretHint: string;
  /**
   * Segunda credencial, quando o provedor exige um par separado do principal.
   * Hoje so a Cielo usa: o ClientSecret do Silent Order Post, que liga o
   * cartao de credito. Null nos demais, e o campo nem aparece.
   */
  extraSecretLabel?: string | null;
  hasExtraSecret?: boolean;
  extraSecretHint?: string;
  settings: Record<string, string>;
  notes: string;
  lastCheckedAt?: string | null;
  lastCheckStatus: string;
  lastCheckMessage: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  productCount: number;
  parentId?: string | null;
  parentName?: string | null;
  subcategoryCount?: number;
  /** Taxa de gravacao padrao dos produtos desta categoria. Nulo: nao cobra. */
  personalizationFee?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductPersonalizationArt {
  id?: string;
  name: string;
  url: string;
  position?: number;
}

export interface ProductImage {
  id?: string;
  originalName?: string;
  fileName?: string;
  url: string;
  alt?: string;
  position?: number;
  isMain?: boolean;
}

export interface CartItem extends Product {
  quantity: number;
  selectedColor?: string;
  selectedType?: string;
  personalization?: {
    text?: string;
    imageUrl?: string;
    imagePosition?: { x: number; y: number; scale: number };
  };
}

export interface OrderItem {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  priceType?: 'normal' | 'retail';
  variantId?: string | null;
  variantColor?: string;
  variantSize?: string;
  variantLabel?: string;
  isPersonalized?: boolean;
  personalization?: string;
  imageUrl?: string | null;
  /** Arte enviada pelo cliente ou pelo vendedor, em /uploads/artes. */
  artworkUrl?: string | null;
  personalizationFee?: number;
  personalizationTotal?: number;
}

export type OrderStatus = 'em_analise' | 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled';

export interface Order {
  id: string;
  createdAt: string;
  customerName: string;
  address: string;
  phone: string;
  items: (CartItem | OrderItem)[];
  total: number;
  status: OrderStatus;
  channel?: 'site' | 'direct';
  paymentMethod?: string;
  discount?: number;
  sellerName?: string;
  sellerId?: string | null;
  commissionPercent?: number;
  commissionValue?: number;
  notes?: string;
  customerType?: 'cpf' | 'cnpj';
  customerDocument?: string;
  /** Cobranca gerada para a venda: boleto ou link de pagamento. */
  paymentUrl?: string | null;
  paymentStatus?: string;
  /** Quando a cobranca foi entregue ao comprador, e por onde. */
  paymentSentAt?: string | null;
  paymentSentTo?: string;
  /** Quem liberou a venda que estava em analise. */
  approvedAt?: string | null;
  /** Como o pedido sai: entrega ou retirada no balcao. */
  deliveryMethod?: 'shipping' | 'pickup';
  /** Entrega escolhida no checkout da loja. Nulo em venda de balcao. */
  frete?: {
    empresa: string;
    servico: string;
    preco: number;
    prazoEmDias: number | null;
  } | null;
  /** Numero do pedido da loja. */
  reference?: string;
  /** Nota fiscal (Spedy), so em pedido da loja. */
  invoiceStatus?: 'none' | 'pending' | 'processing' | 'authorized' | 'rejected' | 'cancelled' | 'error';
  hasInvoice?: boolean;
  /** Endereco em partes, que a NF-e exige. */
  enderecoDaNota?: EnderecoDaNota;
}

export interface EnderecoDaNota {
  postalCode: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  uf: string;
}

/** Dados legais da empresa, para o cabecalho do comprovante. */
export interface IdentificacaoDaEmpresa {
  legalName: string;
  tradeName: string;
  cnpj: string;
  stateRegistration: string;
  email: string;
  phone: string;
  cep: string;
  address: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  uf: string;
}

export interface Invoice {
  id: string;
  reference: string;
  type: 'nfe' | 'nfce' | 'nfse';
  status: string;
  number?: string | null;
  series?: string | null;
  accessKey?: string | null;
  issuerCnpj?: string | null;
  recipientName?: string | null;
  recipientDocument?: string | null;
  total?: number | null;
  issuedAt?: string | null;
  authorizedAt?: string | null;
  cancelledAt?: string | null;
  danfeUrl?: string | null;
  xmlUrl?: string | null;
  orderId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUser {
  id: string;
  createdAt: string;
  name: string;
  username?: string;
  email?: string | null;
  role: 'admin' | 'seller';
  isActive: boolean;
  /** Login master de suporte: libera a area tecnica (tributacao). */
  isSupportMaster?: boolean;
  inviteSentAt?: string;
  acceptedAt?: string;
  /** Cargo configurado pelo lojista. Quem nao tem usa o padrao do `role`. */
  cargo?: { id: string; name: string; commissionPercent: number } | null;
  /** Comissao propria. Nulo = vale a do cargo. */
  commissionPercent?: number | null;
  /** Comissao que realmente vale para a pessoa. */
  effectiveCommission?: number;
  /** O que a pessoa pode fazer, vindo do cargo. */
  permissions?: string[];
  /** Convite gerado e ainda nao aceito: aparece na lista como pendente. */
  isPending?: boolean;
  inviteId?: string;
  inviteLink?: string;
  expiresAt?: string;
}

/** Dados que a consulta de CNPJ traz prontos para o formulario. */
export interface CnpjLookup {
  cliente: Customer;
  jaCadastrado: boolean;
  situacao: string;
  atividade: string;
}

/** Forma de pagamento e onde ela aparece. */
export interface PaymentMethodConfig {
  id: string;
  name: string;
  slug: string;
  position: number;
  showOnSite: boolean;
  showOnPdv: boolean;
  showOnSeller: boolean;
}

/** Cliente cadastrado, puxado no PDV pelo documento, telefone ou nome. */
export interface Customer {
  id: string;
  type: 'cpf' | 'cnpj';
  document: string;
  name: string;
  legalName: string;
  email: string;
  phone: string;
  cep: string;
  address: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  uf: string;
  notes: string;
  source: string;
  /** Criou senha e entra sozinho no site. Nunca vem o hash da senha. */
  temConta?: boolean;
  ultimoAcesso?: string | null;
  aceitouMarketing?: boolean;
}

export interface Role {
  id: string;
  name: string;
  slug: string;
  description: string;
  permissions: string[];
  baseRole: 'admin' | 'seller';
  isSystem: boolean;
  commissionPercent: number;
  userCount: number;
}

export interface PermissionInfo {
  key: string;
  label: string;
  group: string;
  description: string;
}

/** Resumo que o vendedor ve no proprio modulo. */
export interface SellerSummary {
  vendedor: { id: string; name: string; commissionPercent: number };
  periodo: { from: string; to: string };
  resumo: { pedidos: number; vendido: number; comissao: number; ticketMedio: number };
  mesAtual: { pedidos: number; vendido: number; comissao: number; ticketMedio: number };
  vendas: {
    id: string;
    createdAt: string;
    customerName: string;
    total: number;
    status: string;
    paymentMethod?: string;
    commissionPercent: number;
    commissionValue: number;
    items: OrderItem[];
  }[];
}
