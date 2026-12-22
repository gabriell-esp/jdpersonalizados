import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  BarChart,
  Bell,
  Barcode,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  HardDrive,
  Truck,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  LayoutDashboard,
  Link2,
  LockKeyhole,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Minus,
  Moon,
  MessageSquare,
  Package,
  PackageSearch,
  Percent,
  AlertTriangle,
  ChevronLeft,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  Save,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Sun,
  Trash2,
  Unplug,
  Upload,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cn } from './lib/utils';
import { AdminUser, Category, CnpjLookup, Customer, EnderecoDaNota, IdentificacaoDaEmpresa, Invoice, Order, OrderItem, PaymentMethodConfig, PermissionInfo, Product, ProdutoIndicado, ProductPriceTier, ProductVariant, Role, SellerSummary, TaxRule, TaxSettings, Integration, IntegrationOAuthStatus } from './types';
import companyLogo from './assets/brand/logo-jd.png';

const currency = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const statusLabels: Record<Order['status'], string> = {
  em_analise: 'Em analise',
  pending: 'Pendente',
  paid: 'Pago',
  shipped: 'Enviado',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

// --- CPF / CNPJ: mascara e validacao de digito verificador ---

const onlyDigits = (value: string) => String(value || '').replace(/\D/g, '');

const formatCpf = (value: string) =>
  onlyDigits(value)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');

const formatCnpj = (value: string) =>
  onlyDigits(value)
    .slice(0, 14)
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2');

const isValidCpf = (value: string) => {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  for (const [length, position] of [[9, 10], [10, 11]]) {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(cpf[i]) * (position - i);
    const remainder = (sum * 10) % 11;
    if ((remainder === 10 ? 0 : remainder) !== Number(cpf[length])) return false;
  }

  return true;
};

const isValidCnpj = (value: string) => {
  const cnpj = onlyDigits(value);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;

  const weightSets = [
    [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
    [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
  ];

  for (const weights of weightSets) {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) sum += Number(cnpj[i]) * weights[i];
    const remainder = sum % 11;
    if ((remainder < 2 ? 0 : 11 - remainder) !== Number(cnpj[weights.length])) return false;
  }

  return true;
};

/** Valor em reais no formato brasileiro. */
const moeda = (valor: number) =>
  valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });

const paymentMethods = [
  'Dinheiro',
  'PIX',
  'Cartao de debito',
  'Cartao de credito',
  'Cartao de credito 2x',
  'Cartao de credito 3x',
  'Boleto',
  'Transferencia',
  'A combinar',
];

const roleLabels: Record<AdminUser['role'], string> = {
  admin: 'Administrador',
  seller: 'Funcionario',
};

// Estilos compartilhados dos campos de formulario, para os blocos ficarem
// visualmente iguais em todas as secoes do cadastro.
const fieldLabelClass = 'text-[10px] font-black uppercase tracking-widest text-white/40';
const inputClass =
  'h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent';
const selectClass =
  'h-12 w-full rounded-xl border border-white/10 bg-[#07111d] px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent';
const textareaClass =
  'min-h-24 w-full resize-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-medium text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent';
const hintClass = 'text-[10px] font-bold uppercase leading-relaxed text-white/35';

// Cada bloco do cadastro de produto: titulo, explicacao opcional, acao no canto
// e o conteudo em grade propria.
function FormSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-white/5 bg-white/[0.02] p-5">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[11px] font-black uppercase tracking-[0.2em] text-brand-accent">{title}</h3>
          {description && <p className="mt-1 max-w-2xl text-xs font-medium leading-relaxed text-white/35">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

// Modais e toasts usam este wrapper no lugar de AnimatePresence: nesta versao
// da lib motion o elemento que sai roda a animacao mas nao e removido do DOM,
// deixando um overlay invisivel que bloqueia a tela inteira. Com renderizacao
// condicional simples o React desmonta na hora (sem animacao de saida).
function Presence({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

const AdminButton = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' }
>(({ className, variant = 'primary', ...props }, ref) => {
  const variants = {
    primary: 'bg-brand-accent text-brand-bg hover:bg-brand-accent/90 shadow-[0_0_30px_rgba(255,194,0,0.3)]',
    outline: 'border border-brand-accent/30 hover:border-brand-accent/100 text-brand-accent glass',
  };

  return (
    <button
      ref={ref}
      className={cn(
        'flex cursor-pointer items-center justify-center gap-2 rounded-xl px-6 py-3 text-xs font-black uppercase transition-all active:scale-95',
        variants[variant],
        className,
      )}
      {...props}
    />
  );
});

AdminButton.displayName = 'AdminButton';

const menuItems = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'PRINCIPAL' },
  { id: 'sales', label: 'Nova Venda', icon: ShoppingBag, group: 'PRINCIPAL' },
  { id: 'products', label: 'Cadastrar Produto', icon: Package, group: 'GERENCIAMENTO' },
  { id: 'product-list', label: 'Lista de Produtos', icon: PackageSearch, group: 'GERENCIAMENTO' },
  { id: 'categories', label: 'Categorias', icon: Inbox, group: 'GERENCIAMENTO' },
  { id: 'orders', label: 'Pedidos', icon: ShoppingCart, group: 'GERENCIAMENTO' },
  { id: 'customers', label: 'Clientes', icon: User, group: 'GERENCIAMENTO' },
  { id: 'invoices', label: 'Notas Fiscais', icon: FileText, group: 'GERENCIAMENTO' },
  { id: 'users', label: 'Usuarios', icon: Users, group: 'GERENCIAMENTO' },
  { id: 'roles', label: 'Cargos e Permissoes', icon: ShieldCheck, group: 'GERENCIAMENTO' },
  { id: 'commissions', label: 'Comissoes', icon: Percent, group: 'CONTABIL & RELATORIOS' },
  { id: 'chat', label: 'Chat', icon: MessageSquare, group: 'GERENCIAMENTO' },
  { id: 'reports', label: 'Relatorios', icon: BarChart, group: 'CONTABIL & RELATORIOS' },
  { id: 'settings', label: 'Configuracoes', icon: Settings, group: 'SISTEMA' },
  { id: 'banners', label: 'Gestao de Banners', icon: ImageIcon, group: 'PERSONALIZACAO' },
  { id: 'taxes', label: 'Tributacao', icon: Percent, group: 'SUPORTE' },
  { id: 'integrations', label: 'Integracoes', icon: Server, group: 'SUPORTE' },
  { id: 'updates', label: 'Atualizacoes', icon: Download, group: 'SUPORTE' },
];

const groups = ['PRINCIPAL', 'GERENCIAMENTO', 'CONTABIL & RELATORIOS', 'SISTEMA', 'PERSONALIZACAO', 'SUPORTE'];
const colors = ['#FFC200', '#004488', '#00FFCC', '#FFFFFF', '#7C3AED', '#EF4444'];

// Modulos visiveis no menu. Para esconder um modulo em producao enquanto
// ele nao estiver finalizado, basta remove-lo desta lista.
const enabledViews = [
  'dashboard',
  'sales',
  'products',
  'product-list',
  'categories',
  'orders',
  'customers',
  'invoices',
  'users',
  'roles',
  'commissions',
  'settings',
  'taxes',
  'integrations',
  'updates',
];

// Cada tela pede uma permissao do cargo. O lojista monta os cargos na tela
// de Cargos; aqui so dizemos o que cada modulo exige.
const viewPermission: Record<string, string> = {
  dashboard: 'dashboard.view',
  sales: 'sales.create',
  products: 'products.create',
  'product-list': 'products.view',
  categories: 'categories.manage',
  orders: 'orders.view',
  customers: 'sales.create',
  invoices: 'invoices.view',
  users: 'users.manage',
  roles: 'roles.manage',
  commissions: 'commissions.viewAll',
  settings: 'settings.manage',
};

// A tributacao e as integracoes ficam fora do alcance de quem opera a loja e
// fora tambem do catalogo de permissoes: so o login master de suporte enxerga.
const supportOnlyViews = ['taxes', 'integrations', 'updates'];

function temPermissao(user: AdminUser | null | undefined, permissao: string) {
  if (!user) return false;
  // O suporte ve o painel inteiro, menos o modulo do vendedor: quem tem essa
  // chave fica preso dentro dele, e o suporte precisa do painel.
  if (user.isSupportMaster) return permissao !== 'seller.module';
  return (user.permissions || []).includes(permissao);
}

function canAccessView(user: AdminUser | null | undefined, view: string) {
  if (!enabledViews.includes(view)) return false;
  if (supportOnlyViews.includes(view)) return Boolean(user?.isSupportMaster);

  const exigida = viewPermission[view];
  if (!exigida) return Boolean(user?.isSupportMaster);

  return temPermissao(user, exigida);
}

function getAllowedMenuItems(user: AdminUser | null) {
  return menuItems.filter((item) => canAccessView(user, item.id));
}

/** Primeira tela que a pessoa enxerga, conforme o que o cargo libera. */
function defaultViewFor(user: AdminUser | null | undefined) {
  const ordem = ['dashboard', 'sales', 'product-list', 'products', 'orders', 'categories', 'users', 'roles'];
  return ordem.find((view) => canAccessView(user, view)) || 'sem-acesso';
}

type ProductFormState = {
  sku: string;
  name: string;
  salePrice: string;
  costPrice: string;
  promotionalPrice: string;
  stockQuantity: string;
  minimumStock: string;
  status: Product['status'];
  weight: string;
  freightQuoteAbove: string;
  length: string;
  width: string;
  height: string;
  unit: string;
  ncm: string;
  cest: string;
  origin: string;
  categoryId: string;
  shortDescription: string;
  longDescription: string;
  metaTitle: string;
  metaDescription: string;
  tags: string;
  isPersonalizable: boolean;
  /** nome | logo | ambos - o que o cliente pode personalizar. */
  personalizationMode: string;
  /**
   * Taxa de gravacao, por peca. Texto porque e campo de formulario, e
   * vazio tem significado proprio: "usa o da categoria", que e diferente
   * de zero ("aqui e de graca").
   */
  personalizationFee: string;
};

type UploadedProductImage = {
  originalName: string;
  fileName: string;
  url: string;
  size: number;
  mimeType: string;
};

// Linhas editaveis das tabelas de atacado e de variacoes. Os valores ficam como
// texto enquanto o operador digita e so viram numero na hora de salvar.
type PriceTierRow = {
  minQuantity: string;
  unitPrice: string;
};

/** O que o cliente pode personalizar. */
const MODOS_DE_PERSONALIZACAO = [
  { id: 'ambos', rotulo: 'Nome e logo' },
  { id: 'nome', rotulo: 'So nome' },
  { id: 'logo', rotulo: 'So logo' },
] as const;

/**
 * Modos que uma variacao pode oferecer.
 *
 * A variacao so estreita o que o produto ja aceita: num produto que grava
 * apenas o nome, nenhuma variacao libera o logo.
 */
const modosDaVariacao = (modoDoProduto: string) =>
  modoDoProduto === 'nome' || modoDoProduto === 'logo'
    ? MODOS_DE_PERSONALIZACAO.filter((modo) => modo.id === modoDoProduto)
    : MODOS_DE_PERSONALIZACAO;

/** Modo que vale para a variacao: o escolhido, se couber no do produto. */
const modoDaVariacao = (modoDoProduto: string, escolhido: string) => {
  const permitidos = modosDaVariacao(modoDoProduto);
  return permitidos.some((modo) => modo.id === escolhido) ? escolhido : permitidos[0].id;
};

type VariantRow = {
  color: string;
  size: string;
  sku: string;
  stockQuantity: string;
  priceDelta: string;
  imageUrl: string;
  /** Nasce desligada: quem cadastra liga variacao a variacao. */
  isPersonalizable: boolean;
  /** nome | logo | ambos, sempre dentro do que o produto aceita. */
  personalizationMode: string;
};

type NcmSuggestion = {
  codigo?: string;
  code?: string;
  ncm?: string;
  descricao?: string;
  description?: string;
  contexto?: string;
};

type UserFormState = {
  role: AdminUser['role'];
  /** Cargo que a pessoa recebe ao aceitar o convite. */
  roleId: string;
};

type InviteAcceptFormState = {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
};

type EmailSettingsFormState = {
  fromName: string;
  fromEmail: string;
  smtpHost: string;
  smtpPort: string;
  smtpUser: string;
  smtpPassword: string;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: string;
  imapUser: string;
  imapPassword: string;
  imapSecure: boolean;
};

type EmailConfigPayload = {
  senderName: string;
  senderEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassword: string;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: number | null;
  imapUser: string;
  imapPassword: string;
  imapSecure: boolean;
};

type EmailConfigResponse = Partial<EmailConfigPayload> & {
  id?: string;
  message?: string;
  config?: Partial<EmailConfigPayload>;
};

type FeedbackPopup = {
  type: 'success' | 'error';
  message: string;
};

type MarketingSettingsFormState = {
  facebookPixelId: string;
  pixelEnabled: boolean;
  /** Token da Conversions API. Digitado aqui, nunca devolvido pelo servidor. */
  conversionsToken: string;
  /** Mascara do token ja salvo, so para a tela dizer que existe. */
  tokenMascarado?: string;
  temToken?: boolean;
  testEventCode: string;
};

type MarketingConfigResponse = Partial<MarketingSettingsFormState> & {
  message?: string;
  config?: Partial<MarketingSettingsFormState>;
  /** Se o pixel chegou no banco da loja. Salvar sem publicar nao vale no site. */
  publicado?: boolean;
};

type CompanySettingsFormState = {
  legalName: string;
  tradeName: string;
  cnpj: string;
  stateRegistration: string;
  municipalRegistration: string;
  email: string;
  phone: string;
  cep: string;
  address: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  uf: string;
  ibptToken: string;
  ibptApiBaseUrl: string;
  cosmosToken: string;
  cosmosApiBaseUrl: string;
};

type CompanyConfigResponse = Partial<CompanySettingsFormState> & {
  message?: string;
  config?: Partial<CompanySettingsFormState>;
};

type InviteResponse = {
  message?: string;
  inviteLink?: string;
  invite?: {
    id: string;
    role: AdminUser['role'];
    expiresAt: string;
    createdAt: string;
  };
};

type InviteDetailsResponse = {
  message?: string;
  role?: AdminUser['role'];
  /** Nome do cargo escolhido por quem convidou. */
  roleName?: string | null;
  expiresAt?: string;
};

type InviteAcceptResponse = {
  message?: string;
  user?: AdminUser;
};

type UpdateUserRoleResponse = {
  message?: string;
  user?: AdminUser;
};

type DeleteUserResponse = {
  message?: string;
};

const getAuthToken = () => window.localStorage.getItem('token') || window.localStorage.getItem('admin_auth_token') || '';
const getStoredAdminUser = () => {
  const rawUser = window.localStorage.getItem('admin_user');
  if (!rawUser) return null;

  try {
    return JSON.parse(rawUser) as AdminUser;
  } catch {
    window.localStorage.removeItem('admin_user');
    return null;
  }
};

const clearStoredAuthToken = () => {
  window.localStorage.removeItem('token');
  window.localStorage.removeItem('admin_auth_token');
  window.localStorage.removeItem('admin_user');
};

async function createInvite(payload: UserFormState) {
  // Com cargos cadastrados vai o cargo; sem eles, o nivel antigo
  const token = getAuthToken();
  const response = await fetch('/users/invites', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => ({}))) as InviteResponse;

  if (!response.ok) {
    throw new Error(data.message || 'Erro ao criar convite.');
  }

  return data;
}

async function listUsers() {
  const token = getAuthToken();
  const response = await fetch('/users', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data = (await response.json().catch(() => ([]))) as AdminUser[] | { message?: string };

  if (!response.ok) {
    throw new Error(!Array.isArray(data) && data.message ? data.message : 'Erro ao listar usuarios.');
  }

  return Array.isArray(data) ? data : [];
}

async function updateUserRole(userId: string, role: AdminUser['role']) {
  const token = getAuthToken();
  const response = await fetch(`/users/${userId}/role`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ role }),
  });

  const data = (await response.json().catch(() => ({}))) as UpdateUserRoleResponse;

  if (!response.ok) {
    throw new Error(data.message || 'Erro ao atualizar cargo.');
  }

  return data;
}

async function deleteUser(userId: string) {
  const token = getAuthToken();
  const response = await fetch(`/users/${userId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data = (await response.json().catch(() => ({}))) as DeleteUserResponse;

  if (!response.ok) {
    throw new Error(data.message || 'Erro ao excluir usuario.');
  }

  return data;
}

const initialProductForm: ProductFormState = {
  sku: '',
  name: '',
  salePrice: '',
  costPrice: '',
  promotionalPrice: '',
  stockQuantity: '0',
  minimumStock: '0',
  status: 'inactive',
  weight: '',
  length: '',
  width: '',
  height: '',
  unit: 'UN',
  ncm: '',
  cest: '',
  origin: '0',
  categoryId: '',
  shortDescription: '',
  longDescription: '',
  metaTitle: '',
  metaDescription: '',
  freightQuoteAbove: '',
  tags: '',
  isPersonalizable: false,
  personalizationMode: 'ambos',
  personalizationFee: '',
};

const emptyPriceTierRow: PriceTierRow = { minQuantity: '', unitPrice: '' };
const emptyVariantRow: VariantRow = {
  color: '',
  size: '',
  sku: '',
  stockQuantity: '0',
  priceDelta: '',
  imageUrl: '',
  isPersonalizable: false,
  personalizationMode: 'ambos',
};

const units = ['UN', 'KG', 'G', 'LT', 'ML', 'CX', 'PC'];

const initialUserForm: UserFormState = {
  role: 'seller',
  roleId: '',
};

const initialInviteAcceptForm: InviteAcceptFormState = {
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
};

const initialEmailSettingsForm: EmailSettingsFormState = {
  fromName: '',
  fromEmail: '',
  smtpHost: '',
  smtpPort: '587',
  smtpUser: '',
  smtpPassword: '',
  smtpSecure: false,
  imapHost: '',
  imapPort: '993',
  imapUser: '',
  imapPassword: '',
  imapSecure: true,
};

const initialMarketingSettingsForm: MarketingSettingsFormState = {
  facebookPixelId: '',
  pixelEnabled: false,
  conversionsToken: '',
  tokenMascarado: '',
  temToken: false,
  testEventCode: '',
};

const initialCompanySettingsForm: CompanySettingsFormState = {
  legalName: '',
  tradeName: '',
  cnpj: '',
  stateRegistration: '',
  municipalRegistration: '',
  email: '',
  phone: '',
  cep: '',
  address: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  uf: 'RS',
  ibptToken: '',
  ibptApiBaseUrl: 'http://iws.ibpt.org.br',
  cosmosToken: '',
  cosmosApiBaseUrl: 'https://api.cosmos.bluesoft.com.br',
};

const mapEmailConfigToForm = (config?: Partial<EmailConfigPayload> | null): EmailSettingsFormState => ({
  ...initialEmailSettingsForm,
  fromName: config?.senderName ?? '',
  fromEmail: config?.senderEmail ?? '',
  smtpHost: config?.smtpHost ?? '',
  smtpPort: config?.smtpPort ? String(config.smtpPort) : initialEmailSettingsForm.smtpPort,
  smtpUser: config?.smtpUser ?? '',
  smtpPassword: '',
  smtpSecure: config?.smtpSecure ?? initialEmailSettingsForm.smtpSecure,
  imapHost: config?.imapHost ?? '',
  imapPort: config?.imapPort ? String(config.imapPort) : initialEmailSettingsForm.imapPort,
  imapUser: config?.imapUser ?? '',
  imapPassword: '',
  imapSecure: config?.imapSecure ?? initialEmailSettingsForm.imapSecure,
});

const mapEmailFormToPayload = (form: EmailSettingsFormState): EmailConfigPayload => ({
  senderName: form.fromName.trim(),
  senderEmail: form.fromEmail.trim(),
  smtpHost: form.smtpHost.trim(),
  smtpPort: Number(form.smtpPort),
  smtpUser: form.smtpUser.trim(),
  smtpPassword: form.smtpPassword,
  smtpSecure: form.smtpSecure,
  imapHost: form.imapHost.trim(),
  imapPort: form.imapPort ? Number(form.imapPort) : null,
  imapUser: form.imapUser.trim(),
  imapPassword: form.imapPassword,
  imapSecure: form.imapSecure,
});

async function loadEmailConfig() {
  const token = getAuthToken();
  const response = await fetch('/email-config', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data = (await response.json().catch(() => ({}))) as EmailConfigResponse | null;

  if (!response.ok) {
    throw new Error(data?.message || 'Nao foi possivel carregar as configuracoes.');
  }

  return data;
}

async function saveEmailConfig(formData: EmailConfigPayload) {
  const token = getAuthToken();
  const response = await fetch('/email-config', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(formData),
  });

  const data = (await response.json().catch(() => ({}))) as EmailConfigResponse;

  if (!response.ok) {
    throw new Error(data.message || 'Erro ao salvar configuracao.');
  }

  return data;
}

async function loadMarketingConfig() {
  const response = await fetch('/api/marketing-config', {
    headers: {
      Authorization: `Bearer ${getAuthToken()}`,
    },
  });

  const data = (await response.json().catch(() => ({}))) as MarketingConfigResponse;

  if (!response.ok) {
    throw new Error(data.message || 'Nao foi possivel carregar marketing.');
  }

  return data.config || data;
}

async function saveMarketingConfig(formData: MarketingSettingsFormState) {
  const response = await fetch('/api/marketing-config', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getAuthToken()}`,
    },
    body: JSON.stringify(formData),
  });

  const data = (await response.json().catch(() => ({}))) as MarketingConfigResponse;

  if (!response.ok) {
    throw new Error(data.message || 'Nao foi possivel salvar marketing.');
  }

  return data;
}

async function loadCompanyConfig() {
  const response = await fetch('/api/company-config', {
    headers: {
      Authorization: `Bearer ${getAuthToken()}`,
    },
  });

  const data = (await response.json().catch(() => ({}))) as CompanyConfigResponse;

  if (!response.ok) {
    throw new Error(data.message || 'Nao foi possivel carregar empresa.');
  }

  return data.config || data;
}

async function saveCompanyConfig(formData: CompanySettingsFormState) {
  const response = await fetch('/api/company-config', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getAuthToken()}`,
    },
    body: JSON.stringify(formData),
  });

  const data = (await response.json().catch(() => ({}))) as CompanyConfigResponse;

  if (!response.ok) {
    throw new Error(data.message || 'Nao foi possivel salvar empresa.');
  }

  return data;
}

type AppTheme = 'dark' | 'light';

const THEME_KEY = 'admin_theme';

/** Tema escolhido pelo operador, lembrado entre sessoes. */
function useTheme() {
  const [theme, setTheme] = useState<AppTheme>(() => {
    if (typeof window === 'undefined') return 'dark';
    const saved = window.localStorage.getItem(THEME_KEY);
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Navegador sem armazenamento: o tema vale so para esta sessao
    }
  }, [theme]);

  return { theme, toggleTheme: () => setTheme((atual) => (atual === 'dark' ? 'light' : 'dark')) };
}

type AppNotification = {
  id: string;
  kind: 'stock' | 'order' | 'catalog';
  title: string;
  detail: string;
  view: string;
};

/**
 * Avisos montados a partir do que ja esta carregado: estoque no minimo,
 * pedidos parados e produtos fora da vitrine. Sem rota nova no servidor.
 */
function buildNotifications(products: Product[], orders: Order[]): AppNotification[] {
  const avisos: AppNotification[] = [];

  for (const product of products) {
    const minimo = product.minimumStock ?? 0;
    const atual = product.stockQuantity ?? 0;

    if (atual === 0) {
      avisos.push({
        id: `sem-estoque-${product.id}`,
        kind: 'stock',
        title: `${product.name} sem estoque`,
        detail: 'O produto sai da vitrine enquanto estiver zerado.',
        view: 'product-list',
      });
    } else if (minimo > 0 && atual <= minimo) {
      avisos.push({
        id: `estoque-baixo-${product.id}`,
        kind: 'stock',
        title: `${product.name} no estoque minimo`,
        detail: `Restam ${atual} un. (minimo ${minimo}).`,
        view: 'product-list',
      });
    }
  }

  const pendentes = orders.filter((order) => order.status === 'pending');
  if (pendentes.length > 0) {
    avisos.push({
      id: 'pedidos-pendentes',
      kind: 'order',
      title: `${pendentes.length} pedido(s) aguardando`,
      detail: 'Pedidos pendentes de confirmacao de pagamento.',
      view: 'orders',
    });
  }

  const aEnviar = orders.filter((order) => order.status === 'paid');
  if (aEnviar.length > 0) {
    avisos.push({
      id: 'pedidos-a-enviar',
      kind: 'order',
      title: `${aEnviar.length} pedido(s) pago(s) a enviar`,
      detail: 'Pagos e aguardando separacao.',
      view: 'orders',
    });
  }

  if (products.length === 0) {
    avisos.push({
      id: 'catalogo-vazio',
      kind: 'catalog',
      title: 'Catalogo vazio',
      detail: 'Cadastre o primeiro produto para abrir a loja.',
      view: 'products',
    });
  }

  return avisos;
}

function NotificationBell({
  notifications,
  onOpenView,
}: {
  notifications: AppNotification[];
  onOpenView: (view: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);

  // Clique fora fecha a lista
  useEffect(() => {
    if (!isOpen) return;

    const close = (event: MouseEvent) => {
      const alvo = event.target as HTMLElement;
      if (!alvo.closest('[data-notifications]')) setIsOpen(false);
    };

    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [isOpen]);

  const icons: Record<AppNotification['kind'], typeof Package> = {
    stock: Package,
    order: ShoppingCart,
    catalog: Inbox,
  };

  return (
    <div className="relative" data-notifications>
      <button
        type="button"
        onClick={() => setIsOpen((atual) => !atual)}
        aria-label={`Notificacoes${notifications.length ? ` (${notifications.length})` : ''}`}
        className="glass relative rounded-full p-2 text-white/40 transition hover:text-white"
      >
        <Bell size={18} />
        {notifications.length > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-accent px-1 text-[9px] font-black text-brand-bg">
            {notifications.length > 9 ? '9+' : notifications.length}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 top-full z-[120] mt-2 w-80 max-w-[85vw] overflow-hidden rounded-2xl border border-white/10 bg-[#07111d] shadow-2xl">
          <div className="border-b border-white/5 px-4 py-3 text-[10px] font-black uppercase tracking-widest text-white/40">
            Avisos
          </div>

          {notifications.length === 0 ? (
            <div className="px-4 py-8 text-center text-[10px] font-black uppercase tracking-widest text-white/25">
              Nada para avisar agora
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto">
              {notifications.map((aviso) => {
                const Icone = icons[aviso.kind];

                return (
                  <button
                    key={aviso.id}
                    type="button"
                    onClick={() => {
                      onOpenView(aviso.view);
                      setIsOpen(false);
                    }}
                    className="flex w-full items-start gap-3 border-b border-white/5 px-4 py-3 text-left transition last:border-0 hover:bg-white/5"
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                        aviso.kind === 'stock' ? 'bg-amber-500/15 text-amber-200' : 'bg-brand-accent/15 text-brand-accent',
                      )}
                    >
                      <Icone size={14} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-black uppercase leading-tight">{aviso.title}</span>
                      <span className="mt-1 block text-[10px] font-medium leading-relaxed text-white/40">
                        {aviso.detail}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// A barra lateral fica sempre visivel no desktop e vira gaveta no celular.
// Usamos matchMedia em vez de classe utilitaria para o estado nao depender de
// o CSS utilitario ter sido gerado para aquela combinacao.
function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches,
  );

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = (event: MediaQueryListEvent) => setIsDesktop(event.matches);

    setIsDesktop(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return isDesktop;
}

function AdminSidebar({
  activeView,
  setView,
  onLogout,
  currentUser,
  isOpen,
  onClose,
}: {
  activeView: string;
  setView: (view: string) => void;
  onLogout: () => void;
  currentUser: AdminUser | null;
  isOpen: boolean;
  onClose: () => void;
}) {
  const isDesktop = useIsDesktop();
  const displayName = currentUser?.name || 'Operador';
  const allowedMenuItems = getAllowedMenuItems(currentUser);
  const initials = displayName
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <>
      {/* No celular a barra vira gaveta; o fundo escuro fecha ao toque */}
      {isOpen && !isDesktop && (
        <button
          type="button"
          aria-label="Fechar menu"
          onClick={onClose}
          className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm lg:hidden"
        />
      )}

      <aside
        className="fixed top-0 z-[100] flex h-screen w-72 max-w-[85vw] flex-col border-r border-white/10 bg-brand-bg"
        style={{
          // Estilo inline de proposito: as utilitarias de transform do Tailwind v4
          // disputavam entre si e prendiam a barra fora da tela no celular.
          left: isDesktop || isOpen ? '0px' : '-19rem',
          transform: 'none',
          translate: 'none',
          transition: 'left 300ms ease',
        }}
      >
      <div className="flex items-start justify-between border-b border-white/5 p-6 lg:p-8">
        <div>
          <img src={companyLogo} alt="JD Personalizacoes" className="mb-3 h-16 w-auto object-contain lg:h-20" />
          <div className="text-[10px] font-bold uppercase tracking-widest text-white/20">Admin Panel v2.0</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar menu"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 text-white/50 transition hover:text-white lg:hidden"
        >
          <X size={18} />
        </button>
      </div>

      <div className="scrollbar-hide flex-1 space-y-8 overflow-y-auto px-4 py-6">
        {groups.map((group) => {
          const groupItems = allowedMenuItems.filter((item) => item.group === group);
          if (groupItems.length === 0) return null;

          return (
            <div key={group} className="space-y-1">
              <h4 className="mb-4 px-4 text-[10px] font-black uppercase tracking-[0.2em] text-white/20">{group}</h4>
              {groupItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setView(item.id);
                    onClose();
                  }}
                  className={cn(
                    'mb-1 flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition-all',
                    activeView === item.id
                      ? 'bg-brand-accent text-brand-bg shadow-[0_0_20px_rgba(255,194,0,0.2)]'
                      : 'text-white/40 hover:bg-white/5 hover:text-white',
                  )}
                >
                  <item.icon size={18} />
                  {item.label}
                </button>
              ))}
            </div>
          );
        })}
      </div>

      <div className="border-t border-white/5 p-6">
        <div className="glass flex items-center gap-3 rounded-2xl p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-accent/20 font-bold text-brand-accent">
            {initials || 'JD'}
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-bold uppercase tracking-tight">{displayName}</div>
            <div className="text-[10px] text-white/40">{currentUser ? roleLabels[currentUser.role] : 'Operacao interna'}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 px-4 py-3 text-[10px] font-black uppercase tracking-widest text-white/40 transition hover:border-brand-accent/50 hover:text-brand-accent"
        >
          <LogOut size={14} />
          Sair
        </button>
      </div>
      </aside>
    </>
  );
}

function StatCard({
  title,
  value,
  change,
  trend = 'up',
  icon: Icon,
}: {
  title: string;
  value: string;
  change: string;
  trend?: 'up' | 'down';
  icon: React.ElementType;
}) {
  return (
    <div className="glass space-y-4 rounded-[2rem] p-8">
      <div className="flex items-start justify-between">
        <div className={cn('flex h-12 w-12 items-center justify-center rounded-2xl text-brand-bg', trend === 'up' ? 'bg-brand-accent' : 'bg-white')}>
          <Icon size={24} />
        </div>
        <div className={cn('rounded-full px-2 py-1 text-xs font-bold', trend === 'up' ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500')}>
          {trend === 'up' ? '+' : '-'}
          {change}% {trend === 'up' ? '↗' : '↘'}
        </div>
      </div>
      <div>
        <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-white/40">{title}</div>
        <div className="text-3xl font-black">{value}</div>
      </div>
    </div>
  );
}

function ModulePlaceholder({ activeView, onBack }: { activeView: string; onBack: () => void }) {
  return (
    <div className="glass flex flex-col items-center justify-center gap-4 rounded-[3rem] py-40">
      <Package size={48} className="text-brand-accent/20" />
      <h3 className="text-xl font-black uppercase italic text-white/40">Modulo {activeView} em desenvolvimento</h3>
      <AdminButton variant="outline" onClick={onBack}>
        Voltar ao inicio
      </AdminButton>
    </div>
  );
}

function InvoiceManagement({ invoices, onInvoiceUpdated }: { invoices: Invoice[]; onInvoiceUpdated: (invoice: Invoice) => void }) {
  const [isRefreshing, setIsRefreshing] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const refreshInvoice = async (invoice: Invoice) => {
    setIsRefreshing(invoice.id);
    setMessage('');

    try {
      const response = await fetch(`/api/invoices/${invoice.id}/refresh`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${getAuthToken()}`,
        },
      });
      const data = (await response.json().catch(() => ({}))) as Invoice & { message?: string };

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel atualizar a nota fiscal.');
      }

      onInvoiceUpdated(data);
      setMessage('Nota fiscal atualizada com sucesso.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel atualizar a nota fiscal.');
    } finally {
      setIsRefreshing(null);
    }
  };

  return (
    <motion.div
      key="invoices"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-8"
    >
      <section className="glass rounded-[2rem] p-6 lg:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
              <FileText size={16} /> Fiscal
            </div>
            <h1 className="text-3xl font-black uppercase tracking-tight">Notas Fiscais</h1>
          </div>
          <div className="max-w-xl text-sm leading-relaxed text-white/50">
            As notas exibidas aqui sao registros reais retornados pela Focus NFe e armazenados pelo backend.
          </div>
        </div>
      </section>

      {message && <div className="glass rounded-2xl border border-brand-accent/20 p-4 text-xs font-bold uppercase text-brand-accent">{message}</div>}

      {invoices.length === 0 ? (
        <section className="glass flex min-h-[360px] flex-col items-center justify-center rounded-[3rem] p-8 text-center">
          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-accent/10 text-brand-accent">
            <FileText size={30} />
          </div>
          <h2 className="text-2xl font-black uppercase tracking-tight">Nenhuma nota fiscal encontrada</h2>
          <p className="mt-4 max-w-lg text-sm font-medium leading-relaxed text-white/45">
            Quando uma NF-e, NFC-e ou NFS-e real for emitida ou sincronizada pela API, ela aparecera nesta gestao.
          </p>
        </section>
      ) : (
        <section className="glass overflow-hidden rounded-[2rem]">
          <div className="hidden grid-cols-[120px_1fr_130px_150px_120px_160px] gap-4 border-b border-white/5 px-5 py-3 text-[10px] font-black uppercase tracking-widest text-white/30 lg:grid">
            <div>Tipo</div>
            <div>Referencia</div>
            <div>Status</div>
            <div>Total</div>
            <div>Numero</div>
            <div className="text-right">Acoes</div>
          </div>

          <div className="divide-y divide-white/5">
            {invoices.map((invoice) => (
              <div key={invoice.id} className="grid gap-4 px-5 py-4 lg:grid-cols-[120px_1fr_130px_150px_120px_160px] lg:items-center">
                <div className="text-xs font-black uppercase text-brand-accent">{invoice.type}</div>
                <div>
                  <div className="break-all text-sm font-black uppercase">{invoice.reference}</div>
                  <div className="mt-1 text-[10px] font-bold uppercase tracking-widest text-white/30">
                    {invoice.issuedAt ? new Intl.DateTimeFormat('pt-BR').format(new Date(invoice.issuedAt)) : 'Sem emissao registrada'}
                  </div>
                </div>
                <div className="w-fit rounded-full border border-white/10 px-3 py-1 text-[10px] font-black uppercase text-white/45">{invoice.status}</div>
                <div className="text-sm font-black text-white/70">{invoice.total !== null && invoice.total !== undefined ? currency.format(invoice.total) : '-'}</div>
                <div className="text-sm font-bold text-white/45">{invoice.number || '-'}</div>
                <div className="flex flex-wrap gap-2 lg:justify-end">
                  {invoice.danfeUrl && (
                    <a
                      href={invoice.danfeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-9 items-center justify-center rounded-xl border border-brand-accent/25 px-3 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:border-brand-accent"
                    >
                      DANFE
                    </a>
                  )}
                  {invoice.xmlUrl && (
                    <a
                      href={invoice.xmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-9 items-center justify-center rounded-xl border border-white/10 px-3 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-white/25 hover:text-white"
                    >
                      XML
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => refreshInvoice(invoice)}
                    disabled={isRefreshing === invoice.id}
                    className="flex h-9 items-center justify-center rounded-xl border border-white/10 px-3 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isRefreshing === invoice.id ? 'Atualizando' : 'Atualizar'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </motion.div>
  );
}

function CategoryManagement({
  categories,
  currentUser,
  onCategoriesReloaded,
  onCategorySaved,
  onCategoryDeleted,
}: {
  categories: Category[];
  currentUser: AdminUser | null;
  onCategoriesReloaded: (categories: Category[]) => void;
  onCategorySaved: (category: Category, mode: 'create' | 'edit') => void;
  onCategoryDeleted: (categoryId: string) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // Texto, nao numero: vazio quer dizer "esta categoria nao cobra", e
  // precisa ser distinguivel de zero.
  const [taxaDeGravacao, setTaxaDeGravacao] = useState('');
  const [parentId, setParentId] = useState('');
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [categoryPendingDelete, setCategoryPendingDelete] = useState<Category | null>(null);
  const [categoryQuery, setCategoryQuery] = useState('');
  const [isReloading, setIsReloading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [message, setMessage] = useState('');
  const canDeleteCategories = currentUser?.role === 'admin';

  // Categorias principais disponiveis como pai. Uma categoria que ja tem
  // subcategorias nao pode virar subcategoria (a hierarquia tem dois niveis).
  const parentOptions = categories.filter(
    (category) => !category.parentId && category.id !== editingCategory?.id,
  );
  const editingHasChildren = (editingCategory?.subcategoryCount ?? 0) > 0;

  const matchesQuery = (category: Category) => {
    const query = categoryQuery.trim().toLowerCase();
    if (!query) return true;
    return [category.name, category.slug, category.description, category.parentName].some((field) =>
      String(field || '').toLowerCase().includes(query),
    );
  };

  // Mostra a arvore: categoria principal seguida das suas subcategorias.
  // Quando a busca casa com a subcategoria, a principal aparece junto.
  const visibleCategories = (() => {
    const matched = categories.filter(matchesQuery);
    const keep = new Set(matched.map((category) => category.id));

    for (const category of matched) {
      if (category.parentId) keep.add(category.parentId);
    }

    const roots = categories.filter((category) => !category.parentId && keep.has(category.id));
    const ordered: Category[] = [];

    for (const root of roots) {
      ordered.push(root);
      ordered.push(...categories.filter((category) => category.parentId === root.id && keep.has(category.id)));
    }

    // Subcategorias cujo pai nao esta na lista entram no fim
    ordered.push(...categories.filter((category) => keep.has(category.id) && !ordered.includes(category)));
    return ordered;
  })();

  const resetForm = () => {
    setEditingCategory(null);
    setName('');
    setDescription('');
    setTaxaDeGravacao('');
    setParentId('');
  };

  const editCategory = (category: Category) => {
    setEditingCategory(category);
    setName(category.name);
    setDescription(category.description || '');
    setTaxaDeGravacao(
      category.personalizationFee === null || category.personalizationFee === undefined
        ? ''
        : String(category.personalizationFee),
    );
    setParentId(category.parentId || '');
    setMessage(`Editando ${category.name}.`);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setMessage('');

    try {
      const response = await fetch(editingCategory ? `/api/categories/${editingCategory.id}` : '/api/categories', {
        method: editingCategory ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify({ name, description, parentId, personalizationFee: taxaDeGravacao }),
      });
      const data = (await response.json().catch(() => ({}))) as Category & { message?: string };

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel salvar a categoria.');
      }

      onCategorySaved(data, editingCategory ? 'edit' : 'create');
      resetForm();
      setMessage(editingCategory ? 'Categoria atualizada com sucesso.' : 'Categoria criada com sucesso.');

      // Recarrega para atualizar a ordem da arvore e a contagem de subcategorias
      const refreshed = await fetch('/api/categories', {
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);

      if (Array.isArray(refreshed)) onCategoriesReloaded(refreshed);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel salvar a categoria.');
    } finally {
      setIsSaving(false);
    }
  };

  const deleteCategory = async () => {
    if (!categoryPendingDelete) return;
    setIsDeleting(true);
    setMessage('');

    try {
      const response = await fetch(`/api/categories/${categoryPendingDelete.id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${getAuthToken()}`,
        },
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel excluir a categoria.');
      }

      onCategoryDeleted(categoryPendingDelete.id);
      setCategoryPendingDelete(null);
      setMessage(data.message || 'Categoria excluida com sucesso.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel excluir a categoria.');
    } finally {
      setIsDeleting(false);
    }
  };

  const reloadCategories = async () => {
    setIsReloading(true);
    setMessage('');

    try {
      const response = await fetch('/api/categories', {
        headers: {
          Authorization: `Bearer ${getAuthToken()}`,
        },
      });
      const data = (await response.json().catch(() => ({}))) as Category[] | { message?: string };

      if (!response.ok || !Array.isArray(data)) {
        throw new Error(!Array.isArray(data) && data.message ? data.message : 'Nao foi possivel atualizar as categorias.');
      }

      onCategoriesReloaded(data);
      setMessage('Categorias atualizadas.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel atualizar as categorias.');
    } finally {
      setIsReloading(false);
    }
  };

  return (
    <>
      <motion.div
        key="categories"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="grid gap-8 xl:grid-cols-[0.9fr_1.4fr]"
      >
        <section className="glass rounded-[2rem] p-6 lg:p-8">
          <div className="mb-8">
            <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
              <Inbox size={16} /> Categorias
            </div>
            <h1 className="text-3xl font-black uppercase tracking-tight">{editingCategory ? 'Editar categoria' : 'Nova categoria'}</h1>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <label className="block space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Nome</span>
              <input
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                placeholder="Ex: Camisetas, Canecas..."
              />
            </label>

            <label className="block space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Categoria pai (opcional)</span>
              <select
                value={parentId}
                disabled={editingHasChildren}
                onChange={(event) => setParentId(event.target.value)}
                className="h-12 w-full rounded-xl border border-white/10 bg-[#07111d] px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="">Nenhuma - categoria principal</option>
                {parentOptions.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
              <p className="text-[10px] font-bold uppercase leading-relaxed text-white/35">
                {editingHasChildren
                  ? 'Esta categoria ja possui subcategorias e por isso permanece como principal.'
                  : 'Escolha uma categoria pai para transformar esta em subcategoria.'}
              </p>
            </label>

            <label className="block space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Descricao</span>
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="min-h-28 w-full resize-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                placeholder="Uso interno para organizar o catalogo"
              />
            </label>

            <label className="block space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-white/40">
                Taxa de personalizacao (R$ por peca)
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={taxaDeGravacao}
                onChange={(event) => setTaxaDeGravacao(event.target.value)}
                className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                placeholder="Vazio: esta categoria nao cobra"
              />
              <p className="text-[10px] font-medium leading-relaxed text-white/35">
                Vale para os produtos desta categoria que nao tiverem taxa propria. O produto sempre vence:
                nele, vazio herda daqui e zero cobra nada. Subcategoria nao herda da categoria pai.
              </p>
            </label>

            <div className="flex flex-col gap-3 sm:flex-row">
              {editingCategory && (
                <AdminButton type="button" variant="outline" onClick={resetForm} className="h-12 flex-1">
                  <X size={16} /> Cancelar
                </AdminButton>
              )}
              <AdminButton type="submit" disabled={isSaving} className="h-12 flex-1 disabled:cursor-not-allowed disabled:opacity-50">
                <Save size={16} />
                {isSaving ? 'Salvando' : editingCategory ? 'Atualizar' : 'Criar categoria'}
              </AdminButton>
            </div>

            {message && <div className="text-xs font-bold uppercase leading-relaxed text-white/40">{message}</div>}
          </form>
        </section>

        <section className="glass rounded-[2rem] p-6 lg:p-8">
          <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                <Package size={16} /> Catalogo
              </div>
              <h2 className="text-3xl font-black uppercase tracking-tight">Categorias criadas</h2>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <label className="relative block min-w-0 sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={16} />
                <input
                  value={categoryQuery}
                  onChange={(event) => setCategoryQuery(event.target.value)}
                  placeholder="Buscar categoria"
                  className="h-11 w-full rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-xs font-bold uppercase text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                />
              </label>
              <button
                type="button"
                onClick={reloadCategories}
                disabled={isReloading}
                className="flex h-11 items-center justify-center rounded-xl border border-brand-accent/30 px-4 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:border-brand-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isReloading ? 'Atualizando' : 'Atualizar'}
              </button>
              <div className="rounded-xl border border-white/5 bg-white/[0.03] px-4 py-3 text-center">
                <div className="text-lg font-black">{categories.length}</div>
                <div className="text-[9px] font-black uppercase tracking-widest text-white/35">Total</div>
              </div>
            </div>
          </div>

          {categories.length === 0 ? (
            <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-8 text-sm font-bold uppercase text-white/30">
              Nenhuma categoria criada ainda
            </div>
          ) : visibleCategories.length === 0 ? (
            <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-8 text-sm font-bold uppercase text-white/30">
              Nenhuma categoria encontrada para a busca
            </div>
          ) : (
            <div className="space-y-3">
              {visibleCategories.map((category) => (
                <div
                  key={category.id}
                  className={cn(
                    'grid gap-4 rounded-2xl border border-white/5 bg-white/[0.03] p-4 md:grid-cols-[1fr_auto] md:items-center',
                    category.parentId && 'ml-4 border-l-2 border-l-brand-accent/30 md:ml-8',
                  )}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {category.parentId && <ChevronRight size={14} className="text-brand-accent/60" />}
                      <span className="text-sm font-black uppercase">{category.name}</span>
                      {category.parentId ? (
                        <span className="rounded-full border border-brand-accent/25 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-brand-accent/80">
                          Subcategoria
                        </span>
                      ) : (
                        (category.subcategoryCount ?? 0) > 0 && (
                          <span className="rounded-full border border-white/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-white/40">
                            {category.subcategoryCount} sub
                          </span>
                        )
                      )}
                    </div>
                    <div className="mt-1 text-xs font-medium leading-relaxed text-white/35">{category.description || 'Sem descricao'}</div>
                    <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-widest text-white/25">
                      <span>{category.productCount} produtos vinculados</span>
                      {category.parentName && <span>Dentro de {category.parentName}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <button
                      type="button"
                      onClick={() => editCategory(category)}
                      className="flex h-9 items-center justify-center gap-2 rounded-xl border border-brand-accent/25 bg-brand-accent/10 px-3 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:border-brand-accent/60 hover:bg-brand-accent/20"
                    >
                      <Pencil size={14} /> Editar
                    </button>
                    {canDeleteCategories && (
                      <button
                        type="button"
                        onClick={() => setCategoryPendingDelete(category)}
                        disabled={category.productCount > 0 || (category.subcategoryCount ?? 0) > 0}
                        className="flex h-9 items-center justify-center gap-2 rounded-xl border border-red-400/20 bg-red-500/10 px-3 text-[10px] font-black uppercase tracking-widest text-red-200 transition hover:border-red-400/50 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                        title={
                          category.productCount > 0
                            ? 'Categorias vinculadas a produtos nao podem ser excluidas'
                            : (category.subcategoryCount ?? 0) > 0
                              ? 'Exclua ou mova as subcategorias antes'
                              : 'Excluir categoria'
                        }
                      >
                        <Trash2 size={14} /> Excluir
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </motion.div>

      <Presence>
        {categoryPendingDelete && (
          <motion.div
            className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 px-4 py-8 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.section
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              className="glass w-full max-w-md rounded-[2rem] border border-red-400/20 p-6"
            >
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-200">
                <Trash2 size={22} />
              </div>
              <div className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-red-200/70">Confirmar exclusao</div>
              <h3 className="text-2xl font-black uppercase tracking-tight">Excluir categoria?</h3>
              <p className="mt-4 text-sm font-medium leading-relaxed text-white/45">
                A categoria <span className="font-black text-white">{categoryPendingDelete.name}</span> sera removida do catalogo.
              </p>
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setCategoryPendingDelete(null)}
                  disabled={isDeleting}
                  className="flex h-12 items-center justify-center rounded-xl border border-white/10 px-4 text-xs font-black uppercase tracking-widest text-white/50 transition hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={deleteCategory}
                  disabled={isDeleting}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 text-xs font-black uppercase tracking-widest text-red-200 transition hover:border-red-400/60 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 size={16} />
                  {isDeleting ? 'Excluindo' : 'Excluir'}
                </button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </Presence>
    </>
  );
}

// Faixas de atacado em ordem crescente de quantidade minima
function sortedPriceTiers(priceTiers?: ProductPriceTier[]) {
  return (priceTiers || [])
    .filter((tier) => Number.isFinite(Number(tier.minQuantity)) && Number.isFinite(Number(tier.unitPrice)))
    .map((tier) => ({ minQuantity: Number(tier.minQuantity), unitPrice: Number(tier.unitPrice) }))
    .sort((a, b) => a.minQuantity - b.minQuantity);
}

function basePriceOf(product: Pick<Product, 'salePrice' | 'price' | 'promotionalPrice'>) {
  return Number(product.promotionalPrice || product.salePrice || product.price || 0);
}

// Vale a faixa de atacado de maior quantidade minima ja atingida; se o preco
// promocional estiver mais barato, ele prevalece. Mesma regra do servidor
// (back-end/src/lib/pricing.js).
function resolveUnitPrice(
  product: Pick<Product, 'salePrice' | 'price' | 'promotionalPrice' | 'priceTiers'>,
  quantity: number,
) {
  const basePrice = basePriceOf(product);
  const tier = sortedPriceTiers(product.priceTiers).reduce<{ minQuantity: number; unitPrice: number } | null>(
    (match, current) => (quantity >= current.minQuantity ? current : match),
    null,
  );

  if (tier && tier.unitPrice < basePrice) {
    return { unitPrice: tier.unitPrice, isRetail: true };
  }

  return { unitPrice: basePrice, isRetail: false };
}

// Proxima faixa ainda nao atingida, para avisar quanto falta no carrinho
function nextPriceTier(priceTiers: { minQuantity: number; unitPrice: number }[], quantity: number) {
  return priceTiers.find((tier) => tier.minQuantity > quantity) || null;
}

type SaleCartItem = {
  // Uma linha por produto+variacao: o mesmo produto pode aparecer em cores diferentes
  lineId: string;
  productId: string;
  variantId: string | null;
  variantLabel: string;
  priceDelta: number;
  sku: string;
  name: string;
  unit: string;
  unitPrice: number;
  basePrice: number;
  priceTiers: { minQuantity: number; unitPrice: number }[];
  isRetailPrice: boolean;
  stockQuantity: number;
  quantity: number;
  isPersonalized: boolean;
  personalization: string;
  isPersonalizable: boolean;
};

const variantLabelOf = (variant: ProductVariant) =>
  [variant.color, variant.size].filter(Boolean).join(' / ') || 'Variacao';

const cartLineId = (productId: string, variantId?: string | null) => `${productId}::${variantId || ''}`;

// Reavalia o preco do item quando a quantidade muda (entra ou sai de uma faixa).
// O acrescimo da variacao entra por cima do preco da faixa.
function applyPriceForQuantity(item: SaleCartItem): SaleCartItem {
  const tier = item.priceTiers.reduce<{ minQuantity: number; unitPrice: number } | null>(
    (match, current) => (item.quantity >= current.minQuantity ? current : match),
    null,
  );
  const usesTier = Boolean(tier && tier.unitPrice < item.basePrice);
  const baseUnit = usesTier && tier ? tier.unitPrice : item.basePrice;

  return {
    ...item,
    unitPrice: Number((baseUnit + item.priceDelta).toFixed(2)),
    isRetailPrice: usesTier,
  };
}

const initialSaleCustomer = {
  customerType: 'cpf' as 'cpf' | 'cnpj',
  customerDocument: '',
  customerName: '',
  phone: '',
  address: '',
  paymentMethod: paymentMethods[0],
  discount: '',
  notes: '',
  status: 'pending' as Order['status'],
};

/**
 * Forma de pagamento para mostrar ao cliente.
 *
 * O pedido da loja grava o codigo do meio (pix, boleto, cartao, link); a
 * venda do balcao grava o nome escolhido no PDV, que ja vem legivel.
 */
const NOMES_DOS_MEIOS: Record<string, string> = {
  pix: 'PIX',
  boleto: 'Boleto',
  cartao: 'Cartao de credito',
  link: 'Link de pagamento',
};

function formaDePagamento(order: Order) {
  const meio = String(order.paymentMethod || '').trim();
  return NOMES_DOS_MEIOS[meio.toLowerCase()] || meio;
}

/**
 * Situacao do pagamento. No pedido da loja quem diz e o paymentStatus (o
 * status do pedido segue para enviado/entregue); na venda do balcao, o status.
 */
function situacaoDoPagamento(order: Order) {
  if (order.channel === 'site') {
    if (order.paymentStatus === 'paid') return 'Pago';
    return order.status === 'cancelled' ? 'Cancelado' : 'Aguardando pagamento';
  }

  if (order.status === 'cancelled') return 'Cancelado';
  return ['paid', 'shipped', 'delivered'].includes(order.status) ? 'Pago' : 'Pendente';
}

/** Texto da personalizacao do item, quando o cliente escreveu algum. */
function textoDaPersonalizacao(item: OrderItem) {
  const texto = String(item.personalization || '').trim();
  if (texto) return texto;
  return item.isPersonalized ? 'a combinar' : '';
}

/** Comprovante em texto puro, para copiar ou mandar no WhatsApp. */
function montarTextoDoComprovante(order: Order) {
  const lines = [
    'JD PERSONALIZACOES - COMPROVANTE DE VENDA',
    ...(order.reference ? [`Pedido: ${order.reference}`] : []),
    `Data: ${new Date(order.createdAt).toLocaleString('pt-BR')}`,
    `Cliente: ${order.customerName}`,
  ];

  if (order.customerDocument) {
    lines.push(`${order.customerType === 'cnpj' ? 'CNPJ' : 'CPF'}: ${order.customerDocument}`);
  }

  lines.push(`Telefone: ${order.phone}`);
  if (order.address) lines.push(`Endereco: ${order.address}`);
  lines.push('', 'ITENS:');

  for (const item of order.items as OrderItem[]) {
    const variant = item.variantLabel ? ` (${item.variantLabel})` : '';
    lines.push(`${item.quantity}x ${item.name}${variant} - ${currency.format(item.lineTotal)}`);
    if (item.priceType === 'retail') {
      lines.push(`   Preco de atacado: ${currency.format(item.unitPrice)} por unidade`);
    }
    if (textoDaPersonalizacao(item)) {
      lines.push(`   Personalizado: ${textoDaPersonalizacao(item)}`);
    }
  }

  lines.push('');
  if (order.discount) lines.push(`Desconto: ${currency.format(order.discount)}`);
  if (order.frete) {
    lines.push(`Frete (${order.frete.empresa} ${order.frete.servico}): ${currency.format(order.frete.preco)}`);
  }
  lines.push(`TOTAL: ${currency.format(order.total)}`);
  lines.push(`Forma de pagamento: ${formaDePagamento(order) || 'nao informada'}`);
  lines.push(`Situacao: ${situacaoDoPagamento(order)}`);
  if (order.sellerName) lines.push(`Vendedor: ${order.sellerName}`);

  return lines.join('\n');
}

/** Abre a conversa do cliente no WhatsApp com o comprovante escrito. */
function abrirComprovanteNoWhatsApp(order: Order) {
  const phone = (order.phone || '').replace(/\D/g, '');
  const text = encodeURIComponent(montarTextoDoComprovante(order));
  const url = phone.length >= 10 ? `https://wa.me/55${phone}?text=${text}` : `https://wa.me/?text=${text}`;
  window.open(url, '_blank', 'noopener');
}

function enderecoDaEmpresa(e: IdentificacaoDaEmpresa | null) {
  if (!e) return '';

  const rua = [e.address, e.number, e.complement].filter(Boolean).join(', ');
  const cidade = [e.district, [e.city, e.uf].filter(Boolean).join(' - ')].filter(Boolean).join(', ');

  return [rua, cidade, e.cep && `CEP ${e.cep}`].filter(Boolean).join(' · ');
}

/**
 * O comprovante da venda, em papel.
 *
 * Antes o botao so copiava um texto para a area de transferencia: do lado de
 * quem clicava, nada acontecia. Aqui o documento aparece na tela e sai na
 * impressora ou em PDF pela propria janela de impressao do navegador, sem
 * depender de nenhuma biblioteca.
 *
 * Mora fora das telas de proposito: o PDV e a lista de pedidos abrem o mesmo
 * documento, entao ele nao pode pertencer a nenhuma das duas.
 */
function ComprovanteDaVenda({
  pedido,
  aoFechar,
  aoAvisar,
}: {
  pedido: Order | null;
  aoFechar: () => void;
  aoAvisar?: (mensagem: string) => void;
}) {
  const [empresa, setEmpresa] = useState<IdentificacaoDaEmpresa | null>(null);

  // A identificacao da empresa so e buscada quando alguem abre um
  // comprovante: nao faz sentido pedir no carregamento de uma tela que pode
  // nunca precisar dela.
  useEffect(() => {
    if (!pedido || empresa) return;

    apiCargos<IdentificacaoDaEmpresa>('/api/company-config/identificacao')
      .then(setEmpresa)
      .catch(() => setEmpresa(null));
  }, [pedido, empresa]);

  // A folha tem que sair so com o comprovante. A regra de impressao esta no
  // index.css e depende desta marca no body: sem ela, o navegador mandaria
  // para a impressora o painel inteiro que fica atras do documento.
  useEffect(() => {
    document.body.classList.toggle('imprimindo-comprovante', Boolean(pedido));

    return () => document.body.classList.remove('imprimindo-comprovante');
  }, [pedido]);

  const copiar = async (order: Order) => {
    try {
      await navigator.clipboard.writeText(montarTextoDoComprovante(order));
      aoAvisar?.('Comprovante copiado para a area de transferencia.');
    } catch {
      aoAvisar?.('Nao foi possivel copiar o comprovante.');
    }
  };

  return (
    <Presence>
      {pedido && (
        <motion.div
          className="fixed inset-0 z-[230] flex items-start justify-center overflow-y-auto bg-black/80 px-4 py-8 backdrop-blur-sm print:static print:block print:bg-white print:p-0 print:backdrop-blur-none"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={aoFechar}
        >
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg print:max-w-none"
          >
            {/* O documento. Fundo branco e texto preto de proposito: e para
                sair numa folha, nao para combinar com o painel escuro. */}
            <div
              id="comprovante"
              className="rounded-2xl bg-white p-8 text-[13px] leading-relaxed text-gray-900 print:rounded-none print:p-0"
            >
              <div className="border-b border-gray-300 pb-4">
                <h2 className="text-lg font-black uppercase tracking-tight">
                  {empresa?.tradeName || empresa?.legalName || 'JD Personalizacoes'}
                </h2>
                {empresa?.legalName && empresa.legalName !== empresa.tradeName && (
                  <p className="text-gray-600">{empresa.legalName}</p>
                )}
                {empresa?.cnpj && <p className="text-gray-600">CNPJ {empresa.cnpj}</p>}
                {enderecoDaEmpresa(empresa) && <p className="text-gray-600">{enderecoDaEmpresa(empresa)}</p>}
                {(empresa?.phone || empresa?.email) && (
                  <p className="text-gray-600">{[empresa?.phone, empresa?.email].filter(Boolean).join(' · ')}</p>
                )}
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 py-4">
                <span className="text-xs font-black uppercase tracking-widest text-gray-500">
                  Comprovante de venda{pedido.reference ? ` · ${pedido.reference}` : ''}
                </span>
                <span className="text-xs text-gray-600">{new Date(pedido.createdAt).toLocaleString('pt-BR')}</span>
              </div>

              <div className="border-y border-gray-200 py-3">
                <p>
                  <strong>Cliente:</strong> {pedido.customerName}
                </p>
                {pedido.customerDocument && (
                  <p>
                    <strong>{pedido.customerType === 'cnpj' ? 'CNPJ' : 'CPF'}:</strong> {pedido.customerDocument}
                  </p>
                )}
                {pedido.phone && (
                  <p>
                    <strong>Telefone:</strong> {pedido.phone}
                  </p>
                )}
                {pedido.address && (
                  <p>
                    <strong>Entrega:</strong> {pedido.address}
                  </p>
                )}
              </div>

              <table className="w-full py-3 text-left">
                <thead>
                  <tr className="text-[10px] uppercase tracking-widest text-gray-500">
                    <th className="py-2">Item</th>
                    <th className="py-2 text-center">Qtd</th>
                    <th className="py-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {(pedido.items as OrderItem[]).map((item, i) => (
                    <tr key={i} className="border-t border-gray-100 align-top">
                      <td className="py-2">
                        {item.name}
                        {item.variantLabel ? ` (${item.variantLabel})` : ''}
                        {textoDaPersonalizacao(item) && (
                          <span className="block text-[11px] text-gray-500">
                            Personalizado: {textoDaPersonalizacao(item)}
                          </span>
                        )}
                        {item.artworkUrl && (
                          <span className="block text-[11px] text-gray-500">Arte enviada: {nomeDoArquivo(item.artworkUrl)}</span>
                        )}
                      </td>
                      <td className="py-2 text-center">{item.quantity}</td>
                      <td className="py-2 text-right">{currency.format(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="border-t border-gray-300 pt-3 text-right">
                {Number(pedido.discount) > 0 && (
                  <p className="text-gray-600">Desconto: {currency.format(Number(pedido.discount))}</p>
                )}
                {pedido.frete && (
                  <p className="text-gray-600">
                    Frete ({pedido.frete.empresa} {pedido.frete.servico}): {currency.format(pedido.frete.preco)}
                  </p>
                )}
                <p className="text-lg font-black">Total: {currency.format(pedido.total)}</p>
                <p className="text-gray-700">
                  <strong>Forma de pagamento:</strong> {formaDePagamento(pedido) || 'nao informada'}
                </p>
                <p className="text-gray-700">
                  <strong>Situacao:</strong> {situacaoDoPagamento(pedido)}
                </p>
                {pedido.sellerName && <p className="text-gray-600">Vendedor: {pedido.sellerName}</p>}
              </div>

              <p className="mt-6 border-t border-gray-200 pt-3 text-[11px] text-gray-500">
                Este documento e um comprovante de venda e nao substitui a nota fiscal.
              </p>
            </div>

            {/* Os botoes nao saem na folha. */}
            <div className="mt-4 flex flex-wrap justify-end gap-3 print:hidden">
              <AdminButton type="button" variant="ghost" onClick={aoFechar}>
                Fechar
              </AdminButton>
              <AdminButton type="button" variant="outline" onClick={() => copiar(pedido)}>
                <FileText size={16} /> Copiar texto
              </AdminButton>
              <AdminButton type="button" variant="outline" onClick={() => abrirComprovanteNoWhatsApp(pedido)}>
                <Send size={16} /> WhatsApp
              </AdminButton>
              <AdminButton type="button" onClick={() => window.print()}>
                <Download size={16} /> Imprimir ou salvar PDF
              </AdminButton>
            </div>
          </motion.div>
        </motion.div>
      )}
    </Presence>
  );
}

function SalesManagement({
  products,
  orders,
  currentUser,
  onSaleRegistered,
  onGoToProducts,
}: {
  products: Product[];
  orders: Order[];
  currentUser: AdminUser | null;
  onSaleRegistered: (order: Order) => void;
  onGoToProducts: () => void;
}) {
  const [cart, setCart] = useState<SaleCartItem[]>([]);
  const [customer, setCustomer] = useState(initialSaleCustomer);
  const [productQuery, setProductQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [lastSale, setLastSale] = useState<Order | null>(null);

  // Cliente ja cadastrado e formas liberadas para este PDV
  const [formasDePagamento, setFormasDePagamento] = useState<string[]>(paymentMethods);
  const [clienteSalvo, setClienteSalvo] = useState<Customer | null>(null);
  const [buscandoCliente, setBuscandoCliente] = useState(false);
  const [avisoCliente, setAvisoCliente] = useState('');

  useEffect(() => {
    carregarFormasDePagamento('pdv').then((lista) => {
      setFormasDePagamento(lista);
      setCustomer((atual) => ({
        ...atual,
        paymentMethod: lista.includes(atual.paymentMethod) ? atual.paymentMethod : lista[0],
      }));
    });
  }, []);

  const availableProducts = useMemo(() => {
    const query = productQuery.trim().toLowerCase();
    return products
      .filter((product) => product.stockQuantity > 0)
      .filter((product) => {
        if (!query) return true;
        return (
          product.name.toLowerCase().includes(query) ||
          (product.sku || '').toLowerCase().includes(query) ||
          String(product.categoryName || product.category || '').toLowerCase().includes(query)
        );
      })
      .slice(0, 12);
  }, [products, productQuery]);

  const subtotal = cart.reduce((total, item) => total + item.unitPrice * item.quantity, 0);
  const discountValue = Number(customer.discount || 0);
  const validDiscount = Number.isFinite(discountValue) && discountValue >= 0 ? discountValue : 0;
  const total = Math.max(subtotal - validDiscount, 0);
  const itemCount = cart.reduce((count, item) => count + item.quantity, 0);

  const recentSales = useMemo(
    () => orders.filter((order) => order.channel === 'direct').slice(0, 8),
    [orders],
  );

  const isCnpj = customer.customerType === 'cnpj';
  const documentDigits = onlyDigits(customer.customerDocument);
  const isDocumentValid = isCnpj ? isValidCnpj(documentDigits) : isValidCpf(documentDigits);
  const showDocumentError = documentDigits.length > 0 && !isDocumentValid;

  const changeCustomerType = (type: 'cpf' | 'cnpj') => {
    // Trocar o tipo limpa o documento: as mascaras e tamanhos sao diferentes
    setCustomer((current) => ({ ...current, customerType: type, customerDocument: '' }));
    setMessage('');
  };

  const changeDocument = (value: string) => {
    setCustomer((current) => ({
      ...current,
      customerDocument: current.customerType === 'cnpj' ? formatCnpj(value) : formatCpf(value),
    }));
  };

  /** Preenche o formulario com um cliente, venha do cadastro ou da Receita. */
  const aplicarCliente = (cliente: Customer, origem: 'cadastro' | 'receita') => {
    const endereco = [
      [cliente.address, cliente.number].filter(Boolean).join(', '),
      cliente.district,
      [cliente.city, cliente.uf].filter(Boolean).join(' - '),
      cliente.cep ? `CEP ${cliente.cep}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    setCustomer((atual) => ({
      ...atual,
      customerName: cliente.name || cliente.legalName || atual.customerName,
      phone: cliente.phone || atual.phone,
      address: endereco || atual.address,
    }));

    setClienteSalvo(origem === 'cadastro' ? cliente : null);
    setAvisoCliente(
      origem === 'cadastro' ? 'Cliente ja cadastrado: dados preenchidos.' : 'Dados trazidos da Receita Federal.',
    );
  };

  /** Ao sair do campo do documento, procura o cliente no cadastro. */
  const procurarCliente = async () => {
    if (!isDocumentValid || documentDigits.length < 11) return;

    setBuscandoCliente(true);
    setAvisoCliente('');

    try {
      const cliente = await buscarClientePorDocumento(documentDigits);
      if (cliente) aplicarCliente(cliente, 'cadastro');
      else setClienteSalvo(null);
    } finally {
      setBuscandoCliente(false);
    }
  };

  /** Traz os dados da empresa pelo CNPJ, sem redigitar nada. */
  const puxarDaReceita = async () => {
    setBuscandoCliente(true);
    setAvisoCliente('');
    setMessage('');

    try {
      const consulta = await consultarCnpjNaReceita(customer.customerDocument);
      aplicarCliente(consulta.cliente, consulta.jaCadastrado ? 'cadastro' : 'receita');

      if (consulta.situacao && !/ativa/i.test(consulta.situacao)) {
        setAvisoCliente(`Atencao: situacao cadastral "${consulta.situacao}".`);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel consultar o CNPJ.');
    } finally {
      setBuscandoCliente(false);
    }
  };

  const addProduct = (product: Product, variant?: ProductVariant) => {
    setMessage('');

    const availableStock = variant ? variant.stockQuantity : product.stockQuantity;
    const label = variant ? `${product.name} (${variantLabelOf(variant)})` : product.name;
    const lineId = cartLineId(product.id, variant?.id);

    setCart((current) => {
      const existing = current.find((item) => item.lineId === lineId);

      if (existing) {
        if (existing.quantity >= availableStock) {
          setMessage(`Estoque maximo de ${label} atingido (${availableStock}).`);
          return current;
        }
        return current.map((item) =>
          item.lineId === lineId ? applyPriceForQuantity({ ...item, quantity: item.quantity + 1 }) : item,
        );
      }

      if (availableStock < 1) {
        setMessage(`${label} sem estoque disponivel.`);
        return current;
      }

      const initial = resolveUnitPrice(product, 1);
      const priceDelta = variant ? Number(variant.priceDelta) || 0 : 0;

      return [
        ...current,
        applyPriceForQuantity({
          lineId,
          productId: product.id,
          variantId: variant?.id || null,
          variantLabel: variant ? variantLabelOf(variant) : '',
          priceDelta,
          sku: variant?.sku || product.sku,
          name: product.name,
          unit: product.unit || 'UN',
          unitPrice: initial.unitPrice + priceDelta,
          basePrice: basePriceOf(product),
          priceTiers: sortedPriceTiers(product.priceTiers),
          isRetailPrice: initial.isRetail,
          stockQuantity: availableStock,
          quantity: 1,
          // Produto cadastrado como personalizavel ja entra marcado, mas o
          // vendedor pode desmarcar (venda sem personalizacao) ou marcar
          // qualquer outro item.
          isPersonalized: Boolean(product.isPersonalizable),
          personalization: '',
          isPersonalizable: Boolean(product.isPersonalizable),
        }),
      ];
    });
  };

  const changeQuantity = (lineId: string, quantity: number) => {
    setCart((current) =>
      current.map((item) => {
        if (item.lineId !== lineId) return item;
        const next = Math.max(1, Math.min(quantity, item.stockQuantity));
        return applyPriceForQuantity({ ...item, quantity: next });
      }),
    );
  };

  const changePersonalization = (lineId: string, value: string) => {
    setCart((current) =>
      current.map((item) => (item.lineId === lineId ? { ...item, personalization: value } : item)),
    );
  };

  const togglePersonalized = (lineId: string, checked: boolean) => {
    setCart((current) =>
      current.map((item) =>
        item.lineId === lineId
          ? { ...item, isPersonalized: checked, personalization: checked ? item.personalization : '' }
          : item,
      ),
    );
  };

  const removeItem = (lineId: string) => {
    setCart((current) => current.filter((item) => item.lineId !== lineId));
  };

  const resetSale = () => {
    setCart([]);
    setCustomer(initialSaleCustomer);
    setProductQuery('');
    setMessage('');
  };

  const finishSale = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (cart.length === 0) {
      setMessage('Adicione ao menos um produto para fechar a venda.');
      return;
    }

    if (validDiscount > subtotal) {
      setMessage('O desconto nao pode ser maior que o subtotal.');
      return;
    }

    if (documentDigits.length > 0 && !isDocumentValid) {
      setMessage(isCnpj ? 'CNPJ invalido. Confira os numeros digitados.' : 'CPF invalido. Confira os numeros digitados.');
      return;
    }

    setIsSaving(true);
    setMessage('');

    try {
      const response = await fetch('/api/orders/sales', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify({
          customerType: customer.customerType,
          customerDocument: customer.customerDocument,
          customerName: customer.customerName,
          phone: customer.phone,
          address: customer.address,
          paymentMethod: customer.paymentMethod,
          discount: validDiscount,
          notes: customer.notes,
          status: customer.status,
          sellerName: currentUser?.name || '',
          items: cart.map((item) => ({
            productId: item.productId,
            variantId: item.variantId,
            quantity: item.quantity,
            isPersonalized: item.isPersonalized,
            personalization: item.personalization,
          })),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as Order & { message?: string };

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel registrar a venda.');
      }

      // Guarda o cliente para a proxima venda. Depois do pedido registrado,
      // de proposito: falhar aqui nao pode derrubar uma venda ja feita.
      if (documentDigits.length >= 11 && isDocumentValid) {
        await guardarCliente({
          type: customer.customerType,
          document: customer.customerDocument,
          name: customer.customerName.trim(),
          phone: customer.phone.trim(),
          source: clienteSalvo ? clienteSalvo.source : 'pdv-painel',
        });
      }

      onSaleRegistered(data);
      setLastSale(data);
      resetSale();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel registrar a venda.');
    } finally {
      setIsSaving(false);
    }
  };

  // Qual venda esta com o comprovante aberto. Nulo: nenhuma.
  const [comprovanteDe, setComprovanteDe] = useState<Order | null>(null);

  const shareOnWhatsApp = abrirComprovanteNoWhatsApp;

  return (
    <>
      <AnimatePresence mode="wait">
        <motion.div
          key="sales"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          className="space-y-8"
        >
          <section className="glass rounded-[2rem] p-6 lg:p-8">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                  <ShoppingBag size={16} /> Venda direta
                </div>
                <h1 className="text-3xl font-black uppercase tracking-tight">Nova Venda</h1>
                <div className="mt-2 text-xs font-medium text-white/40">
                  Monte o pedido, informe os dados do cliente e feche a venda. O estoque baixa automaticamente.
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 text-right">
                <div className="text-[10px] font-black uppercase tracking-widest text-white/40">Total da venda</div>
                <div className="mt-1 text-3xl font-black text-brand-accent">{currency.format(total)}</div>
                <div className="text-[10px] font-bold uppercase text-white/30">
                  {itemCount} {itemCount === 1 ? 'item' : 'itens'}
                </div>
              </div>
            </div>
          </section>

          <div className="grid gap-6 xl:grid-cols-12">
            {/* Catalogo */}
            <section className="glass rounded-[2rem] p-6 xl:col-span-5">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-sm font-black uppercase tracking-widest text-white/70">Produtos</h2>
                <span className="text-[10px] font-black uppercase tracking-widest text-white/30">
                  {availableProducts.length} disponiveis
                </span>
              </div>

              <div className="relative mb-4">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                <input
                  value={productQuery}
                  onChange={(event) => setProductQuery(event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                  placeholder="Buscar por nome, SKU ou categoria"
                />
              </div>

              <div className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
                {availableProducts.length === 0 && (
                  <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-6 text-center">
                    <div className="text-xs font-black uppercase tracking-widest text-white/35">
                      {products.length === 0 ? 'Nenhum produto cadastrado' : 'Nenhum produto disponivel para esta busca'}
                    </div>
                    {products.length === 0 && (
                      <button
                        type="button"
                        onClick={onGoToProducts}
                        className="mt-3 text-[10px] font-black uppercase tracking-widest text-brand-accent underline"
                      >
                        Cadastrar produto
                      </button>
                    )}
                  </div>
                )}

                {availableProducts.map((product) => {
                  const price = basePriceOf(product);
                  const productTiers = sortedPriceTiers(product.priceTiers);
                  const productVariants = product.variants || [];
                  const hasVariants = productVariants.length > 0;
                  const inCartQuantity = cart
                    .filter((item) => item.productId === product.id)
                    .reduce((total, item) => total + item.quantity, 0);
                  const soldOut = inCartQuantity >= product.stockQuantity;

                  const summary = (
                    <>
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-black/30">
                        {product.mainImageUrl ? (
                          <img src={product.mainImageUrl} alt={product.name} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-white/20">
                            <Package size={18} />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-black uppercase">{product.name}</div>
                        <div className="mt-1 flex flex-wrap gap-2 text-[10px] font-bold uppercase tracking-widest text-white/35">
                          <span>{product.sku}</span>
                          <span>{product.stockQuantity} em estoque</span>
                          {inCartQuantity > 0 && <span className="text-brand-accent">{inCartQuantity} no carrinho</span>}
                        </div>
                        {productTiers.length > 0 && (
                          <div className="mt-1 text-[10px] font-bold uppercase tracking-widest text-brand-accent/70">
                            {productTiers
                              .map((tier) => `${currency.format(tier.unitPrice)} a partir de ${tier.minQuantity} un.`)
                              .join(' - ')}
                          </div>
                        )}
                      </div>
                    </>
                  );

                  // Produto com grade: escolher a cor/tamanho faz parte de adicionar
                  if (hasVariants) {
                    return (
                      <div
                        key={product.id}
                        className="rounded-2xl border border-white/5 bg-white/[0.03] p-3 transition hover:border-brand-accent/30"
                      >
                        <div className="flex items-center gap-3">
                          {summary}
                          <div className="shrink-0 text-right text-xs font-black text-brand-accent">
                            {currency.format(price)}
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-2 border-t border-white/5 pt-3">
                          {productVariants.map((variant) => {
                            const line = cart.find((item) => item.lineId === cartLineId(product.id, variant.id));
                            const variantSoldOut = (line?.quantity || 0) >= variant.stockQuantity;

                            return (
                              <button
                                key={variant.id || variantLabelOf(variant)}
                                type="button"
                                onClick={() => addProduct(product, variant)}
                                disabled={variantSoldOut}
                                title={
                                  variant.priceDelta
                                    ? `Acrescimo de ${currency.format(Number(variant.priceDelta))}`
                                    : undefined
                                }
                                className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-black uppercase tracking-widest text-white/60 transition hover:border-brand-accent/60 hover:text-brand-accent disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <Plus size={12} />
                                {variantLabelOf(variant)}
                                <span className="text-white/30">{variant.stockQuantity}</span>
                                {line && <span className="text-brand-accent">+{line.quantity}</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => addProduct(product)}
                      disabled={soldOut}
                      className="flex w-full items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-3 text-left transition hover:border-brand-accent/40 hover:bg-brand-accent/[0.06] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {summary}
                      <div className="shrink-0 text-right">
                        <div className="text-xs font-black text-brand-accent">{currency.format(price)}</div>
                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] font-black uppercase text-white/30">
                          <Plus size={12} /> Add
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Carrinho + dados do cliente */}
            <section className="glass rounded-[2rem] p-6 xl:col-span-7">
              <form onSubmit={finishSale} className="space-y-6">
                <div>
                  <h2 className="mb-4 text-sm font-black uppercase tracking-widest text-white/70">Itens da venda</h2>

                  {cart.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center text-xs font-black uppercase tracking-widest text-white/30">
                      Selecione produtos ao lado para montar a venda
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {cart.map((item) => (
                        <div key={item.lineId} className="rounded-2xl border border-white/5 bg-white/[0.03] p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-xs font-black uppercase">{item.name}</span>
                                {item.variantLabel && (
                                  <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-white/60">
                                    {item.variantLabel}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-white/35">
                                <span>{item.sku} - {currency.format(item.unitPrice)} / {item.unit}</span>
                                {item.priceDelta !== 0 && (
                                  <span className="text-white/45">
                                    (inclui {item.priceDelta > 0 ? '+' : ''}{currency.format(item.priceDelta)} da variacao)
                                  </span>
                                )}
                                {item.isRetailPrice && (
                                  <span className="rounded-full border border-brand-accent/30 bg-brand-accent/10 px-2 py-0.5 text-[9px] font-black text-brand-accent">
                                    Preco de atacado
                                  </span>
                                )}
                              </div>
                              {(() => {
                                const upcoming = nextPriceTier(item.priceTiers, item.quantity);
                                if (!upcoming || upcoming.unitPrice >= item.unitPrice) return null;

                                return (
                                  <div className="mt-1 text-[10px] font-bold uppercase leading-relaxed text-brand-accent/60">
                                    Faltam {upcoming.minQuantity - item.quantity} un. para o preco de atacado de{' '}
                                    {currency.format(upcoming.unitPrice)}
                                  </div>
                                );
                              })()}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => changeQuantity(item.lineId, item.quantity - 1)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/60 transition hover:border-white/30 hover:text-white"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min="1"
                                max={item.stockQuantity}
                                value={item.quantity}
                                onChange={(event) => changeQuantity(item.lineId, Number(event.target.value))}
                                className="h-8 w-14 rounded-lg border border-white/10 bg-white/5 text-center text-xs font-black text-white outline-none focus:border-brand-accent"
                              />
                              <button
                                type="button"
                                onClick={() => changeQuantity(item.lineId, item.quantity + 1)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/60 transition hover:border-white/30 hover:text-white"
                              >
                                +
                              </button>
                              <div className="w-24 text-right text-sm font-black text-brand-accent">
                                {currency.format(item.unitPrice * item.quantity)}
                              </div>
                              <button
                                type="button"
                                onClick={() => removeItem(item.lineId)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-400/20 bg-red-500/10 text-red-200 transition hover:border-red-400/50"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>

                          <div className="mt-3 border-t border-white/5 pt-3">
                            <label className="flex w-fit cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 transition hover:border-brand-accent/40">
                              <input
                                type="checkbox"
                                checked={item.isPersonalized}
                                onChange={(event) => togglePersonalized(item.lineId, event.target.checked)}
                                className="h-4 w-4 accent-brand-accent"
                              />
                              <span className="text-[10px] font-black uppercase tracking-widest text-white/60">
                                Produto personalizado
                              </span>
                              {item.isPersonalizable && (
                                <span className="text-[9px] font-bold uppercase tracking-widest text-brand-accent/70">
                                  Personalizavel
                                </span>
                              )}
                            </label>

                            {item.isPersonalized && (
                              <input
                                value={item.personalization}
                                onChange={(event) => changePersonalization(item.lineId, event.target.value)}
                                className="mt-2 h-10 w-full rounded-xl border border-brand-accent/20 bg-brand-accent/[0.04] px-3 text-xs font-medium text-white outline-none transition placeholder:text-white/25 focus:border-brand-accent"
                                placeholder="Detalhes da personalizacao: nome, arte, cor..."
                              />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-white/5 pt-6">
                  <h2 className="mb-4 text-sm font-black uppercase tracking-widest text-white/70">Dados do cliente</h2>

                  <div className="mb-4 flex flex-wrap gap-2">
                    {([
                      { value: 'cpf', label: 'Pessoa fisica (CPF)' },
                      { value: 'cnpj', label: 'Pessoa juridica (CNPJ)' },
                    ] as const).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => changeCustomerType(option.value)}
                        className={cn(
                          'flex h-11 items-center gap-2 rounded-xl border px-4 text-[10px] font-black uppercase tracking-widest transition',
                          customer.customerType === option.value
                            ? 'border-brand-accent bg-brand-accent/10 text-brand-accent'
                            : 'border-white/10 text-white/40 hover:border-white/30 hover:text-white/70',
                        )}
                      >
                        {customer.customerType === option.value ? <CheckCircle2 size={14} /> : <User size={14} />}
                        {option.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="space-y-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/40">
                        {isCnpj ? 'Razao social' : 'Nome do cliente'}
                      </span>
                      <input
                        required
                        value={customer.customerName}
                        onChange={(event) => setCustomer((c) => ({ ...c, customerName: event.target.value }))}
                        className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                        placeholder={isCnpj ? 'Razao social da empresa' : 'Nome completo'}
                      />
                    </label>

                    <label className="space-y-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/40">
                        {isCnpj ? 'CNPJ' : 'CPF'} (opcional)
                      </span>
                      <div className="flex gap-2">
                        <input
                          inputMode="numeric"
                          value={customer.customerDocument}
                          onChange={(event) => changeDocument(event.target.value)}
                          onBlur={procurarCliente}
                          className={cn(
                            'h-12 w-full flex-1 rounded-xl border bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20',
                            showDocumentError
                              ? 'border-red-400/60 focus:border-red-400'
                              : isDocumentValid
                                ? 'border-emerald-400/50 focus:border-emerald-400'
                                : 'border-white/10 focus:border-brand-accent',
                          )}
                          placeholder={isCnpj ? '00.000.000/0000-00' : '000.000.000-00'}
                        />

                        {/* So no CNPJ: a Receita nao tem base publica de CPF */}
                        {isCnpj && (
                          <button
                            type="button"
                            onClick={puxarDaReceita}
                            disabled={buscandoCliente || !isDocumentValid}
                            className="h-12 shrink-0 rounded-xl border border-brand-accent/40 bg-brand-accent/10 px-4 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:bg-brand-accent/20 disabled:opacity-40"
                          >
                            {buscandoCliente ? '...' : 'Buscar'}
                          </button>
                        )}
                      </div>

                      {avisoCliente && (
                        <p className="text-[10px] font-bold uppercase leading-relaxed text-brand-accent">
                          {avisoCliente}
                        </p>
                      )}
                      {showDocumentError && (
                        <p className="text-[10px] font-bold uppercase leading-relaxed text-red-200/80">
                          {isCnpj ? 'CNPJ invalido' : 'CPF invalido'}
                        </p>
                      )}
                      {isDocumentValid && (
                        <p className="text-[10px] font-bold uppercase leading-relaxed text-emerald-200/70">
                          {isCnpj ? 'CNPJ valido' : 'CPF valido'}
                        </p>
                      )}
                    </label>
                    <label className="space-y-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Telefone / WhatsApp</span>
                      <input
                        required
                        value={customer.phone}
                        onChange={(event) => setCustomer((c) => ({ ...c, phone: event.target.value }))}
                        className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                        placeholder="(51) 99999-9999"
                      />
                    </label>
                    <label className="space-y-2 md:col-span-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Endereco de entrega (opcional)</span>
                      <input
                        value={customer.address}
                        onChange={(event) => setCustomer((c) => ({ ...c, address: event.target.value }))}
                        className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                        placeholder="Rua, numero, bairro, cidade"
                      />
                    </label>
                  </div>
                </div>

                <div className="border-t border-white/5 pt-6">
                  <h2 className="mb-4 text-sm font-black uppercase tracking-widest text-white/70">Pagamento</h2>
                  <div className="grid gap-4 md:grid-cols-3">
                    <label className="space-y-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Forma de pagamento</span>
                      <select
                        value={customer.paymentMethod}
                        onChange={(event) => setCustomer((c) => ({ ...c, paymentMethod: event.target.value }))}
                        className="h-12 w-full rounded-xl border border-white/10 bg-[#07111d] px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                      >
                        {formasDePagamento.map((method) => (
                          <option key={method} value={method}>
                            {method}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Desconto (R$)</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={customer.discount}
                        onChange={(event) => setCustomer((c) => ({ ...c, discount: event.target.value }))}
                        className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                        placeholder="0,00"
                      />
                    </label>
                    <label className="space-y-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Situacao</span>
                      <select
                        value={customer.status}
                        onChange={(event) => setCustomer((c) => ({ ...c, status: event.target.value as Order['status'] }))}
                        className="h-12 w-full rounded-xl border border-white/10 bg-[#07111d] px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                      >
                        <option value="pending">Pendente</option>
                        <option value="paid">Pago</option>
                        <option value="delivered">Entregue</option>
                      </select>
                    </label>
                    <label className="space-y-2 md:col-span-3">
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Observacoes (opcional)</span>
                      <textarea
                        value={customer.notes}
                        onChange={(event) => setCustomer((c) => ({ ...c, notes: event.target.value }))}
                        className="min-h-20 w-full resize-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-medium text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                        placeholder="Prazo de entrega, detalhes combinados com o cliente..."
                      />
                    </label>
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                  <div className="flex items-center justify-between text-xs font-bold uppercase tracking-widest text-white/50">
                    <span>Subtotal</span>
                    <span>{currency.format(subtotal)}</span>
                  </div>
                  {validDiscount > 0 && (
                    <div className="mt-2 flex items-center justify-between text-xs font-bold uppercase tracking-widest text-red-200/70">
                      <span>Desconto</span>
                      <span>- {currency.format(validDiscount)}</span>
                    </div>
                  )}
                  <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
                    <span className="text-sm font-black uppercase tracking-widest">Total</span>
                    <span className="text-2xl font-black text-brand-accent">{currency.format(total)}</span>
                  </div>
                </div>

                {message && (
                  <div className="rounded-xl border border-brand-accent/20 bg-brand-accent/[0.06] px-4 py-3 text-xs font-bold uppercase leading-relaxed text-white/60">
                    {message}
                  </div>
                )}

                <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
                  <AdminButton type="button" variant="outline" className="h-12" onClick={resetSale} disabled={isSaving}>
                    <X size={16} />
                    Limpar venda
                  </AdminButton>
                  <AdminButton type="submit" className="h-12" disabled={isSaving || cart.length === 0}>
                    <CheckCircle2 size={16} />
                    {isSaving ? 'Registrando' : 'Fechar venda'}
                  </AdminButton>
                </div>
              </form>
            </section>
          </div>

          {/* Ultimas vendas diretas */}
          <section className="glass rounded-[2rem] p-6 lg:p-8">
            <h2 className="mb-5 text-sm font-black uppercase tracking-widest text-white/70">Ultimas vendas do painel</h2>

            {recentSales.length === 0 ? (
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-6 text-center text-xs font-black uppercase tracking-widest text-white/30">
                Nenhuma venda registrada pelo painel ainda
              </div>
            ) : (
              <div className="space-y-3">
                {recentSales.map((order) => (
                  <div
                    key={order.id}
                    className="grid gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-4 md:grid-cols-[1fr_auto] md:items-center"
                  >
                    <div>
                      <div className="text-sm font-black uppercase">{order.customerName}</div>
                      <div className="mt-1 flex flex-wrap gap-2 text-[10px] font-bold uppercase tracking-widest text-white/35">
                        <span>{new Date(order.createdAt).toLocaleString('pt-BR')}</span>
                        {order.customerDocument && (
                          <span>
                            {order.customerType === 'cnpj' ? 'CNPJ' : 'CPF'} {order.customerDocument}
                          </span>
                        )}
                        <span>{order.items.length} {order.items.length === 1 ? 'item' : 'itens'}</span>
                        {order.paymentMethod && <span>{order.paymentMethod}</span>}
                        {(order.items as OrderItem[]).some((item) => item.isPersonalized) && (
                          <span className="text-brand-accent">Personalizado</span>
                        )}
                        {order.sellerName && <span>Vendedor: {order.sellerName}</span>}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 md:justify-end">
                      <span className="rounded-full border border-white/10 px-3 py-1 text-[10px] font-black uppercase text-white/40">
                        {statusLabels[order.status]}
                      </span>
                      <span className="text-sm font-black text-brand-accent">{currency.format(order.total)}</span>
                      <button
                        type="button"
                        onClick={() => setComprovanteDe(order)}
                        className="flex h-9 items-center gap-2 rounded-xl border border-white/10 px-3 text-[10px] font-black uppercase tracking-widest text-white/50 transition hover:border-white/30 hover:text-white"
                      >
                        <FileText size={14} />
                        Comprovante
                      </button>
                      <button
                        type="button"
                        onClick={() => shareOnWhatsApp(order)}
                        className="flex h-9 items-center gap-2 rounded-xl border border-brand-accent/25 bg-brand-accent/10 px-3 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:border-brand-accent/60"
                      >
                        <Send size={14} />
                        WhatsApp
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </motion.div>
      </AnimatePresence>

      {/* Comprovante: o mesmo documento que a lista de pedidos abre. */}
      <ComprovanteDaVenda pedido={comprovanteDe} aoFechar={() => setComprovanteDe(null)} aoAvisar={setMessage} />

      {/* Confirmacao da venda */}
      <Presence>
        {lastSale && (
          <motion.div
            className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 px-4 py-8 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.section
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              className="glass w-full max-w-md rounded-[2rem] border border-brand-accent/20 p-6"
            >
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-accent/15 text-brand-accent">
                <CheckCircle2 size={22} />
              </div>
              <div className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">Venda registrada</div>
              <h3 className="text-2xl font-black uppercase tracking-tight">{currency.format(lastSale.total)}</h3>
              <p className="mt-3 text-sm font-medium leading-relaxed text-white/45">
                Venda para <span className="font-black text-white">{lastSale.customerName}</span> registrada com sucesso.
                O estoque dos produtos ja foi atualizado.
              </p>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => shareOnWhatsApp(lastSale)}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl border border-brand-accent/25 bg-brand-accent/10 px-4 text-xs font-black uppercase tracking-widest text-brand-accent transition hover:border-brand-accent/60"
                >
                  <Send size={16} />
                  Enviar
                </button>
                <button
                  type="button"
                  onClick={() => setLastSale(null)}
                  className="flex h-12 items-center justify-center rounded-xl bg-brand-accent px-4 text-xs font-black uppercase tracking-widest text-brand-bg transition hover:bg-brand-accent/90"
                >
                  Nova venda
                </button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </Presence>
    </>
  );
}

const taxScopeLabels: Record<TaxRule['scope'], string> = {
  all: 'Todos os produtos',
  category: 'Categoria',
  ncm: 'NCM',
  origin: 'Origem',
};

const taxRegimeLabels: Record<TaxSettings['regime'], string> = {
  simples: 'Simples Nacional',
  presumido: 'Lucro Presumido',
  real: 'Lucro Real',
};

type TaxRuleForm = {
  name: string;
  acronym: string;
  rate: string;
  scope: TaxRule['scope'];
  scopeValue: string;
  isActive: boolean;
  validFrom: string;
  validUntil: string;
  notes: string;
};

const emptyTaxRuleForm: TaxRuleForm = {
  name: '',
  acronym: '',
  rate: '',
  scope: 'all',
  scopeValue: '',
  isActive: true,
  validFrom: '',
  validUntil: '',
  notes: '',
};

const dateToInput = (value?: string | null) => (value ? String(value).slice(0, 10) : '');

// Area tecnica do suporte: a lista de impostos e livre, para acompanhar as
// mudancas da legislacao sem precisar de alteracao no sistema.
const orderStatusFlow: Order['status'][] = ['em_analise', 'pending', 'paid', 'shipped', 'delivered', 'cancelled'];

const orderStatusStyles: Record<Order['status'], string> = {
  // Roxo: nao e erro nem sucesso, e espera por decisao de alguem.
  em_analise: 'border-violet-400/40 bg-violet-500/15 text-violet-200',
  pending: 'border-amber-400/30 bg-amber-500/10 text-amber-200',
  paid: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200',
  shipped: 'border-sky-400/30 bg-sky-500/10 text-sky-200',
  delivered: 'border-brand-accent/30 bg-brand-accent/10 text-brand-accent',
  cancelled: 'border-red-400/30 bg-red-500/10 text-red-200',
};

const orderChannelLabels: Record<string, string> = {
  direct: 'Painel',
  site: 'Loja',
};

// Gestao dos pedidos que entram pelo PDV e pela loja: acompanhar, mudar o
// status e enxergar o que precisa ser separado.
/** Extensoes que o navegador mostra como imagem; o resto vira icone. */
function ehImagemDeArte(url: string) {
  return /\.(png|jpe?g|webp|gif|avif)$/i.test(url);
}

/** Ultimo pedaco da URL, que e o nome com que o arquivo foi gravado. */
function nomeDoArquivo(url: string) {
  return decodeURIComponent(url.split('/').pop() || url);
}

/**
 * Artes de um pedido, uma por item que tenha arquivo.
 *
 * O mesmo arquivo pode repetir quando a pessoa aplica a mesma arte em varios
 * itens, entao a lista e deduplicada pela URL.
 */
function artesDoPedido(items: Order['items']) {
  const porUrl = new Map<string, { url: string; item: string; textos: string[] }>();

  items.forEach((item) => {
    const url = (item as OrderItem).artworkUrl;
    if (!url) return;
    if (!porUrl.has(url)) porUrl.set(url, { url, item: item.name, textos: [] });

    // O texto que o cliente escreveu junto com a arte vai no mesmo cartao:
    // quem grava precisa dos dois lado a lado.
    const texto = String((item as OrderItem).personalization || '').trim();
    const arte = porUrl.get(url)!;
    if (texto && !arte.textos.includes(texto)) arte.textos.push(texto);
  });

  return [...porUrl.values()];
}

const situacaoDaNota: Record<NonNullable<Order['invoiceStatus']>, { texto: string; classe: string }> = {
  none: { texto: 'Nao faturado', classe: 'text-white/45' },
  pending: { texto: 'Nao faturado - falta dado ou configuracao', classe: 'text-amber-300' },
  processing: { texto: 'Em processamento na SEFAZ', classe: 'text-sky-300' },
  authorized: { texto: 'Faturado - nota autorizada', classe: 'text-emerald-300' },
  rejected: { texto: 'Nota rejeitada', classe: 'text-red-300' },
  cancelled: { texto: 'Nota cancelada', classe: 'text-white/45' },
  error: { texto: 'Falha ao emitir', classe: 'text-red-300' },
};

const ENDERECO_VAZIO: EnderecoDaNota = {
  postalCode: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  uf: '',
};

/**
 * Nota fiscal de um pedido da loja: situacao e as acoes possiveis.
 *
 * Gerar aparece para pedido pago sem nota viva (nunca emitida, rejeitada,
 * com falha ou cancelada). Baixar, com nota autorizada. Cancelar, so para
 * administrador. A NF-e exige o endereco em partes, que o checkout ainda
 * nao separa: quando falta, o formulario aparece antes do botao.
 */
function NotaFiscalDoPedido({
  order,
  podeCancelar,
  onOrderUpdated,
}: {
  order: Order;
  podeCancelar: boolean;
  onOrderUpdated: (order: Order) => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [recado, setRecado] = useState('');
  const [endereco, setEndereco] = useState<EnderecoDaNota>(() => ({ ...ENDERECO_VAZIO, ...(order.enderecoDaNota || {}) }));
  const [mostrarEndereco, setMostrarEndereco] = useState(false);

  const situacao = order.invoiceStatus || 'none';
  const pago =
    order.paymentStatus === 'paid' || ['paid', 'shipped', 'delivered'].includes(order.status);
  const faltaEndereco = (['street', 'number', 'district', 'city', 'uf', 'postalCode'] as const).some(
    (campo) => !String(order.enderecoDaNota?.[campo] || '').trim(),
  );
  const podeGerar = pago && order.status !== 'cancelled' && !['authorized', 'processing'].includes(situacao);
  const temArquivo = order.hasInvoice && ['authorized', 'cancelled'].includes(situacao);

  const rodar = async (acao: () => Promise<Order & { message?: string }>) => {
    setOcupado(true);
    setRecado('');

    try {
      const resposta = await acao();
      onOrderUpdated(resposta);
      setRecado(resposta.message || '');
      if (resposta.invoiceStatus && resposta.invoiceStatus !== 'pending') setMostrarEndereco(false);
    } catch (e) {
      setRecado(e instanceof Error ? e.message : 'Nao foi possivel concluir.');
    } finally {
      setOcupado(false);
    }
  };

  const gerar = (novaNota = false) =>
    rodar(async () => {
      // O 422 traz o pedido atualizado e o motivo: a situacao muda na tela
      // mesmo quando a nota nao sai.
      const response = await fetch(`/api/orders/${order.id}/nota-fiscal/gerar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({
          ...(mostrarEndereco || faltaEndereco ? { endereco } : {}),
          ...(novaNota ? { novaNota } : {}),
        }),
      });
      const dados = (await response.json().catch(() => ({}))) as Order & { message?: string; faltaEndereco?: boolean };

      if (response.status === 422 && dados.id) {
        if (dados.faltaEndereco) setMostrarEndereco(true);
        onOrderUpdated(dados);
        throw new Error(dados.message || 'A nota nao foi emitida.');
      }

      if (!response.ok) throw new Error(dados.message || 'Nao foi possivel gerar a nota.');
      return dados;
    });

  const atualizar = () => rodar(() => apiCargos(`/api/orders/${order.id}/nota-fiscal`));

  const cancelar = () => {
    const motivo = window.prompt('Motivo do cancelamento da nota (de 15 a 255 caracteres):', '');
    if (motivo === null) return;

    rodar(() =>
      apiCargos(`/api/orders/${order.id}/nota-fiscal/cancelar`, {
        method: 'POST',
        body: JSON.stringify({ motivo }),
      }),
    );
  };

  const baixar = async (formato: 'pdf' | 'xml') => {
    setOcupado(true);
    setRecado('');

    try {
      const response = await fetch(`/api/orders/${order.id}/nota-fiscal/download?formato=${formato}`, {
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      });

      if (!response.ok) {
        const dados = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(dados.message || 'Nao foi possivel baixar a nota.');
      }

      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `nota-${order.reference || order.id}.${formato}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      setRecado(e instanceof Error ? e.message : 'Nao foi possivel baixar a nota.');
    } finally {
      setOcupado(false);
    }
  };

  const campo = (chave: keyof EnderecoDaNota, rotulo: string, classe = '') => (
    <label className={cn('flex flex-col gap-1', classe)}>
      <span className={fieldLabelClass}>{rotulo}</span>
      <input
        className={inputClass}
        value={endereco[chave]}
        maxLength={chave === 'uf' ? 2 : chave === 'postalCode' ? 9 : 100}
        onChange={(event) => setEndereco((atual) => ({ ...atual, [chave]: event.target.value }))}
      />
    </label>
  );

  return (
    <div className="mt-4 rounded-2xl border border-white/5 bg-white/[0.02] p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-widest text-white/35">Nota fiscal</p>
          <p className={cn('mt-1 text-xs font-bold', situacaoDaNota[situacao].classe)}>
            {situacaoDaNota[situacao].texto}
          </p>
          {!pago && <p className="mt-1 text-[10px] uppercase tracking-widest text-white/30">Sai depois do pagamento</p>}
        </div>

        {podeGerar && (
          <AdminButton type="button" disabled={ocupado} onClick={() => gerar()}>
            <FileText size={14} />
            {ocupado ? 'Gerando' : situacao === 'none' || situacao === 'pending' ? 'Gerar nota' : 'Gerar novamente'}
          </AdminButton>
        )}

        {/* "Gerar novamente" reenvia a MESMA nota (corrige dado). Quando a
            rejeicao e da numeracao (206 inutilizada, 539 duplicidade), a
            mesma nota repetiria o numero: aqui sai uma nota nova. */}
        {podeGerar && order.hasInvoice && ['rejected', 'error'].includes(situacao) && (
          <AdminButton
            type="button"
            variant="outline"
            disabled={ocupado}
            onClick={() => {
              if (window.confirm('Descartar a nota rejeitada e criar uma nota nova, com numero novo?')) gerar(true);
            }}
          >
            <Plus size={14} />
            Descartar e criar nova
          </AdminButton>
        )}

        {order.hasInvoice && situacao !== 'none' && (
          <AdminButton type="button" variant="outline" disabled={ocupado} onClick={atualizar}>
            <RefreshCw size={14} />
            Atualizar situacao
          </AdminButton>
        )}

        {temArquivo && (
          <>
            <AdminButton type="button" variant="outline" disabled={ocupado} onClick={() => baixar('pdf')}>
              <Download size={14} />
              PDF
            </AdminButton>
            <AdminButton type="button" variant="outline" disabled={ocupado} onClick={() => baixar('xml')}>
              <Download size={14} />
              XML
            </AdminButton>
          </>
        )}

        {situacao === 'authorized' && (
          <AdminButton
            type="button"
            variant="outline"
            disabled={ocupado}
            onClick={() => rodar(() => apiCargos(`/api/orders/${order.id}/nota-fiscal/reenviar`, { method: 'POST' }))}
          >
            <Send size={14} />
            Reenviar ao cliente
          </AdminButton>
        )}

        {podeCancelar && situacao === 'authorized' && (
          <AdminButton
            type="button"
            variant="outline"
            disabled={ocupado}
            onClick={cancelar}
            className="border-red-400/30 text-red-300 hover:border-red-400"
          >
            <X size={14} />
            Cancelar nota
          </AdminButton>
        )}
      </div>

      {podeGerar && (faltaEndereco || mostrarEndereco) && (
        <div className="mt-4 border-t border-white/5 pt-4">
          <p className={hintClass}>
            A NF-e exige o endereco em partes. Confira com o endereco do pedido ({order.address}) e complete antes de gerar.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-6">
            {campo('street', 'Logradouro', 'sm:col-span-4')}
            {campo('number', 'Numero', 'sm:col-span-2')}
            {campo('complement', 'Complemento', 'sm:col-span-2')}
            {campo('district', 'Bairro', 'sm:col-span-2')}
            {campo('postalCode', 'CEP', 'sm:col-span-2')}
            {campo('city', 'Cidade', 'sm:col-span-4')}
            {campo('uf', 'UF', 'sm:col-span-2')}
          </div>
        </div>
      )}

      {recado && (
        <p className="mt-3 rounded-xl border border-brand-accent/25 bg-brand-accent/[0.07] px-3 py-2 text-xs font-bold leading-relaxed text-brand-accent">
          {recado}
        </p>
      )}
    </div>
  );
}

function OrderManagement({
  orders,
  currentUser,
  onOrderUpdated,
  onProductsChanged,
}: {
  orders: Order[];
  currentUser: AdminUser | null;
  onOrderUpdated: (order: Order) => void;
  onProductsChanged: () => void;
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Order['status']>('all');
  const [channelFilter, setChannelFilter] = useState<'all' | 'direct' | 'site'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  // Qual pedido esta com o comprovante aberto. Nulo: nenhum.
  const [comprovanteDe, setComprovanteDe] = useState<Order | null>(null);
  // O resultado da ultima aprovacao/cobranca, preso ao pedido em que
  // aconteceu. O aviso geral fica no topo da tela, longe demais de quem
  // acabou de clicar num botao la embaixo da lista.
  const [resultadoDaCobranca, setResultadoDaCobranca] = useState<{ orderId: string; texto: string } | null>(null);

  const canCancel = currentUser?.role === 'admin';

  const visibleOrders = useMemo(() => {
    const text = query.trim().toLowerCase();

    return orders.filter((order) => {
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (channelFilter !== 'all' && (order.channel || 'site') !== channelFilter) return false;
      if (!text) return true;

      return [order.customerName, order.phone, order.customerDocument, order.sellerName]
        .some((field) => String(field || '').toLowerCase().includes(text));
    });
  }, [orders, query, statusFilter, channelFilter]);

  const totals = useMemo(() => {
    // Apenas pedidos realmente faturados (pagos, enviados ou entregues)
    const faturado = visibleOrders
      .filter((order) => ['paid', 'shipped', 'delivered'].includes(order.status))
      .reduce((sum, order) => sum + Number(order.total || 0), 0);

    return {
      faturado,
      pendentes: orders.filter((order) => order.status === 'pending').length,
      aEnviar: orders.filter((order) => order.status === 'paid').length,
      cancelados: orders.filter((order) => order.status === 'cancelled').length,
    };
  }, [visibleOrders, orders]);

  /**
   * Libera a venda em analise e manda a cobranca ao comprador.
   *
   * As duas coisas num botao so porque, para quem opera, sao uma coisa so:
   * aprovar uma venda no boleto sem o boleto chegar ao cliente nao resolve
   * nada. O servidor faz os dois passos e conta o que deu certo em cada um.
   */
  const aprovarVenda = async (order: Order) => {
    setUpdatingId(order.id);
    setMessage('');

    try {
      const resposta = await apiCargos<Order & { aprovacao?: { message: string } }>(
        `/api/orders/${order.id}/aprovar`,
        { method: 'POST' },
      );

      onOrderUpdated(resposta);
      onProductsChanged();
      const texto = resposta.aprovacao?.message || 'Venda liberada.';
      setMessage(texto);
      setResultadoDaCobranca({ orderId: order.id, texto });
    } catch (e) {
      const texto = e instanceof Error ? e.message : 'Nao foi possivel liberar a venda.';
      setMessage(texto);
      setResultadoDaCobranca({ orderId: order.id, texto });
    } finally {
      setUpdatingId(null);
    }
  };

  /** Reenvia a cobranca que ja existe, ou gera se a aprovacao falhou nisso. */
  const reenviarCobranca = async (order: Order) => {
    setUpdatingId(order.id);
    setMessage('');

    try {
      const resposta = await apiCargos<Order & { aprovacao?: { message: string } }>(
        `/api/orders/${order.id}/cobranca`,
        { method: 'POST' },
      );

      onOrderUpdated(resposta);
      const texto = resposta.aprovacao?.message || 'Cobranca enviada.';
      setMessage(texto);
      setResultadoDaCobranca({ orderId: order.id, texto });
    } catch (e) {
      const texto = e instanceof Error ? e.message : 'Nao foi possivel enviar a cobranca.';
      setMessage(texto);
      setResultadoDaCobranca({ orderId: order.id, texto });
    } finally {
      setUpdatingId(null);
    }
  };

  const changeStatus = async (order: Order, status: Order['status']) => {
    setUpdatingId(order.id);
    setMessage('');

    try {
      const response = await fetch(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({ status }),
      });
      const data = (await response.json().catch(() => ({}))) as Order & { message?: string };

      if (!response.ok) throw new Error(data.message || 'Nao foi possivel atualizar o pedido.');

      onOrderUpdated(data);
      // Cancelar devolve estoque e reabrir baixa de novo: a lista de produtos muda
      onProductsChanged();
      setMessage(`Pedido de ${data.customerName} marcado como ${statusLabels[data.status]}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel atualizar o pedido.');
    } finally {
      setUpdatingId(null);
    }
  };

  const itemsOf = (order: Order) => (order.items || []) as OrderItem[];

  return (
    <motion.div key="orders" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
      <section className="glass rounded-[2rem] p-6 lg:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
              <ShoppingCart size={16} /> Operacao
            </div>
            <h1 className="text-3xl font-black uppercase tracking-tight">Pedidos</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/45">
              Tudo que foi vendido pelo painel e pela loja. Mude o status conforme separa, envia e entrega.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-center md:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <div className="text-[9px] font-black uppercase tracking-widest text-white/40">Faturado</div>
              <div className="mt-1 text-lg font-black text-brand-accent">{currency.format(totals.faturado)}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <div className="text-[9px] font-black uppercase tracking-widest text-white/40">Pendentes</div>
              <div className="mt-1 text-lg font-black text-amber-200">{totals.pendentes}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <div className="text-[9px] font-black uppercase tracking-widest text-white/40">A enviar</div>
              <div className="mt-1 text-lg font-black text-emerald-200">{totals.aEnviar}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <div className="text-[9px] font-black uppercase tracking-widest text-white/40">Cancelados</div>
              <div className="mt-1 text-lg font-black text-red-300">{totals.cancelados}</div>
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-3 border-t border-white/5 pt-5 md:grid-cols-12">
          <div className="relative md:col-span-6">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={cn(inputClass, 'pl-10')}
              placeholder="Buscar por cliente, telefone, documento ou vendedor"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
            className={cn(selectClass, 'md:col-span-3')}
          >
            <option value="all">Todos os status</option>
            {orderStatusFlow.map((status) => (
              <option key={status} value={status}>
                {statusLabels[status]}
              </option>
            ))}
          </select>

          <select
            value={channelFilter}
            onChange={(event) => setChannelFilter(event.target.value as typeof channelFilter)}
            className={cn(selectClass, 'md:col-span-3')}
          >
            <option value="all">Painel e loja</option>
            <option value="direct">Somente painel</option>
            <option value="site">Somente loja</option>
          </select>
        </div>

        {message && (
          <div className="mt-4 rounded-xl border border-brand-accent/20 bg-brand-accent/[0.06] px-4 py-3 text-xs font-bold uppercase leading-relaxed text-white/60">
            {message}
          </div>
        )}
      </section>

      <section className="space-y-3">
        {visibleOrders.length === 0 ? (
          <div className="glass rounded-[2rem] p-10 text-center text-xs font-black uppercase tracking-widest text-white/30">
            {orders.length === 0 ? 'Nenhum pedido registrado ainda' : 'Nenhum pedido para estes filtros'}
          </div>
        ) : (
          visibleOrders.map((order) => {
            const items = itemsOf(order);
            const artes = artesDoPedido(items);
            const isOpen = expandedId === order.id;

            return (
              <div key={order.id} className="glass rounded-2xl p-5">
                <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black uppercase">{order.customerName}</span>
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-widest',
                          orderStatusStyles[order.status],
                        )}
                      >
                        {statusLabels[order.status]}
                      </span>
                      <span className="rounded-full border border-white/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-white/40">
                        {orderChannelLabels[order.channel || 'site'] || 'Loja'}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-bold uppercase tracking-widest text-white/35">
                      <span>{new Date(order.createdAt).toLocaleString('pt-BR')}</span>
                      <span>{items.length} {items.length === 1 ? 'item' : 'itens'}</span>
                      {order.phone && <span>{order.phone}</span>}
                      {order.customerDocument && (
                        <span>{order.customerType === 'cnpj' ? 'CNPJ' : 'CPF'} {order.customerDocument}</span>
                      )}
                      {order.paymentMethod && <span>{formaDePagamento(order)}</span>}
                      {order.sellerName && <span>Vendedor: {order.sellerName}</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 md:justify-end">
                    <span className="text-lg font-black text-brand-accent">{currency.format(Number(order.total))}</span>
                    <button
                      type="button"
                      onClick={() => setComprovanteDe(order)}
                      className="flex h-9 items-center gap-2 rounded-xl border border-white/10 px-3 text-[10px] font-black uppercase tracking-widest text-white/50 transition hover:border-white/30 hover:text-white"
                    >
                      <FileText size={14} />
                      Comprovante
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : order.id)}
                      className="flex h-9 items-center gap-2 rounded-xl border border-white/10 px-3 text-[10px] font-black uppercase tracking-widest text-white/50 transition hover:border-white/30 hover:text-white"
                    >
                      {isOpen ? 'Fechar' : 'Detalhes'}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="mt-4 space-y-4 border-t border-white/5 pt-4">
                    <div className="space-y-2">
                      {items.map((item, index) => (
                        <div
                          key={`${order.id}-${index}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-black uppercase">
                              <span>{item.quantity}x {item.name}</span>
                              {item.variantLabel && (
                                <span className="rounded-full border border-white/15 px-2 py-0.5 text-[9px] text-white/60">
                                  {item.variantLabel}
                                </span>
                              )}
                              {item.priceType === 'retail' && (
                                <span className="rounded-full border border-brand-accent/30 px-2 py-0.5 text-[9px] text-brand-accent">
                                  Atacado
                                </span>
                              )}
                            </div>
                            {/* O texto aparece sempre que o cliente escreveu
                                algum. O pedido da loja nao grava
                                isPersonalized, e antes o texto dele sumia:
                                so a arte aparecia. */}
                            {textoDaPersonalizacao(item as OrderItem) && (
                              <div className="mt-1 text-[10px] font-bold uppercase tracking-widest text-brand-accent/70">
                                Personalizado: {textoDaPersonalizacao(item as OrderItem)}
                              </div>
                            )}
                          </div>
                          <span className="text-xs font-black text-white/70">
                            {currency.format(Number(item.lineTotal ?? 0))}
                          </span>
                        </div>
                      ))}
                    </div>

                    {artes.length > 0 && (
                      <div className="rounded-2xl border border-brand-accent/25 bg-brand-accent/5 p-4">
                        <h4 className="text-[10px] font-black uppercase tracking-widest text-brand-accent">
                          {artes.length === 1 ? 'Arte enviada' : `Artes enviadas (${artes.length})`}
                        </h4>

                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          {artes.map((arte) => (
                            <div
                              key={arte.url}
                              className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3"
                            >
                              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-black/30">
                                {ehImagemDeArte(arte.url) ? (
                                  <img
                                    src={arte.url}
                                    alt={`Arte enviada para ${arte.item}`}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center text-white/40">
                                    <FileText size={20} />
                                  </div>
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[11px] font-black uppercase">{arte.item}</p>
                                <p className="truncate text-[10px] font-bold text-white/35">{nomeDoArquivo(arte.url)}</p>
                                {arte.textos.map((texto) => (
                                  <p
                                    key={texto}
                                    className="mt-1 whitespace-pre-wrap break-words text-[11px] font-bold text-brand-accent"
                                  >
                                    Texto: {texto}
                                  </p>
                                ))}
                              </div>

                              <a
                                href={arte.url}
                                download
                                className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-brand-accent/40 px-3 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:bg-brand-accent/10"
                              >
                                <Download size={14} /> Baixar
                              </a>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {(order.address || order.notes || order.frete || Number(order.discount) > 0) && (
                      <div className="grid gap-2 text-xs font-medium leading-relaxed text-white/45">
                        {order.address && <div>Entrega: {order.address}</div>}
                        {/* Quem prepara o pacote precisa saber por qual
                            transportadora ele sai e o prazo prometido. */}
                        {order.deliveryMethod === 'pickup' && (
                          <div className="font-bold text-brand-accent">Retirada no balcao</div>
                        )}
                        {order.deliveryMethod !== 'pickup' && order.frete && (
                          <div className="flex flex-wrap items-center gap-x-2 text-brand-accent/80">
                            <Truck size={13} aria-hidden="true" />
                            <span className="font-bold">
                              {order.frete.empresa} {order.frete.servico}
                            </span>
                            <span>{currency.format(order.frete.preco)}</span>
                            {order.frete.prazoEmDias ? (
                              <span className="text-white/35">
                                · {order.frete.prazoEmDias} dia(s) util(eis)
                              </span>
                            ) : null}
                          </div>
                        )}
                        {Number(order.discount) > 0 && <div>Desconto: {currency.format(Number(order.discount))}</div>}

                        {/* O recado do cliente em destaque, e nao mais numa
                            linha igual as outras.
                            Quem produz precisa ver isto antes de comecar: um
                            pedido de cor, um prazo, um ponto de entrega. Perdido
                            entre desconto e frete, passava batido - e o erro so
                            aparecia com a peca pronta.
                            `whitespace-pre-line` guarda as quebras que a pessoa
                            digitou no checkout. */}
                        {order.notes && (
                          <div className="mt-2 rounded-xl border border-amber-300/25 bg-amber-400/[0.07] px-3 py-2">
                            <div className="mb-1 flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-amber-200/70">
                              <MessageSquare size={11} aria-hidden="true" /> Recado do cliente
                            </div>
                            <p className="whitespace-pre-line text-xs font-bold leading-relaxed text-amber-50">
                              {order.notes}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* A venda em analise tem um caminho so que importa:
                        liberar e cobrar. Ele vem antes e sozinho, para nao
                        se perder no meio dos botoes de mudar status. */}
                    {order.status === 'em_analise' && currentUser?.role === 'admin' && (
                      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-violet-400/25 bg-violet-500/[0.07] p-4">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-black uppercase tracking-widest text-violet-200">
                            Venda em analise
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-white/45">
                            Liberar gera {String(order.paymentMethod || '').toLowerCase().includes('boleto') ? 'o boleto' : 'a cobranca'}{' '}
                            e manda ao comprador pelo WhatsApp e pelo email cadastrado.
                          </p>
                        </div>

                        <AdminButton
                          type="button"
                          disabled={updatingId === order.id}
                          onClick={() => aprovarVenda(order)}
                        >
                          <CheckCircle2 size={16} />
                          {updatingId === order.id ? 'Liberando' : 'Aprovar e enviar cobranca'}
                        </AdminButton>
                      </div>
                    )}

                    {/* Cobranca ja gerada: o link fica a mao, e da para
                        reenviar quando o cliente perde a mensagem. */}
                    {/* Aparece para venda do balcao que ainda pode ser
                        cobrada: ja tem cobranca, ou foi fechada numa forma
                        que gera uma (boleto, PIX, link). Venda paga em
                        dinheiro no balcao nao precisa deste bloco. */}
                    {order.channel === 'direct' &&
                      !['em_analise', 'cancelled', 'delivered'].includes(order.status) &&
                      (order.paymentUrl ||
                        /boleto|pix|link/i.test(String(order.paymentMethod || ''))) && (
                      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.02] p-4">
                        <div className="min-w-0 flex-1">
                          <p className="text-[10px] font-black uppercase tracking-widest text-white/35">Cobranca</p>
                          {order.paymentUrl ? (
                            <a
                              href={order.paymentUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-1 block truncate text-xs font-bold text-brand-accent underline"
                            >
                              {order.paymentUrl}
                            </a>
                          ) : (
                            <p className="mt-1 text-xs text-white/40">Ainda nao gerada.</p>
                          )}
                          {order.paymentSentAt && (
                            <p className="mt-1 text-[10px] uppercase tracking-widest text-white/30">
                              Enviada por {order.paymentSentTo} em{' '}
                              {new Date(order.paymentSentAt).toLocaleString('pt-BR')}
                            </p>
                          )}
                        </div>

                        <AdminButton
                          type="button"
                          variant="outline"
                          disabled={updatingId === order.id}
                          onClick={() => reenviarCobranca(order)}
                        >
                          <Send size={14} />
                          {order.paymentUrl ? 'Reenviar' : 'Gerar e enviar'}
                        </AdminButton>
                      </div>
                    )}

                    {order.channel === 'site' && (
                      <NotaFiscalDoPedido
                        order={order}
                        podeCancelar={currentUser?.role === 'admin'}
                        onOrderUpdated={onOrderUpdated}
                      />
                    )}

                    {resultadoDaCobranca?.orderId === order.id && (
                      <p className="mt-4 rounded-2xl border border-brand-accent/25 bg-brand-accent/[0.07] px-4 py-3 text-xs font-bold leading-relaxed text-brand-accent">
                        {resultadoDaCobranca.texto}
                      </p>
                    )}

                    <div className="mt-4 flex flex-wrap gap-2 border-t border-white/5 pt-4">
                      <span className="mr-1 self-center text-[10px] font-black uppercase tracking-widest text-white/35">
                        {order.status === 'em_analise' ? 'Ou mudar para:' : 'Mudar para:'}
                      </span>

                      {/* Venda no boleto do vendedor externo espera aval. Quem
                          vendeu nao aprova a propria venda - o servidor tambem
                          recusa, e aqui o botao nem aparece, para ninguem
                          tentar e levar um erro na cara. */}
                      {order.status === 'em_analise' && currentUser?.role !== 'admin' && (
                        <span className="self-center text-[10px] font-bold uppercase tracking-wider text-violet-200/70">
                          Aguardando um administrador
                        </span>
                      )}

                      {(order.status !== 'em_analise' || currentUser?.role === 'admin') &&
                        orderStatusFlow
                        .filter((status) => status !== order.status)
                        // "Em analise" e so de entrada: quem sai dela vai para
                        // pago ou cancelado, e quem entra e a regra do boleto.
                        .filter((status) => status !== 'em_analise')
                        .filter((status) => status !== 'cancelled' || canCancel)
                        .map((status) => (
                          <button
                            key={status}
                            type="button"
                            disabled={updatingId === order.id}
                            onClick={() => changeStatus(order, status)}
                            className={cn(
                              'flex h-9 items-center rounded-xl border px-3 text-[10px] font-black uppercase tracking-widest transition disabled:cursor-not-allowed disabled:opacity-40',
                              status === 'cancelled'
                                ? 'border-red-400/20 bg-red-500/10 text-red-200 hover:border-red-400/50'
                                : 'border-white/10 text-white/50 hover:border-brand-accent/50 hover:text-brand-accent',
                            )}
                          >
                            {statusLabels[status]}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* Comprovante: o mesmo documento que o PDV abre. */}
      <ComprovanteDaVenda pedido={comprovanteDe} aoFechar={() => setComprovanteDe(null)} aoAvisar={setMessage} />
    </motion.div>
  );
}

const integrationEnvironmentLabels: Record<Integration['environment'], string> = {
  sandbox: 'Homologacao (sandbox)',
  production: 'Producao',
};

// Estado editavel de um card, separado do que veio da API
type IntegrationDraft = {
  isActive: boolean;
  environment: Integration['environment'];
  secret: string;
  extraSecret: string;
  settings: Record<string, string>;
  notes: string;
};

const draftFrom = (integration: Integration): IntegrationDraft => ({
  isActive: integration.isActive,
  environment: integration.environment,
  secret: '',
  extraSecret: '',
  settings: { ...(integration.settings || {}) },
  notes: integration.notes || '',
});

// Resultado que o callback do provedor devolve na URL do painel. Traduzido
// aqui porque o back-end so manda a palavra-chave: a frase e assunto de tela.
const oauthResultLabels: Record<string, string> = {
  ok: 'Conta autorizada com sucesso.',
  negado: 'Voce cancelou a autorizacao no provedor.',
  'estado-invalido': 'O link da autorizacao expirou ou nao saiu deste painel. Clique em conectar novamente.',
  'sem-codigo': 'O provedor nao devolveu o codigo de autorizacao. Tente novamente.',
  falhou: 'O provedor recusou a autorizacao.',
};

/** Le o retorno do callback na URL e limpa o endereco, para nao repetir no F5. */
function lerRetornoOAuth(): { provider: string; texto: string } | null {
  const params = new URLSearchParams(window.location.search);
  const integracao = params.get('integracao');
  const resultado = params.get('resultado');

  if (!integracao || !resultado) return null;

  const detalhe = params.get('detalhe');

  // Sai da barra de enderecos: recarregar a pagina nao pode fazer a mensagem
  // voltar como se fosse nova.
  params.delete('integracao');
  params.delete('resultado');
  params.delete('detalhe');
  const busca = params.toString();
  window.history.replaceState({}, '', `${window.location.pathname}${busca ? `?${busca}` : ''}`);

  const base = oauthResultLabels[resultado] || 'Nao foi possivel concluir a autorizacao.';

  return { provider: integracao, texto: detalhe ? `${base} ${detalhe}` : base };
}

/**
 * Autorizacao de um provedor OAuth, dentro do card da integracao.
 *
 * Preencher os campos nao conecta nada: falta a ida ao provedor, onde o
 * lojista autoriza. Este bloco e esse caminho - e tambem o unico lugar onde
 * se ve com qual conta o sistema esta falando.
 */
function OAuthConnection({ integration, resultado }: { integration: Integration; resultado?: string }) {
  const base = integration.oauth?.base || '';
  const [status, setStatus] = useState<IntegrationOAuthStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [erro, setErro] = useState('');

  const carregar = async () => {
    setIsLoading(true);
    try {
      const response = await fetch(`${base}/status`, { headers: { Authorization: `Bearer ${getAuthToken()}` } });
      if (!response.ok) throw new Error('Nao foi possivel ler a situacao da conexao.');

      setStatus((await response.json()) as IntegrationOAuthStatus);
      setErro('');
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Nao foi possivel ler a situacao da conexao.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!base) return;
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, integration.isActive, integration.hasSecret, integration.settings.clientId]);

  const conectar = async () => {
    setIsBusy(true);
    setErro('');

    try {
      const response = await fetch(`${base}/authorize`, { headers: { Authorization: `Bearer ${getAuthToken()}` } });
      const data = (await response.json().catch(() => ({}))) as { url?: string; message?: string };

      if (!response.ok || !data.url) {
        throw new Error(data.message || 'Nao foi possivel montar o link de autorizacao.');
      }

      // Sai do painel de proposito, na mesma aba: o provedor devolve o
      // navegador para a raiz do painel quando o lojista autoriza.
      window.location.assign(data.url);
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Nao foi possivel iniciar a autorizacao.');
      setIsBusy(false);
    }
  };

  const desconectar = async () => {
    setIsBusy(true);
    setErro('');

    try {
      const response = await fetch(`${base}/disconnect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      });
      if (!response.ok) throw new Error('Nao foi possivel desconectar.');

      await carregar();
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Nao foi possivel desconectar.');
    } finally {
      setIsBusy(false);
    }
  };

  if (!base) return null;

  const conectado = Boolean(status?.conectado);
  const configurado = Boolean(status?.configurado);

  return (
    <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/40">Autorizacao</span>
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-widest',
                conectado
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-amber-400/30 bg-amber-500/10 text-amber-200',
              )}
            >
              {isLoading ? 'Verificando' : conectado ? 'Conectado' : configurado ? 'Falta autorizar' : 'Sem credencial'}
            </span>
          </div>

          {isLoading ? (
            <p className="mt-2 text-xs font-medium text-white/35">Lendo a situacao...</p>
          ) : conectado ? (
            <div className="mt-2 space-y-1 text-xs font-medium text-white/45">
              {status?.conta && (
                <div>
                  Conta: <span className="font-bold text-white/70">{status.conta}</span>
                </div>
              )}
              <div>
                Ambiente autorizado:{' '}
                <span className="font-bold text-white/70">
                  {status?.ambiente ? integrationEnvironmentLabels[status.ambiente] : '-'}
                </span>
              </div>
              {status?.cepDeOrigem && (
                <div>
                  CEP de origem: <span className="font-bold text-white/70">{status.cepDeOrigem}</span>
                </div>
              )}
              {status?.expiraEm && (
                <div className="text-white/30">
                  Acesso vence em {new Date(status.expiraEm).toLocaleString('pt-BR')} - renovado sozinho.
                </div>
              )}
            </div>
          ) : configurado ? (
            <p className="mt-2 max-w-xl text-xs font-medium leading-relaxed text-white/40">
              As credenciais estao salvas. Falta autorizar: o botao ao lado leva voce ao provedor e volta para o
              painel. A URL de redirecionamento cadastrada la precisa ser igual a que esta neste card.
            </p>
          ) : (
            <p className="mt-2 max-w-xl text-xs font-medium leading-relaxed text-white/40">
              Preencha o Client ID, o Client Secret e a URL de redirecionamento, <strong>salve</strong>, e o botao de
              conectar libera. O link e montado com o que esta salvo, nao com o que esta digitado.
            </p>
          )}

          {resultado && (
            <div className="mt-3 rounded-xl border border-brand-accent/20 bg-brand-accent/[0.06] px-3 py-2 text-[11px] font-bold leading-relaxed text-white/60">
              {resultado}
            </div>
          )}

          {erro && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-400/20 bg-red-500/[0.07] px-3 py-2 text-[11px] font-bold leading-relaxed text-red-200">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {erro}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-col gap-2 sm:flex-row lg:flex-col">
          <AdminButton type="button" className="h-12" disabled={isLoading || isBusy || !configurado} onClick={conectar}>
            <Link2 size={16} />
            {isBusy ? 'Abrindo' : conectado ? 'Reconectar' : 'Conectar'}
          </AdminButton>

          {conectado && (
            <button
              type="button"
              onClick={desconectar}
              disabled={isBusy}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border border-red-400/20 bg-red-500/10 px-4 text-xs font-black uppercase tracking-widest text-red-200 transition hover:border-red-400/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Unplug size={16} /> Desconectar
            </button>
          )}
        </div>
      </div>

      {conectado && (
        <p className={cn(hintClass, 'mt-4')}>
          Desconectar apaga a autorizacao guardada aqui. Ela continua valida no provedor: para cancelar de vez, remova
          o acesso na conta de la.
        </p>
      )}
    </div>
  );
}

// Credenciais dos servicos externos (Asaas, Melhor Envio). Area do suporte:
// a chave nunca volta inteira do servidor, so o final dela.
function IntegrationManagement() {
  // O callback do provedor devolve o navegador para a raiz do painel com o
  // resultado na URL. Lido uma vez, na montagem, para nao reaparecer no F5.
  const [retornoOAuth] = useState(() => lerRetornoOAuth());
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [drafts, setDrafts] = useState<Record<string, IntegrationDraft>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const applyList = (list: Integration[]) => {
    setIntegrations(list);
    setDrafts(Object.fromEntries(list.map((item) => [item.provider, draftFrom(item)])));
  };

  const applyOne = (updated: Integration) => {
    setIntegrations((current) => current.map((item) => (item.provider === updated.provider ? updated : item)));
    setDrafts((current) => ({ ...current, [updated.provider]: draftFrom(updated) }));
  };

  const load = async () => {
    setIsLoading(true);
    try {
      const response = await fetch('/api/integrations', { headers: { Authorization: `Bearer ${getAuthToken()}` } });
      if (!response.ok) throw new Error('Nao foi possivel carregar as integracoes.');

      applyList((await response.json()) as Integration[]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel carregar as integracoes.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateDraft = (provider: string, patch: Partial<IntegrationDraft>) => {
    setDrafts((current) => ({ ...current, [provider]: { ...current[provider], ...patch } }));
  };

  const updateSetting = (provider: string, key: string, value: string) => {
    setDrafts((current) => ({
      ...current,
      [provider]: { ...current[provider], settings: { ...current[provider].settings, [key]: value } },
    }));
  };

  const save = async (integration: Integration) => {
    const draft = drafts[integration.provider];
    if (!draft) return;

    setSavingProvider(integration.provider);
    setMessage('');

    try {
      const response = await fetch(`/api/integrations/${integration.provider}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify(draft),
      });
      const data = (await response.json().catch(() => ({}))) as Integration & { message?: string };

      if (!response.ok) throw new Error(data.message || 'Nao foi possivel salvar a integracao.');

      applyOne(data);
      setMessage(`${integration.label} salvo.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel salvar a integracao.');
    } finally {
      setSavingProvider(null);
    }
  };

  const testConnection = async (integration: Integration) => {
    setTestingProvider(integration.provider);
    setMessage('');

    try {
      const response = await fetch(`/api/integrations/${integration.provider}/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      });
      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
        integration?: Integration;
      };

      if (data.integration) applyOne(data.integration);
      setMessage(data.message || 'Teste concluido.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel testar a conexao.');
    } finally {
      setTestingProvider(null);
    }
  };

  const removeSecret = async (integration: Integration) => {
    setSavingProvider(integration.provider);
    setMessage('');

    try {
      const response = await fetch(`/api/integrations/${integration.provider}/secret`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      });
      const data = (await response.json().catch(() => ({}))) as Integration & { message?: string };

      if (!response.ok) throw new Error(data.message || 'Nao foi possivel remover a credencial.');

      applyOne(data);
      setMessage(`Credencial de ${integration.label} removida.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel remover a credencial.');
    } finally {
      setSavingProvider(null);
    }
  };

  const connectedCount = integrations.filter(
    (item) => item.isActive && (item.hasSecret || item.inheritsFrom || item.conexaoNoServidor),
  ).length;

  return (
    <motion.div key="integrations" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
      <section className="glass rounded-[2rem] p-6 lg:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
              <ShieldCheck size={16} /> Area do suporte
            </div>
            <h1 className="text-3xl font-black uppercase tracking-tight">Integracoes</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/45">
              Credenciais dos servicos externos. Ficam cifradas no banco e nunca aparecem inteiras aqui - so os
              ultimos digitos, para voce conferir qual chave esta em uso.
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 text-right">
            <div className="text-[10px] font-black uppercase tracking-widest text-white/40">Ativas</div>
            <div className="mt-1 text-3xl font-black text-brand-accent">
              {connectedCount}/{integrations.length}
            </div>
          </div>
        </div>

        {message && (
          <div className="mt-5 rounded-xl border border-brand-accent/20 bg-brand-accent/[0.06] px-4 py-3 text-xs font-bold uppercase leading-relaxed text-white/60">
            {message}
          </div>
        )}
      </section>

      {isLoading ? (
        <div className="glass rounded-[2rem] p-10 text-center text-xs font-black uppercase tracking-widest text-white/30">
          Carregando...
        </div>
      ) : (
        <div className="space-y-6">
          {integrations.map((integration) => {
            const draft = drafts[integration.provider];
            if (!draft) return null;

            const inherited = integrations.find((item) => item.provider === integration.inheritsFrom);
            const usaChaveHerdada = Boolean(integration.inheritsFrom) && !integration.hasSecret;

            return (
              <section key={integration.provider} className="glass rounded-[2rem] p-6 lg:p-8">
                <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-black uppercase tracking-tight">{integration.label}</h2>
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-widest',
                          integration.isActive
                            ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                            : 'border-white/10 text-white/40',
                        )}
                      >
                        {integration.isActive ? 'Ativa' : 'Inativa'}
                      </span>
                      {!integration.conexaoNoServidor && (
                        <span className="rounded-full border border-white/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-white/40">
                          {integrationEnvironmentLabels[integration.environment]}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-medium text-white/35">{integration.description}</p>

                    {/* Integracao ligada em sandbox e a armadilha silenciosa
                        desta tela.
                        O ambiente cai em "sandbox" quando ninguem escolhe, e
                        em sandbox o provedor responde normalmente, so que com
                        dados de brincadeira: a loja aceita o pedido, gera a
                        cobranca e o dinheiro nunca entra. Nada quebra - e o
                        que faz isso passar semanas despercebido. */}
                    {integration.isActive && !integration.conexaoNoServidor && integration.environment !== 'production' && (
                      <p className="mt-3 rounded-xl border border-amber-300/30 bg-amber-400/[0.08] px-3 py-2 text-[11px] font-bold leading-relaxed text-amber-100">
                        Esta integracao esta ativa em ambiente de teste. O provedor responde normalmente,
                        mas a cobranca nao e real e o dinheiro nao entra. Para vender de verdade, troque o
                        ambiente para Producao e use as credenciais de producao.
                      </p>
                    )}
                    {integration.docsUrl && (
                      <a
                        href={integration.docsUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="mt-1 inline-block text-[10px] font-black uppercase tracking-widest text-brand-accent/70 underline"
                      >
                        Documentacao do provedor
                      </a>
                    )}
                  </div>

                  <div className="flex flex-col items-start gap-2 lg:items-end">
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 transition hover:border-brand-accent/40">
                      <input
                        type="checkbox"
                        checked={draft.isActive}
                        onChange={(event) => updateDraft(integration.provider, { isActive: event.target.checked })}
                        className="h-4 w-4 accent-brand-accent"
                      />
                      <span className="text-[10px] font-black uppercase tracking-widest text-white/60">
                        Integracao ativa
                      </span>
                    </label>

                    {integration.lastCheckedAt && (
                      <div
                        className={cn(
                          'max-w-xs text-right text-[10px] font-bold uppercase leading-relaxed',
                          integration.lastCheckStatus === 'ok' ? 'text-emerald-200/80' : 'text-red-200/80',
                        )}
                      >
                        {integration.lastCheckStatus === 'ok' ? 'Conexao ok' : 'Falhou'} em{' '}
                        {new Date(integration.lastCheckedAt).toLocaleString('pt-BR')}
                        {integration.lastCheckMessage && <div className="normal-case">{integration.lastCheckMessage}</div>}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-12">
                  {/* Quem conecta pela configuracao do servidor nao tem credencial
                      nem sandbox: mostrar os dois campos em branco so faria o
                      suporte procurar o que preencher. */}
                  {!integration.conexaoNoServidor && (
                    <>
                      <label className="space-y-2 lg:col-span-4">
                        <span className={fieldLabelClass}>Ambiente</span>
                        <select
                          value={draft.environment}
                          onChange={(event) =>
                            updateDraft(integration.provider, {
                              environment: event.target.value as Integration['environment'],
                            })
                          }
                          className={selectClass}
                        >
                          {(Object.keys(integrationEnvironmentLabels) as Integration['environment'][]).map((env) => (
                            <option key={env} value={env}>
                              {integrationEnvironmentLabels[env]}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-2 lg:col-span-8">
                        <span className={fieldLabelClass}>{integration.secretLabel}</span>
                        <input
                          type="password"
                          autoComplete="off"
                          value={draft.secret}
                          onChange={(event) => updateDraft(integration.provider, { secret: event.target.value })}
                          className={inputClass}
                          placeholder={
                            integration.hasSecret
                              ? `Salva: ${integration.secretHint} - preencha so para trocar`
                              : usaChaveHerdada && inherited?.hasSecret
                                ? `Usando a chave de ${inherited.label}`
                                : 'Cole a credencial do provedor'
                          }
                        />
                        {usaChaveHerdada && (
                          <p className={hintClass}>
                            {inherited?.hasSecret
                              ? `Sem chave propria, usa a de ${inherited.label}.`
                              : `Configure ${inherited?.label} primeiro ou informe uma chave propria.`}
                          </p>
                        )}
                      </label>

                      {/* Segunda credencial. So a Cielo tem uma hoje, para o
                          cartao; deixar em branco mantem PIX e boleto
                          funcionando e o cartao desligado. */}
                      {integration.extraSecretLabel && (
                        <label className="space-y-2 lg:col-span-12">
                          <span className={fieldLabelClass}>{integration.extraSecretLabel}</span>
                          <input
                            type="password"
                            autoComplete="off"
                            value={draft.extraSecret}
                            onChange={(event) =>
                              updateDraft(integration.provider, { extraSecret: event.target.value })
                            }
                            className={inputClass}
                            placeholder={
                              integration.hasExtraSecret
                                ? `Salva: ${integration.extraSecretHint} - preencha so para trocar`
                                : 'Deixe em branco se nao for aceitar cartao'
                            }
                          />
                          <p className={hintClass}>
                            Gere o par no Site Cielo, em E-commerce &gt; Gestao API &gt; Microsservicos &gt; Silent
                            Order Post. O ClientId vai no campo abaixo. Sem os dois, a loja oferece so PIX e boleto.
                          </p>
                        </label>
                      )}
                    </>
                  )}

                  {integration.fields.map((field) => (
                    <label
                      key={field.key}
                      className={cn('space-y-2', integration.conexaoNoServidor ? 'lg:col-span-12' : 'lg:col-span-6')}
                    >
                      <span className={fieldLabelClass}>{field.label}</span>
                      <input
                        value={draft.settings[field.key] || ''}
                        onChange={(event) => updateSetting(integration.provider, field.key, event.target.value)}
                        className={inputClass}
                      />
                    </label>
                  ))}

                  {integration.conexaoNoServidor && (
                    <p className={cn(hintClass, 'lg:col-span-12')}>
                      Endereco, usuario e chave de acesso ficam no <code>.env</code> da VPS, que e onde a chave SSH
                      vive. Aqui vai so o endereco publico de leitura. Use <strong>Testar conexao</strong> para
                      confirmar que a VPS grava no servidor de arquivos.
                    </p>
                  )}

                  <label className="space-y-2 lg:col-span-12">
                    <span className={fieldLabelClass}>Observacoes</span>
                    <input
                      value={draft.notes}
                      onChange={(event) => updateDraft(integration.provider, { notes: event.target.value })}
                      className={inputClass}
                      placeholder="Conta usada, contato do provedor, data da troca de chave..."
                    />
                  </label>
                </div>

                {integration.oauth && (
                  <OAuthConnection
                    integration={integration}
                    resultado={
                      retornoOAuth && retornoOAuth.provider === integration.provider
                        ? retornoOAuth.texto
                        : undefined
                    }
                  />
                )}

                <div className="mt-5 flex flex-col gap-3 border-t border-white/5 pt-5 sm:flex-row sm:justify-end">
                  {integration.hasSecret && (
                    <button
                      type="button"
                      onClick={() => removeSecret(integration)}
                      disabled={savingProvider === integration.provider}
                      className="flex h-12 items-center justify-center gap-2 rounded-xl border border-red-400/20 bg-red-500/10 px-4 text-xs font-black uppercase tracking-widest text-red-200 transition hover:border-red-400/50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 size={16} /> Remover credencial
                    </button>
                  )}

                  <AdminButton
                    type="button"
                    variant="outline"
                    className="h-12"
                    disabled={testingProvider === integration.provider}
                    onClick={() => testConnection(integration)}
                  >
                    <Server size={16} />
                    {testingProvider === integration.provider ? 'Testando' : 'Testar conexao'}
                  </AdminButton>

                  <AdminButton
                    type="button"
                    className="h-12"
                    disabled={savingProvider === integration.provider}
                    onClick={() => save(integration)}
                  >
                    <Save size={16} />
                    {savingProvider === integration.provider ? 'Salvando' : 'Salvar'}
                  </AdminButton>
                </div>
              </section>
            );
          })}
        </div>
      )}

      <EmailServerSettings />
    </motion.div>
  );
}

function TaxManagement({ categories }: { categories: Category[] }) {
  const [rules, setRules] = useState<TaxRule[]>([]);
  const [settings, setSettings] = useState<TaxSettings | null>(null);
  const [form, setForm] = useState<TaxRuleForm>(emptyTaxRuleForm);
  const [editingRule, setEditingRule] = useState<TaxRule | null>(null);
  const [rulePendingDelete, setRulePendingDelete] = useState<TaxRule | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [message, setMessage] = useState('');

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const headers = { Authorization: `Bearer ${getAuthToken()}` };
      const [rulesResponse, settingsResponse] = await Promise.all([
        fetch('/api/taxes/rules', { headers }),
        fetch('/api/taxes/settings', { headers }),
      ]);

      if (!rulesResponse.ok) throw new Error('Nao foi possivel carregar os impostos.');

      setRules((await rulesResponse.json()) as TaxRule[]);
      if (settingsResponse.ok) setSettings((await settingsResponse.json()) as TaxSettings);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel carregar a tributacao.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetForm = () => {
    setForm(emptyTaxRuleForm);
    setEditingRule(null);
  };

  const editRule = (rule: TaxRule) => {
    setEditingRule(rule);
    setForm({
      name: rule.name,
      acronym: rule.acronym,
      rate: String(rule.rate),
      scope: rule.scope,
      scopeValue: rule.scopeValue,
      isActive: rule.isActive,
      validFrom: dateToInput(rule.validFrom),
      validUntil: dateToInput(rule.validUntil),
      notes: rule.notes,
    });
    setMessage(`Editando ${rule.name}.`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const saveRule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setMessage('');

    try {
      const response = await fetch(editingRule ? `/api/taxes/rules/${editingRule.id}` : '/api/taxes/rules', {
        method: editingRule ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({
          ...form,
          rate: Number(form.rate),
          validFrom: form.validFrom || null,
          validUntil: form.validUntil || null,
          position: editingRule ? editingRule.position : rules.length,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as TaxRule & { message?: string };

      if (!response.ok) throw new Error(data.message || 'Nao foi possivel salvar o imposto.');

      setRules((current) =>
        editingRule ? current.map((rule) => (rule.id === data.id ? data : rule)) : [...current, data],
      );
      resetForm();
      setMessage(editingRule ? 'Imposto atualizado.' : 'Imposto adicionado.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel salvar o imposto.');
    } finally {
      setIsSaving(false);
    }
  };

  const deleteRule = async () => {
    if (!rulePendingDelete) return;

    try {
      const response = await fetch(`/api/taxes/rules/${rulePendingDelete.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };

      if (!response.ok) throw new Error(data.message || 'Nao foi possivel remover o imposto.');

      setRules((current) => current.filter((rule) => rule.id !== rulePendingDelete.id));
      if (editingRule?.id === rulePendingDelete.id) resetForm();
      setRulePendingDelete(null);
      setMessage('Imposto removido.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel remover o imposto.');
    }
  };

  // Liga/desliga sem abrir o formulario: util quando um tributo e suspenso
  const toggleRule = async (rule: TaxRule) => {
    try {
      const response = await fetch(`/api/taxes/rules/${rule.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({ ...rule, isActive: !rule.isActive }),
      });
      const data = (await response.json().catch(() => ({}))) as TaxRule & { message?: string };

      if (!response.ok) throw new Error(data.message || 'Nao foi possivel alterar o imposto.');

      setRules((current) => current.map((item) => (item.id === data.id ? data : item)));
      setMessage(`${data.name} ${data.isActive ? 'ativado' : 'desativado'}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel alterar o imposto.');
    }
  };

  const saveSettings = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settings) return;

    setIsSavingSettings(true);
    setMessage('');

    try {
      const response = await fetch('/api/taxes/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify(settings),
      });
      const data = (await response.json().catch(() => ({}))) as TaxSettings & { message?: string };

      if (!response.ok) throw new Error(data.message || 'Nao foi possivel salvar os parametros.');

      setSettings(data);
      setMessage('Parametros fiscais salvos.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel salvar os parametros.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const activeRules = rules.filter((rule) => rule.isActive);
  const totalActiveRate = activeRules.reduce((total, rule) => total + Number(rule.rate), 0);

  const describeScope = (rule: TaxRule) => {
    if (rule.scope === 'all') return taxScopeLabels.all;
    if (rule.scope === 'category') {
      const category = categories.find((item) => item.id === rule.scopeValue);
      return `Categoria: ${category?.name || 'nao encontrada'}`;
    }
    if (rule.scope === 'ncm') return `NCM ${rule.scopeValue}`;
    return `Origem ${rule.scopeValue}`;
  };

  return (
    <>
      <motion.div key="taxes" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
        <section className="glass rounded-[2rem] p-6 lg:p-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                <ShieldCheck size={16} /> Area do suporte
              </div>
              <h1 className="text-3xl font-black uppercase tracking-tight">Tributacao</h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/45">
                Cadastre os impostos que incidem sobre os produtos. A lista e livre: quando a legislacao mudar, basta
                ajustar a aliquota, desativar ou remover - sem alteracao no sistema.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 text-right">
              <div className="text-[10px] font-black uppercase tracking-widest text-white/40">Carga ativa somada</div>
              <div className="mt-1 text-3xl font-black text-brand-accent">
                {totalActiveRate.toFixed(2).replace('.', ',')}%
              </div>
              <div className="text-[10px] font-bold uppercase text-white/30">
                {activeRules.length} de {rules.length} ativo(s)
              </div>
            </div>
          </div>
        </section>

        <div className="grid gap-6 xl:grid-cols-12">
          <section className="glass rounded-[2rem] p-6 xl:col-span-5">
            <h2 className="mb-5 text-sm font-black uppercase tracking-widest text-white/70">
              {editingRule ? 'Editar imposto' : 'Adicionar imposto'}
            </h2>

            <form onSubmit={saveRule} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-12">
                <label className="space-y-2 md:col-span-8">
                  <span className={fieldLabelClass}>Nome</span>
                  <input
                    required
                    value={form.name}
                    onChange={(event) => setForm((c) => ({ ...c, name: event.target.value }))}
                    className={inputClass}
                    placeholder="Ex: ICMS interno RS"
                  />
                </label>

                <label className="space-y-2 md:col-span-4">
                  <span className={fieldLabelClass}>Sigla</span>
                  <input
                    value={form.acronym}
                    onChange={(event) => setForm((c) => ({ ...c, acronym: event.target.value.toUpperCase() }))}
                    className={inputClass}
                    placeholder="ICMS"
                  />
                </label>

                <label className="space-y-2 md:col-span-4">
                  <span className={fieldLabelClass}>Aliquota (%)</span>
                  <input
                    required
                    type="number"
                    min="0"
                    max="100"
                    step="0.0001"
                    value={form.rate}
                    onChange={(event) => setForm((c) => ({ ...c, rate: event.target.value }))}
                    className={inputClass}
                    placeholder="0,00"
                  />
                </label>

                <label className="space-y-2 md:col-span-8">
                  <span className={fieldLabelClass}>Abrangencia</span>
                  <select
                    value={form.scope}
                    onChange={(event) =>
                      setForm((c) => ({ ...c, scope: event.target.value as TaxRule['scope'], scopeValue: '' }))
                    }
                    className={selectClass}
                  >
                    {(Object.keys(taxScopeLabels) as TaxRule['scope'][]).map((scope) => (
                      <option key={scope} value={scope}>
                        {taxScopeLabels[scope]}
                      </option>
                    ))}
                  </select>
                </label>

                {form.scope === 'category' && (
                  <label className="space-y-2 md:col-span-12">
                    <span className={fieldLabelClass}>Categoria</span>
                    <select
                      required
                      value={form.scopeValue}
                      onChange={(event) => setForm((c) => ({ ...c, scopeValue: event.target.value }))}
                      className={selectClass}
                    >
                      <option value="">Selecione</option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.parentName ? `${category.parentName} > ${category.name}` : category.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {form.scope === 'ncm' && (
                  <label className="space-y-2 md:col-span-12">
                    <span className={fieldLabelClass}>NCM (ou o inicio dele)</span>
                    <input
                      required
                      inputMode="numeric"
                      value={form.scopeValue}
                      onChange={(event) =>
                        setForm((c) => ({ ...c, scopeValue: event.target.value.replace(/\D/g, '').slice(0, 8) }))
                      }
                      className={inputClass}
                      placeholder="6912 vale para todos os NCM iniciados em 6912"
                    />
                  </label>
                )}

                {form.scope === 'origin' && (
                  <label className="space-y-2 md:col-span-12">
                    <span className={fieldLabelClass}>Origem</span>
                    <select
                      required
                      value={form.scopeValue}
                      onChange={(event) => setForm((c) => ({ ...c, scopeValue: event.target.value }))}
                      className={selectClass}
                    >
                      <option value="">Selecione</option>
                      <option value="0">0 - Nacional</option>
                      <option value="1">1 - Importado direto</option>
                      <option value="2">2 - Importado mercado interno</option>
                      <option value="3">3 - Nacional, conteudo importado maior que 40%</option>
                      <option value="4">4 - Nacional conforme PPB</option>
                      <option value="5">5 - Nacional, conteudo importado ate 40%</option>
                      <option value="6">6 - Importado sem similar nacional</option>
                      <option value="7">7 - Nacional, conteudo importado maior que 70%</option>
                    </select>
                  </label>
                )}

                <label className="space-y-2 md:col-span-6">
                  <span className={fieldLabelClass}>Vigencia inicial</span>
                  <input
                    type="date"
                    value={form.validFrom}
                    onChange={(event) => setForm((c) => ({ ...c, validFrom: event.target.value }))}
                    className={inputClass}
                  />
                </label>

                <label className="space-y-2 md:col-span-6">
                  <span className={fieldLabelClass}>Vigencia final</span>
                  <input
                    type="date"
                    value={form.validUntil}
                    onChange={(event) => setForm((c) => ({ ...c, validUntil: event.target.value }))}
                    className={inputClass}
                  />
                </label>

                <label className="space-y-2 md:col-span-12">
                  <span className={fieldLabelClass}>Observacao</span>
                  <input
                    value={form.notes}
                    onChange={(event) => setForm((c) => ({ ...c, notes: event.target.value }))}
                    className={inputClass}
                    placeholder="Base legal, decreto, data da mudanca..."
                  />
                </label>

                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 transition hover:border-brand-accent/40 md:col-span-12">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(event) => setForm((c) => ({ ...c, isActive: event.target.checked }))}
                    className="h-4 w-4 accent-brand-accent"
                  />
                  <span className="text-[10px] font-black uppercase tracking-widest text-white/60">Imposto ativo</span>
                </label>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
                {editingRule && (
                  <AdminButton type="button" variant="outline" className="h-12" onClick={resetForm}>
                    <X size={16} /> Cancelar
                  </AdminButton>
                )}
                <AdminButton type="submit" className="h-12" disabled={isSaving}>
                  <Save size={16} />
                  {isSaving ? 'Salvando' : editingRule ? 'Atualizar' : 'Adicionar'}
                </AdminButton>
              </div>
            </form>
          </section>

          <section className="glass rounded-[2rem] p-6 xl:col-span-7">
            <h2 className="mb-5 text-sm font-black uppercase tracking-widest text-white/70">Impostos cadastrados</h2>

            {isLoading ? (
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-8 text-center text-xs font-black uppercase tracking-widest text-white/30">
                Carregando...
              </div>
            ) : rules.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center text-xs font-black uppercase tracking-widest text-white/30">
                Nenhum imposto cadastrado
              </div>
            ) : (
              <div className="space-y-3">
                {rules.map((rule) => (
                  <div
                    key={rule.id}
                    className={cn(
                      'grid gap-3 rounded-2xl border p-4 md:grid-cols-[1fr_auto] md:items-center',
                      rule.isActive ? 'border-white/5 bg-white/[0.03]' : 'border-white/5 bg-white/[0.01] opacity-60',
                    )}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-black uppercase">{rule.name}</span>
                        {rule.acronym && (
                          <span className="rounded-full border border-white/15 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-white/50">
                            {rule.acronym}
                          </span>
                        )}
                        {!rule.isActive && (
                          <span className="rounded-full border border-red-400/25 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-red-200/70">
                            Inativo
                          </span>
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-widest text-white/35">
                        <span>{describeScope(rule)}</span>
                        {(rule.validFrom || rule.validUntil) && (
                          <span>
                            Vigencia {rule.validFrom ? new Date(rule.validFrom).toLocaleDateString('pt-BR') : 'inicio'}
                            {' ate '}
                            {rule.validUntil ? new Date(rule.validUntil).toLocaleDateString('pt-BR') : 'sem fim'}
                          </span>
                        )}
                      </div>
                      {rule.notes && (
                        <div className="mt-1 text-xs font-medium leading-relaxed text-white/35">{rule.notes}</div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 md:justify-end">
                      <span className="text-lg font-black text-brand-accent">
                        {Number(rule.rate).toFixed(2).replace('.', ',')}%
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleRule(rule)}
                        className="flex h-9 items-center rounded-xl border border-white/10 px-3 text-[10px] font-black uppercase tracking-widest text-white/50 transition hover:border-white/30 hover:text-white"
                      >
                        {rule.isActive ? 'Desativar' : 'Ativar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => editRule(rule)}
                        className="flex h-9 items-center gap-2 rounded-xl border border-brand-accent/25 bg-brand-accent/10 px-3 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:border-brand-accent/60"
                      >
                        <Pencil size={14} /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => setRulePendingDelete(rule)}
                        title="Remover imposto"
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-red-400/20 bg-red-500/10 text-red-200 transition hover:border-red-400/50"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <section className="glass rounded-[2rem] p-6 lg:p-8">
          <h2 className="mb-5 text-sm font-black uppercase tracking-widest text-white/70">Parametros fiscais gerais</h2>

          {settings && (
            <form onSubmit={saveSettings} className="grid gap-4 lg:grid-cols-12">
              <label className="space-y-2 lg:col-span-4">
                <span className={fieldLabelClass}>Regime tributario</span>
                <select
                  value={settings.regime}
                  onChange={(event) =>
                    setSettings((c) => (c ? { ...c, regime: event.target.value as TaxSettings['regime'] } : c))
                  }
                  className={selectClass}
                >
                  {(Object.keys(taxRegimeLabels) as TaxSettings['regime'][]).map((regime) => (
                    <option key={regime} value={regime}>
                      {taxRegimeLabels[regime]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-2 lg:col-span-4">
                <span className={fieldLabelClass}>CST padrao</span>
                <input
                  value={settings.defaultCst}
                  onChange={(event) =>
                    setSettings((c) => (c ? { ...c, defaultCst: event.target.value.replace(/\D/g, '').slice(0, 3) } : c))
                  }
                  className={inputClass}
                  placeholder="Ex: 00"
                />
              </label>

              <label className="space-y-2 lg:col-span-4">
                <span className={fieldLabelClass}>CSOSN padrao</span>
                <input
                  value={settings.defaultCsosn}
                  onChange={(event) =>
                    setSettings((c) =>
                      c ? { ...c, defaultCsosn: event.target.value.replace(/\D/g, '').slice(0, 4) } : c,
                    )
                  }
                  className={inputClass}
                  placeholder="Ex: 102"
                />
              </label>

              <label className="space-y-2 lg:col-span-12">
                <span className={fieldLabelClass}>Observacoes</span>
                <textarea
                  value={settings.notes}
                  onChange={(event) => setSettings((c) => (c ? { ...c, notes: event.target.value } : c))}
                  className={textareaClass}
                  placeholder="Anotacoes do contador, decretos, mudancas previstas..."
                />
              </label>

              <div className="flex justify-end lg:col-span-12">
                <AdminButton type="submit" className="h-12" disabled={isSavingSettings}>
                  <Save size={16} />
                  {isSavingSettings ? 'Salvando' : 'Salvar parametros'}
                </AdminButton>
              </div>
            </form>
          )}
        </section>

        {message && (
          <div className="rounded-xl border border-brand-accent/20 bg-brand-accent/[0.06] px-4 py-3 text-xs font-bold uppercase leading-relaxed text-white/60">
            {message}
          </div>
        )}
      </motion.div>

      <Presence>
        {rulePendingDelete && (
          <motion.div
            className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 px-4 py-8 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            <motion.section
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              className="glass w-full max-w-md rounded-[2rem] border border-red-400/20 p-6"
            >
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-200">
                <Trash2 size={22} />
              </div>
              <h3 className="text-2xl font-black uppercase tracking-tight">Remover imposto?</h3>
              <p className="mt-4 text-sm font-medium leading-relaxed text-white/45">
                O imposto <span className="font-black text-white">{rulePendingDelete.name}</span> sera excluido da
                lista. Se for uma suspensao temporaria, prefira desativar.
              </p>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setRulePendingDelete(null)}
                  className="flex h-12 items-center justify-center rounded-xl border border-white/10 px-4 text-xs font-black uppercase tracking-widest text-white/50 transition hover:border-white/25 hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={deleteRule}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 text-xs font-black uppercase tracking-widest text-red-200 transition hover:border-red-400/60"
                >
                  <Trash2 size={16} /> Remover
                </button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </Presence>
    </>
  );
}

function ProductManagement({
  mode,
  products,
  categories,
  currentUser,
  onCategorySaved,
  onProductSaved,
  onProductDeleted,
  editRequest,
  onEditRequestConsumed,
  onRequestEdit,
  onGoToRegister,
}: {
  mode: 'register' | 'list';
  products: Product[];
  categories: Category[];
  currentUser: AdminUser | null;
  onCategorySaved: (category: Category, mode: 'create' | 'edit') => void;
  onProductSaved: (product: Product, mode: 'create' | 'edit') => void;
  onProductDeleted: (productId: string) => void;
  editRequest?: Product | null;
  onEditRequestConsumed?: () => void;
  onRequestEdit?: (product: Product) => void;
  onGoToRegister?: () => void;
}) {
  const [form, setForm] = useState<ProductFormState>(initialProductForm);
  const [priceTierRows, setPriceTierRows] = useState<PriceTierRow[]>([]);
  const [variantRows, setVariantRows] = useState<VariantRow[]>([]);
  const [variantImageUploadIndex, setVariantImageUploadIndex] = useState<number | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [ncmSuggestions, setNcmSuggestions] = useState<NcmSuggestion[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isSearchingNcm, setIsSearchingNcm] = useState(false);
  const [isAutoFillingNcm, setIsAutoFillingNcm] = useState(false);
  const [isAutoFillingCest, setIsAutoFillingCest] = useState(false);
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [isUploadingPersonalizationArts, setIsUploadingPersonalizationArts] = useState(false);
  const [uploadedImages, setUploadedImages] = useState<UploadedProductImage[]>([]);
  const [personalizationArtImages, setPersonalizationArtImages] = useState<UploadedProductImage[]>([]);
  const [mainImageUrl, setMainImageUrl] = useState('');
  const [isNcmManuallyEdited, setIsNcmManuallyEdited] = useState(false);
  const [isCestManuallyEdited, setIsCestManuallyEdited] = useState(false);
  const isCestManuallyEditedRef = useRef(false);
  // Produtos indicados na pagina deste, na ordem em que vao aparecer.
  const [relacionados, setRelacionados] = useState<ProdutoIndicado[]>([]);
  const [buscaDeRelacionado, setBuscaDeRelacionado] = useState('');
  const [productPendingDelete, setProductPendingDelete] = useState<Product | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);
  const [stockStatusWarning, setStockStatusWarning] = useState(false);
  const [isCreatingCategoryInline, setIsCreatingCategoryInline] = useState(false);
  const [inlineCategoryName, setInlineCategoryName] = useState('');
  const [inlineCategoryDescription, setInlineCategoryDescription] = useState('');
  const [isSavingInlineCategory, setIsSavingInlineCategory] = useState(false);
  const [message, setMessage] = useState('');
  const [listQuery, setListQuery] = useState('');
  const canDeleteProducts = currentUser?.role === 'admin';
  const hasVariantGrid = variantRows.length > 0;
  // Com grade cadastrada o estoque do produto e a soma das variacoes
  const variantsStockTotal = variantRows.reduce((total, row) => {
    const stock = Number(row.stockQuantity || 0);
    return total + (Number.isFinite(stock) && stock > 0 ? Math.trunc(stock) : 0);
  }, 0);
  const stockQuantityValue = hasVariantGrid ? variantsStockTotal : Number(form.stockQuantity || 0);
  const hasStockAvailable = Number.isFinite(stockQuantityValue) && stockQuantityValue >= 1;
  const basePriceValue = Number(form.promotionalPrice || form.salePrice || 0);

  // Avisos por faixa de atacado, mostrados enquanto o operador digita
  const priceTierPreviews = priceTierRows.map((row) => {
    const price = Number(row.unitPrice);
    const minQuantity = Number(row.minQuantity);
    const hasPrice = row.unitPrice !== '' && Number.isFinite(price) && price >= 0;
    const hasQuantity = row.minQuantity !== '' && Number.isFinite(minQuantity);

    if (!hasPrice && !hasQuantity) return { text: '', isError: false };
    if (!hasQuantity) return { text: 'Informe a partir de quantas unidades este preco vale.', isError: true };
    if (!hasPrice) return { text: 'Informe o preco por unidade desta faixa.', isError: true };
    if (minQuantity < 2) return { text: 'A quantidade minima precisa ser 2 ou mais.', isError: true };
    if (Number.isFinite(basePriceValue) && basePriceValue > 0 && price > basePriceValue) {
      return { text: 'Esta faixa esta mais cara que o preco normal do produto.', isError: true };
    }

    const economy = Number.isFinite(basePriceValue) && basePriceValue > price ? (basePriceValue - price) * minQuantity : 0;

    return {
      text: `A partir de ${minQuantity} un., cada uma sai por ${currency.format(price)} (${currency.format(price * minQuantity)} no total)${
        economy > 0 ? ` - economia de ${currency.format(economy)}.` : '.'
      }`,
      isError: false,
    };
  });
  const visibleListProducts = products.filter((product) => {
    const query = listQuery.trim().toLowerCase();
    if (!query) return true;
    return (
      product.name.toLowerCase().includes(query) ||
      (product.sku || '').toLowerCase().includes(query) ||
      String(product.categoryName || product.category || '').toLowerCase().includes(query)
    );
  });

  const skipNcmSearchRef = useRef(false);

  useEffect(() => {
    const normalizedNcm = form.ncm.replace(/\D/g, '');

    // NCM definido por autofill/selecao/edicao: nao reabrir a busca por cima
    if (skipNcmSearchRef.current) {
      skipNcmSearchRef.current = false;
      return;
    }

    if (normalizedNcm.length < 2) {
      setNcmSuggestions([]);
      return;
    }

    const timeout = window.setTimeout(() => {
      setIsSearchingNcm(true);
      fetch(`/api/ncm/search?q=${encodeURIComponent(normalizedNcm)}`)
        .then((response) => (response.ok ? response.json() : []))
        .then((data) => {
          setNcmSuggestions(Array.isArray(data) ? data.slice(0, 8) : []);
        })
        .catch(() => setNcmSuggestions([]))
        .finally(() => setIsSearchingNcm(false));
    }, 350);

    return () => window.clearTimeout(timeout);
  }, [form.ncm]);

  const updateField = <K extends keyof ProductFormState>(field: K, value: ProductFormState[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const addPriceTierRow = () => setPriceTierRows((current) => [...current, { ...emptyPriceTierRow }]);

  const updatePriceTierRow = (index: number, field: keyof PriceTierRow, value: string) => {
    setPriceTierRows((current) => current.map((row, position) => (position === index ? { ...row, [field]: value } : row)));
  };

  const removePriceTierRow = (index: number) => {
    setPriceTierRows((current) => current.filter((_, position) => position !== index));
  };

  const addVariantRow = () => setVariantRows((current) => [...current, { ...emptyVariantRow }]);

  const updateVariantRow = (index: number, field: keyof VariantRow, value: string | boolean) => {
    setVariantRows((current) => current.map((row, position) => (position === index ? { ...row, [field]: value } : row)));
  };

  const removeVariantRow = (index: number) => {
    setVariantRows((current) => current.filter((_, position) => position !== index));
  };

  const uploadVariantImage = async (index: number, event: React.ChangeEvent<HTMLInputElement>) => {
    const fileInput = event.currentTarget;
    const file = fileInput.files?.[0];
    if (!file) return;

    setVariantImageUploadIndex(index);
    setMessage('');

    try {
      const body = new FormData();
      body.append('images', file);

      const response = await fetch('/api/uploads/products', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
        body,
      });
      const data = (await response.json().catch(() => ({}))) as { files?: UploadedProductImage[]; message?: string };

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel enviar a foto da variacao.');
      }

      const url = data.files?.[0]?.url;
      if (url) updateVariantRow(index, 'imageUrl', url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel enviar a foto da variacao.');
    } finally {
      setVariantImageUploadIndex(null);
      fileInput.value = '';
    }
  };

  const handleStockQuantityChange = (value: string) => {
    const stock = Number(value || 0);
    setForm((current) => ({
      ...current,
      stockQuantity: value,
      status: Number.isFinite(stock) && stock >= 1 ? current.status : 'inactive',
    }));
  };

  const handleStatusChange = (status: Product['status']) => {
    if (status === 'active' && !hasStockAvailable) {
      setStockStatusWarning(true);
      setForm((current) => ({ ...current, status: 'inactive' }));
      return;
    }

    setForm((current) => ({ ...current, status: status === 'active' ? 'active' : 'inactive' }));
  };

  // O CEST informado a mao (ou carregado de um produto em edicao) nunca pode ser
  // apagado pela consulta automatica: a integracao Cosmos costuma falhar e antes
  // disso a falha limpava o campo, fazendo o CEST "nao salvar".
  const changeCest = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 7);
    isCestManuallyEditedRef.current = digits !== '';
    setIsCestManuallyEdited(digits !== '');
    updateField('cest', digits);
  };

  useEffect(() => {
    const normalizedNcm = form.ncm.replace(/\D/g, '');

    if (isCestManuallyEdited) return;

    if (normalizedNcm.length !== 8) {
      if (form.cest) updateField('cest', '');
      return;
    }

    let isCurrent = true;
    setIsAutoFillingCest(true);

    fetch(`/api/ncm/cest?ncm=${encodeURIComponent(normalizedNcm)}`, {
      headers: { Authorization: `Bearer ${getAuthToken()}` },
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as { cest?: string; message?: string };

        if (!response.ok) {
          throw new Error(data.message || 'CEST nao encontrado para este NCM.');
        }

        if (isCurrent && !isCestManuallyEditedRef.current && data.cest) {
          updateField('cest', data.cest.replace(/\D/g, '').slice(0, 7));
          setMessage('CEST preenchido automaticamente pela Bluesoft Cosmos. Confira antes de salvar.');
        }
      })
      .catch(() => {
        // Sem sugestao da integracao o campo fica livre para preenchimento manual
      })
      .finally(() => {
        if (isCurrent) setIsAutoFillingCest(false);
      });

    return () => {
      isCurrent = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.ncm, isCestManuallyEdited]);

  const selectNcm = (suggestion: NcmSuggestion) => {
    const code = suggestion.codigo || suggestion.code || suggestion.ncm || '';
    skipNcmSearchRef.current = true;
    setForm((current) => ({ ...current, ncm: code.replace(/\D/g, '') }));
    setNcmSuggestions([]);
  };

  const autoFillNcmFromName = async () => {
    const productName = form.name.trim();

    if (productName.length < 3 || isNcmManuallyEdited) return;

    setIsAutoFillingNcm(true);

    try {
      const response = await fetch(`/api/ncm/search?q=${encodeURIComponent(productName)}`);
      const suggestions = (await response.json().catch(() => [])) as NcmSuggestion[];
      const firstSuggestion = Array.isArray(suggestions) ? suggestions[0] : null;
      const code = firstSuggestion?.codigo || firstSuggestion?.code || firstSuggestion?.ncm || '';

      if (code) {
        skipNcmSearchRef.current = true;
        setForm((current) => ({ ...current, ncm: code.replace(/\D/g, '').slice(0, 8) }));
        setNcmSuggestions(suggestions.slice(0, 8));
        setMessage('NCM preenchido automaticamente pelo nome do produto. Toque em outra opcao da lista se preferir.');
      }
    } catch {
      setMessage('Nao foi possivel sugerir o NCM pelo nome do produto.');
    } finally {
      setIsAutoFillingNcm(false);
    }
  };

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileInput = event.currentTarget;
    const files = Array.from(fileInput.files || []) as File[];
    if (files.length === 0) return;

    const formData = new FormData();
    files.forEach((file) => formData.append('images', file));
    setIsUploadingImages(true);
    setMessage('');

    try {
      const response = await fetch('/api/uploads/products', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: formData,
      });
      const data = (await response.json().catch(() => ({}))) as { files?: UploadedProductImage[]; message?: string };

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel enviar as imagens.');
      }

      const nextImages = [...uploadedImages, ...(data.files || [])];
      setUploadedImages(nextImages);
      setMainImageUrl((current) => current || nextImages[0]?.url || '');
      fileInput.value = '';
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel enviar as imagens.');
    } finally {
      setIsUploadingImages(false);
    }
  };

  const removeUploadedImage = (url: string) => {
    const nextImages = uploadedImages.filter((image) => image.url !== url);
    setUploadedImages(nextImages);
    setMainImageUrl((current) => (current === url ? nextImages[0]?.url || '' : current));
  };

  const handlePersonalizationArtUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileInput = event.currentTarget;
    const files = Array.from(fileInput.files || []) as File[];
    if (files.length === 0) return;

    const formData = new FormData();
    files.forEach((file) => formData.append('images', file));
    setIsUploadingPersonalizationArts(true);
    setMessage('');

    try {
      const response = await fetch('/api/uploads/products', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: formData,
      });
      const data = (await response.json().catch(() => ({}))) as { files?: UploadedProductImage[]; message?: string };

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel enviar as artes.');
      }

      setPersonalizationArtImages((current) => [...current, ...(data.files || [])]);
      fileInput.value = '';
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel enviar as artes.');
    } finally {
      setIsUploadingPersonalizationArts(false);
    }
  };

  const removePersonalizationArt = (url: string) => {
    setPersonalizationArtImages((current) => current.filter((image) => image.url !== url));
  };

  /** Troca dois itens de lugar sem mexer na lista original. */
  const trocarDeLugar = <T,>(lista: T[], de: number, para: number) => {
    if (para < 0 || para >= lista.length) return lista;

    const copia = [...lista];
    [copia[de], copia[para]] = [copia[para], copia[de]];
    return copia;
  };

  /**
   * O que pode ser indicado: todo produto menos o proprio e os ja
   * escolhidos. Indicar a si mesmo so repetiria o cartao na pagina.
   */
  const candidatosARelacionar = useMemo(() => {
    const termo = buscaDeRelacionado.trim().toLowerCase();
    if (termo.length < 2) return [];

    const jaEscolhidos = new Set(relacionados.map((indicado) => indicado.id));

    return products
      .filter((produto) => produto.id !== editingProduct?.id && !jaEscolhidos.has(produto.id))
      .filter(
        (produto) =>
          produto.name.toLowerCase().includes(termo) || String(produto.sku || "").toLowerCase().includes(termo),
      )
      .slice(0, 20);
  }, [buscaDeRelacionado, products, relacionados, editingProduct]);

  const adicionarRelacionado = (produto: Product) => {
    setRelacionados((atual) => [
      ...atual,
      {
        id: produto.id,
        name: produto.name,
        slug: produto.slug,
        sku: produto.sku,
        mainImageUrl: produto.mainImageUrl,
        salePrice: Number(produto.salePrice),
      },
    ]);
    setBuscaDeRelacionado('');
  };

  const resetProductForm = () => {
    setForm(initialProductForm);
    setPriceTierRows([]);
    setVariantRows([]);
    setRelacionados([]);
    setBuscaDeRelacionado('');
    setEditingProduct(null);
    setIsNcmManuallyEdited(false);
    setIsCestManuallyEdited(false);
    isCestManuallyEditedRef.current = false;
    setUploadedImages([]);
    setPersonalizationArtImages([]);
    setMainImageUrl('');
    setNcmSuggestions([]);
    setMessage('');
  };

  const editProduct = (product: Product) => {
    if (mode === 'list') {
      // A edicao acontece na tela de cadastro; envia o produto para la.
      onRequestEdit?.(product);
      return;
    }

    setEditingProduct(product);
    setRelacionados(product.relacionados || []);
    setBuscaDeRelacionado('');
    setIsNcmManuallyEdited(true);
    skipNcmSearchRef.current = true;
    // CEST ja gravado e tratado como preenchimento manual: a consulta automatica
    // nao pode sobrescrever nem limpar o que ja esta no cadastro.
    setIsCestManuallyEdited(Boolean(product.cest));
    isCestManuallyEditedRef.current = Boolean(product.cest);
    setPriceTierRows(
      (product.priceTiers || [])
        .slice()
        .sort((a, b) => a.minQuantity - b.minQuantity)
        .map((tier) => ({ minQuantity: String(tier.minQuantity), unitPrice: String(tier.unitPrice) })),
    );
    setVariantRows(
      (product.variants || []).map((variant) => ({
        color: variant.color || '',
        size: variant.size || '',
        sku: variant.sku || '',
        stockQuantity: String(variant.stockQuantity ?? 0),
        priceDelta: variant.priceDelta ? String(variant.priceDelta) : '',
        imageUrl: variant.imageUrl || '',
        isPersonalizable: variant.isPersonalizable === true,
        // Variacao gravada antes disto vinha vazia querendo dizer "igual ao
        // produto"; agora cada uma carrega o seu proprio modo.
        personalizationMode: modoDaVariacao(
          product.personalizationMode || 'ambos',
          variant.personalizationMode || product.personalizationMode || 'ambos',
        ),
      })),
    );
    setForm({
      sku: product.sku || '',
      name: product.name || '',
      salePrice: String(product.salePrice || product.price || ''),
      costPrice: product.costPrice !== null && product.costPrice !== undefined ? String(product.costPrice) : '',
      promotionalPrice: product.promotionalPrice !== null && product.promotionalPrice !== undefined ? String(product.promotionalPrice) : '',
      stockQuantity: String(product.stockQuantity ?? product.stock ?? 0),
      minimumStock: String(product.minimumStock ?? 0),
      status: (product.stockQuantity ?? product.stock ?? 0) >= 1 && product.status === 'active' ? 'active' : 'inactive',
      weight: String(product.weight || product.grossWeight || ''),
      freightQuoteAbove: product.freightQuoteAbove ? String(product.freightQuoteAbove) : '',
      length: product.length !== null && product.length !== undefined ? String(product.length) : '',
      width: product.width !== null && product.width !== undefined ? String(product.width) : '',
      height: product.height !== null && product.height !== undefined ? String(product.height) : '',
      unit: product.unit || 'UN',
      ncm: product.ncm || '',
      cest: product.cest || '',
      origin: product.origin || '0',
      categoryId: categories.find((category) => category.name === (product.categoryName || product.category))?.id || '',
      shortDescription: product.shortDescription || '',
      longDescription: product.longDescription || product.description || '',
      metaTitle: product.metaTitle || '',
      metaDescription: product.metaDescription || '',
      tags: (product.tags || []).join(', '),
      isPersonalizable: Boolean(product.isPersonalizable),
      personalizationMode: product.personalizationMode || 'ambos',
      // Nulo volta como campo vazio, que e justamente "usa o da
      // categoria". Virar '0' aqui mudaria o significado ao salvar de novo.
      personalizationFee:
        product.personalizationFee === null || product.personalizationFee === undefined
          ? ''
          : String(product.personalizationFee),
    });
    const productImages = (product.imageGallery && product.imageGallery.length > 0 ? product.imageGallery : product.images.map((url) => ({ alt: '', url }))).map(
      (image, index) => ({
        originalName: image.alt || `Imagem ${index + 1}`,
        fileName: image.url.split('/').pop() || image.url,
        url: image.url,
        size: 0,
        mimeType: 'image/*',
      }),
    );
    const artImages = (product.predefinedPersonalizationArts || product.personalizationArts || []).map((art, index) => ({
      originalName: art.name || `Arte ${index + 1}`,
      fileName: art.url.split('/').pop() || art.url,
      url: art.url,
      size: 0,
      mimeType: 'image/*',
    }));
    setUploadedImages(productImages);
    setPersonalizationArtImages(artImages);
    setMainImageUrl(product.mainImageUrl || productImages[0]?.url || '');
    setMessage(`Editando ${product.name}.`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (mode === 'register' && editRequest) {
      editProduct(editRequest);
      onEditRequestConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, editRequest]);

  const deleteProduct = async () => {
    if (!productPendingDelete) return;

    setIsDeletingProduct(true);
    setMessage('');

    try {
      const response = await fetch(`/api/products/${productPendingDelete.id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${getAuthToken()}`,
        },
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel excluir o produto.');
      }

      onProductDeleted(productPendingDelete.id);
      if (editingProduct?.id === productPendingDelete.id) resetProductForm();
      setProductPendingDelete(null);
      setMessage(data.message || 'Produto excluido com sucesso.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel excluir o produto.');
    } finally {
      setIsDeletingProduct(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setMessage('');

    const payload = {
      ...form,
      salePrice: Number(form.salePrice),
      costPrice: form.costPrice ? Number(form.costPrice) : undefined,
      promotionalPrice: form.promotionalPrice ? Number(form.promotionalPrice) : undefined,
      // Com grade de variacoes o estoque do produto e a soma das linhas
      stockQuantity: stockQuantityValue,
      minimumStock: Number(form.minimumStock || 0),
      status: stockQuantityValue >= 1 && form.status === 'active' ? 'active' : 'inactive',
      weight: Number(form.weight),
      length: form.length ? Number(form.length) : undefined,
      width: form.width ? Number(form.width) : undefined,
      height: form.height ? Number(form.height) : undefined,
      ncm: form.ncm.replace(/\D/g, ''),
      cest: form.cest.replace(/\D/g, ''),
      priceTiers: priceTierRows
        .filter((row) => row.minQuantity !== '' || row.unitPrice !== '')
        .map((row) => ({ minQuantity: Number(row.minQuantity), unitPrice: Number(row.unitPrice) })),
      variants: variantRows
        .filter((row) => row.color.trim() || row.size.trim())
        .map((row) => ({
          color: row.color.trim(),
          size: row.size.trim(),
          sku: row.sku.trim(),
          stockQuantity: Number(row.stockQuantity || 0),
          priceDelta: row.priceDelta ? Number(row.priceDelta) : 0,
          imageUrl: row.imageUrl,
          isPersonalizable: row.isPersonalizable,
          personalizationMode: modoDaVariacao(form.personalizationMode, row.personalizationMode),
        })),
      categoryId: form.categoryId,
      mainImageUrl: mainImageUrl || uploadedImages[0]?.url || '',
      images: uploadedImages.map((image) => image.url),
      personalizationMode: form.personalizationMode,
      // Vai como string mesmo, inclusive vazia: e o servidor que traduz
      // vazio em nulo. Mandar 0 daqui diria "de graca" quando o lojista
      // so nao preencheu.
      personalizationFee: form.personalizationFee,
      personalizationArts: form.isPersonalizable
        ? personalizationArtImages.map((image, index) => ({
            name: image.originalName || `Arte ${index + 1}`,
            url: image.url,
          }))
        : [],
      tags: form.tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      relacionados: relacionados.map((indicado) => indicado.id),
      freightQuoteAbove: Number(form.freightQuoteAbove) || 0,
    };

    try {
      const response = await fetch(editingProduct ? `/api/products/${editingProduct.id}` : '/api/products', {
        method: editingProduct ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ message: 'Nao foi possivel salvar o produto.' }));
        throw new Error(error.message);
      }

      const product = (await response.json()) as Product;
      onProductSaved(product, editingProduct ? 'edit' : 'create');
      resetProductForm();
      setMessage(editingProduct ? 'Produto atualizado com sucesso.' : 'Produto cadastrado com sucesso.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel salvar o produto.');
    } finally {
      setIsSaving(false);
    }
  };

  // Criacao rapida de categoria dentro do cadastro de produto. Nao usa <form>
  // proprio: um form dentro de outro e HTML invalido e fazia o botao submeter o
  // cadastro do produto.
  const createInlineCategory = async () => {
    if (!inlineCategoryName.trim()) {
      setMessage('Informe o nome da nova categoria.');
      return;
    }

    setIsSavingInlineCategory(true);
    setMessage('');

    try {
      const response = await fetch('/api/categories', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify({
          name: inlineCategoryName,
          description: inlineCategoryDescription,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as Category & { message?: string };

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel criar a categoria.');
      }

      onCategorySaved(data, 'create');
      updateField('categoryId', data.id);
      setInlineCategoryName('');
      setInlineCategoryDescription('');
      setIsCreatingCategoryInline(false);
      setMessage('Categoria criada e selecionada para o produto.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel criar a categoria.');
    } finally {
      setIsSavingInlineCategory(false);
    }
  };

  return (
    <>
    <AnimatePresence mode="wait">
      <motion.div
        key="products"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -12 }}
        className="space-y-8"
      >
        {mode === 'register' && (
        <section className="glass rounded-[2rem] p-6 lg:p-8">
          <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                <Barcode size={16} /> Cadastro fiscal
              </div>
              <h1 className="text-3xl font-black uppercase tracking-tight">Cadastrar Produto</h1>
              {editingProduct && (
                <div className="mt-2 text-[10px] font-black uppercase tracking-widest text-brand-accent">
                  Editando {editingProduct.name}
                </div>
              )}
            </div>
            <div className="max-w-xl text-sm leading-relaxed text-white/50">
              O NCM consulta o backend em <span className="font-bold text-white/70">/api/ncm/search</span>. Quando a API IBPT estiver configurada no servidor, as sugestoes aparecem aqui.
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <FormSection title="Identificacao" description="Como o produto e reconhecido no sistema e onde ele fica no catalogo.">
              <div className="grid gap-4 lg:grid-cols-12">
                <label className="space-y-2 lg:col-span-3">
                  <span className={fieldLabelClass}>SKU</span>
                  <input
                    required
                    value={form.sku}
                    onChange={(event) => updateField('sku', event.target.value.toUpperCase())}
                    className={inputClass}
                    placeholder="COD-001"
                  />
                </label>

                <label className="space-y-2 lg:col-span-6">
                  <span className={fieldLabelClass}>Nome do produto</span>
                  <input
                    required
                    value={form.name}
                    onChange={(event) => {
                      updateField('name', event.target.value);
                      if (!isNcmManuallyEdited) {
                        updateField('ncm', '');
                        setNcmSuggestions([]);
                      }
                    }}
                    onBlur={autoFillNcmFromName}
                    className={inputClass}
                    placeholder="Nome comercial"
                  />
                </label>

                <div className="space-y-2 lg:col-span-3">
                  <span className={fieldLabelClass}>Categoria</span>
                  <div className="flex gap-2">
                    <select
                      required
                      value={form.categoryId}
                      onChange={(event) => updateField('categoryId', event.target.value)}
                      className={cn(selectClass, 'min-w-0 flex-1')}
                    >
                      <option value="">Selecione</option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.parentName ? `${category.parentName} > ${category.name}` : category.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setIsCreatingCategoryInline((current) => !current)}
                      title="Criar categoria sem sair do cadastro"
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-brand-accent/30 text-brand-accent transition hover:border-brand-accent hover:bg-brand-accent/10"
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                  {categories.length === 0 && (
                    <p className={hintClass}>Crie uma categoria para liberar o cadastro do produto.</p>
                  )}
                </div>

                <Presence>
                  {isCreatingCategoryInline && (
                    <motion.div
                      initial={{ opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="rounded-2xl border border-brand-accent/20 bg-brand-accent/[0.06] p-4 lg:col-span-12"
                    >
                      <div className="grid gap-3 md:grid-cols-[1fr_1.4fr_auto_auto] md:items-end">
                        <label className="space-y-2">
                          <span className={fieldLabelClass}>Nova categoria</span>
                          <input
                            value={inlineCategoryName}
                            onChange={(event) => setInlineCategoryName(event.target.value)}
                            onKeyDown={(event) => {
                              // Enter cria a categoria, sem submeter o cadastro do produto
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                createInlineCategory();
                              }
                            }}
                            className={cn(inputClass, 'h-11')}
                            placeholder="Nome"
                          />
                        </label>
                        <label className="space-y-2">
                          <span className={fieldLabelClass}>Descricao</span>
                          <input
                            value={inlineCategoryDescription}
                            onChange={(event) => setInlineCategoryDescription(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                createInlineCategory();
                              }
                            }}
                            className={cn(inputClass, 'h-11')}
                            placeholder="Opcional"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setIsCreatingCategoryInline(false)}
                          className="flex h-11 items-center justify-center rounded-xl border border-white/10 px-4 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-white/25 hover:text-white"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={createInlineCategory}
                          disabled={isSavingInlineCategory}
                          className="flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-accent px-4 text-[10px] font-black uppercase tracking-widest text-brand-bg transition hover:bg-brand-accent/90 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Save size={14} />
                          {isSavingInlineCategory ? 'Criando' : 'Criar'}
                        </button>
                      </div>
                    </motion.div>
                  )}
                </Presence>
              </div>
            </FormSection>

            <FormSection title="Precos" description="Preco de venda e o valor cheio. Custo e promocional sao opcionais.">
              <div className="grid gap-4 lg:grid-cols-12">
                <label className="space-y-2 lg:col-span-4">
                  <span className={fieldLabelClass}>Preco de venda (R$)</span>
                  <input
                    required
                    min="0"
                    step="0.01"
                    type="number"
                    value={form.salePrice}
                    onChange={(event) => updateField('salePrice', event.target.value)}
                    className={inputClass}
                    placeholder="0,00"
                  />
                </label>

                <label className="space-y-2 lg:col-span-4">
                  <span className={fieldLabelClass}>Preco de custo (R$)</span>
                  <input
                    min="0"
                    step="0.01"
                    type="number"
                    value={form.costPrice}
                    onChange={(event) => updateField('costPrice', event.target.value)}
                    className={inputClass}
                    placeholder="0,00"
                  />
                </label>

                <label className="space-y-2 lg:col-span-4">
                  <span className={fieldLabelClass}>Preco promocional (R$)</span>
                  <input
                    min="0"
                    step="0.01"
                    type="number"
                    value={form.promotionalPrice}
                    onChange={(event) => updateField('promotionalPrice', event.target.value)}
                    className={inputClass}
                    placeholder="0,00"
                  />
                </label>
              </div>
            </FormSection>

            <FormSection
              title="Precos de atacado"
              description="Quanto mais o cliente leva, mais barata fica a unidade. Cadastre quantas faixas quiser (ex.: 100 un., 200 un., 500 un.) - vale sempre a faixa de maior quantidade ja atingida. Sem faixas, o produto usa so o preco normal."
              action={
                <button
                  type="button"
                  onClick={addPriceTierRow}
                  className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-brand-accent/30 px-4 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:border-brand-accent hover:bg-brand-accent/10"
                >
                  <Plus size={14} /> Adicionar faixa
                </button>
              }
            >
              {priceTierRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-6 text-center text-[10px] font-black uppercase tracking-widest text-white/30">
                  Nenhuma faixa de atacado cadastrada
                </div>
              ) : (
                <div className="space-y-3">
                  {priceTierRows.map((row, index) => (
                    <div key={index} className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                      <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
                        <label className="space-y-2">
                          <span className={fieldLabelClass}>A partir de (unidades)</span>
                          <input
                            min="2"
                            step="1"
                            type="number"
                            value={row.minQuantity}
                            onChange={(event) => updatePriceTierRow(index, 'minQuantity', event.target.value)}
                            className={inputClass}
                            placeholder="Ex: 100"
                          />
                        </label>

                        <label className="space-y-2">
                          <span className={fieldLabelClass}>Preco por unidade (R$)</span>
                          <input
                            min="0"
                            step="0.01"
                            type="number"
                            value={row.unitPrice}
                            onChange={(event) => updatePriceTierRow(index, 'unitPrice', event.target.value)}
                            className={inputClass}
                            placeholder="0,00"
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => removePriceTierRow(index)}
                          title="Remover faixa"
                          className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 text-white/40 transition hover:border-red-400/40 hover:text-red-300"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>

                      {priceTierPreviews[index]?.text && (
                        <div
                          className={cn(
                            'mt-3 rounded-xl border px-4 py-3',
                            priceTierPreviews[index].isError
                              ? 'border-red-400/25 bg-red-500/[0.06]'
                              : 'border-brand-accent/20 bg-brand-accent/[0.06]',
                          )}
                        >
                          <div
                            className={cn(
                              'text-xs font-bold leading-relaxed',
                              priceTierPreviews[index].isError ? 'text-red-200/80' : 'text-white/60',
                            )}
                          >
                            {priceTierPreviews[index].text}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </FormSection>

            <FormSection
              title="Variacoes"
              description="Use quando o mesmo produto tem cores ou tamanhos diferentes. Cada linha tem estoque proprio e pode ter foto e acrescimo de preco. Com a grade preenchida, o estoque do produto passa a ser a soma das variacoes."
              action={
                <button
                  type="button"
                  onClick={addVariantRow}
                  className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-brand-accent/30 px-4 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:border-brand-accent hover:bg-brand-accent/10"
                >
                  <Plus size={14} /> Adicionar variacao
                </button>
              }
            >
              {variantRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-6 text-center text-[10px] font-black uppercase tracking-widest text-white/30">
                  Produto sem variacoes
                </div>
              ) : (
                <div className="space-y-3">
                  {variantRows.map((row, index) => (
                    <div key={index} className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                      <div className="grid gap-3 md:grid-cols-[auto_1fr_1fr_auto] md:items-end xl:grid-cols-[auto_1fr_1fr_1fr_1fr_1fr_auto]">
                        <div className="space-y-2">
                          <span className={cn('block', fieldLabelClass)}>Foto</span>
                          <label
                            className="flex h-12 w-12 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/30 text-white/30 transition hover:border-brand-accent/40"
                            title="Foto desta variacao"
                          >
                            {row.imageUrl ? (
                              <img src={row.imageUrl} alt={row.color || row.size} className="h-full w-full object-cover" />
                            ) : variantImageUploadIndex === index ? (
                              <Upload size={16} className="animate-pulse text-brand-accent" />
                            ) : (
                              <ImageIcon size={16} />
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(event) => uploadVariantImage(index, event)}
                            />
                          </label>
                        </div>

                        <label className="space-y-2">
                          <span className={fieldLabelClass}>Cor</span>
                          <input
                            value={row.color}
                            onChange={(event) => updateVariantRow(index, 'color', event.target.value)}
                            className={inputClass}
                            placeholder="Ex: Azul"
                          />
                        </label>

                        <label className="space-y-2">
                          <span className={fieldLabelClass}>Tamanho</span>
                          <input
                            value={row.size}
                            onChange={(event) => updateVariantRow(index, 'size', event.target.value)}
                            className={inputClass}
                            placeholder="Ex: M"
                          />
                        </label>

                        <label className="space-y-2">
                          <span className={fieldLabelClass}>Estoque</span>
                          <input
                            min="0"
                            step="1"
                            type="number"
                            value={row.stockQuantity}
                            onChange={(event) => updateVariantRow(index, 'stockQuantity', event.target.value)}
                            className={inputClass}
                          />
                        </label>

                        <label className="space-y-2">
                          <span className={fieldLabelClass}>Acrescimo (R$)</span>
                          <input
                            step="0.01"
                            type="number"
                            value={row.priceDelta}
                            onChange={(event) => updateVariantRow(index, 'priceDelta', event.target.value)}
                            className={inputClass}
                            placeholder="0,00"
                          />
                        </label>

                        <label className="space-y-2">
                          <span className={fieldLabelClass}>SKU</span>
                          <input
                            value={row.sku}
                            onChange={(event) => updateVariantRow(index, 'sku', event.target.value.toUpperCase())}
                            className={inputClass}
                            placeholder="Opcional"
                          />
                        </label>

                        {/* So faz sentido quando o produto aceita
                            personalizacao: a variacao restringe, nunca
                            concede o que o produto nao tem. */}
                        {form.isPersonalizable && (
                          <div className="space-y-2 md:col-span-full xl:col-span-full">
                            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-black/20 px-3 py-2">
                              <label className="flex cursor-pointer items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={row.isPersonalizable}
                                  onChange={(event) =>
                                    updateVariantRow(index, 'isPersonalizable', event.target.checked)
                                  }
                                  className="h-4 w-4 accent-brand-accent"
                                />
                                <span className="text-[10px] font-black uppercase tracking-widest text-white/55">
                                  Esta variacao aceita gravacao
                                </span>
                              </label>

                              {row.isPersonalizable && (
                                <label className="flex items-center gap-2">
                                  <span className="text-[10px] font-black uppercase tracking-widest text-white/35">
                                    Tipo
                                  </span>
                                  <select
                                    value={modoDaVariacao(form.personalizationMode, row.personalizationMode)}
                                    onChange={(event) =>
                                      updateVariantRow(index, 'personalizationMode', event.target.value)
                                    }
                                    className="h-9 rounded-lg border border-white/10 bg-white/5 px-2 text-xs text-white/70 focus:border-brand-accent focus:outline-none"
                                  >
                                    {modosDaVariacao(form.personalizationMode).map((modo) => (
                                      <option key={modo.id} value={modo.id}>
                                        {modo.rotulo}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              )}
                            </div>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => removeVariantRow(index)}
                          title="Remover variacao"
                          className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 text-white/40 transition hover:border-red-400/40 hover:text-red-300"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  ))}

                  <div className="rounded-xl border border-brand-accent/20 bg-brand-accent/[0.06] px-4 py-3">
                    <div className="text-xs font-bold leading-relaxed text-white/60">
                      Estoque total da grade: {variantsStockTotal} un.
                    </div>
                  </div>
                </div>
              )}
            </FormSection>

            <FormSection title="Estoque e disponibilidade" description="Produtos sem estoque ficam inativos e nao aparecem na loja.">
              <div className="grid gap-4 lg:grid-cols-12">
                <label className="space-y-2 lg:col-span-3">
                  <span className={fieldLabelClass}>Unidade</span>
                  <select
                    value={form.unit}
                    onChange={(event) => updateField('unit', event.target.value)}
                    className={selectClass}
                  >
                    {units.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-2 lg:col-span-3">
                  <span className={fieldLabelClass}>Estoque</span>
                  <input
                    min="0"
                    type="number"
                    readOnly={hasVariantGrid}
                    value={hasVariantGrid ? String(variantsStockTotal) : form.stockQuantity}
                    onChange={(event) => handleStockQuantityChange(event.target.value)}
                    className={cn(inputClass, hasVariantGrid && 'cursor-not-allowed opacity-60')}
                  />
                  {hasVariantGrid && <p className={hintClass}>Somado a partir da grade de variacoes.</p>}
                </label>

                <label className="space-y-2 lg:col-span-3">
                  <span className={fieldLabelClass}>Estoque minimo</span>
                  <input
                    min="0"
                    type="number"
                    value={form.minimumStock}
                    onChange={(event) => updateField('minimumStock', event.target.value)}
                    className={inputClass}
                  />
                </label>

                <label className="space-y-2 lg:col-span-3">
                  <span className={fieldLabelClass}>Status</span>
                  <select
                    value={form.status}
                    onChange={(event) => handleStatusChange(event.target.value as Product['status'])}
                    className={selectClass}
                  >
                    <option value="active" disabled={!hasStockAvailable}>Ativo</option>
                    <option value="inactive">Inativo</option>
                  </select>
                  {!hasStockAvailable && (
                    <p className="text-[10px] font-bold uppercase leading-relaxed text-red-200/70">
                      Produtos sem estoque permanecem inativos.
                    </p>
                  )}
                </label>
              </div>
            </FormSection>

            <FormSection title="Dados fiscais" description="O NCM sugere codigos pelo nome do produto. O CEST digitado aqui sempre vale sobre a sugestao automatica.">
              <div className="grid gap-4 lg:grid-cols-12">
                <label className="relative space-y-2 lg:col-span-4">
                  <span className={fieldLabelClass}>NCM</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                    <input
                      required
                      inputMode="numeric"
                      maxLength={8}
                      value={form.ncm}
                      onChange={(event) => {
                        setIsNcmManuallyEdited(true);
                        updateField('ncm', event.target.value.replace(/\D/g, '').slice(0, 8));
                      }}
                      className={cn(inputClass, 'pl-10')}
                      placeholder="8 digitos"
                    />
                  </div>
                  {(isSearchingNcm || ncmSuggestions.length > 0) && (
                    <div className="absolute left-0 right-0 top-full z-20 mt-2 max-h-56 overflow-y-auto overflow-x-hidden rounded-xl border border-brand-accent/20 bg-[#07111d] shadow-2xl">
                      {isSearchingNcm || isAutoFillingNcm ? (
                        <div className="px-4 py-3 text-xs font-bold uppercase text-white/40">Buscando NCM...</div>
                      ) : (
                        ncmSuggestions.map((suggestion) => {
                          const code = suggestion.codigo || suggestion.code || suggestion.ncm || '';
                          const description = suggestion.descricao || suggestion.description || 'NCM sugerido';
                          return (
                            <button
                              key={`${code}-${description}`}
                              type="button"
                              onClick={() => selectNcm(suggestion)}
                              className="block w-full px-4 py-3 text-left text-xs transition hover:bg-white/5"
                            >
                              <span className="font-black text-brand-accent">{code}</span>
                              <span className="ml-2 text-white/50">{description}</span>
                              {suggestion.contexto && (
                                <span className="mt-1 block truncate text-[10px] leading-relaxed text-white/30">
                                  {suggestion.contexto}
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </label>

                <label className="space-y-2 lg:col-span-4">
                  <span className={fieldLabelClass}>CEST</span>
                  <div className="relative">
                    <input
                      value={form.cest}
                      onChange={(event) => changeCest(event.target.value)}
                      className={cn(inputClass, isAutoFillingCest && 'pr-24')}
                      placeholder="Opcional"
                    />
                    {isAutoFillingCest && (
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[9px] font-black uppercase tracking-widest text-brand-accent">
                        Buscando
                      </span>
                    )}
                  </div>
                </label>

                <label className="space-y-2 lg:col-span-4">
                  <span className={fieldLabelClass}>Origem</span>
                  <select
                    value={form.origin}
                    onChange={(event) => updateField('origin', event.target.value)}
                    className={selectClass}
                  >
                    <option value="0">0 - Nacional</option>
                    <option value="1">1 - Importado direto</option>
                    <option value="2">2 - Importado mercado interno</option>
                    <option value="3">3 - Nacional, conteudo importado &gt; 40%</option>
                    <option value="4">4 - Nacional conforme PPB</option>
                    <option value="5">5 - Nacional, conteudo importado &lt;= 40%</option>
                    <option value="6">6 - Importado sem similar nacional</option>
                    <option value="7">7 - Nacional, conteudo importado &gt; 70%</option>
                    <option value="8">8 - Nacional, conteudo importado &gt; 70%</option>
                  </select>
                </label>
              </div>
            </FormSection>

            <FormSection title="Peso e dimensoes" description="Usado no calculo de frete. Peso e obrigatorio; as medidas sao opcionais.">
              <div className="grid gap-4 lg:grid-cols-12">
                <label className="space-y-2 lg:col-span-3">
                  <span className={fieldLabelClass}>Peso (kg)</span>
                  <input
                    required
                    min="0"
                    step="0.001"
                    type="number"
                    value={form.weight}
                    onChange={(event) => updateField('weight', event.target.value)}
                    className={inputClass}
                    placeholder="0,000"
                  />
                </label>

                {(['length', 'width', 'height'] as const).map((field) => (
                  <label key={field} className="space-y-2 lg:col-span-3">
                    <span className={fieldLabelClass}>
                      {field === 'length' ? 'Comprimento' : field === 'width' ? 'Largura' : 'Altura'} (cm)
                    </span>
                    <input
                      min="0"
                      step="0.01"
                      type="number"
                      value={form[field]}
                      onChange={(event) => updateField(field, event.target.value)}
                      className={inputClass}
                      placeholder="0,00"
                    />
                  </label>
                ))}

                {/* No atacado a cotacao automatica para de servir: ela nao
                    enxerga carga fechada nem negociacao com a transportadora,
                    e costuma sair mais cara do que a loja consegue por
                    telefone. Acima do limite a loja avisa que cota ela mesma. */}
                <label className="space-y-2 lg:col-span-6">
                  <span className={fieldLabelClass}>Cotar o frete pela loja acima de</span>
                  <div className="flex items-center gap-3">
                    <input
                      min="0"
                      step="1"
                      type="number"
                      value={form.freightQuoteAbove}
                      onChange={(event) => updateField('freightQuoteAbove', event.target.value)}
                      className={inputClass}
                      placeholder="0"
                    />
                    <span className="shrink-0 text-xs font-bold uppercase tracking-widest text-white/35">
                      unidades
                    </span>
                  </div>
                  <span className={hintClass}>
                    Ate esta quantidade o frete sai pela transportadora, normal. Acima dela a loja avisa
                    que vai cotar a entrega para conseguir um valor melhor. Zero ou vazio: sempre
                    automatico.
                  </span>
                </label>
              </div>
            </FormSection>

            <FormSection
              title="Personalizacao"
              description="Defina se o cliente podera escolher arte, texto ou enviar arquivo na compra."
              action={
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 transition hover:border-brand-accent/40">
                  <input
                    type="checkbox"
                    checked={form.isPersonalizable}
                    onChange={(event) => {
                      updateField('isPersonalizable', event.target.checked);
                      if (!event.target.checked) setPersonalizationArtImages([]);
                    }}
                    className="h-4 w-4 accent-brand-accent"
                  />
                  <span className="text-[10px] font-black uppercase tracking-widest text-white/60">Produto personalizavel</span>
                </label>
              }
            >
              {form.isPersonalizable ? (
                <div className="space-y-4">
                  <div>
                    <span className={fieldLabelClass}>O que o cliente pode personalizar</span>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {MODOS_DE_PERSONALIZACAO.map((modo) => (
                        <button
                          key={modo.id}
                          type="button"
                          onClick={() => updateField('personalizationMode', modo.id)}
                          aria-pressed={form.personalizationMode === modo.id}
                          className={cn(
                            'rounded-xl border px-4 py-2 text-[10px] font-black uppercase tracking-widest transition',
                            form.personalizationMode === modo.id
                              ? 'border-brand-accent bg-brand-accent/10 text-brand-accent'
                              : 'border-white/10 text-white/50 hover:border-white/30',
                          )}
                        >
                          {modo.rotulo}
                        </button>
                      ))}
                    </div>
                    <p className={cn(hintClass, 'mt-2')}>
                      Vale para o produto inteiro. Cada variacao pode restringir ainda mais, na aba de variacoes.
                    </p>
                  </div>

                  <div>
                    <label className={fieldLabelClass} htmlFor="personalizationFee">
                      Taxa de personalizacao (R$ por peca)
                    </label>
                    <input
                      id="personalizationFee"
                      type="text"
                      inputMode="decimal"
                      value={form.personalizationFee}
                      onChange={(event) => updateField('personalizationFee', event.target.value)}
                      placeholder="Deixe vazio para usar o da categoria"
                      className={inputClass}
                    />
                    <p className={cn(hintClass, 'mt-2')}>
                      Vazio nao e zero. Vazio usa a taxa da categoria; zero cobra nada nesta peca, mesmo que
                      a categoria cobre. O valor a partir do qual a personalizacao sai de graca fica em
                      Configuracoes, e vale para a loja toda.
                    </p>
                  </div>

                  <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-brand-accent/30 bg-brand-accent/[0.04] px-4 py-5 text-center transition hover:border-brand-accent/70 hover:bg-brand-accent/[0.08]">
                    <ImageIcon className="mb-3 text-brand-accent" size={24} />
                    <span className="text-xs font-black uppercase tracking-widest text-white/60">
                      {isUploadingPersonalizationArts ? 'Enviando artes...' : 'Selecionar artes pre-estabelecidas'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={isUploadingPersonalizationArts}
                      onChange={handlePersonalizationArtUpload}
                      className="sr-only"
                    />
                  </label>

                  {personalizationArtImages.length > 0 && (
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                      {personalizationArtImages.map((image, index) => (
                        <div key={image.url} className="overflow-hidden rounded-2xl border border-white/5 bg-white/[0.03]">
                          <div className="aspect-square bg-black/20">
                            <img src={image.url} alt={image.originalName} className="h-full w-full object-cover" />
                          </div>
                          <div className="space-y-3 p-4">
                            <div className="truncate text-[10px] font-black uppercase tracking-widest text-white/50">
                              Arte {index + 1}: {image.originalName}
                            </div>
                            <button
                              type="button"
                              onClick={() => removePersonalizationArt(image.url)}
                              className="flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-red-400/20 bg-red-500/10 text-[10px] font-black uppercase text-red-200 transition hover:border-red-400/50 hover:bg-red-500/20"
                            >
                              <Trash2 size={14} />
                              Remover
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-6 text-center text-[10px] font-black uppercase tracking-widest text-white/30">
                  Produto sem personalizacao
                </div>
              )}
            </FormSection>

            <FormSection title="Imagens do produto" description="Envie uma ou mais imagens e selecione qual sera a principal.">
              <div className="space-y-4">
                <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-brand-accent/30 bg-brand-accent/[0.04] px-4 py-6 text-center transition hover:border-brand-accent/70 hover:bg-brand-accent/[0.08]">
                  <Upload className="mb-3 text-brand-accent" size={24} />
                  <span className="text-xs font-black uppercase tracking-widest text-white/60">
                    {isUploadingImages ? 'Enviando imagens...' : 'Selecionar imagens'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={isUploadingImages}
                    onChange={handleImageUpload}
                    className="sr-only"
                  />
                </label>

                {uploadedImages.length > 0 && (
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {uploadedImages.map((image) => (
                      <div key={image.url} className="overflow-hidden rounded-2xl border border-white/5 bg-white/[0.03]">
                        <div className="aspect-square bg-black/20">
                          <img src={image.url} alt={image.originalName} className="h-full w-full object-cover" />
                        </div>
                        <div className="space-y-3 p-4">
                          <label className="flex items-center gap-3 text-[10px] font-black uppercase tracking-widest text-white/50">
                            <input
                              type="radio"
                              name="main-product-image"
                              checked={mainImageUrl === image.url}
                              onChange={() => setMainImageUrl(image.url)}
                              className="h-4 w-4 accent-brand-accent"
                            />
                            Imagem principal
                          </label>
                          <button
                            type="button"
                            onClick={() => removeUploadedImage(image.url)}
                            className="flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-red-400/20 bg-red-500/10 text-[10px] font-black uppercase text-red-200 transition hover:border-red-400/50 hover:bg-red-500/20"
                          >
                            <Trash2 size={14} />
                            Remover
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </FormSection>

            <FormSection title="Descricao e busca" description="Textos que aparecem na loja e ajudam o produto a ser encontrado.">
              <div className="grid gap-4 lg:grid-cols-12">
                <label className="space-y-2 lg:col-span-6">
                  <span className={fieldLabelClass}>Descricao curta</span>
                  <textarea
                    value={form.shortDescription}
                    onChange={(event) => updateField('shortDescription', event.target.value)}
                    className={textareaClass}
                    placeholder="Resumo que aparece na vitrine"
                  />
                </label>

                <label className="space-y-2 lg:col-span-6">
                  <span className={fieldLabelClass}>Descricao longa</span>
                  <textarea
                    value={form.longDescription}
                    onChange={(event) => updateField('longDescription', event.target.value)}
                    className={textareaClass}
                    placeholder="Detalhes completos do produto"
                  />
                </label>

                <label className="space-y-2 lg:col-span-4">
                  <span className={fieldLabelClass}>Meta title</span>
                  <input
                    value={form.metaTitle}
                    onChange={(event) => updateField('metaTitle', event.target.value)}
                    className={inputClass}
                    placeholder="Titulo para o Google"
                  />
                </label>

                <label className="space-y-2 lg:col-span-4">
                  <span className={fieldLabelClass}>Meta description</span>
                  <input
                    value={form.metaDescription}
                    onChange={(event) => updateField('metaDescription', event.target.value)}
                    className={inputClass}
                    placeholder="Resumo para o Google"
                  />
                </label>

                <label className="space-y-2 lg:col-span-4">
                  <span className={fieldLabelClass}>Tags</span>
                  <input
                    value={form.tags}
                    onChange={(event) => updateField('tags', event.target.value)}
                    className={inputClass}
                    placeholder="tag1, tag2"
                  />
                </label>
              </div>
            </FormSection>

            {/* Produtos indicados: aparecem numa faixa abaixo deste produto
                na loja. A escolha e a mao de proposito - quem conhece a loja
                sabe que bomba combina com qual cuia melhor do que qualquer
                regra automatica por categoria. */}
            <FormSection
              title="Produtos relacionados"
              description="Aparecem logo abaixo deste produto na loja, como sugestao. A ordem aqui e a ordem la; indicado sem estoque nao e mostrado ao cliente."
            >
              {relacionados.length > 0 && (
                <div className="mb-4 space-y-2">
                  {relacionados.map((indicado, posicao) => (
                    <div
                      key={indicado.id}
                      className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.03] p-3"
                    >
                      <span className="w-6 shrink-0 text-center text-[10px] font-black text-white/25">{posicao + 1}</span>
                      {indicado.mainImageUrl ? (
                        <img src={indicado.mainImageUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/5 text-white/20">
                          <ImageIcon size={16} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{indicado.name}</p>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">
                          {indicado.sku} - {currency.format(indicado.salePrice)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={posicao === 0}
                        onClick={() => setRelacionados((atual) => trocarDeLugar(atual, posicao, posicao - 1))}
                        aria-label={"Subir " + indicado.name}
                        className="rounded-lg p-2 text-white/40 transition hover:bg-white/10 hover:text-white disabled:opacity-20"
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={posicao === relacionados.length - 1}
                        onClick={() => setRelacionados((atual) => trocarDeLugar(atual, posicao, posicao + 1))}
                        aria-label={"Descer " + indicado.name}
                        className="rounded-lg p-2 text-white/40 transition hover:bg-white/10 hover:text-white disabled:opacity-20"
                      >
                        <ChevronDown size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRelacionados((atual) => atual.filter((item) => item.id !== indicado.id))}
                        aria-label={"Tirar " + indicado.name}
                        className="rounded-lg p-2 text-red-300/60 transition hover:bg-red-500/10 hover:text-red-200"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <input
                value={buscaDeRelacionado}
                onChange={(event) => setBuscaDeRelacionado(event.target.value)}
                className={inputClass}
                placeholder="Buscar produto para indicar (nome ou SKU)"
              />

              {buscaDeRelacionado.trim().length >= 2 && (
                <div className="mt-3 max-h-64 space-y-1 overflow-y-auto rounded-xl border border-white/5 bg-black/20 p-2">
                  {candidatosARelacionar.length === 0 ? (
                    <p className="p-3 text-xs font-bold uppercase tracking-widest text-white/25">Nenhum produto encontrado</p>
                  ) : (
                    candidatosARelacionar.map((produto) => (
                      <button
                        key={produto.id}
                        type="button"
                        onClick={() => adicionarRelacionado(produto)}
                        className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition hover:bg-white/5"
                      >
                        {produto.mainImageUrl ? (
                          <img src={produto.mainImageUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/5 text-white/20">
                            <ImageIcon size={14} />
                          </div>
                        )}
                        <span className="min-w-0 flex-1 truncate text-sm font-bold">{produto.name}</span>
                        <span className="shrink-0 text-[10px] font-bold uppercase tracking-widest text-white/30">
                          {currency.format(Number(produto.salePrice))}
                        </span>
                        <Plus size={14} className="shrink-0 text-brand-accent" />
                      </button>
                    ))
                  )}
                </div>
              )}
            </FormSection>

            <div className="flex flex-col gap-3 border-t border-white/5 pt-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="text-xs font-bold uppercase leading-relaxed text-white/40">{message}</div>
              <div className="flex flex-col gap-3 sm:flex-row">
                {editingProduct && (
                  <AdminButton type="button" variant="outline" onClick={resetProductForm} className="h-12">
                    <X size={16} />
                    Cancelar edicao
                  </AdminButton>
                )}
                <AdminButton type="submit" disabled={isSaving} className="h-12 disabled:cursor-not-allowed disabled:opacity-50">
                  <Save size={16} />
                  {isSaving ? 'Salvando' : editingProduct ? 'Atualizar' : 'Salvar'}
                </AdminButton>
              </div>
            </div>
          </form>
        </section>
        )}

        {mode === 'list' && (
        <>
        <section className="glass rounded-[2rem] p-6 lg:p-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                <PackageSearch size={16} /> Catalogo
              </div>
              <h1 className="text-3xl font-black uppercase tracking-tight">Lista de Produtos</h1>
              <div className="mt-2 text-[10px] font-black uppercase tracking-widest text-white/40">
                {visibleListProducts.length} de {products.length} produto{products.length === 1 ? '' : 's'}
              </div>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                <input
                  value={listQuery}
                  onChange={(event) => setListQuery(event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent sm:w-72"
                  placeholder="Buscar por nome, SKU ou categoria"
                />
              </div>
              <AdminButton
                type="button"
                className="h-12"
                onClick={() => {
                  resetProductForm();
                  onGoToRegister?.();
                }}
              >
                <Plus size={16} />
                Cadastrar produto
              </AdminButton>
            </div>
          </div>
          {message && <div className="mt-4 text-xs font-bold uppercase leading-relaxed text-white/40">{message}</div>}
        </section>

        <section className="grid gap-4">
          {visibleListProducts.length === 0 && (
            <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-8 text-center text-xs font-black uppercase tracking-widest text-white/35">
              {products.length === 0 ? 'Nenhum produto cadastrado ainda.' : 'Nenhum produto encontrado para esta busca.'}
            </div>
          )}
          {visibleListProducts.map((product) => (
            <div key={product.id} className="grid gap-4 rounded-2xl border border-white/5 bg-white/[0.03] p-5 md:grid-cols-[1fr_auto] md:items-center">
              <div>
                <div className="text-sm font-black uppercase">{product.name}</div>
                <div className="mt-2 flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-widest text-white/40">
                  <span>{product.unit}</span>
                  <span>NCM {product.ncm || 'pendente'}</span>
                  <span>{product.weight || product.grossWeight || 0} kg</span>
                  <span>Origem {product.origin}</span>
                  <span>{product.status}</span>
                  <span>{product.ibptFetchedAt ? `IBPT ${product.ibptVersion || 'atualizado'}` : 'IBPT pendente'}</span>
                  {(product.variants?.length || 0) > 0 && (
                    <span className="text-brand-accent/70">{product.variants?.length} variacoes</span>
                  )}
                  {(product.priceTiers?.length || 0) > 0 && (
                    <span className="text-brand-accent/70">{product.priceTiers?.length} faixas de atacado</span>
                  )}
                </div>
              </div>
              <div className="space-y-3 text-left md:text-right">
                <div className="text-sm font-black text-brand-accent">{currency.format(product.promotionalPrice || product.salePrice || product.price)}</div>
                <div className="mt-1 text-[10px] font-bold uppercase text-white/30">{product.stockQuantity ?? product.stock} em estoque</div>
                <div className="flex flex-wrap gap-2 md:justify-end">
                  <button
                    type="button"
                    onClick={() => editProduct(product)}
                    className="flex h-9 items-center justify-center gap-2 rounded-xl border border-brand-accent/25 bg-brand-accent/10 px-3 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:border-brand-accent/60 hover:bg-brand-accent/20"
                  >
                    <Pencil size={14} />
                    Editar
                  </button>
                  {canDeleteProducts && (
                    <button
                      type="button"
                      onClick={() => setProductPendingDelete(product)}
                      className="flex h-9 items-center justify-center gap-2 rounded-xl border border-red-400/20 bg-red-500/10 px-3 text-[10px] font-black uppercase tracking-widest text-red-200 transition hover:border-red-400/50 hover:bg-red-500/20"
                    >
                      <Trash2 size={14} />
                      Excluir
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </section>
        </>
        )}
      </motion.div>
    </AnimatePresence>

    <Presence>
      {productPendingDelete && (
        <motion.div
          className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 px-4 py-8 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.section
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            className="glass w-full max-w-md rounded-[2rem] border border-red-400/20 p-6"
          >
            <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-200">
              <Trash2 size={22} />
            </div>
            <div className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-red-200/70">Confirmar exclusao</div>
            <h3 className="text-2xl font-black uppercase tracking-tight">Excluir produto?</h3>
            <p className="mt-4 text-sm font-medium leading-relaxed text-white/45">
              O produto <span className="font-black text-white">{productPendingDelete.name}</span> sera removido do catalogo.
              Essa acao nao pode ser desfeita.
            </p>

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setProductPendingDelete(null)}
                disabled={isDeletingProduct}
                className="flex h-12 items-center justify-center rounded-xl border border-white/10 px-4 text-xs font-black uppercase tracking-widest text-white/50 transition hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={deleteProduct}
                disabled={isDeletingProduct}
                className="flex h-12 items-center justify-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 text-xs font-black uppercase tracking-widest text-red-200 transition hover:border-red-400/60 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 size={16} />
                {isDeletingProduct ? 'Excluindo' : 'Excluir'}
              </button>
            </div>
          </motion.section>
        </motion.div>
      )}
    </Presence>

    <Presence>
      {stockStatusWarning && (
        <motion.div
          className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 px-4 py-8 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.section
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            className="glass w-full max-w-md rounded-[2rem] border border-brand-accent/20 p-6"
          >
            <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-accent/15 text-brand-accent">
              <Package size={22} />
            </div>
            <div className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent/70">Estoque necessario</div>
            <h3 className="text-2xl font-black uppercase tracking-tight">Produto sem estoque</h3>
            <p className="mt-4 text-sm font-medium leading-relaxed text-white/45">
              Para ativar este produto, informe pelo menos 1 unidade em estoque. Enquanto o estoque estiver zerado,
              ele permanecera inativo.
            </p>

            <div className="mt-6">
              <button
                type="button"
                onClick={() => setStockStatusWarning(false)}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-brand-accent px-4 text-xs font-black uppercase tracking-widest text-brand-bg transition hover:bg-brand-accent/90"
              >
                Entendi
              </button>
            </div>
          </motion.section>
        </motion.div>
      )}
    </Presence>
    </>
  );
}

// --- Cargos e permissoes ---

async function apiCargos<T>(rota: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();

  const response = await fetch(rota, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });

  if (response.status === 204) return undefined as T;

  const dados = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((dados as { message?: string }).message || 'Nao foi possivel concluir.');

  return dados as T;
}

// --- Clientes no PDV ---
//
// Os dois PDVs (o do painel e o do vendedor) usam as mesmas chamadas: buscar
// pelo documento, trazer da Receita e guardar depois da venda. Mantidas aqui
// para as duas telas nao saírem do mesmo lugar.

/** Procura um cliente ja cadastrado pelo documento. Devolve null se nao houver. */
async function buscarClientePorDocumento(documento: string) {
  const digitos = onlyDigits(documento);
  if (digitos.length < 11) return null;

  try {
    return await apiCargos<Customer>(`/api/customers/documento/${digitos}`);
  } catch {
    // 404 e o caso normal: cliente novo
    return null;
  }
}

/** Traz os dados da empresa da base publica da Receita. */
async function consultarCnpjNaReceita(cnpj: string) {
  return apiCargos<CnpjLookup>(`/api/customers/cnpj/${onlyDigits(cnpj)}`);
}

/**
 * Guarda o cliente depois da venda.
 *
 * Falhar aqui nao pode derrubar a venda: o pedido ja foi registrado, e o
 * cadastro e uma comodidade para a proxima vez.
 */
async function guardarCliente(dados: Partial<Customer> & { document: string; name: string }) {
  try {
    return await apiCargos<Customer>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(dados),
    });
  } catch {
    return null;
  }
}

/** Formas de pagamento liberadas num canal, com reserva se a chamada falhar. */
async function carregarFormasDePagamento(canal: 'pdv' | 'seller') {
  try {
    const lista = await apiCargos<PaymentMethodConfig[]>(`/api/payment-methods?canal=${canal}`);
    return lista.length > 0 ? lista.map((m) => m.name) : paymentMethods;
  } catch {
    return paymentMethods;
  }
}

const cargoVazio = {
  name: '',
  description: '',
  baseRole: 'seller' as 'admin' | 'seller',
  commissionPercent: '0',
  permissions: [] as string[],
};

interface VersaoInstalada {
  commit: string;
  data: string;
  mensagem: string;
  ramo: string;
  alteracoesLocais: number;
  arquivosAlterados?: string[];
  atualizando: boolean;
  atualizandoDesde: string | null;
  scriptDisponivel: boolean;
}

interface NovidadeDoGit {
  commit: string;
  data: string;
  mensagem: string;
  autor: string;
}

/**
 * Atualizacao do sistema pelo Git.
 *
 * Area do suporte. Vale saber o que isto significa: com esta tela, a senha do
 * suporte deixa de dar acesso so aos dados e passa a publicar codigo no
 * servidor.
 */
/** Andamento publicado pelo script de atualizacao, passo a passo. */
type AndamentoDaAtualizacao = {
  passo: number;
  total: number;
  nome: string;
  situacao: 'rodando' | 'concluido' | 'falhou' | string;
  detalhe: string;
  inicio: string | null;
  percentual: number;
  passos: { nome: string; estado: 'ok' | 'falhou' | 'dispensado' | string; segundos: number }[];
};

const duracao = (segundos: number) => {
  if (segundos < 60) return `${segundos}s`;
  const minutos = Math.floor(segundos / 60);
  return `${minutos}min ${segundos % 60}s`;
};

/**
 * Barra de progresso da atualizacao.
 *
 * O numero vem do script: passos concluidos sobre passos previstos. Nao ha
 * relogio nem estimativa - uma barra que anda sozinha enquanto o servidor
 * esta parado e pior do que barra nenhuma, porque mente sobre o que esta
 * acontecendo.
 *
 * O total pode diminuir no meio do caminho, quando o script descobre que uma
 * reinstalacao de dependencia era desnecessaria. Diminuir o total so empurra
 * a barra para frente, nunca para tras.
 */
function BarraDeProgresso({
  andamento,
  semResposta = 0,
}: {
  andamento: AndamentoDaAtualizacao;
  /** Leituras seguidas sem resposta da API. Zero quando ela esta respondendo. */
  semResposta?: number;
}) {
  const falhou = andamento.situacao === 'falhou';
  // O script morreu no meio: ninguem vai terminar o passo que ficou aberto.
  const interrompido = andamento.situacao === 'interrompido';
  const concluido = andamento.situacao === 'concluido';
  const percentual = concluido ? 100 : andamento.percentual;
  const parou = falhou || interrompido;

  // Ate uns trinta segundos sem resposta e o reinicio normal da API, que e um
  // passo do proprio script. Mais do que isso e sinal de que algo nao voltou.
  const segundosSemResposta = semResposta * 2;
  const reiniciando = semResposta > 0 && segundosSemResposta <= 30;
  const demorouDemais = segundosSemResposta > 30;

  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[10px] font-black uppercase tracking-widest text-white/40">
          {falhou
            ? 'Atualizacao interrompida'
            : interrompido
              ? 'Atualizacao parou no meio'
              : concluido
                ? 'Atualizacao concluida'
                : 'Atualizando'}
        </h2>
        <span
          className={cn(
            'text-2xl font-black tabular-nums',
            parou ? 'text-red-300' : 'text-brand-accent',
          )}
        >
          {percentual}%
        </span>
      </div>

      <div
        role="progressbar"
        aria-valuenow={percentual}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Andamento da atualizacao"
        className="mt-3 h-3 overflow-hidden rounded-full bg-white/10"
      >
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-500 ease-out',
            parou ? 'bg-red-400' : 'bg-brand-accent',
          )}
          style={{ width: `${percentual}%` }}
        />
      </div>

      <p className="mt-3 text-sm font-bold text-white/70">
        {parou ? andamento.detalhe || 'A atualizacao parou.' : andamento.nome}
        {!parou && !concluido && andamento.total > 0 && (
          <span className="ml-2 text-[11px] font-black uppercase tracking-widest text-white/30">
            passo {andamento.passo} de {andamento.total}
          </span>
        )}
      </p>

      {/* Sem isto a barra ficava parada em silencio quando a API nao voltava,
          e nao havia como saber a diferenca entre "demorando" e "quebrou". */}
      {reiniciando && (
        <p className="mt-2 text-[11px] font-bold uppercase tracking-wider text-white/35">
          Reiniciando os servicos... o andamento acima vem do disco.
        </p>
      )}

      {demorouDemais && (
        <p className="mt-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-[11px] font-bold leading-relaxed text-amber-100">
          A API nao responde ha {segundosSemResposta}s. O andamento acima vem do disco, entao continua correto -
          mas se ela nao voltar, confira no servidor com <code>pm2 status</code>.
        </p>
      )}

      {concluido && andamento.detalhe && (
        <p className="mt-1 text-xs font-medium text-emerald-200/80">{andamento.detalhe}</p>
      )}

      {andamento.passos.length > 0 && (
        <ul className="mt-4 space-y-1">
          {andamento.passos.map((passo, i) => (
            <li
              key={`${passo.nome}-${i}`}
              className="flex items-center justify-between gap-3 text-[11px] font-bold uppercase tracking-wider"
            >
              <span
                className={cn(
                  'flex items-center gap-2',
                  passo.estado === 'falhou'
                    ? 'text-red-300'
                    : passo.estado === 'dispensado'
                      ? 'text-white/25'
                      : 'text-white/45',
                )}
              >
                {passo.estado === 'falhou' ? (
                  <AlertTriangle size={13} />
                ) : passo.estado === 'dispensado' ? (
                  <Minus size={13} />
                ) : (
                  <CheckCircle2 size={13} />
                )}
                {passo.nome}
              </span>
              {/* Dispensado nao e falha nem demora: e trabalho que o script
                  concluiu ser desnecessario, e dizer "0s" sugeriria que algo
                  rodou depressa demais. */}
              <span className="shrink-0 tabular-nums text-white/20">
                {passo.estado === 'dispensado' ? 'nao precisou' : duracao(passo.segundos)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SystemUpdates() {
  const [versao, setVersao] = useState<VersaoInstalada | null>(null);
  const [novidades, setNovidades] = useState<NovidadeDoGit[] | null>(null);
  const [registro, setRegistro] = useState<string[]>([]);
  const [andamento, setAndamento] = useState<AndamentoDaAtualizacao | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [procurando, setProcurando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  // Quantas leituras seguidas a API deixou sem resposta. Enquanto for pouco,
  // e o reinicio normal dela; passando disso, alguma coisa nao voltou.
  const [semResposta, setSemResposta] = useState(0);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  const lerVersao = async () => {
    try {
      const dados = await apiCargos<VersaoInstalada>('/api/system/version');
      setVersao(dados);
      setAtualizando(dados.atualizando);
      return dados;
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel ler a versao instalada.');
      return null;
    } finally {
      setCarregando(false);
    }
  };

  // Le o registro uma vez ao abrir a tela. Sem isto, uma atualizacao que
  // falhou sumia da vista assim que a pagina era recarregada: a trava ja nao
  // existe, entao o acompanhamento ao vivo nem comecava, e o motivo da falha
  // ficava so no servidor.
  const lerRegistro = async () => {
    try {
      const dados = await apiCargos<{
        atualizando: boolean;
        progresso: AndamentoDaAtualizacao | null;
        linhas: string[];
      }>('/api/system/update/log');

      setRegistro(dados.linhas);
      if (dados.progresso) setAndamento(dados.progresso);
    } catch {
      // Sem registro ainda: a tela abre sem ele, que e o normal na primeira vez.
    }
  };

  useEffect(() => {
    lerVersao();
    lerRegistro();
  }, []);

  /**
   * Andamento lido pelo servidor do painel, direto do disco.
   *
   * Nao passa pelo back-end - e esse o ponto. Durante a atualizacao o
   * back-end reinicia, e se ele nao voltar a barra ficaria parada para
   * sempre, sem nunca dizer o que aconteceu. Foi assim uma vez.
   */
  const lerAndamentoDoDisco = async () => {
    const resposta = await fetch('/estado-do-sistema', { cache: 'no-store' });
    if (!resposta.ok) throw new Error('sem resposta');

    return (await resposta.json()) as AtualizacaoEmCurso;
  };

  // Enquanto a atualizacao roda, o registro e relido a cada 2s. A API reinicia
  // no meio do processo, entao a falha de uma leitura e esperada - mas nao
  // pode virar silencio: quando ela falha, o andamento vem do disco.
  useEffect(() => {
    if (!atualizando) return;

    const encerrar = async () => {
      setAtualizando(false);
      setNovidades(null);

      // A versao vem da API. Se ela nao responder depois da atualizacao, e
      // porque nao voltou - e esse e o recado que precisa aparecer, em vez de
      // uma tela parada sem explicacao.
      if (!(await lerVersao())) {
        setErro(
          'A atualizacao terminou, mas a API nao voltou. Confira no servidor com "pm2 status" ' +
            'e "pm2 logs jd-api --err --lines 30".',
        );
      }
    };

    const buscar = async () => {
      try {
        const dados = await apiCargos<{
          atualizando: boolean;
          situacao?: string;
          progresso: AndamentoDaAtualizacao | null;
          linhas: string[];
        }>('/api/system/update/log');

        setRegistro(dados.linhas);
        setSemResposta(0);

        if (dados.progresso) {
          // A situacao que vale e a cruzada pelo servidor: o arquivo sozinho
          // diria "rodando" para sempre se o script tivesse morrido.
          setAndamento({ ...dados.progresso, situacao: dados.situacao || dados.progresso.situacao });
        }

        if (!dados.atualizando) await encerrar();
      } catch {
        // A API esta fora - o que e esperado no meio da atualizacao. Em vez de
        // ficar no escuro, pergunta ao servidor deste painel, que le o estado
        // do disco e nao depende dela.
        setSemResposta((tentativas) => tentativas + 1);

        try {
          const disco = await lerAndamentoDoDisco();

          // O andamento e atualizado SEMPRE, inclusive na leitura que descobre
          // que acabou. Sem isso a barra parava no ultimo passo que a API
          // chegou a contar - e como a API reinicia justamente no fim, ela
          // ficava nos 89% para sempre, mesmo com a atualizacao concluida.
          setAndamento((anterior) =>
            anterior
              ? {
                  ...anterior,
                  passo: disco.passo || anterior.passo,
                  total: disco.total || anterior.total,
                  nome: disco.nome || anterior.nome,
                  situacao: disco.situacao || anterior.situacao,
                  percentual: disco.percentual || anterior.percentual,
                }
              : anterior,
          );

          if (!disco.atualizando) await encerrar();
        } catch {
          // Nem o painel respondeu: ele tambem reinicia por alguns segundos.
        }
      }
    };

    buscar();
    const timer = setInterval(buscar, 2000);
    return () => clearInterval(timer);
  }, [atualizando]);

  // A atualizacao so deu errado quando alguem diz que deu: o arquivo de
  // estado, cruzado pelo servidor com "ainda ha quem trabalhe".
  const deuErrado = andamento?.situacao === 'falhou' || andamento?.situacao === 'interrompido';

  const procurar = async () => {
    setProcurando(true);
    setErro('');
    setAviso('');

    try {
      const dados = await apiCargos<{ pendentes: number; novidades: NovidadeDoGit[] }>('/api/system/updates');
      setNovidades(dados.novidades);
      if (dados.pendentes === 0) setAviso('O sistema ja esta na versao mais recente.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel falar com o Git.');
    } finally {
      setProcurando(false);
    }
  };

  const atualizar = async () => {
    const quantas = novidades?.length || 0;
    const confirmacao =
      `Aplicar ${quantas} atualizacao(oes)?\n\n` +
      'O painel e a loja saem do ar por alguns segundos no fim do processo.';

    if (!window.confirm(confirmacao)) return;

    setErro('');
    setAviso('');
    setRegistro([]);
    setAndamento(null);

    try {
      await apiCargos('/api/system/update', { method: 'POST' });
      setAtualizando(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel iniciar a atualizacao.');
    }
  };

  const dataLegivel = (iso: string) => new Date(iso).toLocaleString('pt-BR');
  const temBloqueio = Boolean(versao && versao.alteracoesLocais > 0);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-black uppercase tracking-tight">Atualizacoes do sistema</h1>
        <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/45">
          Baixa a ultima versao publicada no Git, aplica as migracoes, recompila o painel e a loja e reinicia os
          servicos. Nada e enviado daqui para o Git: esta tela so recebe.
        </p>
      </header>

      {erro && (
        <p role="alert" className="rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
          {erro}
        </p>
      )}

      {aviso && (
        <p className="rounded-2xl border border-brand-accent/40 bg-brand-accent/10 px-5 py-4 text-sm font-bold text-brand-accent">
          {aviso}
        </p>
      )}

      {carregando ? (
        <p className="text-sm font-bold uppercase tracking-widest text-white/40">Lendo a versao instalada...</p>
      ) : (
        versao && (
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
            <h2 className="text-[10px] font-black uppercase tracking-widest text-white/40">Versao instalada</h2>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <code className="rounded-lg border border-brand-accent/30 bg-brand-accent/10 px-3 py-1 text-sm font-black text-brand-accent">
                {versao.commit}
              </code>
              <span className="rounded-full border border-white/15 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-white/50">
                {versao.ramo}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-widest text-white/35">
                {dataLegivel(versao.data)}
              </span>
            </div>

            <p className="mt-3 text-sm font-medium leading-relaxed text-white/60">{versao.mensagem}</p>

            {!versao.scriptDisponivel && (
              <p className="mt-4 rounded-2xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-xs font-bold text-red-200">
                O script scripts/atualizar.sh nao esta no servidor. Atualize uma vez pelo terminal para traze-lo.
              </p>
            )}

            {temBloqueio && (
              <div className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-3">
                <p className="text-xs font-black uppercase tracking-widest text-amber-200">
                  {versao.alteracoesLocais} arquivo(s) alterado(s) no servidor
                </p>
                <p className="mt-2 text-xs font-medium leading-relaxed text-amber-100/70">
                  A atualizacao nao roda enquanto houver alteracao local, para nao apagar em silencio algo que foi
                  editado direto na maquina. Resolva pelo terminal antes de continuar.
                </p>

                {/* Qual arquivo. Sem isto o aviso manda resolver sem dizer o
                    que, e a primeira coisa a fazer no terminal e descobrir
                    algo que esta tela ja sabia. */}
                {(versao.arquivosAlterados || []).length > 0 && (
                  <ul className="mt-3 space-y-1">
                    {(versao.arquivosAlterados || []).map((arquivo) => (
                      <li key={arquivo} className="font-mono text-[11px] font-bold text-amber-100">
                        {arquivo}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-3">
              <AdminButton variant="ghost" onClick={procurar} disabled={procurando || atualizando}>
                <Search size={16} /> {procurando ? 'Procurando...' : 'Procurar atualizacoes'}
              </AdminButton>

              {novidades && novidades.length > 0 && (
                <AdminButton onClick={atualizar} disabled={atualizando || temBloqueio || !versao.scriptDisponivel}>
                  <Download size={16} /> {atualizando ? 'Atualizando...' : `Atualizar agora (${novidades.length})`}
                </AdminButton>
              )}
            </div>
          </section>
        )
      )}

      {novidades && novidades.length > 0 && (
        <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-[10px] font-black uppercase tracking-widest text-white/40">
            {novidades.length === 1 ? 'Uma atualizacao para aplicar' : `${novidades.length} atualizacoes para aplicar`}
          </h2>

          <ul className="mt-4 space-y-3">
            {novidades.map((item) => (
              <li key={item.commit} className="rounded-2xl border border-white/5 bg-white/[0.02] px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="text-[11px] font-black text-brand-accent">{item.commit}</code>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-white/30">
                    {item.autor} · {dataLegivel(item.data)}
                  </span>
                </div>
                <p className="mt-1 text-sm font-medium leading-relaxed text-white/60">{item.mensagem}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {andamento && <BarraDeProgresso andamento={andamento} semResposta={semResposta} />}

      {/* O registro tecnico saiu da tela: a lista de passos ja conta a
          historia, e o texto cru crescendo empurrava a pagina para baixo a
          cada leitura. Ele volta so quando a atualizacao falha, fechado - e
          ai e exatamente o que se quer ler. */}
      {registro.length > 0 && deuErrado && (
        <details className="rounded-3xl border border-red-400/20 bg-black/40 p-6">
          <summary className="cursor-pointer text-[10px] font-black uppercase tracking-widest text-white/40 transition-colors hover:text-white/70">
            Ver o registro tecnico
          </summary>

          <pre className="mt-4 max-h-96 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-white/60">
            {registro.join('\n')}
          </pre>
        </details>
      )}
    </div>
  );
}

/** Cliente em branco, para abrir o formulario de cadastro. */
const clienteVazio = {
  type: 'cpf' as 'cpf' | 'cnpj',
  document: '',
  name: '',
  legalName: '',
  email: '',
  phone: '',
  cep: '',
  address: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  uf: '',
  notes: '',
};

/**
 * Cadastro de clientes.
 *
 * O PDV ja gravava o cliente ao fechar a venda, mas nao havia onde consultar,
 * corrigir ou cadastrar alguem antes de vender. Esta tela e esse lugar - e e
 * dela que os dois PDVs puxam o cliente pelo documento.
 */
function CustomerManagement({ currentUser }: { currentUser: AdminUser | null }) {
  const [clientes, setClientes] = useState<Customer[]>([]);
  const [busca, setBusca] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [consultando, setConsultando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [form, setForm] = useState(clienteVazio);

  // Remover cliente mexe no historico de quem comprou: fica com quem
  // administra usuarios, nao com quem apenas vende.
  const podeRemover = temPermissao(currentUser, 'users.manage');

  const carregar = async (termo: string) => {
    setCarregando(true);
    setErro('');

    try {
      const query = termo.trim() ? `?limite=100&busca=${encodeURIComponent(termo.trim())}` : '?limite=100';
      setClientes(await apiCargos<Customer[]>(`/api/customers${query}`));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar os clientes.');
    } finally {
      setCarregando(false);
    }
  };

  // A busca espera a pessoa parar de digitar - sem isso cada tecla vira uma
  // consulta. Este efeito tambem e quem carrega a lista ao abrir a tela.
  useEffect(() => {
    const timer = setTimeout(() => carregar(busca), 350);
    return () => clearTimeout(timer);
  }, [busca]);

  const abrirNovo = () => {
    setEditando('novo');
    setForm(clienteVazio);
    setAviso('');
    setErro('');
  };

  const abrirEdicao = (cliente: Customer) => {
    setEditando(cliente.id);
    setForm({
      type: cliente.type,
      document: cliente.document,
      name: cliente.name,
      legalName: cliente.legalName,
      email: cliente.email,
      phone: cliente.phone,
      cep: cliente.cep,
      address: cliente.address,
      number: cliente.number,
      complement: cliente.complement,
      district: cliente.district,
      city: cliente.city,
      uf: cliente.uf,
      notes: cliente.notes,
    });
    setAviso('');
    setErro('');
  };

  /** Puxa os dados da empresa na base publica e preenche o formulario. */
  const buscarPorCnpj = async () => {
    const digitos = form.document.replace(/\D/g, '');

    if (digitos.length !== 14) {
      setErro('Informe os 14 digitos do CNPJ antes de consultar.');
      return;
    }

    setConsultando(true);
    setErro('');
    setAviso('');

    try {
      const consulta = await apiCargos<CnpjLookup>(`/api/customers/cnpj/${digitos}`);
      const achado = consulta.cliente;

      // O que ja foi digitado a mao nao e sobrescrito por campo vazio da
      // consulta: a base publica costuma vir sem e-mail e sem telefone.
      setForm((atual) => ({
        ...atual,
        type: 'cnpj',
        document: achado.document || atual.document,
        name: achado.name || atual.name,
        legalName: achado.legalName || atual.legalName,
        email: achado.email || atual.email,
        phone: achado.phone || atual.phone,
        cep: achado.cep || atual.cep,
        address: achado.address || atual.address,
        number: achado.number || atual.number,
        complement: achado.complement || atual.complement,
        district: achado.district || atual.district,
        city: achado.city || atual.city,
        uf: achado.uf || atual.uf,
      }));

      setAviso(
        consulta.jaCadastrado
          ? 'Esta empresa ja esta cadastrada: os dados vieram do seu cadastro, que pode ter correcoes feitas a mao.'
          : `Dados da Receita${consulta.situacao ? ` - situacao: ${consulta.situacao}` : ''}`,
      );
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel consultar o CNPJ.');
    } finally {
      setConsultando(false);
    }
  };

  const salvar = async () => {
    if (form.name.trim().length < 3) {
      setErro('Informe o nome do cliente.');
      return;
    }

    setSalvando(true);
    setErro('');
    setAviso('');

    try {
      if (editando === 'novo') {
        // O POST grava pelo documento: cria quando e novo e atualiza quando
        // ja existe, entao cadastrar alguem duas vezes nao duplica.
        await apiCargos<Customer>('/api/customers', { method: 'POST', body: JSON.stringify(form) });
        setAviso('Cliente cadastrado.');
      } else {
        await apiCargos<Customer>(`/api/customers/${editando}`, { method: 'PUT', body: JSON.stringify(form) });
        setAviso('Cliente salvo.');
      }

      setEditando(null);
      await carregar(busca);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao salvar o cliente.');
    } finally {
      setSalvando(false);
    }
  };

  const remover = async (cliente: Customer) => {
    if (!window.confirm(`Remover o cadastro de "${cliente.name}"? Os pedidos ja feitos continuam no sistema.`)) return;

    setErro('');
    setAviso('');

    try {
      await apiCargos(`/api/customers/${cliente.id}`, { method: 'DELETE' });
      setAviso('Cliente removido.');
      await carregar(busca);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao remover o cliente.');
    }
  };

  const enderecoDe = (cliente: Customer) =>
    [
      [cliente.address, cliente.number].filter(Boolean).join(', '),
      cliente.district,
      [cliente.city, cliente.uf].filter(Boolean).join(' - '),
    ]
      .filter(Boolean)
      .join(' | ');

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-tight">Clientes</h1>
          <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/45">
            Quem ja comprou fica aqui. Nos dois PDVs basta digitar o CPF ou CNPJ que o cadastro vem preenchido, sem
            redigitar endereco a cada venda.
          </p>
        </div>

        <AdminButton onClick={abrirNovo} className="shrink-0">
          <Plus size={16} /> Novo cliente
        </AdminButton>
      </header>

      <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/35" />
        <input
          className={`${inputClass} pl-12`}
          value={busca}
          placeholder="Nome, documento, telefone ou e-mail"
          aria-label="Procurar cliente"
          onChange={(e) => setBusca(e.target.value)}
        />
      </div>

      {erro && (
        <p role="alert" className="rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
          {erro}
        </p>
      )}

      {aviso && (
        <p className="rounded-2xl border border-brand-accent/40 bg-brand-accent/10 px-5 py-4 text-sm font-bold text-brand-accent">
          {aviso}
        </p>
      )}

      {carregando ? (
        <p className="text-sm font-bold uppercase tracking-widest text-white/40">Carregando clientes...</p>
      ) : clientes.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/15 bg-white/[0.02] px-6 py-14 text-center">
          <Users size={32} className="mx-auto text-white/25" />
          <p className="mt-4 text-sm font-bold uppercase tracking-widest text-white/45">
            {busca ? 'Nenhum cliente encontrado' : 'Nenhum cliente cadastrado ainda'}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-relaxed text-white/35">
            {busca
              ? 'Tente outro trecho do nome, ou apenas os numeros do documento.'
              : 'Cadastre aqui, ou deixe que o PDV grave sozinho ao fechar a primeira venda.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {clientes.map((cliente) => (
            <article key={cliente.id} className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-black uppercase tracking-tight">{cliente.name}</h2>
                  {cliente.legalName && cliente.legalName !== cliente.name && (
                    <p className="mt-1 truncate text-xs font-bold uppercase tracking-widest text-white/35">
                      {cliente.legalName}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                  {/* Quem tem conta entra sozinho na loja e ve o proprio
                      historico. Quem nao tem foi cadastrado aqui no balcao -
                      e a mesma ficha, so falta a senha. */}
                  {cliente.temConta && (
                    <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-emerald-200">
                      Conta no site
                    </span>
                  )}
                  <span className="rounded-full border border-white/15 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-white/50">
                    {cliente.type === 'cnpj' ? 'CNPJ' : 'CPF'}
                  </span>
                </div>
              </div>

              <dl className="mt-4 space-y-1.5 text-sm font-medium text-white/55">
                {cliente.document && (
                  <div className="flex gap-2">
                    <dt className="text-white/35">Documento:</dt>
                    <dd className="font-bold text-white/75">{cliente.document}</dd>
                  </div>
                )}
                {cliente.phone && (
                  <div className="flex gap-2">
                    <dt className="text-white/35">Telefone:</dt>
                    <dd>{cliente.phone}</dd>
                  </div>
                )}
                {cliente.email && (
                  <div className="flex gap-2">
                    <dt className="text-white/35">E-mail:</dt>
                    <dd className="truncate">{cliente.email}</dd>
                  </div>
                )}
                {enderecoDe(cliente) && (
                  <div className="flex gap-2">
                    <dt className="shrink-0 text-white/35">Endereco:</dt>
                    <dd className="leading-relaxed">{enderecoDe(cliente)}</dd>
                  </div>
                )}
              </dl>

              <div className="mt-5 flex flex-wrap gap-2">
                <AdminButton variant="ghost" className="h-11" onClick={() => abrirEdicao(cliente)}>
                  <Pencil size={14} /> Editar
                </AdminButton>

                {podeRemover && (
                  <AdminButton variant="ghost" className="h-11 text-red-300" onClick={() => remover(cliente)}>
                    <Trash2 size={14} /> Remover
                  </AdminButton>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <Presence>
        {editando && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[120] flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-6"
          >
            <motion.section
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl border border-white/10 bg-brand-bg p-6 sm:rounded-3xl sm:p-8"
            >
              <header className="mb-6 flex items-start justify-between gap-4">
                <h2 className="text-2xl font-black uppercase tracking-tight">
                  {editando === 'novo' ? 'Novo cliente' : 'Editar cliente'}
                </h2>

                <button
                  type="button"
                  onClick={() => setEditando(null)}
                  aria-label="Fechar"
                  className="rounded-full p-2 text-white/50 transition hover:bg-white/10 hover:text-white"
                >
                  <X size={20} />
                </button>
              </header>

              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
                  <div>
                    <label htmlFor="cliente-tipo" className={fieldLabelClass}>
                      Tipo
                    </label>
                    <select
                      id="cliente-tipo"
                      className={`${inputClass} mt-2`}
                      value={form.type}
                      onChange={(e) => setForm({ ...form, type: e.target.value as 'cpf' | 'cnpj' })}
                    >
                      <option value="cpf">Pessoa fisica</option>
                      <option value="cnpj">Empresa</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="cliente-documento" className={fieldLabelClass}>
                      {form.type === 'cnpj' ? 'CNPJ' : 'CPF'}
                    </label>
                    <div className="mt-2 flex gap-2">
                      <input
                        id="cliente-documento"
                        className={inputClass}
                        inputMode="numeric"
                        value={form.document}
                        placeholder={form.type === 'cnpj' ? '00.000.000/0000-00' : '000.000.000-00'}
                        onChange={(e) => setForm({ ...form, document: e.target.value })}
                      />

                      {form.type === 'cnpj' && (
                        <AdminButton
                          variant="ghost"
                          className="h-14 shrink-0"
                          disabled={consultando}
                          onClick={buscarPorCnpj}
                        >
                          <Search size={14} /> {consultando ? 'Buscando...' : 'Buscar'}
                        </AdminButton>
                      )}
                    </div>
                    {form.type === 'cnpj' && (
                      <p className={`${hintClass} mt-2`}>
                        Digite o CNPJ e clique em buscar: razao social, endereco e telefone vem preenchidos
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <label htmlFor="cliente-nome" className={fieldLabelClass}>
                    {form.type === 'cnpj' ? 'Nome fantasia' : 'Nome completo'}
                  </label>
                  <input
                    id="cliente-nome"
                    className={`${inputClass} mt-2`}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>

                {form.type === 'cnpj' && (
                  <div>
                    <label htmlFor="cliente-razao" className={fieldLabelClass}>
                      Razao social
                    </label>
                    <input
                      id="cliente-razao"
                      className={`${inputClass} mt-2`}
                      value={form.legalName}
                      onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                    />
                    <p className={`${hintClass} mt-2`}>E a razao social que vai na nota fiscal</p>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="cliente-telefone" className={fieldLabelClass}>
                      Telefone
                    </label>
                    <input
                      id="cliente-telefone"
                      className={`${inputClass} mt-2`}
                      inputMode="tel"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    />
                  </div>

                  <div>
                    <label htmlFor="cliente-email" className={fieldLabelClass}>
                      E-mail
                    </label>
                    <input
                      id="cliente-email"
                      className={`${inputClass} mt-2`}
                      inputMode="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-[180px_1fr_140px]">
                  <div>
                    <label htmlFor="cliente-cep" className={fieldLabelClass}>
                      CEP
                    </label>
                    <input
                      id="cliente-cep"
                      className={`${inputClass} mt-2`}
                      inputMode="numeric"
                      value={form.cep}
                      onChange={(e) => setForm({ ...form, cep: e.target.value })}
                    />
                  </div>

                  <div>
                    <label htmlFor="cliente-endereco" className={fieldLabelClass}>
                      Endereco
                    </label>
                    <input
                      id="cliente-endereco"
                      className={`${inputClass} mt-2`}
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                    />
                  </div>

                  <div>
                    <label htmlFor="cliente-numero" className={fieldLabelClass}>
                      Numero
                    </label>
                    <input
                      id="cliente-numero"
                      className={`${inputClass} mt-2`}
                      value={form.number}
                      onChange={(e) => setForm({ ...form, number: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-[1fr_1fr_1fr_100px]">
                  <div>
                    <label htmlFor="cliente-complemento" className={fieldLabelClass}>
                      Complemento
                    </label>
                    <input
                      id="cliente-complemento"
                      className={`${inputClass} mt-2`}
                      value={form.complement}
                      onChange={(e) => setForm({ ...form, complement: e.target.value })}
                    />
                  </div>

                  <div>
                    <label htmlFor="cliente-bairro" className={fieldLabelClass}>
                      Bairro
                    </label>
                    <input
                      id="cliente-bairro"
                      className={`${inputClass} mt-2`}
                      value={form.district}
                      onChange={(e) => setForm({ ...form, district: e.target.value })}
                    />
                  </div>

                  <div>
                    <label htmlFor="cliente-cidade" className={fieldLabelClass}>
                      Cidade
                    </label>
                    <input
                      id="cliente-cidade"
                      className={`${inputClass} mt-2`}
                      value={form.city}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                    />
                  </div>

                  <div>
                    <label htmlFor="cliente-uf" className={fieldLabelClass}>
                      UF
                    </label>
                    <input
                      id="cliente-uf"
                      className={`${inputClass} mt-2 uppercase`}
                      maxLength={2}
                      value={form.uf}
                      onChange={(e) => setForm({ ...form, uf: e.target.value.toUpperCase() })}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="cliente-observacoes" className={fieldLabelClass}>
                    Observacoes
                  </label>
                  <textarea
                    id="cliente-observacoes"
                    className={`${textareaClass} mt-2`}
                    value={form.notes}
                    placeholder="Preferencias, prazo combinado, contato alternativo"
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </div>
              </div>

              <div className="mt-7 flex flex-wrap justify-end gap-3">
                <AdminButton variant="ghost" onClick={() => setEditando(null)}>
                  Cancelar
                </AdminButton>

                <AdminButton onClick={salvar} disabled={salvando}>
                  <Save size={16} /> {salvando ? 'Salvando...' : 'Salvar cliente'}
                </AdminButton>
              </div>
            </motion.section>
          </motion.div>
        )}
      </Presence>
    </div>
  );
}

function RoleManagement() {
  const [cargos, setCargos] = useState<Role[]>([]);
  const [catalogo, setCatalogo] = useState<PermissionInfo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [form, setForm] = useState(cargoVazio);

  const carregar = async () => {
    setCarregando(true);
    setErro('');

    try {
      const [lista, permissoes] = await Promise.all([
        apiCargos<Role[]>('/api/roles'),
        apiCargos<PermissionInfo[]>('/api/roles/permissions'),
      ]);

      setCargos(lista);
      setCatalogo(permissoes);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar cargos.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    carregar();
  }, []);

  const grupos = useMemo(() => {
    const mapa = new Map<string, PermissionInfo[]>();
    catalogo.forEach((item) => {
      const atual = mapa.get(item.group) || [];
      atual.push(item);
      mapa.set(item.group, atual);
    });
    return [...mapa.entries()];
  }, [catalogo]);

  const abrirNovo = () => {
    setEditando('novo');
    setForm(cargoVazio);
    setAviso('');
    setErro('');
  };

  const abrirEdicao = (cargo: Role) => {
    setEditando(cargo.id);
    setForm({
      name: cargo.name,
      description: cargo.description,
      baseRole: cargo.baseRole,
      commissionPercent: String(cargo.commissionPercent),
      permissions: [...cargo.permissions],
    });
    setAviso('');
    setErro('');
  };

  const alternar = (chave: string) => {
    setForm((atual) => ({
      ...atual,
      permissions: atual.permissions.includes(chave)
        ? atual.permissions.filter((p) => p !== chave)
        : [...atual.permissions, chave],
    }));
  };

  const salvar = async () => {
    setSalvando(true);
    setErro('');
    setAviso('');

    try {
      const corpo = {
        name: form.name,
        description: form.description,
        baseRole: form.baseRole,
        commissionPercent: form.commissionPercent,
        permissions: form.permissions,
      };

      if (editando === 'novo') {
        await apiCargos<Role>('/api/roles', { method: 'POST', body: JSON.stringify(corpo) });
        setAviso('Cargo criado.');
      } else {
        await apiCargos<Role>(`/api/roles/${editando}`, { method: 'PUT', body: JSON.stringify(corpo) });
        setAviso('Cargo salvo.');
      }

      setEditando(null);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao salvar o cargo.');
    } finally {
      setSalvando(false);
    }
  };

  const remover = async (cargo: Role) => {
    if (!window.confirm(`Remover o cargo "${cargo.name}"?`)) return;

    setErro('');
    setAviso('');

    try {
      await apiCargos(`/api/roles/${cargo.id}`, { method: 'DELETE' });
      setAviso('Cargo removido.');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao remover o cargo.');
    }
  };

  const editandoSistema = cargos.find((c) => c.id === editando)?.isSystem;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-tight">Cargos e permissoes</h1>
          <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/45">
            Monte os cargos da sua equipe e marque o que cada um pode fazer. A comissao do cargo vale para todo mundo
            que o tiver, e pode ser ajustada pessoa a pessoa na tela de usuarios.
          </p>
        </div>

        <AdminButton onClick={abrirNovo} className="shrink-0">
          <Plus size={16} /> Novo cargo
        </AdminButton>
      </header>

      {erro && (
        <p role="alert" className="rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
          {erro}
        </p>
      )}

      {aviso && (
        <p className="rounded-2xl border border-brand-accent/40 bg-brand-accent/10 px-5 py-4 text-sm font-bold text-brand-accent">
          {aviso}
        </p>
      )}

      {carregando ? (
        <p className="text-sm font-bold uppercase tracking-widest text-white/40">Carregando cargos...</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {cargos.map((cargo) => (
            <article key={cargo.id} className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-black uppercase tracking-tight">{cargo.name}</h2>
                  {cargo.description && (
                    <p className="mt-1 text-sm font-medium leading-relaxed text-white/45">{cargo.description}</p>
                  )}
                </div>

                {cargo.isSystem && (
                  <span className="shrink-0 rounded-full border border-white/15 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-white/50">
                    Padrao
                  </span>
                )}
              </div>

              <dl className="mt-5 grid grid-cols-3 gap-3 text-center">
                <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-3">
                  <dt className="text-[10px] font-black uppercase tracking-widest text-white/40">Pessoas</dt>
                  <dd className="mt-1 text-xl font-black">{cargo.userCount}</dd>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-3">
                  <dt className="text-[10px] font-black uppercase tracking-widest text-white/40">Permissoes</dt>
                  <dd className="mt-1 text-xl font-black">{cargo.permissions.length}</dd>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-3">
                  <dt className="text-[10px] font-black uppercase tracking-widest text-white/40">Comissao</dt>
                  <dd className="mt-1 text-xl font-black text-brand-accent">{cargo.commissionPercent}%</dd>
                </div>
              </dl>

              <div className="mt-5 flex flex-wrap gap-2">
                <AdminButton variant="ghost" className="h-11" onClick={() => abrirEdicao(cargo)}>
                  <Pencil size={14} /> Editar
                </AdminButton>

                {!cargo.isSystem && (
                  <AdminButton variant="ghost" className="h-11 text-red-300" onClick={() => remover(cargo)}>
                    <Trash2 size={14} /> Remover
                  </AdminButton>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <Presence>
        {editando && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[120] flex items-end justify-center bg-black/80 p-0 backdrop-blur-sm sm:items-center sm:p-6"
          >
            <motion.section
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl border border-white/10 bg-brand-bg p-6 sm:rounded-3xl sm:p-8"
            >
              <header className="mb-6 flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-black uppercase tracking-tight">
                    {editando === 'novo' ? 'Novo cargo' : 'Editar cargo'}
                  </h2>
                  {editandoSistema && (
                    <p className="mt-1 text-xs font-bold uppercase tracking-widest text-white/40">
                      Cargo padrao: o nome nao muda, as permissoes sim
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setEditando(null)}
                  aria-label="Fechar"
                  className="rounded-full p-2 text-white/50 transition hover:bg-white/10 hover:text-white"
                >
                  <X size={20} />
                </button>
              </header>

              <div className="space-y-5">
                <div>
                  <label htmlFor="cargo-nome" className={fieldLabelClass}>
                    Nome do cargo
                  </label>
                  <input
                    id="cargo-nome"
                    className={`${inputClass} mt-2`}
                    value={form.name}
                    disabled={editandoSistema}
                    placeholder="Ex.: Vendedor interno"
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>

                <div>
                  <label htmlFor="cargo-descricao" className={fieldLabelClass}>
                    Descricao
                  </label>
                  <textarea
                    id="cargo-descricao"
                    className={`${textareaClass} mt-2`}
                    value={form.description}
                    placeholder="Para que serve este cargo"
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </div>

                <div>
                  <div>
                    <label htmlFor="cargo-comissao" className={fieldLabelClass}>
                      Comissao padrao (%)
                    </label>
                    <input
                      id="cargo-comissao"
                      className={`${inputClass} mt-2`}
                      inputMode="decimal"
                      value={form.commissionPercent}
                      onChange={(e) => setForm({ ...form, commissionPercent: e.target.value })}
                    />
                    <p className={`${hintClass} mt-2`}>Sobre o total da venda, ja descontado o desconto dado</p>
                  </div>

                </div>

                <div>
                  <h3 className={fieldLabelClass}>O que este cargo pode fazer</h3>

                  <div className="mt-3 space-y-5">
                    {grupos.map(([grupo, itens]) => (
                      <fieldset key={grupo} className="rounded-2xl border border-white/10 p-4">
                        <legend className="px-2 text-[10px] font-black uppercase tracking-widest text-brand-accent">
                          {grupo}
                        </legend>

                        <div className="space-y-3">
                          {itens.map((item) => (
                            <div key={item.key} className="flex items-start gap-3">
                              <input
                                id={`perm-${item.key}`}
                                type="checkbox"
                                checked={form.permissions.includes(item.key)}
                                onChange={() => alternar(item.key)}
                                className="mt-1 h-5 w-5 shrink-0 accent-brand-accent"
                              />
                              <label htmlFor={`perm-${item.key}`} className="cursor-pointer">
                                <span className="block text-sm font-bold">{item.label}</span>
                                <span className="block text-xs font-medium leading-relaxed text-white/40">
                                  {item.description}
                                </span>
                              </label>
                            </div>
                          ))}
                        </div>
                      </fieldset>
                    ))}
                  </div>

                  <p className={`${hintClass} mt-4`}>
                    Tributacao e integracoes nao aparecem aqui: sao exclusivas do suporte e nenhum cargo pode receber
                  </p>
                </div>
              </div>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-end">
                <AdminButton variant="ghost" className="h-12" onClick={() => setEditando(null)}>
                  Cancelar
                </AdminButton>
                <AdminButton className="h-12" onClick={salvar} disabled={salvando}>
                  {salvando ? 'Salvando...' : 'Salvar cargo'}
                </AdminButton>
              </div>
            </motion.section>
          </motion.div>
        )}
      </Presence>
    </div>
  );
}

// --- Comissoes da equipe ---

type ResumoComissoes = {
  periodo: { from: string; to: string };
  total: { vendido: number; comissao: number };
  vendedores: { sellerId: string; sellerName: string; pedidos: number; vendido: number; comissao: number }[];
};

/** AAAA-MM-DD no fuso local, que e o que o filtro de data espera. */
function dataISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function CommissionManagement() {
  const hoje = new Date();
  const [de, setDe] = useState(dataISO(new Date(hoje.getFullYear(), hoje.getMonth(), 1)));
  const [ate, setAte] = useState(dataISO(hoje));
  const [dados, setDados] = useState<ResumoComissoes | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  const carregar = async (inicio: string, fim: string) => {
    setCarregando(true);
    setErro('');

    try {
      setDados(await apiCargos<ResumoComissoes>(`/api/seller/comissoes?from=${inicio}&to=${fim}`));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar as comissoes.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    carregar(de, ate);
  }, []);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-black uppercase tracking-tight">Comissoes</h1>
        <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/45">
          Quanto cada vendedor tem a receber no periodo. A porcentagem fica gravada em cada venda: mudar a comissao de
          alguem hoje nao mexe no que ja foi vendido. Pedidos cancelados nao entram na conta.
        </p>
      </header>

      <div className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-white/[0.03] p-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="comissao-de" className={fieldLabelClass}>
            De
          </label>
          <input
            id="comissao-de"
            type="date"
            className={`${inputClass} mt-2`}
            value={de}
            onChange={(e) => setDe(e.target.value)}
          />
        </div>

        <div className="flex-1">
          <label htmlFor="comissao-ate" className={fieldLabelClass}>
            Ate
          </label>
          <input
            id="comissao-ate"
            type="date"
            className={`${inputClass} mt-2`}
            value={ate}
            onChange={(e) => setAte(e.target.value)}
          />
        </div>

        <AdminButton className="h-12 shrink-0" onClick={() => carregar(de, ate)} disabled={carregando}>
          {carregando ? 'Buscando...' : 'Aplicar'}
        </AdminButton>
      </div>

      {erro && (
        <p role="alert" className="rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
          {erro}
        </p>
      )}

      {dados && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
              <p className={fieldLabelClass}>Vendido no periodo</p>
              <p className="mt-2 text-3xl font-black">{moeda(dados.total.vendido)}</p>
            </div>
            <div className="rounded-3xl border border-brand-accent/30 bg-brand-accent/10 p-6">
              <p className={fieldLabelClass}>Comissao a pagar</p>
              <p className="mt-2 text-3xl font-black text-brand-accent">{moeda(dados.total.comissao)}</p>
            </div>
          </div>

          {dados.vendedores.length === 0 ? (
            <p className="rounded-3xl border border-white/10 bg-white/[0.03] px-5 py-8 text-center text-sm font-bold uppercase tracking-widest text-white/40">
              Nenhuma venda de vendedor neste periodo
            </p>
          ) : (
            <div className="overflow-x-auto rounded-3xl border border-white/10">
              <table className="w-full min-w-[520px] text-left">
                <thead className="bg-white/5">
                  <tr>
                    <th className="px-5 py-4 text-[10px] font-black uppercase tracking-widest text-white/40">Vendedor</th>
                    <th className="px-5 py-4 text-[10px] font-black uppercase tracking-widest text-white/40">Vendas</th>
                    <th className="px-5 py-4 text-[10px] font-black uppercase tracking-widest text-white/40">Vendido</th>
                    <th className="px-5 py-4 text-[10px] font-black uppercase tracking-widest text-white/40">Comissao</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.vendedores.map((linha) => (
                    <tr key={linha.sellerId} className="border-t border-white/5">
                      <td className="px-5 py-4 text-sm font-bold">{linha.sellerName || 'Sem nome'}</td>
                      <td className="px-5 py-4 text-sm font-medium text-white/60">{linha.pedidos}</td>
                      <td className="px-5 py-4 text-sm font-medium text-white/60">{moeda(linha.vendido)}</td>
                      <td className="px-5 py-4 text-sm font-black text-brand-accent">{moeda(linha.comissao)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function UserManagement({
  users,
  onUserUpdated,
  onUserDeleted,
}: {
  users: AdminUser[];
  onUserUpdated: (user: AdminUser) => void;
  onUserDeleted: (userId: string) => void;
}) {
  const [form, setForm] = useState<UserFormState>(initialUserForm);
  const [inviteLink, setInviteLink] = useState('');
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [editingRole, setEditingRole] = useState<AdminUser['role']>('seller');
  const [cargos, setCargos] = useState<Role[]>([]);
  const [editingCargoId, setEditingCargoId] = useState('');
  const [editingCommission, setEditingCommission] = useState('');
  // O erro da edicao fica dentro do modal: na lateral da pagina ele passava
  // despercebido, e a pessoa nao entendia por que o cargo nao mudou
  const [erroEdicao, setErroEdicao] = useState('');
  const [userPendingDelete, setUserPendingDelete] = useState<AdminUser | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [copyToast, setCopyToast] = useState('');

  useEffect(() => {
    if (!copyToast) return;
    const timeout = window.setTimeout(() => setCopyToast(''), 2800);
    return () => window.clearTimeout(timeout);
  }, [copyToast]);

  useEffect(() => {
    // Quem nao pode gerenciar cargos simplesmente nao recebe a lista: a tela
    // continua funcionando so com o cargo antigo
    apiCargos<Role[]>('/api/roles')
      .then(setCargos)
      .catch(() => setCargos([]));
  }, []);

  const updateField = <K extends keyof UserFormState>(field: K, value: UserFormState[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const cargoEscolhido = cargos.find((cargo) => cargo.id === form.roleId) || null;

  const copiarConvite = async (convite: AdminUser) => {
    if (!convite.inviteLink) return;

    try {
      await navigator.clipboard.writeText(convite.inviteLink);
      setCopyToast('Link do convite copiado.');
    } catch {
      // Navegador sem acesso a area de transferencia: mostra o link na tela
      setInviteLink(convite.inviteLink);
      setMessage('Copie o link abaixo e envie para a pessoa.');
    }
  };

  /**
   * Destrava quem perdeu a senha e nao consegue pelo e-mail.
   *
   * O link sai na area de transferencia, nao na tela, para nao ficar exposto
   * no monitor do balcao enquanto a pessoa e atendida.
   */
  const gerarLinkDeSenha = async (usuario: AdminUser) => {
    if (!window.confirm(`Gerar um link de nova senha para ${usuario.name}? O link vale 1 hora e so pode ser usado uma vez.`)) {
      return;
    }

    setMessage('');

    try {
      const dados = (await apiCargos(`/users/${usuario.id}/senha/link`, { method: 'POST' })) as {
        resetLink?: string;
        aviso?: string;
      };

      if (!dados.resetLink) throw new Error('O servidor nao devolveu o link.');

      try {
        await navigator.clipboard.writeText(dados.resetLink);
        setCopyToast('Link de nova senha copiado. Entregue a pessoa por um canal seguro.');
      } catch {
        setInviteLink(dados.resetLink);
        setMessage(dados.aviso || 'Copie o link abaixo e entregue a pessoa.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel gerar o link.');
    }
  };

  const cancelarConvite = async (convite: AdminUser) => {
    if (!convite.inviteId) return;
    if (!window.confirm('Cancelar este convite? O link deixa de funcionar.')) return;

    setMessage('');

    try {
      await apiCargos(`/users/invites/${convite.inviteId}`, { method: 'DELETE' });
      onUserDeleted(convite.id);
      setMessage('Convite cancelado.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel cancelar o convite.');
    }
  };

  const openUserEditor = (user: AdminUser) => {
    setErroEdicao('');
    setEditingUser(user);
    setEditingRole(user.role);
    setEditingCargoId(user.cargo?.id || '');
    setEditingCommission(
      user.commissionPercent === null || user.commissionPercent === undefined ? '' : String(user.commissionPercent),
    );
  };

  const closeUserEditor = () => {
    setEditingUser(null);
    setErroEdicao('');
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setMessage('');

    try {
      if (cargos.length > 0 && !form.roleId) {
        throw new Error('Escolha o cargo que a pessoa tera ao aceitar o convite.');
      }

      const data = await createInvite(form);

      setForm(initialUserForm);
      setInviteLink(data.inviteLink || '');
      setMessage(data.message || 'Convite criado com sucesso.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel cadastrar o usuario.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUserUpdate = async () => {
    if (!editingUser) return;
    setIsEditing(true);
    setMessage('');
    setErroEdicao('');

    try {
      // Com cargos cadastrados, o cargo manda - inclusive no admin/seller de
      // base. Sem eles, segue o comportamento antigo.
      const data = cargos.length
        ? await apiCargos<{ message?: string; user?: AdminUser }>(`/users/${editingUser.id}/cargo`, {
            method: 'PATCH',
            body: JSON.stringify({
              roleId: editingCargoId || null,
              commissionPercent: editingCommission.trim() === '' ? '' : editingCommission,
            }),
          })
        : await updateUserRole(editingUser.id, editingRole);

      onUserUpdated(data.user || { ...editingUser, role: editingRole });
      closeUserEditor();
      setMessage(data.message || 'Cargo atualizado com sucesso.');
    } catch (error) {
      setErroEdicao(error instanceof Error ? error.message : 'Erro ao atualizar cargo.');
    } finally {
      setIsEditing(false);
    }
  };

  const handleUserDelete = async () => {
    if (!userPendingDelete) return;

    setIsDeleting(true);
    setMessage('');

    try {
      const data = await deleteUser(userPendingDelete.id);
      onUserDeleted(userPendingDelete.id);
      if (editingUser?.id === userPendingDelete.id) {
        closeUserEditor();
      }
      setUserPendingDelete(null);
      setMessage(data.message || 'Usuario excluido com sucesso.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Erro ao excluir usuario.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCopyInviteLink = async () => {
    if (!inviteLink) return;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteLink);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = inviteLink;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }

      setCopyToast('Link de convite copiado.');
    } catch {
      setCopyToast('Nao foi possivel copiar o link.');
    }
  };

  return (
    <>
      <motion.div
        key="users"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="grid gap-8 xl:grid-cols-[0.95fr_1.35fr]"
      >
        <section className="glass rounded-[2rem] p-6 lg:p-8">
          <div className="mb-8">
            <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
              <UserPlus size={16} /> Novo acesso
            </div>
            <h1 className="text-3xl font-black uppercase tracking-tight">Gerar convite</h1>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <label className="block space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Cargo</span>
              {cargos.length > 0 ? (
                <select
                  value={form.roleId}
                  onChange={(event) => updateField('roleId', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-[#07111d] px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                >
                  <option value="">Escolha o cargo</option>
                  {cargos.map((cargo) => (
                    <option key={cargo.id} value={cargo.id}>
                      {cargo.name} ({cargo.commissionPercent}% de comissao)
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={form.role}
                  onChange={(event) => updateField('role', event.target.value as AdminUser['role'])}
                  className="h-12 w-full rounded-xl border border-white/10 bg-[#07111d] px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                >
                  {Object.entries(roleLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </label>

            {cargoEscolhido && (
              <div className="rounded-2xl border border-brand-accent/25 bg-brand-accent/5 p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-brand-accent">
                  O que este cargo libera
                </p>
                <p className="mt-2 text-xs font-medium leading-relaxed text-white/55">
                  {cargoEscolhido.description || 'Sem descricao cadastrada.'}
                </p>
                <p className="mt-2 text-[10px] font-bold uppercase tracking-widest text-white/35">
                  {cargoEscolhido.permissions.length} permissao(oes) · {cargoEscolhido.commissionPercent}% de comissao
                </p>
              </div>
            )}

            <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-4 text-xs font-medium leading-relaxed text-white/45">
              O link e seguro e vale por 7 dias. A pessoa preenche nome, email e senha, e ja entra com o cargo
              escolhido aqui.
            </div>

            <AdminButton type="submit" disabled={isSaving} className="h-12 w-full disabled:cursor-not-allowed disabled:opacity-50">
              <Save size={16} />
              {isSaving ? 'Gerando' : 'Gerar link de convite'}
            </AdminButton>

            {message && <div className="text-xs font-bold uppercase leading-relaxed text-white/40">{message}</div>}
            {inviteLink && (
              <div className="space-y-3 rounded-2xl border border-brand-accent/20 bg-brand-accent/[0.06] p-4">
                <div className="break-all text-xs font-bold leading-relaxed text-brand-accent">{inviteLink}</div>
                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  className="h-10 w-full rounded-xl border border-brand-accent/30 text-[10px] font-black uppercase tracking-widest text-brand-accent transition hover:bg-brand-accent/10"
                >
                  Copiar link
                </button>
              </div>
            )}
          </form>
        </section>

        <section className="glass rounded-[2rem] p-6 lg:p-8">
          <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                <ShieldCheck size={16} /> Gestao de acesso
              </div>
              <h2 className="text-3xl font-black uppercase tracking-tight">Usuarios criados</h2>
            </div>
            <div className="rounded-xl border border-white/5 bg-white/[0.03] px-4 py-3 text-center">
              <div className="text-lg font-black">{users.length}</div>
              <div className="text-[9px] font-black uppercase tracking-widest text-white/35">Total</div>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-white/5 bg-white/[0.03]">
            <div className="hidden grid-cols-[1fr_180px_48px] gap-4 border-b border-white/5 px-5 py-3 text-[10px] font-black uppercase tracking-widest text-white/30 md:grid">
              <div>Nome</div>
              <div>Cargo</div>
              <div className="text-right">Editar</div>
            </div>

            {users.length === 0 ? (
              <div className="p-6 text-xs font-bold uppercase text-white/25">Nenhum usuario criado ainda</div>
            ) : (
              <div className="divide-y divide-white/5">
                {users.map((user) => (
                  <div key={user.id} className="grid gap-4 px-5 py-4 md:grid-cols-[1fr_180px_48px] md:items-center">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn('text-sm font-black uppercase', user.isPending && 'text-white/45')}>
                          {user.isPending ? 'Convite enviado' : user.name}
                        </span>

                        {user.isPending && (
                          <span className="rounded-full border border-amber-300/35 bg-amber-300/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-amber-200">
                            Aguardando cadastro
                          </span>
                        )}
                      </div>

                      {user.isPending ? (
                        <div className="mt-1 text-[10px] font-bold uppercase tracking-widest text-white/25">
                          {user.cargo?.name || roleLabels[user.role]}
                          {user.expiresAt
                            ? ` · vale ate ${new Date(user.expiresAt).toLocaleDateString('pt-BR')}`
                            : ''}
                        </div>
                      ) : (
                        <div className="mt-1 text-[10px] font-bold uppercase tracking-widest text-white/25 md:hidden">
                          {user.cargo?.name || roleLabels[user.role]}
                        </div>
                      )}
                    </div>

                    <div className="hidden md:block">
                      <span className="rounded-full border border-white/10 px-3 py-1 text-[10px] font-black uppercase text-white/45">
                        {user.cargo?.name || roleLabels[user.role]}
                      </span>
                    </div>

                    {user.isPending ? (
                      <div className="flex gap-2 md:justify-self-end">
                        <button
                          type="button"
                          onClick={() => copiarConvite(user)}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-brand-accent/20 text-brand-accent transition hover:border-brand-accent hover:bg-brand-accent/10"
                          aria-label="Copiar o link do convite"
                          title="Copiar o link do convite"
                        >
                          <Copy size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => cancelarConvite(user)}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-400/25 text-red-300 transition hover:border-red-400/60 hover:bg-red-500/10"
                          aria-label="Cancelar o convite"
                          title="Cancelar o convite"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ) : (
                      <div className="flex gap-2 md:justify-self-end">
                        <button
                          type="button"
                          onClick={() => gerarLinkDeSenha(user)}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 text-white/50 transition hover:border-brand-accent/60 hover:text-brand-accent"
                          aria-label={`Gerar link de nova senha para ${user.name}`}
                          title="Gerar link de nova senha"
                        >
                          <KeyRound size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openUserEditor(user)}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-brand-accent/20 text-brand-accent transition hover:border-brand-accent hover:bg-brand-accent/10"
                          aria-label={`Editar ${user.name}`}
                        >
                          <Pencil size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </motion.div>

      <Presence>
        {editingUser && (
          <motion.div
            className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 px-4 py-8 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.section
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              className="glass w-full max-w-lg overflow-hidden rounded-[2rem]"
            >
              <div className="flex items-start justify-between border-b border-white/5 p-6">
                <div>
                  <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                    <Pencil size={15} /> Editar usuario
                  </div>
                  <h3 className="text-2xl font-black uppercase tracking-tight">{editingUser.name}</h3>
                </div>
                <button
                  type="button"
                  onClick={closeUserEditor}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 text-white/40 transition hover:border-white/25 hover:text-white"
                  aria-label="Fechar edicao"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-6 p-6">
                <label className="block space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Cargo</span>
                  {cargos.length > 0 ? (
                    <select
                      value={editingCargoId}
                      onChange={(event) => setEditingCargoId(event.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-[#07111d] px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                    >
                      <option value="">Sem cargo definido</option>
                      {cargos.map((cargo) => (
                        <option key={cargo.id} value={cargo.id}>
                          {cargo.name} ({cargo.commissionPercent}% de comissao)
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={editingRole}
                      onChange={(event) => setEditingRole(event.target.value as AdminUser['role'])}
                      className="h-12 w-full rounded-xl border border-white/10 bg-[#07111d] px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                    >
                      {Object.entries(roleLabels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                </label>

                {cargos.length > 0 && (
                  <label className="block space-y-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-white/40">
                      Comissao desta pessoa (%)
                    </span>
                    <input
                      inputMode="decimal"
                      value={editingCommission}
                      placeholder={`Em branco usa a do cargo${
                        editingCargoId
                          ? `: ${cargos.find((c) => c.id === editingCargoId)?.commissionPercent ?? 0}%`
                          : ''
                      }`}
                      onChange={(event) => setEditingCommission(event.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                    />
                    <span className="block text-[10px] font-bold uppercase leading-relaxed text-white/35">
                      Vale a partir das proximas vendas. O que ja foi vendido mantem a porcentagem da epoca
                    </span>
                  </label>
                )}

                {erroEdicao && (
                  <div
                    role="alert"
                    className="flex items-start gap-3 rounded-2xl border border-red-400/40 bg-red-500/10 px-4 py-4"
                  >
                    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-300" />
                    <div>
                      <p className="text-xs font-black uppercase tracking-widest text-red-200">
                        Nao foi possivel salvar
                      </p>
                      <p className="mt-1 text-sm font-medium leading-relaxed text-red-100/80">{erroEdicao}</p>
                    </div>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <AdminButton type="button" onClick={handleUserUpdate} disabled={isEditing} className="h-12 disabled:cursor-not-allowed disabled:opacity-50">
                    <Save size={16} />
                    {isEditing ? 'Salvando' : 'Salvar cargo'}
                  </AdminButton>
                  <button
                    type="button"
                    onClick={() => setUserPendingDelete(editingUser)}
                    disabled={isEditing}
                    className="flex h-12 items-center justify-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 text-xs font-black uppercase text-red-200 transition hover:border-red-400/60 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Trash2 size={16} />
                    Excluir usuario
                  </button>
                </div>
              </div>
            </motion.section>
          </motion.div>
        )}
      </Presence>

      <Presence>
        {userPendingDelete && (
          <motion.div
            className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 px-4 py-8 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.section
              initial={{ opacity: 0, y: 18, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              className="glass w-full max-w-md rounded-[2rem] border border-red-400/20 p-6"
            >
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-200">
                <Trash2 size={22} />
              </div>
              <div className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-red-200/70">Confirmar exclusao</div>
              <h3 className="text-2xl font-black uppercase tracking-tight">Excluir funcionario?</h3>
              <p className="mt-4 text-sm font-medium leading-relaxed text-white/45">
                O acesso de <span className="font-black text-white">{userPendingDelete.name}</span> sera removido do sistema.
              </p>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setUserPendingDelete(null)}
                  disabled={isDeleting}
                  className="flex h-12 items-center justify-center rounded-xl border border-white/10 px-4 text-xs font-black uppercase tracking-widest text-white/50 transition hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleUserDelete}
                  disabled={isDeleting}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 text-xs font-black uppercase tracking-widest text-red-200 transition hover:border-red-400/60 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 size={16} />
                  {isDeleting ? 'Excluindo' : 'Excluir'}
                </button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </Presence>

      <Presence>
        {copyToast && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            className="fixed bottom-6 right-6 z-[260] flex max-w-sm items-start gap-3 rounded-2xl border border-brand-accent/25 bg-brand-accent/15 p-4 pr-5 text-brand-accent shadow-[0_20px_70px_rgba(255,194,0,0.2)] backdrop-blur-xl"
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-accent text-brand-bg">
              <CheckCircle2 size={16} />
            </div>
            <div>
              <div className="text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent/70">Link copiado</div>
              <div className="mt-1 text-sm font-bold leading-relaxed">{copyToast}</div>
            </div>
          </motion.div>
        )}
      </Presence>
    </>
  );
}

// --- Estado da loja e formas de pagamento ---

type StoreConfig = {
  id: string;
  salesEnabled: boolean;
  closedTitle: string;
  closedMessage: string;
  /** Dias entre fechar um pedido personalizado e ele sair para entrega. */
  personalizationDays: number;
  /** A partir de quanto em produtos a gravacao sai de graca. Zero desliga. */
  personalizationFreeAbove: number;
  /** Lembrete no WhatsApp para quem deixou o carrinho no checkout. */
  cartRecoveryEnabled: boolean;
  cartRecoveryMinutes: number;
  cartRecoveryMessage: string;
  /** Retirada no balcao, como alternativa ao frete. */
  pickupEnabled: boolean;
  pickupLabel: string;
  pickupAddress: string;
  pickupHours: string;
  pickupNote: string;
};

/** Liga e desliga as vendas do site, sem apagar o catalogo. */
function StoreStatusSettings({ onVoltar }: { onVoltar: () => void }) {
  const [config, setConfig] = useState<StoreConfig | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    apiCargos<StoreConfig>('/api/store-config')
      .then(setConfig)
      .catch((e) => setErro(e instanceof Error ? e.message : 'Erro ao carregar.'))
      .finally(() => setCarregando(false));
  }, []);

  const salvar = async (mudanca: Partial<StoreConfig>) => {
    setSalvando(true);
    setAviso('');
    setErro('');

    try {
      const resposta = await apiCargos<StoreConfig & { message?: string }>('/api/store-config', {
        method: 'PUT',
        body: JSON.stringify(mudanca),
      });

      setConfig(resposta);
      setAviso(resposta.message || 'Salvo.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel salvar.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="glass rounded-[2rem] p-6 lg:p-8">
      <button
        type="button"
        onClick={onVoltar}
        className="mb-6 flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent"
      >
        <ChevronLeft size={14} /> Voltar
      </button>

      <h2 className="text-2xl font-black uppercase tracking-tight">Vendas</h2>
      <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/45">
        Suspender para no site e no modulo do vendedor externo. O site continua no ar, mas sem catalogo e sem
        finalizar pedido; o vendedor externo ainda ve o catalogo para mostrar ao cliente, mas nao consegue fechar
        venda. Serve para cadastrar produtos com calma, sem ninguem vendendo no meio. Nada e apagado: ao liberar de
        novo, tudo volta na hora.
      </p>

      <p className="mt-3 max-w-2xl text-xs font-medium leading-relaxed text-white/35">
        O PDV daqui do painel continua funcionando: quem suspende enxerga o que esta acontecendo com o catalogo.
      </p>

      {carregando ? (
        <p className="mt-8 text-sm font-bold uppercase tracking-widest text-white/40">Carregando...</p>
      ) : config ? (
        <>
          <div
            className={cn(
              'mt-8 flex flex-col gap-5 rounded-3xl border p-6 sm:flex-row sm:items-center sm:justify-between',
              config.salesEnabled
                ? 'border-brand-accent/30 bg-brand-accent/5'
                : 'border-amber-300/35 bg-amber-300/5',
            )}
          >
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-white/40">Situacao atual</p>
              <p
                className={cn(
                  'mt-1 text-2xl font-black uppercase',
                  config.salesEnabled ? 'text-brand-accent' : 'text-amber-200',
                )}
              >
                {config.salesEnabled ? 'Vendendo' : 'Vendas suspensas'}
              </p>
              <p className="mt-2 text-xs font-medium text-white/45">
                {config.salesEnabled
                  ? 'Site e vendedor externo vendendo normalmente.'
                  : 'Site sem produtos e sem checkout; vendedor externo sem fechar pedido.'}
              </p>
            </div>

            <AdminButton
              variant={config.salesEnabled ? 'outline' : 'primary'}
              className="h-12 shrink-0"
              disabled={salvando}
              onClick={() => salvar({ salesEnabled: !config.salesEnabled })}
            >
              {salvando
                ? 'Salvando...'
                : config.salesEnabled
                  ? 'Suspender as vendas'
                  : 'Liberar as vendas'}
            </AdminButton>
          </div>

          {/* Quem mora perto nao quer pagar entrega, e a loja nao quer pagar
              transportadora para algo que o cliente busca a pe. */}
          <div className="mt-6 space-y-3 rounded-3xl border border-white/5 bg-white/[0.02] p-6">
            <h3 className={fieldLabelClass}>Retirada no balcao</h3>
            <p className={`${hintClass} -mt-1`}>
              Aparece no checkout como alternativa ao frete. Sem frete e sem etiqueta: o cliente busca na
              loja, e voce avisa quando estiver pronto.
            </p>

            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <label htmlFor="retirada-rotulo" className={fieldLabelClass}>
                  Como aparece para o cliente
                </label>
                <input
                  id="retirada-rotulo"
                  className={`${inputClass} mt-2`}
                  value={config.pickupLabel}
                  onChange={(e) => setConfig({ ...config, pickupLabel: e.target.value })}
                  placeholder="Retirar no balcao"
                />
              </div>

              <div>
                <label htmlFor="retirada-horarios" className={fieldLabelClass}>
                  Horarios
                </label>
                <input
                  id="retirada-horarios"
                  className={`${inputClass} mt-2`}
                  value={config.pickupHours}
                  onChange={(e) => setConfig({ ...config, pickupHours: e.target.value })}
                  placeholder="Seg a sex, 9h as 18h"
                />
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="retirada-endereco" className={fieldLabelClass}>
                  Endereco de retirada
                </label>
                <input
                  id="retirada-endereco"
                  className={`${inputClass} mt-2`}
                  value={config.pickupAddress}
                  onChange={(e) => setConfig({ ...config, pickupAddress: e.target.value })}
                  placeholder="Rua, numero, bairro, cidade"
                />
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="retirada-observacao" className={fieldLabelClass}>
                  Observacao (opcional)
                </label>
                <input
                  id="retirada-observacao"
                  className={`${inputClass} mt-2`}
                  value={config.pickupNote}
                  onChange={(e) => setConfig({ ...config, pickupNote: e.target.value })}
                  placeholder="Traga um documento com foto"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <AdminButton
                variant="ghost"
                className="h-12"
                disabled={salvando}
                onClick={() =>
                  salvar({
                    pickupLabel: config.pickupLabel,
                    pickupAddress: config.pickupAddress,
                    pickupHours: config.pickupHours,
                    pickupNote: config.pickupNote,
                  })
                }
              >
                <Save size={16} /> Salvar os dados
              </AdminButton>

              {/* Ligar sem endereco deixaria o cliente escolhendo uma opcao
                  que nao explica onde ir. O servidor tambem recusa. */}
              <AdminButton
                type="button"
                variant={config.pickupEnabled ? "outline" : "primary"}
                className="h-12"
                disabled={salvando}
                onClick={() =>
                  salvar({
                    pickupAddress: config.pickupAddress,
                    pickupLabel: config.pickupLabel,
                    pickupHours: config.pickupHours,
                    pickupNote: config.pickupNote,
                    pickupEnabled: !config.pickupEnabled,
                  })
                }
              >
                {config.pickupEnabled ? "Desligar a retirada" : "Ligar a retirada"}
              </AdminButton>

              <span
                className={cn(
                  'rounded-full border px-4 py-1.5 text-[10px] font-black uppercase tracking-widest',
                  config.pickupEnabled
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-white/15 text-white/40',
                )}
              >
                {config.pickupEnabled ? 'Oferecida no site' : 'Desligada'}
              </span>
            </div>
          </div>

          {/* Produto gravado nao sai no mesmo dia. O cliente precisa saber
              disso antes de comprar, nao depois - por isso a loja mostra o
              prazo em destaque na pagina do produto e no carrinho. */}
          <div className="mt-6 space-y-3 rounded-3xl border border-white/5 bg-white/[0.02] p-6">
            <h3 className={fieldLabelClass}>Prazo de personalizacao</h3>
            <p className={`${hintClass} -mt-1`}>
              Dias entre o pedido personalizado ser fechado e sair para entrega. Aparece em destaque na loja,
              na pagina do produto e no carrinho. Zero esconde o aviso.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <input
                id="prazo-personalizacao"
                type="number"
                min={0}
                max={120}
                className={`${inputClass} w-28`}
                value={config.personalizationDays}
                onChange={(e) => setConfig({ ...config, personalizationDays: Number(e.target.value) })}
              />
              <span className="text-sm font-bold text-white/45">
                {config.personalizationDays === 1 ? "dia util" : "dias uteis"}
              </span>

              <AdminButton
                variant="ghost"
                className="h-12"
                disabled={salvando}
                onClick={() => salvar({ personalizationDays: config.personalizationDays })}
              >
                <Save size={16} /> Salvar o prazo
              </AdminButton>
            </div>
          </div>

          {/* A taxa de cada peca fica no produto (ou na categoria). Aqui so
              o valor de sacola a partir do qual ela deixa de ser cobrada -
              e um so para a loja inteira, senao um carrinho com produtos de
              varias categorias teria limites concorrentes. */}
          <div className="mt-6 space-y-3 rounded-3xl border border-white/5 bg-white/[0.02] p-6">
            <h3 className={fieldLabelClass}>Personalizacao de graca a partir de</h3>
            <p className={`${hintClass} -mt-1`}>
              Quando o cliente fecha este valor em PRODUTOS, a loja para de cobrar a personalizacao do
              pedido. O frete e as proprias taxas ficam de fora da conta. Zero desliga, e a loja nao promete
              nada. A taxa de cada peca e cadastrada no produto, ou na categoria dele.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-bold text-white/45">R$</span>
              <input
                id="isencao-personalizacao"
                type="number"
                min={0}
                step="0.01"
                className={`${inputClass} w-36`}
                value={config.personalizationFreeAbove}
                onChange={(e) => setConfig({ ...config, personalizationFreeAbove: Number(e.target.value) })}
              />

              <AdminButton
                variant="ghost"
                className="h-12"
                disabled={salvando}
                onClick={() => salvar({ personalizationFreeAbove: config.personalizationFreeAbove })}
              >
                <Save size={16} /> Salvar a isencao
              </AdminButton>
            </div>
          </div>

          <div className="mt-6 space-y-4">
            <h3 className={fieldLabelClass}>O que o visitante do site ve com as vendas suspensas</h3>
            <p className={`${hintClass} -mt-2`}>
              Este texto e para o cliente. O vendedor externo recebe um aviso proprio, ja escrito para quem
              trabalha na loja.
            </p>

            <div>
              <label htmlFor="loja-titulo" className={fieldLabelClass}>
                Titulo
              </label>
              <input
                id="loja-titulo"
                className={`${inputClass} mt-2`}
                value={config.closedTitle}
                onChange={(e) => setConfig({ ...config, closedTitle: e.target.value })}
              />
            </div>

            <div>
              <label htmlFor="loja-mensagem" className={fieldLabelClass}>
                Mensagem
              </label>
              <textarea
                id="loja-mensagem"
                className={`${textareaClass} mt-2`}
                value={config.closedMessage}
                onChange={(e) => setConfig({ ...config, closedMessage: e.target.value })}
              />
            </div>

            <AdminButton
              variant="ghost"
              className="h-12"
              disabled={salvando}
              onClick={() => salvar({ closedTitle: config.closedTitle, closedMessage: config.closedMessage })}
            >
              <Save size={16} /> Salvar a mensagem
            </AdminButton>
          </div>
        </>
      ) : null}

      {erro && (
        <p role="alert" className="mt-6 rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
          {erro}
        </p>
      )}

      {aviso && (
        <p className="mt-6 rounded-2xl border border-brand-accent/40 bg-brand-accent/10 px-5 py-4 text-sm font-bold text-brand-accent">
          {aviso}
        </p>
      )}
    </section>
  );
}

/** Formas de pagamento e onde cada uma aparece. */
function PaymentMethodSettings({ onVoltar }: { onVoltar: () => void }) {
  const [metodos, setMetodos] = useState<PaymentMethodConfig[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [novo, setNovo] = useState('');
  const [salvando, setSalvando] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  const carregar = async () => {
    try {
      setMetodos(await apiCargos<PaymentMethodConfig[]>('/api/payment-methods'));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    carregar();
  }, []);

  const alternar = async (metodo: PaymentMethodConfig, campo: 'showOnSite' | 'showOnPdv' | 'showOnSeller') => {
    setSalvando(metodo.id);
    setErro('');
    setAviso('');

    try {
      const atualizado = await apiCargos<PaymentMethodConfig>(`/api/payment-methods/${metodo.id}`, {
        method: 'PUT',
        body: JSON.stringify({ [campo]: !metodo[campo] }),
      });

      setMetodos((atual) => atual.map((m) => (m.id === atualizado.id ? atualizado : m)));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel salvar.');
    } finally {
      setSalvando('');
    }
  };

  const adicionar = async () => {
    if (novo.trim().length < 2) return setErro('Informe o nome da forma de pagamento.');

    setSalvando('novo');
    setErro('');

    try {
      const criado = await apiCargos<PaymentMethodConfig>('/api/payment-methods', {
        method: 'POST',
        body: JSON.stringify({ name: novo.trim() }),
      });

      setMetodos((atual) => [...atual, criado]);
      setNovo('');
      setAviso('Forma de pagamento adicionada.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel adicionar.');
    } finally {
      setSalvando('');
    }
  };

  const remover = async (metodo: PaymentMethodConfig) => {
    if (!window.confirm(`Remover "${metodo.name}"? As vendas antigas mantem o que ja foi registrado.`)) return;

    setSalvando(metodo.id);
    setErro('');

    try {
      await apiCargos(`/api/payment-methods/${metodo.id}`, { method: 'DELETE' });
      setMetodos((atual) => atual.filter((m) => m.id !== metodo.id));
      setAviso('Forma de pagamento removida.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel remover.');
    } finally {
      setSalvando('');
    }
  };

  const colunas: { campo: 'showOnSite' | 'showOnPdv' | 'showOnSeller'; titulo: string; dica: string }[] = [
    { campo: 'showOnSite', titulo: 'Site', dica: 'Aparece no checkout da loja' },
    { campo: 'showOnPdv', titulo: 'PDV do painel', dica: 'Aparece na venda feita aqui' },
    { campo: 'showOnSeller', titulo: 'Vendedor externo', dica: 'Aparece no modulo do vendedor' },
  ];

  return (
    <section className="glass rounded-[2rem] p-6 lg:p-8">
      <button
        type="button"
        onClick={onVoltar}
        className="mb-6 flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent"
      >
        <ChevronLeft size={14} /> Voltar
      </button>

      <h2 className="text-2xl font-black uppercase tracking-tight">Formas de pagamento</h2>
      <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/45">
        Marque onde cada forma aparece. Sao tres lugares independentes: dinheiro faz sentido no balcao mas nao no
        checkout do site, e um prazo especial pode ficar so com voce, fora do alcance do vendedor externo.
      </p>

      {carregando ? (
        <p className="mt-8 text-sm font-bold uppercase tracking-widest text-white/40">Carregando...</p>
      ) : (
        <div className="mt-8 overflow-x-auto rounded-3xl border border-white/10">
          <table className="w-full min-w-[560px] text-left">
            <thead className="bg-white/5">
              <tr>
                <th className="px-5 py-4 text-[10px] font-black uppercase tracking-widest text-white/40">Forma</th>
                {colunas.map((coluna) => (
                  <th
                    key={coluna.campo}
                    className="px-4 py-4 text-center text-[10px] font-black uppercase tracking-widest text-white/40"
                    title={coluna.dica}
                  >
                    {coluna.titulo}
                  </th>
                ))}
                <th className="px-4 py-4" />
              </tr>
            </thead>

            <tbody>
              {metodos.map((metodo) => (
                <tr key={metodo.id} className="border-t border-white/5">
                  <td className="px-5 py-4 text-sm font-bold">{metodo.name}</td>

                  {colunas.map((coluna) => (
                    <td key={coluna.campo} className="px-4 py-4 text-center">
                      <input
                        type="checkbox"
                        checked={Boolean(metodo[coluna.campo])}
                        disabled={salvando === metodo.id}
                        onChange={() => alternar(metodo, coluna.campo)}
                        aria-label={`${metodo.name} no ${coluna.titulo}`}
                        className="h-5 w-5 accent-brand-accent"
                      />
                    </td>
                  ))}

                  <td className="px-4 py-4 text-right">
                    <button
                      type="button"
                      onClick={() => remover(metodo)}
                      disabled={salvando === metodo.id}
                      aria-label={`Remover ${metodo.name}`}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-red-400/25 text-red-300 transition hover:border-red-400/60 hover:bg-red-500/10"
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <div className="flex-1">
          <label htmlFor="pagamento-novo" className="sr-only">
            Nova forma de pagamento
          </label>
          <input
            id="pagamento-novo"
            className={inputClass}
            value={novo}
            placeholder="Ex.: Cartao de credito 6x"
            onChange={(e) => setNovo(e.target.value)}
          />
        </div>

        <AdminButton className="h-12 shrink-0" onClick={adicionar} disabled={salvando === 'novo'}>
          <Plus size={16} /> Adicionar
        </AdminButton>
      </div>

      {erro && (
        <p role="alert" className="mt-6 rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
          {erro}
        </p>
      )}

      {aviso && (
        <p className="mt-6 rounded-2xl border border-brand-accent/40 bg-brand-accent/10 px-5 py-4 text-sm font-bold text-brand-accent">
          {aviso}
        </p>
      )}
    </section>
  );
}

/**
 * Servidor de e-mail.
 *
 * Mudou de lugar: era um modulo das Configuracoes, aberto a quem administra a
 * loja. Como e credencial de servidor - e nao ajuste de operacao - passou para
 * a area do suporte, junto das outras integracoes. A senha agora fica cifrada
 * no banco e nunca volta para esta tela, nem mascarada.
 */
function EmailServerSettings() {
  const [form, setForm] = useState<EmailSettingsFormState>(initialEmailSettingsForm);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [testando, setTestando] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    loadEmailConfig()
      .then((data) => setForm(mapEmailConfigToForm(data)))
      .catch(() => setMessage('Nao foi possivel carregar a configuracao de e-mail.'))
      .finally(() => setIsLoading(false));
  }, []);

  const updateField = <K extends keyof EmailSettingsFormState>(field: K, value: EmailSettingsFormState[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setMessage('');

    try {
      const data = await saveEmailConfig(mapEmailFormToPayload(form));
      setForm(mapEmailConfigToForm(data.config));
      setMessage('Configuracao de e-mail salva.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nao foi possivel salvar.');
    } finally {
      setIsSaving(false);
    }
  };

  // Salvar sem testar deixa a falha aparecer so no primeiro pedido, com o
  // cliente ja esperando a confirmacao.
  const testar = async () => {
    setTestando(true);
    setMessage('');

    try {
      const resposta = await fetch('/email-config/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      });
      const dados = (await resposta.json().catch(() => ({}))) as { message?: string };
      setMessage(dados.message || (resposta.ok ? 'Conectado.' : 'Nao foi possivel conectar.'));
    } catch {
      setMessage('Nao foi possivel conectar ao servidor de e-mail.');
    } finally {
      setTestando(false);
    }
  };

  return (
    <section className="glass rounded-[2rem] p-6 lg:p-8">
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
            <Mail size={16} /> Email do sistema
          </div>
          <h2 className="text-3xl font-black uppercase tracking-tight">Servidor de email</h2>
        </div>
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-xl border border-white/5 bg-white/[0.03] px-4 py-3">
            <Send className="mx-auto mb-2 text-brand-accent" size={18} />
            <div className="text-[9px] font-black uppercase tracking-widest text-white/35">Envio SMTP</div>
          </div>
          <div className="rounded-xl border border-white/5 bg-white/[0.03] px-4 py-3">
            <Inbox className="mx-auto mb-2 text-brand-accent" size={18} />
            <div className="text-[9px] font-black uppercase tracking-widest text-white/35">Entrada IMAP</div>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-6 text-xs font-black uppercase tracking-widest text-white/35">
          Carregando configuracoes...
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid gap-6 lg:grid-cols-12">
          <label className="space-y-2 lg:col-span-6">
            <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Nome do remetente</span>
            <input
              value={form.fromName}
              onChange={(event) => updateField('fromName', event.target.value)}
              className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
              placeholder="JD Personalizacoes"
            />
          </label>

          <label className="space-y-2 lg:col-span-6">
            <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Email principal</span>
            <input
              type="email"
              value={form.fromEmail}
              onChange={(event) => updateField('fromEmail', event.target.value)}
              className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
              placeholder="sistema@empresa.com"
            />
          </label>

          <div className="lg:col-span-12">
            <div className="mb-4 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
              <Send size={15} /> Dados de envio
            </div>
            <div className="grid gap-5 lg:grid-cols-12">
              <label className="space-y-2 lg:col-span-5">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Servidor SMTP</span>
                <input
                  value={form.smtpHost}
                  onChange={(event) => updateField('smtpHost', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                  placeholder="smtp.seudominio.com"
                />
              </label>
              <label className="space-y-2 lg:col-span-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Porta</span>
                <input
                  inputMode="numeric"
                  value={form.smtpPort}
                  onChange={(event) => updateField('smtpPort', event.target.value.replace(/\D/g, ''))}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>
              <label className="space-y-2 lg:col-span-5">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Usuario SMTP</span>
                <input
                  value={form.smtpUser}
                  onChange={(event) => updateField('smtpUser', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                  placeholder="usuario"
                />
              </label>
              <label className="space-y-2 lg:col-span-6">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Senha SMTP</span>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                  <input
                    type="password"
                    value={form.smtpPassword}
                    onChange={(event) => updateField('smtpPassword', event.target.value)}
                    className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                    placeholder="Senha ou app password"
                  />
                </div>
              </label>
              <label className="flex items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-4 lg:col-span-6">
                <input
                  type="checkbox"
                  checked={form.smtpSecure}
                  onChange={(event) => updateField('smtpSecure', event.target.checked)}
                  className="h-4 w-4 accent-brand-accent"
                />
                <span className="text-xs font-black uppercase tracking-widest text-white/45">Usar conexao segura no SMTP</span>
              </label>
            </div>
          </div>

          <div className="lg:col-span-12">
            <div className="mb-4 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
              <Inbox size={15} /> Dados de recebimento
            </div>
            <div className="grid gap-5 lg:grid-cols-12">
              <label className="space-y-2 lg:col-span-5">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Servidor IMAP</span>
                <input
                  value={form.imapHost}
                  onChange={(event) => updateField('imapHost', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                  placeholder="imap.seudominio.com"
                />
              </label>
              <label className="space-y-2 lg:col-span-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Porta</span>
                <input
                  inputMode="numeric"
                  value={form.imapPort}
                  onChange={(event) => updateField('imapPort', event.target.value.replace(/\D/g, ''))}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>
              <label className="space-y-2 lg:col-span-5">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Usuario IMAP</span>
                <input
                  value={form.imapUser}
                  onChange={(event) => updateField('imapUser', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                  placeholder="usuario"
                />
              </label>
              <label className="space-y-2 lg:col-span-6">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Senha IMAP</span>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                  <input
                    type="password"
                    value={form.imapPassword}
                    onChange={(event) => updateField('imapPassword', event.target.value)}
                    className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                    placeholder="Senha ou app password"
                  />
                </div>
              </label>
              <label className="flex items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-4 lg:col-span-6">
                <input
                  type="checkbox"
                  checked={form.imapSecure}
                  onChange={(event) => updateField('imapSecure', event.target.checked)}
                  className="h-4 w-4 accent-brand-accent"
                />
                <span className="text-xs font-black uppercase tracking-widest text-white/45">Usar conexao segura no IMAP</span>
              </label>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-white/5 pt-6 lg:col-span-12 lg:flex-row lg:items-center lg:justify-between">
            {message ? (
              <div className="text-xs font-bold uppercase leading-relaxed text-white/45">{message}</div>
            ) : (
              <div className="text-xs font-bold uppercase leading-relaxed text-white/30">Preencha os dados usados pelo sistema para enviar e receber emails.</div>
            )}
            <div className="flex flex-wrap gap-3">
              <AdminButton
                type="button"
                variant="ghost"
                onClick={testar}
                disabled={testando || isSaving}
                className="h-12 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send size={16} />
                {testando ? 'Testando' : 'Testar conexao'}
              </AdminButton>

              <AdminButton type="submit" disabled={isSaving} className="h-12 min-w-44 disabled:cursor-not-allowed disabled:opacity-50">
                <Save size={16} />
                {isSaving ? 'Salvando' : 'Salvar email'}
              </AdminButton>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}

// --- Aparencia da vitrine -------------------------------------------------

type BlocoCategoriaItem = { label: string; categorySlug: string; imageUrl: string };

type BlocoVitrine =
  | { id: string; type: 'categorias'; title: string; subtitle: string; items: BlocoCategoriaItem[] }
  | {
      id: string;
      type: 'banner';
      title: string;
      subtitle: string;
      mediaType: 'imagem' | 'video';
      mediaUrl: string;
      ctaLabel: string;
      categorySlug: string;
    };

type AparenciaDaLoja = {
  productCardSize: 'compacto' | 'medio' | 'grande';
  /** Video ou imagem que corre atras do titulo no topo do site, no computador. */
  heroVideoUrl: string;
  /** A mesma peca na versao em pe, do celular. Vazio usa a do computador. */
  heroMobileUrl: string;
  blocks: BlocoVitrine[];
  /** Aviso de promocao na abertura da loja. */
  popupEnabled: boolean;
  popupTitle: string;
  popupMessage: string;
  popupImageUrl: string;
  popupButtonLabel: string;
  popupTarget: string;
  popupDays: number;
  message?: string;
};

const TAMANHOS_DA_VITRINE: { id: AparenciaDaLoja['productCardSize']; titulo: string; descricao: string }[] = [
  { id: 'compacto', titulo: 'Compacto', descricao: 'Mais produtos por linha. Bom para catalogo grande.' },
  { id: 'medio', titulo: 'Medio', descricao: 'O equilibrio de hoje: quatro por linha no computador.' },
  { id: 'grande', titulo: 'Grande', descricao: 'Produto em destaque, foto maior. Bom para catalogo curto.' },
];

const novoId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Envio de imagem ou video de bloco. Devolve a URL publica do arquivo. */
async function enviarArquivoDaVitrine(file: File) {
  const corpo = new FormData();
  corpo.append('arquivo', file);

  const resposta = await fetch('/api/uploads/vitrine', {
    method: 'POST',
    headers: { Authorization: `Bearer ${getAuthToken()}` },
    body: corpo,
  });

  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.message || 'Nao foi possivel enviar o arquivo.');

  return String(dados.url || '');
}

/** Botao de envio com previa, usado nos itens de categoria e nos banners. */
function CampoDeMidia({
  valor,
  onChange,
  aceitaVideo,
  rotulo,
  dica,
}: {
  valor: string;
  onChange: (url: string) => void;
  aceitaVideo?: boolean;
  rotulo: string;
  /** Tamanho sugerido, para a peca nao chegar no formato errado. */
  dica?: string;
}) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const ehVideo = /\.(mp4|webm)$/i.test(valor);

  const escolher = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setEnviando(true);
    setErro('');

    try {
      onChange(await enviarArquivoDaVitrine(file));
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Nao foi possivel enviar o arquivo.');
    } finally {
      setEnviando(false);
      event.target.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <span className={fieldLabelClass}>{rotulo}</span>

      <div className="flex items-center gap-3">
        {valor ? (
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-white/5">
            {ehVideo ? (
              <video src={valor} muted className="h-full w-full object-cover" />
            ) : (
              <img src={valor} alt="" className="h-full w-full object-cover" />
            )}
          </div>
        ) : (
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-white/15 text-white/25">
            <ImageIcon size={18} />
          </div>
        )}

        <label
          className={cn(
            'flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 text-[10px] font-black uppercase tracking-widest text-white/60 transition hover:border-brand-accent/50 hover:text-brand-accent',
            enviando && 'pointer-events-none opacity-60',
          )}
        >
          <Upload size={14} />
          {enviando ? 'Enviando' : valor ? 'Trocar' : 'Enviar'}
          <input
            type="file"
            accept={aceitaVideo ? 'image/*,video/mp4,video/webm' : 'image/*'}
            onChange={escolher}
            className="hidden"
          />
        </label>

        {valor && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="text-[10px] font-black uppercase tracking-widest text-white/35 transition hover:text-red-300"
          >
            Remover
          </button>
        )}
      </div>

      {dica && <p className="text-[10px] font-medium leading-relaxed text-white/35">{dica}</p>}
      {erro && <p className="text-[10px] font-bold uppercase leading-relaxed text-red-300">{erro}</p>}
    </div>
  );
}

/**
 * Aparencia da vitrine.
 *
 * Duas coisas: o tamanho com que o produto aparece e os blocos que o lojista
 * monta acima do catalogo - faixas de categoria com foto e banners com imagem
 * ou video. Tudo e conferido de novo no servidor antes de ir para o ar.
 */
function StoreAppearanceSettings({ onVoltar }: { onVoltar: () => void }) {
  const [tamanho, setTamanho] = useState<AparenciaDaLoja['productCardSize']>('medio');
  const [videoDoTopo, setVideoDoTopo] = useState('');
  const [videoDoCelular, setVideoDoCelular] = useState('');
  const [blocos, setBlocos] = useState<BlocoVitrine[]>([]);
  // Aviso de promocao na abertura da loja.
  const [aviso1, setAviso1] = useState({
    popupEnabled: false,
    popupTitle: '',
    popupMessage: '',
    popupImageUrl: '',
    popupButtonLabel: '',
    popupTarget: '',
    popupDays: 1,
  });
  const [categorias, setCategorias] = useState<Category[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    apiCargos<AparenciaDaLoja>('/api/store-appearance')
      .then((dados) => {
        setTamanho(dados.productCardSize || 'medio');
        setVideoDoTopo(dados.heroVideoUrl || '');
        setVideoDoCelular(dados.heroMobileUrl || '');
        setBlocos(Array.isArray(dados.blocks) ? dados.blocks : []);
        setAviso1({
          popupEnabled: Boolean(dados.popupEnabled),
          popupTitle: dados.popupTitle || '',
          popupMessage: dados.popupMessage || '',
          popupImageUrl: dados.popupImageUrl || '',
          popupButtonLabel: dados.popupButtonLabel || '',
          popupTarget: dados.popupTarget || '',
          popupDays: Number(dados.popupDays ?? 1),
        });
      })
      .catch((e) => setErro(e instanceof Error ? e.message : 'Nao foi possivel carregar a aparencia.'))
      .finally(() => setCarregando(false));

    apiCargos<Category[]>('/api/categories')
      .then((lista) => setCategorias(Array.isArray(lista) ? lista : []))
      .catch(() => undefined);
  }, []);

  const mudarBloco = (id: string, patch: Partial<BlocoVitrine>) =>
    setBlocos((atual) => atual.map((b) => (b.id === id ? ({ ...b, ...patch } as BlocoVitrine) : b)));

  const mover = (indice: number, direcao: -1 | 1) =>
    setBlocos((atual) => {
      const destino = indice + direcao;
      if (destino < 0 || destino >= atual.length) return atual;

      const copia = [...atual];
      [copia[indice], copia[destino]] = [copia[destino], copia[indice]];
      return copia;
    });

  const adicionarCategorias = () =>
    setBlocos((atual) => [
      ...atual,
      { id: novoId(), type: 'categorias', title: 'Escolha por categoria', subtitle: '', items: [] },
    ]);

  const adicionarBanner = () =>
    setBlocos((atual) => [
      ...atual,
      {
        id: novoId(),
        type: 'banner',
        title: '',
        subtitle: '',
        mediaType: 'imagem',
        mediaUrl: '',
        ctaLabel: 'Ver produtos',
        categorySlug: '',
      },
    ]);

  const salvar = async () => {
    setSalvando(true);
    setAviso('');
    setErro('');

    try {
      const resposta = await apiCargos<AparenciaDaLoja>('/api/store-appearance', {
        method: 'PUT',
        body: JSON.stringify({
          productCardSize: tamanho,
          heroVideoUrl: videoDoTopo,
          heroMobileUrl: videoDoCelular,
          blocks: blocos,
          ...aviso1,
        }),
      });

      // O servidor devolve o que de fato gravou: um item sem categoria, por
      // exemplo, nao volta. Melhor a tela mostrar a verdade do banco.
      setTamanho(resposta.productCardSize || 'medio');
      setVideoDoTopo(resposta.heroVideoUrl || '');
      setVideoDoCelular(resposta.heroMobileUrl || '');
      setBlocos(Array.isArray(resposta.blocks) ? resposta.blocks : []);
      setAviso1({
        popupEnabled: Boolean(resposta.popupEnabled),
        popupTitle: resposta.popupTitle || '',
        popupMessage: resposta.popupMessage || '',
        popupImageUrl: resposta.popupImageUrl || '',
        popupButtonLabel: resposta.popupButtonLabel || '',
        popupTarget: resposta.popupTarget || '',
        popupDays: Number(resposta.popupDays ?? 1),
      });
      setAviso(resposta.message || 'Aparencia salva.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel salvar.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="glass rounded-[2rem] p-6 lg:p-8">
      <button
        type="button"
        onClick={onVoltar}
        className="mb-6 flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent"
      >
        <ChevronLeft size={14} /> Voltar
      </button>

      <h2 className="text-2xl font-black uppercase tracking-tight">Aparencia da loja</h2>
      <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/45">
        O tamanho com que o produto aparece na vitrine e os blocos que ficam acima do catalogo. Salvar publica no
        site na hora - nao precisa republicar o catalogo.
      </p>

      {carregando ? (
        <p className="mt-8 text-xs font-black uppercase tracking-widest text-white/30">Carregando...</p>
      ) : (
        <>
          <div className="mt-8">
            <span className={fieldLabelClass}>Tamanho do produto na vitrine</span>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {TAMANHOS_DA_VITRINE.map((opcao) => (
                <button
                  key={opcao.id}
                  type="button"
                  onClick={() => setTamanho(opcao.id)}
                  aria-pressed={tamanho === opcao.id}
                  className={cn(
                    'rounded-2xl border p-4 text-left transition',
                    tamanho === opcao.id
                      ? 'border-brand-accent bg-brand-accent/10'
                      : 'border-white/10 bg-white/[0.03] hover:border-white/30',
                  )}
                >
                  <div className="text-xs font-black uppercase tracking-widest">{opcao.titulo}</div>
                  <p className="mt-1 text-[11px] font-medium leading-relaxed text-white/40">{opcao.descricao}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-10 rounded-2xl border border-white/10 bg-white/[0.02] p-5">
            <span className={fieldLabelClass}>Topo do site</span>
            <p className="mt-1 mb-4 max-w-2xl text-[11px] font-medium leading-relaxed text-white/40">
              Video (ou imagem) que corre atras do titulo na primeira tela, mostrando os produtos em uso. Sem
              nada aqui, o topo fica so com o texto - que e melhor do que uma imagem que nao carrega.
            </p>

            <div className="grid gap-5 sm:grid-cols-2">
              <CampoDeMidia
                rotulo="Computador"
                valor={videoDoTopo}
                aceitaVideo
                onChange={setVideoDoTopo}
                dica="Deitado, 16:9. Sugestao: 1920 x 1080."
              />

              <CampoDeMidia
                rotulo="Celular"
                valor={videoDoCelular}
                aceitaVideo
                onChange={setVideoDoCelular}
                dica="Em pe, 9:16. Sugestao: 1080 x 1920. Vazio usa a do computador."
              />
            </div>

            <p className={cn(hintClass, 'mt-4')}>
              Sao duas pecas porque a mesma nao serve nos dois lugares: o corte deitado vira uma tira no meio da
              tela do celular. O site escolhe uma so - o cliente nunca baixa as duas.
            </p>

            <p className={cn(hintClass, 'mt-2')}>
              O video roda mudo e em repeticao. Prefira um corte curto e leve: ele e a primeira coisa que o
              celular baixa. Com o servidor de arquivos (CDN) ligado em Integracoes, ele sai da VPS assim que sobe.
            </p>
          </div>

          <div className="mt-10">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <span className={fieldLabelClass}>Blocos da vitrine</span>
                <p className="mt-1 text-[11px] font-medium leading-relaxed text-white/40">
                  Aparecem na ordem desta lista, entre o topo do site e o catalogo.
                </p>
              </div>

              <div className="flex gap-2">
                <AdminButton type="button" variant="outline" className="h-10" onClick={adicionarCategorias}>
                  <Plus size={14} /> Categorias
                </AdminButton>
                <AdminButton type="button" variant="outline" className="h-10" onClick={adicionarBanner}>
                  <Plus size={14} /> Banner
                </AdminButton>
              </div>
            </div>

            {blocos.length === 0 ? (
              <p className="mt-6 rounded-2xl border border-dashed border-white/10 px-6 py-10 text-center text-[11px] font-bold uppercase tracking-widest text-white/30">
                Nenhum bloco. O site mostra so o catalogo.
              </p>
            ) : (
              <div className="mt-6 space-y-4">
                {blocos.map((bloco, indice) => (
                  <div key={bloco.id} className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                    <div className="mb-4 flex items-center justify-between gap-3">
                      <span className="rounded-full border border-brand-accent/30 bg-brand-accent/10 px-3 py-1 text-[9px] font-black uppercase tracking-widest text-brand-accent">
                        {bloco.type === 'categorias' ? 'Categorias' : 'Banner'}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => mover(indice, -1)}
                          disabled={indice === 0}
                          aria-label="Subir bloco"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/50 transition hover:border-brand-accent/50 hover:text-brand-accent disabled:opacity-25"
                        >
                          <ChevronUp size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => mover(indice, 1)}
                          disabled={indice === blocos.length - 1}
                          aria-label="Descer bloco"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-white/50 transition hover:border-brand-accent/50 hover:text-brand-accent disabled:opacity-25"
                        >
                          <ChevronDown size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setBlocos((atual) => atual.filter((b) => b.id !== bloco.id))}
                          aria-label="Remover bloco"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-400/20 bg-red-500/10 text-red-200 transition hover:border-red-400/50"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="space-y-2">
                        <span className={fieldLabelClass}>Titulo</span>
                        <input
                          value={bloco.title}
                          onChange={(e) => mudarBloco(bloco.id, { title: e.target.value })}
                          className={inputClass}
                          placeholder={bloco.type === 'banner' ? 'Frase do banner' : 'Escolha por categoria'}
                        />
                      </label>

                      <label className="space-y-2">
                        <span className={fieldLabelClass}>Subtitulo</span>
                        <input
                          value={bloco.subtitle}
                          onChange={(e) => mudarBloco(bloco.id, { subtitle: e.target.value })}
                          className={inputClass}
                          placeholder="Opcional"
                        />
                      </label>
                    </div>

                    {bloco.type === 'banner' ? (
                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        <CampoDeMidia
                          rotulo="Imagem ou video do banner"
                          valor={bloco.mediaUrl}
                          aceitaVideo
                          onChange={(url) =>
                            mudarBloco(bloco.id, {
                              mediaUrl: url,
                              mediaType: /\.(mp4|webm)$/i.test(url) ? 'video' : 'imagem',
                            } as Partial<BlocoVitrine>)
                          }
                        />

                        <div className="space-y-4">
                          <label className="block space-y-2">
                            <span className={fieldLabelClass}>Leva para a categoria</span>
                            <select
                              value={bloco.categorySlug}
                              onChange={(e) =>
                                mudarBloco(bloco.id, { categorySlug: e.target.value } as Partial<BlocoVitrine>)
                              }
                              className={selectClass}
                            >
                              <option value="">Nenhuma - so a imagem</option>
                              {categorias.map((c) => (
                                <option key={c.id} value={c.slug}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="block space-y-2">
                            <span className={fieldLabelClass}>Texto do botao</span>
                            <input
                              value={bloco.ctaLabel}
                              onChange={(e) =>
                                mudarBloco(bloco.id, { ctaLabel: e.target.value } as Partial<BlocoVitrine>)
                              }
                              className={inputClass}
                              placeholder="Ver produtos"
                            />
                          </label>
                        </div>

                        {bloco.mediaType === 'video' && (
                          <p className={cn(hintClass, 'sm:col-span-2')}>
                            Video no banner roda mudo e em repeticao, como fundo. Pesa no disco da VPS: com o
                            servidor de arquivos (CDN) ligado em Integracoes, ele sai daqui assim que sobe.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="mt-4 space-y-4">
                        {bloco.items.map((item, i) => (
                          <div
                            key={`${bloco.id}-${i}`}
                            className="grid gap-4 rounded-xl border border-white/5 bg-white/[0.02] p-4 sm:grid-cols-3"
                          >
                            <label className="space-y-2">
                              <span className={fieldLabelClass}>Nome no bloco</span>
                              <input
                                value={item.label}
                                onChange={(e) =>
                                  mudarBloco(bloco.id, {
                                    items: bloco.items.map((x, j) =>
                                      j === i ? { ...x, label: e.target.value } : x,
                                    ),
                                  } as Partial<BlocoVitrine>)
                                }
                                className={inputClass}
                              />
                            </label>

                            <label className="space-y-2">
                              <span className={fieldLabelClass}>Categoria</span>
                              <select
                                value={item.categorySlug}
                                onChange={(e) =>
                                  mudarBloco(bloco.id, {
                                    items: bloco.items.map((x, j) =>
                                      j === i ? { ...x, categorySlug: e.target.value } : x,
                                    ),
                                  } as Partial<BlocoVitrine>)
                                }
                                className={selectClass}
                              >
                                <option value="">Escolha</option>
                                {categorias.map((c) => (
                                  <option key={c.id} value={c.slug}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <div className="flex items-end justify-between gap-3">
                              <CampoDeMidia
                                rotulo="Foto"
                                valor={item.imageUrl}
                                onChange={(url) =>
                                  mudarBloco(bloco.id, {
                                    items: bloco.items.map((x, j) => (j === i ? { ...x, imageUrl: url } : x)),
                                  } as Partial<BlocoVitrine>)
                                }
                              />

                              <button
                                type="button"
                                onClick={() =>
                                  mudarBloco(bloco.id, {
                                    items: bloco.items.filter((_, j) => j !== i),
                                  } as Partial<BlocoVitrine>)
                                }
                                aria-label="Remover categoria do bloco"
                                className="mb-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-400/20 bg-red-500/10 text-red-200 transition hover:border-red-400/50"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}

                        <AdminButton
                          type="button"
                          variant="outline"
                          className="h-10"
                          onClick={() =>
                            mudarBloco(bloco.id, {
                              items: [...bloco.items, { label: '', categorySlug: '', imageUrl: '' }],
                            } as Partial<BlocoVitrine>)
                          }
                        >
                          <Plus size={14} /> Adicionar categoria
                        </AdminButton>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {aviso && (
            <div className="mt-6 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.07] px-4 py-3 text-xs font-bold uppercase leading-relaxed text-emerald-200">
              {aviso}
            </div>
          )}

          {/* Aviso de promocao na abertura. Interrompe quem acabou de
              chegar, entao tem prazo para sair de cena - e sem titulo nem
              imagem nao liga, para nao abrir uma caixa vazia. */}
          <div className="mt-8 space-y-4 rounded-3xl border border-white/5 bg-white/[0.02] p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className={fieldLabelClass}>Aviso de promocao na abertura</h3>
                <p className={`${hintClass} mt-1 max-w-xl`}>
                  Aparece uma vez para quem entra na loja, logo depois da pagina desenhar. Use com parcimonia:
                  caixa que interrompe cansa rapido.
                </p>
              </div>

              <span
                className={cn(
                  'rounded-full border px-4 py-1.5 text-[10px] font-black uppercase tracking-widest',
                  aviso1.popupEnabled
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-white/15 text-white/40',
                )}
              >
                {aviso1.popupEnabled ? 'No ar' : 'Desligado'}
              </span>
            </div>

            <CampoDeMidia
              valor={aviso1.popupImageUrl}
              onChange={(url) => setAviso1({ ...aviso1, popupImageUrl: url })}
              rotulo="Imagem do aviso"
              dica="Sugestao: 800x600. Pode ser so a imagem, sem titulo."
            />

            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <label htmlFor="aviso-titulo" className={fieldLabelClass}>
                  Titulo
                </label>
                <input
                  id="aviso-titulo"
                  className={`${inputClass} mt-2`}
                  value={aviso1.popupTitle}
                  onChange={(e) => setAviso1({ ...aviso1, popupTitle: e.target.value })}
                  placeholder="Semana do chimarrao"
                />
              </div>

              <div>
                <label htmlFor="aviso-botao" className={fieldLabelClass}>
                  Texto do botao (opcional)
                </label>
                <input
                  id="aviso-botao"
                  className={`${inputClass} mt-2`}
                  value={aviso1.popupButtonLabel}
                  onChange={(e) => setAviso1({ ...aviso1, popupButtonLabel: e.target.value })}
                  placeholder="Ver as ofertas"
                />
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="aviso-mensagem" className={fieldLabelClass}>
                  Mensagem
                </label>
                <textarea
                  id="aviso-mensagem"
                  rows={3}
                  className={`${textareaClass} mt-2`}
                  value={aviso1.popupMessage}
                  onChange={(e) => setAviso1({ ...aviso1, popupMessage: e.target.value })}
                  placeholder="15% em toda a linha de cuias ate domingo."
                />
              </div>

              <div>
                <label htmlFor="aviso-destino" className={fieldLabelClass}>
                  Para onde o botao leva
                </label>
                <select
                  id="aviso-destino"
                  className={`${inputClass} mt-2`}
                  value={aviso1.popupTarget}
                  onChange={(e) => setAviso1({ ...aviso1, popupTarget: e.target.value })}
                >
                  <option value="">Nao leva a lugar nenhum</option>
                  {categorias.map((categoria) => (
                    <option key={categoria.id} value={categoria.slug}>
                      {categoria.parentName ? `${categoria.parentName} / ` : ''}
                      {categoria.name}
                    </option>
                  ))}
                </select>
                <p className={`${hintClass} mt-2`}>Uma categoria da loja. Sem destino, o botao so fecha o aviso.</p>
              </div>

              <div>
                <label htmlFor="aviso-dias" className={fieldLabelClass}>
                  Nao mostrar de novo por
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <input
                    id="aviso-dias"
                    type="number"
                    min={0}
                    max={90}
                    className={`${inputClass} w-28`}
                    value={aviso1.popupDays}
                    onChange={(e) => setAviso1({ ...aviso1, popupDays: Number(e.target.value) })}
                  />
                  <span className="text-xs font-bold uppercase tracking-widest text-white/35">dias</span>
                </div>
                <p className={`${hintClass} mt-2`}>
                  Contados de quando o visitante fecha. Zero mostra em toda visita. Editar o aviso faz ele
                  aparecer de novo, mesmo para quem ja tinha fechado o anterior.
                </p>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-3 text-xs font-bold uppercase tracking-widest text-white/55">
              <input
                type="checkbox"
                checked={aviso1.popupEnabled}
                onChange={(e) => setAviso1({ ...aviso1, popupEnabled: e.target.checked })}
                className="h-4 w-4 accent-brand-accent"
              />
              Mostrar o aviso no site
            </label>
          </div>

          {erro && (
            <div className="mt-6 rounded-xl border border-red-400/20 bg-red-500/[0.07] px-4 py-3 text-xs font-bold uppercase leading-relaxed text-red-200">
              {erro}
            </div>
          )}

          <div className="mt-8 flex justify-end border-t border-white/5 pt-6">
            <AdminButton type="button" className="h-12 px-8" disabled={salvando} onClick={salvar}>
              <Save size={16} /> {salvando ? 'Salvando' : 'Salvar e publicar'}
            </AdminButton>
          </div>
        </>
      )}
    </section>
  );
}

// --- Arquivos no servidor de arquivos -------------------------------------

type ArquivoGuardado = {
  id: string;
  remoteName: string;
  localUrl: string;
  remoteUrl: string;
  status: 'pendente' | 'enviado' | 'perdido';
  attempts: number;
  lastError: string;
  nextTryAt: string;
  sentAt: string | null;
  sizeBytes: number;
  mimeType: string;
  createdAt: string;
};

type ControleDeArquivos = {
  /** O servidor de arquivos esta ligado em Integracoes e com conexao na VPS. */
  ligado: boolean;
  publicBaseUrl: string;
  /** Ligado e ainda assim sem enviar: o que falta para enviar. */
  aviso: string;
  pendentes: number;
  enviados: number;
  perdidos: number;
  /** Quanto as imagens pendentes ocupam no disco da VPS. */
  bytesNaVps: number;
  arquivos: ArquivoGuardado[];
};

const tamanhoLegivel = (bytes: number) => {
  if (!bytes) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const quando = (valor?: string | null) => (valor ? new Date(valor).toLocaleString('pt-BR') : '-');

const SITUACOES: { id: string; rotulo: string }[] = [
  { id: '', rotulo: 'Todos' },
  { id: 'pendente', rotulo: 'Na VPS' },
  { id: 'enviado', rotulo: 'Enviados' },
  { id: 'perdido', rotulo: 'Perdidos' },
];

const CORES_DA_SITUACAO: Record<string, string> = {
  pendente: 'border-amber-400/30 bg-amber-500/10 text-amber-200',
  enviado: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200',
  perdido: 'border-red-400/30 bg-red-500/10 text-red-200',
};

const NOME_DA_SITUACAO: Record<string, string> = {
  pendente: 'Na VPS',
  enviado: 'Enviado',
  perdido: 'Perdido',
};

/**
 * Controle dos arquivos a caminho do servidor de arquivos.
 *
 * Com o SFTP ligado, cada imagem enviada no painel sobe para o servidor de
 * arquivos e sai do disco da VPS. Quando o envio falha, a imagem fica aqui,
 * continua aparecendo no site e entra numa fila que tenta de novo sozinha, de
 * tempo em tempo, ate conseguir. Esta tela e para enxergar essa fila: o que ja
 * subiu, o que ainda ocupa disco e por que ainda ocupa.
 *
 * So o suporte ve - e o servidor tambem recusa a rota para quem nao e.
 */
function ArquivosDoServidor({ onVoltar }: { onVoltar: () => void }) {
  const [dados, setDados] = useState<ControleDeArquivos | null>(null);
  const [situacao, setSituacao] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [tentando, setTentando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  const carregar = (filtro: string) => {
    setCarregando(true);
    setErro('');

    return apiCargos<ControleDeArquivos>(`/api/storage/files?limite=200${filtro ? `&status=${filtro}` : ''}`)
      .then(setDados)
      .catch((e) => setErro(e instanceof Error ? e.message : 'Nao foi possivel carregar os arquivos.'))
      .finally(() => setCarregando(false));
  };

  useEffect(() => {
    void carregar(situacao);
  }, [situacao]);

  const tentarAgora = async () => {
    setTentando(true);
    setAviso('');
    setErro('');

    try {
      const resposta = await apiCargos<{ message?: string }>('/api/storage/files/retry', { method: 'POST' });
      setAviso(resposta.message || 'Fila processada.');
      await carregar(situacao);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel processar a fila.');
    } finally {
      setTentando(false);
    }
  };

  return (
    <section className="glass rounded-[2rem] p-6 lg:p-8">
      <button
        type="button"
        onClick={onVoltar}
        className="mb-6 flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent"
      >
        <ChevronLeft size={14} /> Voltar
      </button>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
            <HardDrive size={16} /> Area do suporte
          </div>
          <h2 className="text-2xl font-black uppercase tracking-tight">Arquivos no servidor</h2>
          <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/45">
            Toda imagem enviada no painel sobe para o servidor de arquivos e sai do disco da VPS. Quando o envio
            falha, ela fica aqui, continua aparecendo no site e e tentada de novo sozinha ate conseguir.
          </p>
        </div>

        <AdminButton
          type="button"
          variant="outline"
          className="h-11 shrink-0"
          onClick={tentarAgora}
          disabled={tentando || !dados?.ligado}
        >
          <RefreshCw size={14} /> {tentando ? 'Tentando' : 'Tentar agora'}
        </AdminButton>
      </div>

      {dados && !dados.ligado && (
        <p className="mt-6 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-5 py-4 text-xs font-bold uppercase leading-relaxed tracking-wide text-amber-100">
          {dados.aviso ? (
            // Ligado em Integracoes e ainda sem enviar: dizer "desligado" aqui
            // mandaria o suporte procurar no lugar errado.
            <>
              A integracao esta ligada, mas o envio nao acontece: {dados.aviso}
            </>
          ) : (
            <>
              O servidor de arquivos (CDN) esta desligado em Integracoes. Enquanto estiver assim, as imagens ficam
              no disco da VPS de proposito - nao e falha, e o modo sem servidor de arquivos.
            </>
          )}
        </p>
      )}

      {erro && (
        <p className="mt-6 rounded-2xl border border-red-400/25 bg-red-500/10 px-5 py-4 text-xs font-bold uppercase leading-relaxed tracking-wide text-red-100">
          {erro}
        </p>
      )}

      {aviso && (
        <p className="mt-6 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-5 py-4 text-xs font-bold uppercase leading-relaxed tracking-wide text-emerald-100">
          {aviso}
        </p>
      )}

      {dados && (
        <>
          <div className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { rotulo: 'Ainda na VPS', valor: String(dados.pendentes) },
              { rotulo: 'Disco ocupado', valor: tamanhoLegivel(dados.bytesNaVps) },
              { rotulo: 'Ja no servidor', valor: String(dados.enviados) },
              { rotulo: 'Perdidos', valor: String(dados.perdidos) },
            ].map((item) => (
              <div key={item.rotulo} className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <div className="text-[10px] font-black uppercase tracking-widest text-white/35">{item.rotulo}</div>
                <div className="mt-2 text-2xl font-black tracking-tight">{item.valor}</div>
              </div>
            ))}
          </div>

          {dados.publicBaseUrl && (
            <p className={cn(hintClass, 'mt-4 break-all')}>Endereco publico: {dados.publicBaseUrl}</p>
          )}

          <div className="mt-8 flex flex-wrap gap-2">
            {SITUACOES.map((opcao) => (
              <button
                key={opcao.id || 'todos'}
                type="button"
                onClick={() => setSituacao(opcao.id)}
                aria-pressed={situacao === opcao.id}
                className={cn(
                  'rounded-xl border px-4 py-2 text-[10px] font-black uppercase tracking-widest transition',
                  situacao === opcao.id
                    ? 'border-brand-accent bg-brand-accent/10 text-brand-accent'
                    : 'border-white/10 text-white/45 hover:border-white/30',
                )}
              >
                {opcao.rotulo}
              </button>
            ))}
          </div>

          {carregando ? (
            <p className="mt-8 text-xs font-black uppercase tracking-widest text-white/30">Carregando...</p>
          ) : dados.arquivos.length === 0 ? (
            <p className="mt-6 rounded-2xl border border-dashed border-white/10 px-6 py-10 text-center text-[11px] font-bold uppercase tracking-widest text-white/30">
              Nenhum arquivo nesta situacao.
            </p>
          ) : (
            <div className="mt-6 space-y-3">
              {dados.arquivos.map((arquivo) => (
                <div key={arquivo.id} className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className={cn(
                        'rounded-full border px-3 py-1 text-[9px] font-black uppercase tracking-widest',
                        CORES_DA_SITUACAO[arquivo.status] || 'border-white/10 text-white/50',
                      )}
                    >
                      {NOME_DA_SITUACAO[arquivo.status] || arquivo.status}
                    </span>

                    <span className="min-w-0 flex-1 break-all text-xs font-bold text-white/80">
                      {arquivo.remoteName}
                    </span>

                    <span className="text-[10px] font-black uppercase tracking-widest text-white/35">
                      {tamanhoLegivel(arquivo.sizeBytes)}
                    </span>
                  </div>

                  <div className="mt-3 grid gap-2 text-[10px] font-bold uppercase tracking-widest text-white/35 sm:grid-cols-3">
                    <span>Enviado no painel: {quando(arquivo.createdAt)}</span>

                    {arquivo.status === 'enviado' ? (
                      <span>Subiu em: {quando(arquivo.sentAt)}</span>
                    ) : (
                      <span>Proxima tentativa: {quando(arquivo.nextTryAt)}</span>
                    )}

                    <span>Tentativas: {arquivo.attempts}</span>
                  </div>

                  {arquivo.lastError && (
                    <p className="mt-3 break-words text-[10px] font-bold leading-relaxed text-amber-200/80">
                      {arquivo.lastError}
                    </p>
                  )}

                  <a
                    href={arquivo.status === 'enviado' ? arquivo.remoteUrl || arquivo.localUrl : arquivo.localUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-2 break-all text-[10px] font-black uppercase tracking-widest text-white/35 transition hover:text-brand-accent"
                  >
                    <Link2 size={12} />
                    {arquivo.status === 'enviado' ? arquivo.remoteUrl || arquivo.localUrl : arquivo.localUrl}
                  </a>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** O que a ponte do WhatsApp responde sobre a sessao. */
interface EstadoDoWhatsApp {
  configurado: boolean;
  situacao: 'nao_configurado' | 'fora_do_ar' | 'desligado' | 'abrindo' | 'qrcode' | 'sincronizando' | 'conectado' | 'erro';
  qr: string;
  numero: string;
  apelido?: string;
  erro?: string;
  leiturasDoQr?: number;
  temSessaoGravada?: boolean;
  atualizadoEm?: string;
}

const situacoesDoWhatsApp: Record<EstadoDoWhatsApp['situacao'], { rotulo: string; cor: string }> = {
  nao_configurado: { rotulo: 'Nao configurado', cor: 'border-white/15 bg-white/5 text-white/40' },
  fora_do_ar: { rotulo: 'Servico fora do ar', cor: 'border-red-400/30 bg-red-500/10 text-red-200' },
  desligado: { rotulo: 'Desconectado', cor: 'border-white/15 bg-white/5 text-white/40' },
  abrindo: { rotulo: 'Abrindo a sessao', cor: 'border-amber-300/30 bg-amber-400/10 text-amber-200' },
  qrcode: { rotulo: 'Esperando a leitura', cor: 'border-brand-accent/40 bg-brand-accent/10 text-brand-accent' },
  sincronizando: { rotulo: 'Sincronizando', cor: 'border-amber-300/30 bg-amber-400/10 text-amber-200' },
  conectado: { rotulo: 'Conectado', cor: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200' },
  erro: { rotulo: 'Com problema', cor: 'border-red-400/30 bg-red-500/10 text-red-200' },
};

/**
 * Conexao do WhatsApp pelo QR code.
 *
 * O aparelho da loja e pareado aqui, do mesmo jeito que no WhatsApp Web: o
 * codigo aparece na tela e o celular le. Quem faz isso e o administrador, nao
 * o suporte - o numero e dele, e o pareamento cai de tempos em tempos.
 *
 * A tela pergunta o estado de dois em dois segundos enquanto a sessao esta
 * subindo, porque abrir o navegador do outro lado leva dezenas de segundos e
 * o QR code so existe depois disso. Conectado, a pergunta fica rara: nao ha
 * motivo para bater no servidor o tempo todo.
 */
function ConexaoDoWhatsApp({ onVoltar }: { onVoltar: () => void }) {
  const [estado, setEstado] = useState<EstadoDoWhatsApp | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [telefoneDeTeste, setTelefoneDeTeste] = useState('');

  const perguntar = async () => {
    try {
      const resposta = await apiCargos<EstadoDoWhatsApp>('/api/whatsapp/status');
      setEstado(resposta);
      setErro('');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel falar com o servidor.');
    } finally {
      setCarregando(false);
    }
  };

  const situacao = estado?.situacao || 'desligado';
  const emMovimento = situacao === 'abrindo' || situacao === 'qrcode' || situacao === 'sincronizando';

  useEffect(() => {
    void perguntar();
  }, []);

  useEffect(() => {
    const intervalo = window.setInterval(() => void perguntar(), emMovimento ? 2500 : 20000);

    return () => window.clearInterval(intervalo);
  }, [emMovimento]);

  const agir = async (rota: string, mensagem: string) => {
    setOcupado(true);
    setAviso('');
    setErro('');

    try {
      const resposta = await apiCargos<EstadoDoWhatsApp>(`/api/whatsapp/${rota}`, { method: 'POST' });
      setEstado(resposta);
      setAviso(mensagem);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel concluir.');
    } finally {
      setOcupado(false);
    }
  };

  const enviarTeste = async () => {
    setOcupado(true);
    setAviso('');
    setErro('');

    try {
      const resposta = await apiCargos<{ message?: string }>('/api/whatsapp/teste', {
        method: 'POST',
        body: JSON.stringify({ telefone: telefoneDeTeste }),
      });
      setAviso(resposta.message || 'Mensagem enviada.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel enviar.');
    } finally {
      setOcupado(false);
    }
  };

  const marca = situacoesDoWhatsApp[situacao] || situacoesDoWhatsApp.desligado;

  return (
    // `max-w-5xl`: num monitor largo o cartao ia de ponta a ponta e o pouco
    // conteudo ficava boiando, com o titulo num canto e o texto no outro.
    // Com a largura presa, titulo, situacao e botoes voltam a ler como um
    // bloco so.
    <section className="glass mx-auto w-full max-w-5xl rounded-[2rem] p-6 lg:p-8">
      <button
        type="button"
        onClick={onVoltar}
        className="mb-6 flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent"
      >
        <ChevronLeft size={14} /> Voltar
      </button>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
            <MessageSquare size={16} /> Mensagens
          </div>
          <h2 className="text-3xl font-black uppercase tracking-tight">WhatsApp</h2>

          {/* Situacao colada no titulo: antes ela ficava numa faixa propria
              oito unidades abaixo, e a primeira coisa que o olho batia era
              um vao vazio. */}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className={cn('rounded-full border px-4 py-1.5 text-[10px] font-black uppercase tracking-widest', marca.cor)}>
              {carregando ? 'Consultando' : marca.rotulo}
            </span>
            {estado?.numero && (
              <span className="text-xs font-bold text-white/50">
                {estado.apelido ? `${estado.apelido} · ` : ''}
                {estado.numero}
              </span>
            )}
          </div>
        </div>

        <p className="max-w-sm text-sm leading-relaxed text-white/50">
          O sistema fala com o cliente pelo numero da loja, igual ao WhatsApp Web: o celular le o codigo uma vez e
          continua pareado. Mantenha o aparelho ligado e com internet.
        </p>
      </div>

      {estado?.erro && (
        <p className="mt-4 rounded-2xl border border-red-400/20 bg-red-500/[0.07] px-4 py-3 text-xs font-bold leading-relaxed text-red-200">
          {estado.erro}
        </p>
      )}

      {aviso && (
        <p className="mt-4 rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.07] px-4 py-3 text-xs font-bold text-emerald-200">
          {aviso}
        </p>
      )}

      {erro && (
        <p className="mt-4 rounded-2xl border border-red-400/20 bg-red-500/[0.07] px-4 py-3 text-xs font-bold text-red-200">
          {erro}
        </p>
      )}

      {situacao === 'nao_configurado' && (
        <div className="mt-6 rounded-2xl border border-white/5 bg-white/[0.03] p-5 text-xs leading-relaxed text-white/45">
          Falta ligar o servico no servidor: preencha <strong className="text-white/70">WHATSAPP_TOKEN</strong> no .env
          da API e o mesmo valor no .env da pasta <strong className="text-white/70">whatsapp/</strong>, e suba o
          processo com <strong className="text-white/70">pm2 start</strong>. Enquanto isso, nada aqui funciona - e nada
          mais do sistema deixa de funcionar por causa disso.
        </div>
      )}

      {/* O codigo. Aparece grande e em fundo branco: e para ser lido pela
          camera de um celular, nao para combinar com o painel escuro. */}
      {situacao === 'qrcode' && estado?.qr && (
        <div className="mt-6 flex flex-col items-center gap-4 rounded-2xl border border-brand-accent/20 bg-brand-accent/[0.04] p-6">
          <img src={estado.qr} alt="QR code para conectar o WhatsApp" className="h-64 w-64 rounded-xl bg-white p-3" />
          <ol className="max-w-sm space-y-1 text-xs leading-relaxed text-white/50">
            <li>1. Abra o WhatsApp no celular da loja.</li>
            <li>2. Toque em Configuracoes, depois em Aparelhos conectados.</li>
            <li>3. Toque em Conectar um aparelho e aponte para este codigo.</li>
          </ol>
          {Number(estado.leiturasDoQr) > 1 && (
            <p className="text-[10px] font-black uppercase tracking-widest text-white/30">
              Codigo gerado {estado.leiturasDoQr} vezes: o anterior expirou antes da leitura
            </p>
          )}
        </div>
      )}

      {situacao === 'abrindo' && (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-5 text-xs font-bold text-white/45">
          <RefreshCw size={16} className="animate-spin" />
          Abrindo a sessao no servidor. Isso leva ate um minuto na primeira vez.
        </div>
      )}

      {/* Pareado nao e pronto: enquanto o WhatsApp carrega as conversas, o
          envio falha com um erro do bundle deles que nao explica nada. */}
      {situacao === 'sincronizando' && (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-amber-300/20 bg-amber-400/[0.06] p-5 text-xs font-bold text-amber-100/70">
          <RefreshCw size={16} className="animate-spin" />
          Aparelho conectado. O WhatsApp esta carregando as conversas - em instantes da para enviar.
        </div>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        {situacao !== 'conectado' && (
          <AdminButton type="button" disabled={ocupado || emMovimento} onClick={() => agir('conectar', 'Conexao iniciada. O codigo aparece em instantes.')}>
            <MessageSquare size={16} />
            {emMovimento ? 'Conectando' : 'Conectar o WhatsApp'}
          </AdminButton>
        )}

        {(situacao === 'conectado' || emMovimento || estado?.temSessaoGravada) && (
          <AdminButton
            type="button"
            variant="outline"
            disabled={ocupado}
            onClick={() => agir('desconectar', 'Sessao encerrada. O aparelho saiu da lista de conectados.')}
          >
            <Unplug size={16} /> Desconectar
          </AdminButton>
        )}

        <AdminButton type="button" variant="ghost" disabled={ocupado} onClick={() => void perguntar()}>
          <RefreshCw size={16} /> Atualizar
        </AdminButton>
      </div>

      {/* Mensagem de teste: a unica forma honesta de dizer que funciona. */}
      {situacao === 'conectado' && (
        <div className="mt-8 rounded-2xl border border-white/5 bg-white/[0.03] p-5">
          <div className="text-[10px] font-black uppercase tracking-widest text-white/40">Mandar uma mensagem de teste</div>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input
              value={telefoneDeTeste}
              onChange={(e) => setTelefoneDeTeste(e.target.value)}
              placeholder="DDD + numero"
              className="h-12 flex-1 rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
            />
            <AdminButton type="button" variant="outline" disabled={ocupado || !telefoneDeTeste.trim()} onClick={enviarTeste}>
              <Send size={16} /> Enviar
            </AdminButton>
          </div>
        </div>
      )}
    </section>
  );
}

interface CarrinhoAbandonado {
  id: string;
  phone: string;
  name: string;
  itens: { name: string; quantity: number }[];
  total: number;
  notifiedAt?: string | null;
  recoveredAt?: string | null;
  updatedAt: string;
}

interface ResumoDaRecuperacao {
  configurada: boolean;
  total: number;
  avisados: number;
  recuperados: number;
  carrinhos: CarrinhoAbandonado[];
}

/**
 * Recuperacao de venda.
 *
 * Quem digitou o telefone no checkout e nao fechou recebe uma mensagem no
 * WhatsApp lembrando do carrinho. Uma so, e apenas para quem autorizou na
 * hora - mensagem repetida e o caminho mais rapido para o cliente bloquear o
 * numero da loja.
 *
 * A lista serve para medir se esta funcionando, nao para virar agenda: o
 * telefone aparece mascarado e nao ha como disparar mensagem para um numero
 * escolhido a mao.
 */
function RecuperacaoDeVendaSettings({ onVoltar }: { onVoltar: () => void }) {
  const [config, setConfig] = useState<StoreConfig | null>(null);
  const [dados, setDados] = useState<ResumoDaRecuperacao | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  const carregar = () =>
    Promise.all([
      apiCargos<StoreConfig>('/api/store-config'),
      apiCargos<ResumoDaRecuperacao>('/api/cart-recovery'),
    ])
      .then(([c, d]) => {
        setConfig(c);
        setDados(d);
      })
      .catch((e) => setErro(e instanceof Error ? e.message : 'Erro ao carregar.'))
      .finally(() => setCarregando(false));

  useEffect(() => {
    void carregar();
  }, []);

  const salvar = async (mudanca: Partial<StoreConfig>) => {
    setSalvando(true);
    setAviso('');
    setErro('');

    try {
      const resposta = await apiCargos<StoreConfig & { message?: string }>('/api/store-config', {
        method: 'PUT',
        body: JSON.stringify(mudanca),
      });

      setConfig(resposta);
      setAviso('Salvo.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel salvar.');
    } finally {
      setSalvando(false);
    }
  };

  const enviarAgora = async () => {
    setSalvando(true);
    setAviso('');
    setErro('');

    try {
      const resposta = await apiCargos<{ message: string }>('/api/cart-recovery/enviar-agora', { method: 'POST' });
      setAviso(resposta.message);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel enviar.');
    } finally {
      setSalvando(false);
    }
  };

  const situacao = (carrinho: CarrinhoAbandonado) => {
    if (carrinho.recoveredAt) return { texto: 'Virou pedido', cor: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200' };
    if (carrinho.notifiedAt) return { texto: 'Lembrete enviado', cor: 'border-brand-accent/30 bg-brand-accent/10 text-brand-accent' };

    return { texto: 'Aguardando', cor: 'border-white/15 text-white/40' };
  };

  return (
    <section className="glass rounded-[2rem] p-6 lg:p-8">
      <button
        type="button"
        onClick={onVoltar}
        className="mb-6 flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent"
      >
        <ChevronLeft size={14} /> Voltar
      </button>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
            <Inbox size={16} /> Vendas perdidas
          </div>
          <h2 className="text-3xl font-black uppercase tracking-tight">Recuperacao de venda</h2>
        </div>
        <div className="max-w-xl text-sm leading-relaxed text-white/50">
          Quem digitou o telefone no checkout e nao fechou recebe uma mensagem no WhatsApp lembrando do carrinho.
          Uma so, e apenas para quem autorizou na hora.
        </div>
      </div>

      {aviso && (
        <p className="mt-6 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-5 py-4 text-sm font-bold text-emerald-200">
          {aviso}
        </p>
      )}

      {erro && (
        <p role="alert" className="mt-6 rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
          {erro}
        </p>
      )}

      {carregando || !config ? (
        <p className="mt-8 text-sm font-bold uppercase tracking-widest text-white/40">Carregando...</p>
      ) : (
        <>
          <div
            className={cn(
              'mt-8 flex flex-col gap-5 rounded-3xl border p-6 sm:flex-row sm:items-center sm:justify-between',
              config.cartRecoveryEnabled ? 'border-brand-accent/30 bg-brand-accent/5' : 'border-white/10 bg-white/[0.02]',
            )}
          >
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-white/40">Situacao</p>
              <p className="mt-1 text-xl font-black uppercase">
                {config.cartRecoveryEnabled ? 'Ligada' : 'Desligada'}
              </p>
              <p className="mt-1 text-xs text-white/40">
                Depende do WhatsApp conectado em Configuracoes &gt; WhatsApp.
              </p>
            </div>

            <AdminButton
              type="button"
              variant={config.cartRecoveryEnabled ? 'outline' : 'primary'}
              className="h-12"
              disabled={salvando}
              onClick={() => salvar({ cartRecoveryEnabled: !config.cartRecoveryEnabled })}
            >
              {config.cartRecoveryEnabled ? 'Desligar' : 'Ligar'}
            </AdminButton>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {[
              ['Carrinhos guardados', dados?.total ?? 0],
              ['Lembretes enviados', dados?.avisados ?? 0],
              ['Viraram pedido', dados?.recuperados ?? 0],
            ].map(([rotulo, valor]) => (
              <div key={String(rotulo)} className="rounded-2xl border border-white/5 bg-white/[0.02] p-5">
                <p className="text-[10px] font-black uppercase tracking-widest text-white/35">{rotulo}</p>
                <p className="mt-2 text-3xl font-black text-brand-accent">{valor}</p>
              </div>
            ))}
          </div>

          <div className="mt-6 space-y-4 rounded-3xl border border-white/5 bg-white/[0.02] p-6">
            <div>
              <label htmlFor="recuperacao-minutos" className={fieldLabelClass}>
                Esperar antes de mandar
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <input
                  id="recuperacao-minutos"
                  type="number"
                  min={5}
                  max={10080}
                  className={`${inputClass} w-32`}
                  value={config.cartRecoveryMinutes}
                  onChange={(e) => setConfig({ ...config, cartRecoveryMinutes: Number(e.target.value) })}
                />
                <span className="text-sm font-bold text-white/45">minutos</span>
              </div>
              <p className={`${hintClass} mt-2`}>
                Contados desde a ultima mexida no carrinho. Cedo demais incomoda quem ainda esta decidindo; tarde
                demais fala com quem ja comprou em outro lugar.
              </p>
            </div>

            <div>
              <label htmlFor="recuperacao-mensagem" className={fieldLabelClass}>
                Mensagem
              </label>
              <textarea
                id="recuperacao-mensagem"
                className={`${textareaClass} mt-2`}
                rows={4}
                value={config.cartRecoveryMessage}
                onChange={(e) => setConfig({ ...config, cartRecoveryMessage: e.target.value })}
              />
              <p className={`${hintClass} mt-2`}>
                Troque por: <strong className="text-white/60">{'{nome}'}</strong> primeiro nome,{' '}
                <strong className="text-white/60">{'{itens}'}</strong> o que ficou no carrinho,{' '}
                <strong className="text-white/60">{'{total}'}</strong> valor, e{' '}
                <strong className="text-white/60">{'{link}'}</strong> endereco da loja.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <AdminButton
                variant="ghost"
                className="h-12"
                disabled={salvando}
                onClick={() =>
                  salvar({
                    cartRecoveryMinutes: config.cartRecoveryMinutes,
                    cartRecoveryMessage: config.cartRecoveryMessage,
                  })
                }
              >
                <Save size={16} /> Salvar
              </AdminButton>

              <AdminButton variant="outline" className="h-12" disabled={salvando} onClick={enviarAgora}>
                <Send size={16} /> Rodar a fila agora
              </AdminButton>
            </div>
          </div>

          <h3 className="mt-8 text-[11px] font-black uppercase tracking-[0.2em] text-white/40">
            Ultimos carrinhos
          </h3>

          <div className="mt-3 space-y-2">
            {!dados || dados.carrinhos.length === 0 ? (
              <p className="rounded-2xl border border-white/5 bg-white/[0.02] p-6 text-center text-xs font-black uppercase tracking-widest text-white/30">
                Nenhum carrinho guardado ainda
              </p>
            ) : (
              dados.carrinhos.map((carrinho) => {
                const marca = situacao(carrinho);

                return (
                  <div
                    key={carrinho.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/5 bg-white/[0.02] p-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold">{carrinho.name || 'Sem nome'}</p>
                      <p className="mt-0.5 text-[10px] font-bold uppercase tracking-widest text-white/30">
                        {carrinho.phone} · {new Date(carrinho.updatedAt).toLocaleString('pt-BR')}
                      </p>
                      <p className="mt-1 truncate text-xs text-white/45">
                        {carrinho.itens.map((item) => `${item.quantity}x ${item.name}`).join(', ')}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-sm font-black text-brand-accent">{currency.format(carrinho.total)}</span>
                      <span
                        className={cn(
                          'rounded-full border px-3 py-1 text-[9px] font-black uppercase tracking-widest',
                          marca.cor,
                        )}
                      >
                        {marca.texto}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Promocao da loja, como o painel a enxerga. */
interface Promocao {
  id: string;
  name: string;
  discountType: 'percentual' | 'valor' | 'preco';
  discountValue: number;
  scope: 'tudo' | 'categoria' | 'tag' | 'produtos';
  categoryId?: string | null;
  categoryName?: string;
  tag: string;
  productIds: string[];
  startsAt?: string | null;
  endsAt?: string | null;
  whileStock: boolean;
  isActive: boolean;
  /** Ligada E dentro do prazo. E o que o cliente ve. */
  noAr: boolean;
  /** Quantos produtos ela pega hoje. */
  alcanceAtual?: number | null;
  createdAt: string;
}

interface LinhaDaPrevia {
  id: string;
  name: string;
  sku: string;
  mainImageUrl?: string | null;
  precoCheio: number;
  precoComPromocao: number | null;
  precoJaAnunciado: number | null;
  semEstoque: boolean;
}

const promocaoEmBranco = {
  name: '',
  discountType: 'percentual' as Promocao['discountType'],
  discountValue: '',
  scope: 'produtos' as Promocao['scope'],
  categoryId: '',
  tag: '',
  productIds: [] as string[],
  startsAt: '',
  endsAt: '',
  whileStock: false,
  isActive: true,
};

/** Data do banco no formato que o input datetime-local entende. */
const paraCampoDeData = (valor?: string | null) => {
  if (!valor) return '';

  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return '';

  const ajustada = new Date(data.getTime() - data.getTimezoneOffset() * 60000);
  return ajustada.toISOString().slice(0, 16);
};

const rotuloDoAlcance: Record<Promocao['scope'], string> = {
  tudo: 'Toda a loja',
  categoria: 'Uma categoria',
  tag: 'Produtos com uma caracteristica',
  produtos: 'Produtos escolhidos',
};

/**
 * Promocoes da loja.
 *
 * O preco promocional digitado no cadastro de um produto continua existindo e
 * continua valendo. Isto aqui e a camada de cima: regras que alcancam varios
 * produtos de uma vez, para o lojista nao abrir produto por produto quando a
 * promocao e da categoria inteira.
 *
 * Quando os dois se cruzam vale o MENOR - o cliente nunca paga mais do que o
 * menor preco que a loja anunciou, e ninguem precisa decidir qual promocao
 * ganha de qual.
 */
function PromocoesSettings({
  produtos,
  categorias,
  onVoltar,
}: {
  produtos: Product[];
  categorias: Category[];
  onVoltar: () => void;
}) {
  const [promocoes, setPromocoes] = useState<Promocao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [form, setForm] = useState(promocaoEmBranco);
  const [editando, setEditando] = useState<Promocao | null>(null);
  const [formAberto, setFormAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const [previa, setPrevia] = useState<{ total: number; produtos: LinhaDaPrevia[] } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  const carregar = () =>
    apiCargos<Promocao[]>('/api/promotions')
      .then(setPromocoes)
      .catch((e) => setErro(e instanceof Error ? e.message : 'Nao foi possivel carregar.'))
      .finally(() => setCarregando(false));

  useEffect(() => {
    void carregar();
  }, []);

  const corpoDoForm = () => ({
    name: form.name,
    discountType: form.discountType,
    discountValue: Number(String(form.discountValue).replace(',', '.')),
    scope: form.scope,
    categoryId: form.categoryId || null,
    tag: form.tag,
    productIds: form.productIds,
    startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
    endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
    whileStock: form.whileStock,
    isActive: form.isActive,
  });

  const abrirNova = () => {
    setForm(promocaoEmBranco);
    setEditando(null);
    setPrevia(null);
    setFormAberto(true);
    setAviso('');
    setErro('');
  };

  const abrirEdicao = (promocao: Promocao) => {
    setForm({
      name: promocao.name,
      discountType: promocao.discountType,
      discountValue: String(promocao.discountValue),
      scope: promocao.scope,
      categoryId: promocao.categoryId || '',
      tag: promocao.tag,
      productIds: promocao.productIds,
      startsAt: paraCampoDeData(promocao.startsAt),
      endsAt: paraCampoDeData(promocao.endsAt),
      whileStock: promocao.whileStock,
      isActive: promocao.isActive,
    });
    setEditando(promocao);
    setPrevia(null);
    setFormAberto(true);
    setAviso('');
    setErro('');
  };

  const verPrevia = async () => {
    setErro('');

    try {
      setPrevia(
        await apiCargos<{ total: number; produtos: LinhaDaPrevia[] }>('/api/promotions/previa', {
          method: 'POST',
          body: JSON.stringify(corpoDoForm()),
        }),
      );
    } catch (e) {
      setPrevia(null);
      setErro(e instanceof Error ? e.message : 'Nao foi possivel montar a previa.');
    }
  };

  const salvar = async () => {
    setSalvando(true);
    setAviso('');
    setErro('');

    try {
      await apiCargos<Promocao>(editando ? `/api/promotions/${editando.id}` : '/api/promotions', {
        method: editando ? 'PUT' : 'POST',
        body: JSON.stringify(corpoDoForm()),
      });

      await carregar();
      setFormAberto(false);
      setEditando(null);
      setPrevia(null);
      setAviso('Promocao salva. A loja atualiza em ate um minuto.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel salvar.');
    } finally {
      setSalvando(false);
    }
  };

  const alternar = async (promocao: Promocao) => {
    setErro('');

    try {
      await apiCargos<Promocao>(`/api/promotions/${promocao.id}/ativa`, { method: 'PATCH' });
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel mudar.');
    }
  };

  const remover = async (promocao: Promocao) => {
    if (!window.confirm(`Remover a promocao "${promocao.name}"? Os precos voltam ao que eram.`)) return;

    try {
      await apiCargos(`/api/promotions/${promocao.id}`, { method: 'DELETE' });
      await carregar();
      setAviso('Promocao removida.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel remover.');
    }
  };

  /** Toda tag ja usada em algum produto: a lista de caracteristicas possiveis. */
  const tagsConhecidas = useMemo(() => {
    const todas = new Set<string>();
    for (const produto of produtos) for (const tag of produto.tags || []) if (tag.trim()) todas.add(tag.trim());

    return [...todas].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [produtos]);

  const candidatos = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (termo.length < 2) return [];

    return produtos
      .filter((produto) => !form.productIds.includes(produto.id))
      .filter(
        (produto) =>
          produto.name.toLowerCase().includes(termo) || String(produto.sku || '').toLowerCase().includes(termo),
      )
      .slice(0, 20);
  }, [busca, produtos, form.productIds]);

  const descricaoDoDesconto = (promocao: Promocao) => {
    if (promocao.discountType === 'percentual') return `${promocao.discountValue}% de desconto`;
    if (promocao.discountType === 'valor') return `${currency.format(promocao.discountValue)} de desconto`;

    return `Preco fixo de ${currency.format(promocao.discountValue)}`;
  };

  const validade = (promocao: Promocao) => {
    const pedacos: string[] = [];

    if (promocao.startsAt) pedacos.push(`de ${new Date(promocao.startsAt).toLocaleString('pt-BR')}`);
    if (promocao.endsAt) pedacos.push(`ate ${new Date(promocao.endsAt).toLocaleString('pt-BR')}`);
    if (promocao.whileStock) pedacos.push('enquanto durar o estoque');

    return pedacos.length > 0 ? pedacos.join(' · ') : 'sem prazo marcado';
  };

  return (
    <section className="glass rounded-[2rem] p-6 lg:p-8">
      <button
        type="button"
        onClick={onVoltar}
        className="mb-6 flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent"
      >
        <ChevronLeft size={14} /> Voltar
      </button>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
            <Percent size={16} /> Ofertas
          </div>
          <h2 className="text-3xl font-black uppercase tracking-tight">Promocoes</h2>
        </div>
        <div className="max-w-xl text-sm leading-relaxed text-white/50">
          Desconto num produto, numa categoria inteira ou em tudo que tenha a mesma caracteristica. O preco
          promocional digitado no cadastro continua valendo: quando os dois se cruzam, o cliente paga o menor.
        </div>
      </div>

      {aviso && (
        <p className="mt-6 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-5 py-4 text-sm font-bold text-emerald-200">
          {aviso}
        </p>
      )}

      {erro && (
        <p role="alert" className="mt-6 rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
          {erro}
        </p>
      )}

      {!formAberto && (
        <AdminButton type="button" className="mt-8 h-12" onClick={abrirNova}>
          <Plus size={16} /> Nova promocao
        </AdminButton>
      )}

      {formAberto && (
        <div className="mt-8 space-y-5 rounded-3xl border border-brand-accent/20 bg-brand-accent/[0.03] p-6">
          <h3 className="text-sm font-black uppercase tracking-widest text-brand-accent">
            {editando ? `Editando ${editando.name}` : 'Nova promocao'}
          </h3>

          <div className="grid gap-4 lg:grid-cols-12">
            <label className="space-y-2 lg:col-span-6">
              <span className={fieldLabelClass}>Nome da promocao</span>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={inputClass}
                placeholder="Ex: Semana do Chimarrao"
              />
              <span className={hintClass}>Aparece para o cliente ao lado do preco.</span>
            </label>

            <label className="space-y-2 lg:col-span-3">
              <span className={fieldLabelClass}>Tipo</span>
              <select
                value={form.discountType}
                onChange={(e) => setForm({ ...form, discountType: e.target.value as Promocao['discountType'] })}
                className={inputClass}
              >
                <option value="percentual">% de desconto</option>
                <option value="valor">R$ de desconto</option>
                <option value="preco">Preco final</option>
              </select>
            </label>

            <label className="space-y-2 lg:col-span-3">
              <span className={fieldLabelClass}>Valor</span>
              <input
                value={form.discountValue}
                onChange={(e) => setForm({ ...form, discountValue: e.target.value })}
                className={inputClass}
                inputMode="decimal"
                placeholder={form.discountType === 'percentual' ? '10' : '19,90'}
              />
            </label>

            <label className="space-y-2 lg:col-span-5">
              <span className={fieldLabelClass}>Quem entra na promocao</span>
              <select
                value={form.scope}
                onChange={(e) => {
                  setForm({ ...form, scope: e.target.value as Promocao['scope'] });
                  setPrevia(null);
                }}
                className={inputClass}
              >
                <option value="produtos">Produtos escolhidos</option>
                <option value="categoria">Uma categoria inteira</option>
                <option value="tag">Tudo com uma caracteristica (tag)</option>
                <option value="tudo">Toda a loja</option>
              </select>
            </label>

            {form.scope === 'categoria' && (
              <label className="space-y-2 lg:col-span-7">
                <span className={fieldLabelClass}>Categoria</span>
                <select
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  className={inputClass}
                >
                  <option value="">Escolha...</option>
                  {categorias.map((categoria) => (
                    <option key={categoria.id} value={categoria.id}>
                      {categoria.parentName ? `${categoria.parentName} / ` : ''}
                      {categoria.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {form.scope === 'tag' && (
              <label className="space-y-2 lg:col-span-7">
                <span className={fieldLabelClass}>Caracteristica (tag)</span>
                <input
                  value={form.tag}
                  onChange={(e) => setForm({ ...form, tag: e.target.value })}
                  className={inputClass}
                  list="tags-conhecidas"
                  placeholder="Ex: inox"
                />
                <datalist id="tags-conhecidas">
                  {tagsConhecidas.map((tag) => (
                    <option key={tag} value={tag} />
                  ))}
                </datalist>
                <span className={hintClass}>
                  As tags vem do cadastro do produto. {tagsConhecidas.length} em uso hoje.
                </span>
              </label>
            )}

            <label className="space-y-2 lg:col-span-6">
              <span className={fieldLabelClass}>Comeca em (opcional)</span>
              <input
                type="datetime-local"
                value={form.startsAt}
                onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
                className={inputClass}
              />
            </label>

            <label className="space-y-2 lg:col-span-6">
              <span className={fieldLabelClass}>Termina em (opcional)</span>
              <input
                type="datetime-local"
                value={form.endsAt}
                onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
                className={inputClass}
              />
            </label>
          </div>

          {form.scope === 'produtos' && (
            <div className="space-y-3 rounded-2xl border border-white/5 bg-white/[0.02] p-4">
              <span className={fieldLabelClass}>Produtos na promocao ({form.productIds.length})</span>

              {form.productIds.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {form.productIds.map((id) => {
                    const produto = produtos.find((p) => p.id === id);

                    return (
                      <span
                        key={id}
                        className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold"
                      >
                        {produto?.name || id}
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, productIds: form.productIds.filter((i) => i !== id) })}
                          aria-label={`Tirar ${produto?.name || 'produto'}`}
                          className="text-red-300/70 transition hover:text-red-200"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className={inputClass}
                placeholder="Buscar produto (nome ou SKU)"
              />

              {candidatos.length > 0 && (
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl bg-black/20 p-2">
                  {candidatos.map((produto) => (
                    <button
                      key={produto.id}
                      type="button"
                      onClick={() => {
                        setForm({ ...form, productIds: [...form.productIds, produto.id] });
                        setBusca('');
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-lg p-2 text-left transition hover:bg-white/5"
                    >
                      <span className="truncate text-sm font-bold">{produto.name}</span>
                      <span className="shrink-0 text-[10px] font-bold uppercase tracking-widest text-white/30">
                        {currency.format(Number(produto.salePrice))}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <label className="flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-white/55">
            <input
              type="checkbox"
              checked={form.whileStock}
              onChange={(e) => setForm({ ...form, whileStock: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-brand-accent"
            />
            <span>
              <strong className="text-white/80">Enquanto durarem os estoques.</strong> O produto sai da promocao
              sozinho quando o estoque zera, sem ninguem precisar lembrar de desligar.
            </span>
          </label>

          <label className="flex cursor-pointer items-center gap-3 text-xs text-white/55">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-4 w-4 accent-brand-accent"
            />
            Promocao ligada
          </label>

          {/* Aplicar desconto em lote sem ver antes quem entra e o tipo de
              engano que so aparece depois da primeira venda. */}
          {previa && (
            <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
              <p className="mb-3 text-[10px] font-black uppercase tracking-widest text-brand-accent">
                {previa.total} produto(s) nesta promocao
              </p>

              <div className="max-h-72 space-y-1 overflow-y-auto">
                {previa.produtos.map((linha) => {
                  const efetivo =
                    linha.precoJaAnunciado !== null && linha.precoComPromocao !== null
                      ? Math.min(linha.precoJaAnunciado, linha.precoComPromocao)
                      : linha.precoComPromocao;

                  return (
                    <div key={linha.id} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-xs">
                      <span className="min-w-0 flex-1 truncate font-bold">
                        {linha.name}
                        {linha.semEstoque && <span className="ml-2 text-amber-200/70">sem estoque</span>}
                      </span>
                      <span className="shrink-0 text-white/30 line-through">{currency.format(linha.precoCheio)}</span>
                      <span className="w-24 shrink-0 text-right font-black text-brand-accent">
                        {efetivo === null ? '-' : currency.format(efetivo)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <AdminButton type="button" variant="outline" className="h-12" onClick={verPrevia}>
              <Eye size={16} /> Ver quem entra
            </AdminButton>

            <AdminButton type="button" className="h-12" disabled={salvando} onClick={salvar}>
              <Save size={16} /> {salvando ? 'Salvando' : 'Salvar promocao'}
            </AdminButton>

            <AdminButton
              type="button"
              variant="ghost"
              className="h-12"
              onClick={() => {
                setFormAberto(false);
                setEditando(null);
                setPrevia(null);
              }}
            >
              Cancelar
            </AdminButton>
          </div>
        </div>
      )}

      <div className="mt-8 space-y-3">
        {carregando ? (
          <p className="text-sm font-bold uppercase tracking-widest text-white/40">Carregando...</p>
        ) : promocoes.length === 0 ? (
          <p className="rounded-2xl border border-white/5 bg-white/[0.02] p-6 text-center text-xs font-black uppercase tracking-widest text-white/30">
            Nenhuma promocao cadastrada
          </p>
        ) : (
          promocoes.map((promocao) => (
            <article
              key={promocao.id}
              className={cn(
                'rounded-2xl border p-5',
                promocao.noAr ? 'border-brand-accent/30 bg-brand-accent/[0.05]' : 'border-white/5 bg-white/[0.02]',
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-black uppercase tracking-tight">{promocao.name}</h3>
                    <span
                      className={cn(
                        'rounded-full border px-3 py-1 text-[9px] font-black uppercase tracking-widest',
                        promocao.noAr
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                          : 'border-white/15 text-white/40',
                      )}
                    >
                      {promocao.noAr ? 'No ar' : promocao.isActive ? 'Fora do prazo' : 'Desligada'}
                    </span>
                  </div>

                  <p className="mt-1.5 text-sm font-bold text-brand-accent">{descricaoDoDesconto(promocao)}</p>

                  <p className="mt-1 text-[11px] font-bold uppercase tracking-widest text-white/35">
                    {rotuloDoAlcance[promocao.scope]}
                    {promocao.scope === 'categoria' && promocao.categoryName ? `: ${promocao.categoryName}` : ''}
                    {promocao.scope === 'tag' && promocao.tag ? `: ${promocao.tag}` : ''}
                    {promocao.scope === 'produtos' ? `: ${promocao.productIds.length}` : ''}
                    {typeof promocao.alcanceAtual === 'number' ? ` · ${promocao.alcanceAtual} produto(s) hoje` : ''}
                  </p>

                  <p className="mt-1 text-[11px] text-white/30">{validade(promocao)}</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <AdminButton type="button" variant="ghost" onClick={() => alternar(promocao)}>
                    {promocao.isActive ? 'Desligar' : 'Ligar'}
                  </AdminButton>
                  <AdminButton type="button" variant="outline" onClick={() => abrirEdicao(promocao)}>
                    <Pencil size={14} /> Editar
                  </AdminButton>
                  <AdminButton type="button" variant="ghost" onClick={() => remover(promocao)}>
                    <Trash2 size={14} />
                  </AdminButton>
                </div>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}

function SettingsManagement({
  currentUser,
  products,
  categories,
}: {
  currentUser: AdminUser | null;
  /** A tela de promocoes escolhe produtos e categorias pelo que ja esta carregado. */
  products: Product[];
  categories: Category[];
}) {
  const [activeModule, setActiveModule] = useState<string | null>(null);
  const [marketingForm, setMarketingForm] = useState<MarketingSettingsFormState>(initialMarketingSettingsForm);
  const [companyForm, setCompanyForm] = useState<CompanySettingsFormState>(initialCompanySettingsForm);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [feedbackPopup, setFeedbackPopup] = useState<FeedbackPopup | null>(null);

  const modules: {
    id: string;
    title: string;
    description: string;
    icon: React.ElementType;
    enabled: boolean;
  }[] = [
    {
      id: 'company',
      title: 'Empresa',
      description: 'CNPJ, endereco fiscal e parametros IBPT.',
      icon: FileText,
      enabled: true,
    },
    {
      id: 'integrations',
      title: 'Marketing',
      description: 'Pixel da Meta e rastreamento do site.',
      icon: Server,
      enabled: true,
    },
    {
      id: 'store-status',
      title: 'Vendas',
      description: 'Suspender ou liberar as vendas do site e do vendedor externo.',
      icon: ShoppingCart,
      enabled: true,
    },
    {
      id: 'payments',
      title: 'Formas de pagamento',
      description: 'O que aparece no site, no PDV e para o vendedor externo.',
      icon: CreditCard,
      enabled: true,
    },
    {
      id: 'recuperacao',
      title: 'Recuperacao de venda',
      description: 'Lembrete no WhatsApp para quem deixou o carrinho sem fechar.',
      icon: Inbox,
      enabled: true,
    },
    {
      id: 'promocoes',
      title: 'Promocoes',
      description: 'Desconto num produto, numa categoria inteira ou em tudo com a mesma caracteristica.',
      icon: Percent,
      enabled: true,
    },
    {
      id: 'whatsapp',
      title: 'WhatsApp',
      description: 'Conectar o numero da loja pelo QR code e mandar mensagem pelo sistema.',
      icon: MessageSquare,
      enabled: true,
    },
    {
      id: 'appearance',
      title: 'Aparencia da loja',
      description: 'Tamanho do produto na vitrine, blocos de categoria e banners.',
      icon: LayoutDashboard,
      enabled: true,
    },
    // So o suporte: o lojista ve imagem funcionando, nao fila de envio. O
    // servidor tambem recusa a rota para quem nao e suporte - esconder o
    // cartao e cortesia, nao a tranca.
    ...(currentUser?.isSupportMaster
      ? [
          {
            id: 'arquivos',
            title: 'Arquivos no servidor',
            description: 'O que subiu para o servidor de arquivos e o que ainda ocupa disco na VPS.',
            icon: HardDrive,
            enabled: true,
          },
        ]
      : []),
  ];

  useEffect(() => {
    loadMarketingConfig()
      .then((data) => {
        setMarketingForm({
          facebookPixelId: data.facebookPixelId || '',
          pixelEnabled: Boolean(data.pixelEnabled),
          // Em branco de proposito: o token nunca volta do servidor, e deixar
          // o campo vazio e o que mantem o "em branco preserva o que existe".
          conversionsToken: '',
          tokenMascarado: data.tokenMascarado || '',
          temToken: Boolean(data.temToken),
          testEventCode: data.testEventCode || '',
        });
      })
      .catch(() => undefined);

    loadCompanyConfig()
      .then((data) => {
        setCompanyForm({
          ...initialCompanySettingsForm,
          ...data,
          uf: data.uf || initialCompanySettingsForm.uf,
          ibptApiBaseUrl: data.ibptApiBaseUrl || initialCompanySettingsForm.ibptApiBaseUrl,
          cosmosApiBaseUrl: data.cosmosApiBaseUrl || initialCompanySettingsForm.cosmosApiBaseUrl,
        });
      })
      .catch((error) => {
        setMessage(error instanceof Error ? error.message : 'Nao foi possivel carregar as configuracoes.');
      })
      .finally(() => setIsLoading(false));
  }, []);

  const updateMarketingField = <K extends keyof MarketingSettingsFormState>(field: K, value: MarketingSettingsFormState[K]) => {
    setMarketingForm((current) => ({ ...current, [field]: value }));
  };

  const updateCompanyField = <K extends keyof CompanySettingsFormState>(field: K, value: CompanySettingsFormState[K]) => {
    setCompanyForm((current) => ({ ...current, [field]: value }));
  };

  const showFeedbackPopup = (type: FeedbackPopup['type'], popupMessage: string) => {
    setFeedbackPopup({ type, message: popupMessage });
    window.setTimeout(() => setFeedbackPopup(null), 4000);
  };

  const handleMarketingSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setMessage('');

    try {
      const data = await saveMarketingConfig(marketingForm);
      const config = data.config || data;
      setMarketingForm({
        facebookPixelId: config.facebookPixelId || '',
        pixelEnabled: Boolean(config.pixelEnabled),
        conversionsToken: '',
        tokenMascarado: config.tokenMascarado || '',
        temToken: Boolean(config.temToken),
        testEventCode: config.testEventCode || '',
      });
      // Salvar e publicar sao duas coisas, e o lojista precisa saber qual
      // das duas aconteceu: o pixel so vale no site depois de publicado.
      // Dizer "sucesso" quando o site nao recebeu e o que fazia alguem
      // passar horas procurando um pixel que nunca tinha saido daqui.
      const publicou = data.publicado !== false;
      const successMessage = data.message || 'Configuracoes de marketing salvas com sucesso.';
      setMessage(successMessage);
      showFeedbackPopup(publicou ? 'success' : 'error', successMessage);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Nao foi possivel salvar marketing.';
      setMessage(errorMessage);
      showFeedbackPopup('error', errorMessage);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCompanySubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setMessage('');

    try {
      const data = await saveCompanyConfig(companyForm);
      setCompanyForm({
        ...initialCompanySettingsForm,
        ...(data.config || data),
      });
      const successMessage = data.message || 'Informacoes da empresa salvas com sucesso.';
      setMessage(successMessage);
      showFeedbackPopup('success', successMessage);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Nao foi possivel salvar empresa.';
      setMessage(errorMessage);
      showFeedbackPopup('error', errorMessage);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <Presence>
        {feedbackPopup && (
          <motion.div
            key={`${feedbackPopup.type}-${feedbackPopup.message}`}
            initial={{ opacity: 0, y: -18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -18, scale: 0.98 }}
            className={cn(
              'fixed right-6 top-6 z-[200] flex w-[min(24rem,calc(100vw-3rem))] items-start gap-3 rounded-2xl border p-4 shadow-2xl backdrop-blur-xl',
              feedbackPopup.type === 'success'
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-100'
                : 'border-red-400/35 bg-red-500/15 text-red-100',
            )}
          >
            <div
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                feedbackPopup.type === 'success' ? 'bg-emerald-400/20 text-emerald-200' : 'bg-red-400/20 text-red-200',
              )}
            >
              {feedbackPopup.type === 'success' ? <CheckCircle2 size={18} /> : <X size={18} />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-black uppercase tracking-widest opacity-70">
                {feedbackPopup.type === 'success' ? 'Confirmado' : 'Erro'}
              </div>
              <div className="mt-1 text-sm font-bold leading-relaxed">{feedbackPopup.message}</div>
            </div>
            <button
              type="button"
              onClick={() => setFeedbackPopup(null)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-current/55 transition hover:bg-white/10 hover:text-current"
              aria-label="Fechar aviso"
            >
              <X size={16} />
            </button>
          </motion.div>
        )}
      </Presence>

      <AnimatePresence mode="wait">
        <motion.div
          key="settings"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          className="space-y-8"
        >
        {!activeModule && (
          <section className="glass rounded-[2rem] p-6 lg:p-8">
            <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                  <Settings size={16} /> Central do sistema
                </div>
                <h1 className="text-3xl font-black uppercase tracking-tight">Configuracoes</h1>
              </div>
              <div className="max-w-xl text-sm leading-relaxed text-white/50">
                Cada modulo concentra uma parte do comportamento interno do sistema, mantendo a configuracao organizada e facil de evoluir.
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {modules.map((module) => (
                <button
                  key={module.id}
                  type="button"
                  disabled={!module.enabled}
                  onClick={() => setActiveModule(module.id)}
                  className={cn(
                    'group min-h-44 rounded-2xl border p-5 text-left transition-all',
                    activeModule === module.id
                      ? 'border-brand-accent/60 bg-brand-accent/[0.08] shadow-[0_0_32px_rgba(255,194,0,0.16)]'
                      : 'border-white/5 bg-white/[0.03] hover:border-brand-accent/30 hover:bg-white/[0.05]',
                    !module.enabled && 'cursor-not-allowed opacity-45',
                  )}
                >
                  <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-accent/10 text-brand-accent transition group-hover:bg-brand-accent group-hover:text-brand-bg">
                    <module.icon size={22} />
                  </div>
                  <div className="text-sm font-black uppercase tracking-tight">{module.title}</div>
                  <div className="mt-2 text-xs font-medium leading-relaxed text-white/40">{module.description}</div>
                  {!module.enabled && <div className="mt-4 text-[9px] font-black uppercase tracking-widest text-white/25">Em breve</div>}
                </button>
              ))}
            </div>
          </section>
        )}

        {activeModule === 'company' && (
          <section className="glass rounded-[2rem] p-6 lg:p-8">
            <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <button
                  type="button"
                  onClick={() => setActiveModule(null)}
                  className="mb-6 flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent"
                >
                  <ArrowLeft size={14} />
                  Voltar aos modulos
                </button>
                <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                  <FileText size={16} /> Dados fiscais
                </div>
                <h2 className="text-3xl font-black uppercase tracking-tight">Informacoes da empresa</h2>
              </div>
              <div className="max-w-xl text-sm leading-relaxed text-white/50">
                Estes dados alimentam emissao fiscal, calculo de tributos aproximados e integracoes como De Olho no Imposto.
              </div>
            </div>

            <form onSubmit={handleCompanySubmit} className="grid gap-5 lg:grid-cols-12">
              <label className="space-y-2 lg:col-span-6">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Razao social</span>
                <input
                  value={companyForm.legalName}
                  onChange={(event) => updateCompanyField('legalName', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-6">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Nome fantasia</span>
                <input
                  value={companyForm.tradeName}
                  onChange={(event) => updateCompanyField('tradeName', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">CNPJ</span>
                <input
                  inputMode="numeric"
                  value={companyForm.cnpj}
                  onChange={(event) => updateCompanyField('cnpj', event.target.value.replace(/\D/g, '').slice(0, 14))}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Inscricao estadual</span>
                <input
                  value={companyForm.stateRegistration}
                  onChange={(event) => updateCompanyField('stateRegistration', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Inscricao municipal</span>
                <input
                  value={companyForm.municipalRegistration}
                  onChange={(event) => updateCompanyField('municipalRegistration', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-4">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Email</span>
                <input
                  type="email"
                  value={companyForm.email}
                  onChange={(event) => updateCompanyField('email', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Telefone</span>
                <input
                  inputMode="numeric"
                  value={companyForm.phone}
                  onChange={(event) => updateCompanyField('phone', event.target.value.replace(/\D/g, '').slice(0, 13))}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">CEP</span>
                <input
                  inputMode="numeric"
                  value={companyForm.cep}
                  onChange={(event) => updateCompanyField('cep', event.target.value.replace(/\D/g, '').slice(0, 8))}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">UF</span>
                <input
                  maxLength={2}
                  value={companyForm.uf}
                  onChange={(event) => updateCompanyField('uf', event.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2))}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-5">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Endereco</span>
                <input
                  value={companyForm.address}
                  onChange={(event) => updateCompanyField('address', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Numero</span>
                <input
                  value={companyForm.number}
                  onChange={(event) => updateCompanyField('number', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Bairro</span>
                <input
                  value={companyForm.district}
                  onChange={(event) => updateCompanyField('district', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-4">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Cidade</span>
                <input
                  value={companyForm.city}
                  onChange={(event) => updateCompanyField('city', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <label className="space-y-2 lg:col-span-5">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Complemento</span>
                <input
                  value={companyForm.complement}
                  onChange={(event) => updateCompanyField('complement', event.target.value)}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                />
              </label>

              <div className="lg:col-span-12">
                <div className="mb-4 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                  <Barcode size={15} /> De Olho no Imposto
                </div>
                <div className="grid gap-5 lg:grid-cols-12">
                  <label className="space-y-2 lg:col-span-8">
                    <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Token IBPT</span>
                    <input
                      value={companyForm.ibptToken}
                      onChange={(event) => updateCompanyField('ibptToken', event.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                    />
                  </label>
                  <label className="space-y-2 lg:col-span-4">
                    <span className="text-[10px] font-black uppercase tracking-widest text-white/40">URL da API IBPT</span>
                    <input
                      value={companyForm.ibptApiBaseUrl}
                      onChange={(event) => updateCompanyField('ibptApiBaseUrl', event.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                    />
                  </label>
                </div>
              </div>

              <div className="lg:col-span-12">
                <div className="mb-4 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                  <Barcode size={15} /> Bluesoft Cosmos
                </div>
                <div className="grid gap-5 lg:grid-cols-12">
                  <label className="space-y-2 lg:col-span-8">
                    <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Token Cosmos</span>
                    <input
                      value={companyForm.cosmosToken}
                      onChange={(event) => updateCompanyField('cosmosToken', event.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                    />
                  </label>
                  <label className="space-y-2 lg:col-span-4">
                    <span className="text-[10px] font-black uppercase tracking-widest text-white/40">URL da API Cosmos</span>
                    <input
                      value={companyForm.cosmosApiBaseUrl}
                      onChange={(event) => updateCompanyField('cosmosApiBaseUrl', event.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition focus:border-brand-accent"
                    />
                  </label>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-white/5 pt-6 lg:col-span-12 lg:flex-row lg:items-center lg:justify-between">
                <div className="text-xs font-bold uppercase leading-relaxed text-white/35">
                  {message || 'CNPJ, UF, IBPT e Cosmos sao usados para atualizar tributos e CEST dos produtos automaticamente.'}
                </div>
                <AdminButton type="submit" disabled={isSaving} className="h-12 min-w-44 disabled:cursor-not-allowed disabled:opacity-50">
                  <Save size={16} />
                  {isSaving ? 'Salvando' : 'Salvar empresa'}
                </AdminButton>
              </div>
            </form>
          </section>
        )}


        {activeModule === 'store-status' && <StoreStatusSettings onVoltar={() => setActiveModule(null)} />}

        {activeModule === 'payments' && <PaymentMethodSettings onVoltar={() => setActiveModule(null)} />}

        {activeModule === 'appearance' && <StoreAppearanceSettings onVoltar={() => setActiveModule(null)} />}

        {activeModule === 'recuperacao' && (
          <RecuperacaoDeVendaSettings onVoltar={() => setActiveModule(null)} />
        )}

        {activeModule === 'promocoes' && (
          <PromocoesSettings
            produtos={products}
            categorias={categories}
            onVoltar={() => setActiveModule(null)}
          />
        )}

        {activeModule === 'whatsapp' && <ConexaoDoWhatsApp onVoltar={() => setActiveModule(null)} />}

        {activeModule === 'arquivos' && <ArquivosDoServidor onVoltar={() => setActiveModule(null)} />}

        {activeModule === 'integrations' && (
          <section className="glass rounded-[2rem] p-6 lg:p-8">
            <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <button
                  type="button"
                  onClick={() => setActiveModule(null)}
                  className="mb-6 flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white/45 transition hover:border-brand-accent/50 hover:text-brand-accent"
                >
                  <ArrowLeft size={14} />
                  Voltar aos modulos
                </button>
                <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
                  <Server size={16} /> Marketing
                </div>
                <h2 className="text-3xl font-black uppercase tracking-tight">Pixel da Meta</h2>
              </div>
              <div className="max-w-xl space-y-2 text-sm leading-relaxed text-white/50">
                <p>O Pixel informado aqui e carregado automaticamente em todas as paginas do site publico.</p>
                <p className="text-white/35">
                  O pixel so entra na pagina depois que o visitante aceita os cookies de marketing - e a
                  LGPD. Conferindo com a extensao da Meta, aceite os cookies no aviso da loja primeiro,
                  senao a varredura nao encontra nada mesmo estando tudo certo aqui.
                </p>
              </div>
            </div>

            <form onSubmit={handleMarketingSubmit} className="grid gap-6 lg:grid-cols-12">
              <label className="space-y-2 lg:col-span-6">
                <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Facebook Pixel ID</span>
                <input
                  inputMode="numeric"
                  value={marketingForm.facebookPixelId}
                  onChange={(event) => updateMarketingField('facebookPixelId', event.target.value.replace(/\D/g, ''))}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                  placeholder="123456789012345"
                />
              </label>

              <label className="flex items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-4 lg:col-span-6">
                <input
                  type="checkbox"
                  checked={marketingForm.pixelEnabled}
                  onChange={(event) => updateMarketingField('pixelEnabled', event.target.checked)}
                  className="h-4 w-4 accent-brand-accent"
                />
                <span className="text-xs font-black uppercase tracking-widest text-white/45">Ativar pixel no site</span>
              </label>

              <div className="space-y-4 border-t border-white/5 pt-6 lg:col-span-12">
                <div>
                  <h3 className="text-sm font-black uppercase tracking-widest text-white">Conversions API</h3>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-white/40">
                    Com o token, a venda e avisada pelo nosso servidor, e nao pelo navegador do cliente.
                    Bloqueador de anuncio, aba fechada antes da tela de obrigado e celular que corta script
                    de terceiro deixam de comer a conversao. O evento vai com o e-mail e o telefone do
                    comprador cifrados, e leva a referencia do pedido para a Meta nao contar a mesma venda
                    duas vezes.
                  </p>
                </div>

                <div className="grid gap-6 lg:grid-cols-12">
                  <label className="space-y-2 lg:col-span-7">
                    <span className="text-[10px] font-black uppercase tracking-widest text-white/40">
                      Token de acesso
                      {marketingForm.temToken && (
                        <span className="ml-2 text-emerald-300">salvo: {marketingForm.tokenMascarado}</span>
                      )}
                    </span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={marketingForm.conversionsToken}
                      onChange={(event) => updateMarketingField('conversionsToken', event.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                      placeholder={marketingForm.temToken ? 'Em branco mantem o token salvo' : 'Cole o token do Gerenciador de Eventos'}
                    />
                  </label>

                  <label className="space-y-2 lg:col-span-5">
                    <span className="text-[10px] font-black uppercase tracking-widest text-white/40">
                      Codigo de teste <span className="text-white/25">(opcional)</span>
                    </span>
                    <input
                      value={marketingForm.testEventCode}
                      onChange={(event) => updateMarketingField('testEventCode', event.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-white/5 px-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                      placeholder="TEST12345"
                    />
                    <span className="block text-[11px] leading-relaxed text-white/30">
                      Preenchido, as vendas aparecem em "Testar eventos" em vez de entrarem na conta como
                      venda de verdade. Deixe vazio quando terminar de testar.
                    </span>
                  </label>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-white/5 pt-6 lg:col-span-12 lg:flex-row lg:items-center lg:justify-between">
                <div className="text-xs font-bold uppercase leading-relaxed text-white/35">
                  {message || 'Use apenas o ID numerico do Pixel. O script e gerado pelo site automaticamente.'}
                </div>
                <AdminButton type="submit" disabled={isSaving} className="h-12 min-w-44 disabled:cursor-not-allowed disabled:opacity-50">
                  <Save size={16} />
                  {isSaving ? 'Salvando' : 'Salvar marketing'}
                </AdminButton>
              </div>
            </form>
          </section>
        )}
        </motion.div>
      </AnimatePresence>
    </>
  );
}

type LoginResponse = {
  message?: string;
  token?: string;
  user?: AdminUser;
};

// --- Modulo do vendedor externo ---
//
// Tela propria para quem vende na rua: o catalogo e feito para virar o celular
// e mostrar ao cliente, o PDV cabe numa mao so e a comissao fica a um toque.
// Roda no mesmo endereco do painel: o cargo decide quem cai aqui.

type AbaVendedor = 'catalogo' | 'venda' | 'clientes' | 'comissao' | 'perfil';

const ESTADOS_BR = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

function estoqueDoProduto(produto: Product) {
  const variantes = produto.variants || [];
  if (variantes.length > 0) {
    return variantes.reduce((soma, v) => soma + Number(v.stockQuantity || 0), 0);
  }
  return Number(produto.stockQuantity ?? 0);
}

function nextPriceTierPrice(tiers: ProductPriceTier[] | undefined, quantidade: number) {
  const ordenadas = sortedPriceTiers(tiers);
  let escolhida: number | null = null;

  for (const faixa of ordenadas) {
    if (quantidade >= Number(faixa.minQuantity)) escolhida = Number(faixa.unitPrice);
  }

  return escolhida;
}

/** Mesma conta do servidor: promocao, depois faixa por quantidade. */
function precoVendedor(produto: Product, quantidade = 1, variante?: ProductVariant | null) {
  const base = basePriceOf(produto);
  const faixa = nextPriceTierPrice(produto.priceTiers, quantidade);
  const escolhido = faixa !== null && faixa < base ? faixa : base;
  return Number((escolhido + Number(variante?.priceDelta || 0)).toFixed(2));
}

// Classes repetidas do modulo: campo alto, alvo grande, pensado para o dedo
const campoVendedor =
  'h-14 w-full rounded-2xl border border-white/10 bg-white/5 px-4 text-base font-bold text-white outline-none transition placeholder:text-white/25 focus:border-brand-accent';
const selectVendedor =
  'h-14 w-full rounded-2xl border border-white/10 bg-[#07111d] px-4 text-base font-bold text-white outline-none transition focus:border-brand-accent';
const rotuloVendedor = 'mb-2 block text-[10px] font-black uppercase tracking-widest text-white/40';

/** Secao que abre e fecha: no celular, o formulario inteiro aberto e rolagem demais. */
function BlocoVendedor({
  titulo,
  resumo,
  aberto,
  onAlternar,
  alerta,
  children,
}: {
  titulo: string;
  resumo?: string;
  aberto: boolean;
  onAlternar: () => void;
  alerta?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        'overflow-hidden rounded-3xl border bg-white/[0.03]',
        alerta ? 'border-red-400/40' : 'border-white/10',
      )}
    >
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={aberto}
        className="flex min-h-16 w-full items-center justify-between gap-4 px-5 py-4 text-left"
      >
        <span className="min-w-0">
          <span className="block text-[10px] font-black uppercase tracking-widest text-white/40">{titulo}</span>
          {resumo && <span className="mt-1 block truncate text-sm font-bold text-white/70">{resumo}</span>}
        </span>

        <ChevronRight
          size={20}
          aria-hidden="true"
          className={cn('shrink-0 text-white/40 transition-transform', aberto && 'rotate-90')}
        />
      </button>

      {aberto && <div className="space-y-4 px-5 pb-5">{children}</div>}
    </section>
  );
}

// --- Catalogo para mostrar ao cliente ---

/**
 * O catalogo que o vendedor mostra ao cliente.
 *
 * Vender na rua e mostrar uma peca, somar, mostrar outra, somar. Por isso
 * o "+" soma e fica onde esta: cada item adicionado empurrava o vendedor
 * para a tela de fechamento e o atendimento parava no meio. O carrinho fica
 * visivel numa barra embaixo, e so se vai para o fechamento quando o
 * cliente terminou de escolher.
 */
function CatalogoVendedor({
  produtos,
  noCarrinho,
  itensNoCarrinho,
  totalDoCarrinho,
  onAdicionar,
  onFinalizar,
}: {
  produtos: Product[];
  /** Quantas unidades de cada produto ja estao no carrinho. */
  noCarrinho: Map<string, number>;
  itensNoCarrinho: number;
  totalDoCarrinho: number;
  onAdicionar: (produto: Product, variante?: ProductVariant | null) => void;
  onFinalizar: () => void;
}) {
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState('');
  const [aberto, setAberto] = useState<Product | null>(null);
  // Qual cartao acabou de receber um toque. Serve so para o "+" responder
  // na hora: sem retorno visivel, o vendedor toca de novo achando que nao
  // pegou e o cliente leva dois.
  const [somado, setSomado] = useState<string | null>(null);

  const somar = (produto: Product, variante?: ProductVariant | null) => {
    onAdicionar(produto, variante);
    setSomado(produto.id);
    window.setTimeout(() => setSomado((atual) => (atual === produto.id ? null : atual)), 900);
  };

  const categorias = useMemo(() => {
    const nomes = new Set<string>();
    produtos.forEach((p) => {
      const nome = p.categoryName || p.category;
      if (nome) nomes.add(nome);
    });
    return [...nomes].sort();
  }, [produtos]);

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();

    return produtos.filter((p) => {
      if (categoria && (p.categoryName || p.category) !== categoria) return false;
      if (!termo) return true;
      return `${p.name} ${p.sku} ${p.shortDescription || ''}`.toLowerCase().includes(termo);
    });
  }, [produtos, busca, categoria]);

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <label htmlFor="vendedor-busca" className="sr-only">
          Buscar produto
        </label>
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" />
          <input
            id="vendedor-busca"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome ou codigo"
            className={`${campoVendedor} pl-12`}
          />
        </div>

        {categorias.length > 0 && (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <button
              type="button"
              onClick={() => setCategoria('')}
              aria-pressed={categoria === ''}
              className={cn(
                'h-11 shrink-0 rounded-full border px-5 text-xs font-black uppercase tracking-widest transition',
                categoria === ''
                  ? 'border-brand-accent bg-brand-accent/15 text-brand-accent'
                  : 'border-white/10 text-white/50',
              )}
            >
              Todos
            </button>

            {categorias.map((nome) => (
              <button
                key={nome}
                type="button"
                onClick={() => setCategoria(nome)}
                aria-pressed={categoria === nome}
                className={cn(
                  'h-11 shrink-0 rounded-full border px-5 text-xs font-black uppercase tracking-widest transition',
                  categoria === nome
                    ? 'border-brand-accent bg-brand-accent/15 text-brand-accent'
                    : 'border-white/10 text-white/50',
                )}
              >
                {nome}
              </button>
            ))}
          </div>
        )}
      </div>

      {visiveis.length === 0 ? (
        <p className="rounded-3xl border border-white/10 bg-white/[0.03] px-5 py-10 text-center text-sm font-bold uppercase tracking-widest text-white/40">
          Nenhum produto encontrado
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {visiveis.map((produto) => {
            const foto = produto.mainImageUrl || produto.images?.[0] || '';
            const estoque = estoqueDoProduto(produto);

            return (
              <article
                key={produto.id}
                className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.03]"
              >
                <button
                  type="button"
                  onClick={() => setAberto(produto)}
                  className="w-full text-left transition active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                >
                  <div className="relative aspect-square bg-white/5">
                    {foto ? (
                      <img src={foto} alt={produto.name} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] font-black uppercase tracking-widest text-white/25">
                        Sem foto
                      </div>
                    )}

                    {estoque < 1 && (
                      <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-1 text-[9px] font-black uppercase tracking-widest text-white/70">
                        Sob encomenda
                      </span>
                    )}

                    {/* Quanto deste produto ja foi somado. O vendedor precisa
                        ver isso sem abrir o carrinho. */}
                    {(noCarrinho.get(produto.id) || 0) > 0 && (
                      <span className="absolute right-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-brand-accent px-2 text-xs font-black text-brand-bg">
                        {noCarrinho.get(produto.id)}
                      </span>
                    )}
                  </div>

                  <div className="px-3 pt-3">
                    <p className="line-clamp-2 text-sm font-black uppercase leading-tight">{produto.name}</p>
                    <p className="mt-2 text-lg font-black text-brand-accent">{moeda(precoVendedor(produto))}</p>
                  </div>
                </button>

                <div className="px-3 pb-3 pt-2">
                  <button
                    type="button"
                    onClick={() => somar(produto)}
                    aria-label={`Somar ${produto.name} ao carrinho`}
                    className={cn(
                      'flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition active:scale-95',
                      somado === produto.id
                        ? 'bg-emerald-400 text-emerald-950'
                        : 'bg-brand-accent text-brand-bg',
                    )}
                  >
                    {somado === produto.id ? (
                      <>
                        <CheckCircle2 size={16} /> Somado
                      </>
                    ) : (
                      <>
                        <Plus size={18} /> Somar
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* O carrinho a vista, sem sair do catalogo. "Finalizar" e o unico
          caminho para a tela de fechamento - nenhum item sozinho leva o
          vendedor para la no meio do atendimento. */}
      {itensNoCarrinho > 0 && !aberto && (
        <div
          className="fixed inset-x-0 bottom-[4.5rem] z-40 px-4"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <button
            type="button"
            onClick={onFinalizar}
            className="mx-auto flex h-16 w-full max-w-4xl items-center gap-4 rounded-2xl bg-brand-accent px-5 text-brand-bg shadow-[0_8px_30px_rgba(0,0,0,0.45)] transition active:scale-[0.98]"
          >
            <span className="flex h-9 min-w-9 items-center justify-center rounded-full bg-brand-bg/15 px-2 text-sm font-black">
              {itensNoCarrinho}
            </span>
            <span className="flex-1 text-left">
              <span className="block text-[10px] font-black uppercase tracking-widest opacity-70">
                {/* Conta PECAS, e nao linhas: a tela de fechamento conta
                    linhas, e dois numeros com o mesmo nome confundiriam. */}
                {itensNoCarrinho === 1 ? 'peca no carrinho' : 'pecas no carrinho'}
              </span>
              <span className="block text-lg font-black leading-tight">{moeda(totalDoCarrinho)}</span>
            </span>
            <span className="flex items-center gap-2 text-xs font-black uppercase tracking-widest">
              Finalizar <ChevronRight size={18} />
            </span>
          </button>
        </div>
      )}

      {/* Ficha grande, para virar o celular e mostrar ao cliente */}
      <Presence>
        {aberto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[150] overflow-y-auto bg-brand-bg"
          >
            <div className="mx-auto max-w-3xl px-5 pb-32 pt-6">
              <button
                type="button"
                onClick={() => setAberto(null)}
                className="mb-5 flex h-12 items-center gap-2 rounded-xl px-2 text-xs font-black uppercase tracking-widest text-white/50 transition hover:text-white"
              >
                <ChevronLeft size={18} /> Voltar ao catalogo
              </button>

              <div className="overflow-hidden rounded-[2rem] border border-white/10 bg-white/5">
                {aberto.mainImageUrl || aberto.images?.[0] ? (
                  <img
                    src={aberto.mainImageUrl || aberto.images[0]}
                    alt={aberto.name}
                    className="aspect-square w-full object-cover"
                  />
                ) : (
                  <div className="flex aspect-square w-full items-center justify-center text-xs font-black uppercase tracking-widest text-white/25">
                    Sem foto
                  </div>
                )}
              </div>

              <h2 className="mt-6 text-3xl font-black uppercase leading-tight">{aberto.name}</h2>

              <p className="mt-3 text-4xl font-black text-brand-accent">{moeda(precoVendedor(aberto))}</p>

              {aberto.shortDescription && (
                <p className="mt-4 text-base font-medium leading-relaxed text-white/60">{aberto.shortDescription}</p>
              )}

              {sortedPriceTiers(aberto.priceTiers).length > 0 && (
                <section className="mt-6 rounded-3xl border border-brand-accent/25 bg-brand-accent/5 p-5">
                  <h3 className="text-[10px] font-black uppercase tracking-widest text-brand-accent">
                    Quanto mais leva, menos paga
                  </h3>
                  <ul className="mt-3 space-y-2">
                    {sortedPriceTiers(aberto.priceTiers).map((faixa) => (
                      <li key={faixa.minQuantity} className="flex items-center justify-between text-sm font-bold">
                        <span className="text-white/60">A partir de {faixa.minQuantity} un.</span>
                        <span className="text-brand-accent">{moeda(Number(faixa.unitPrice))} cada</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* A variacao deixou de ser so uma etiqueta: daqui mesmo o
                  vendedor soma a cor que o cliente apontou, sem voltar ao
                  carrinho para trocar depois. */}
              {(aberto.variants || []).length > 0 && (
                <section className="mt-6">
                  <h3 className={rotuloVendedor}>Opcoes</h3>
                  <div className="flex flex-wrap gap-2">
                    {(aberto.variants || []).map((v) => {
                      const semEstoque = Number(v.stockQuantity || 0) < 1;

                      return (
                        <button
                          key={v.id}
                          type="button"
                          disabled={semEstoque}
                          onClick={() => somar(aberto, v)}
                          aria-label={`Somar ${[v.color, v.size].filter(Boolean).join(' ')} ao carrinho`}
                          className={cn(
                            'flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold transition active:scale-95',
                            semEstoque
                              ? 'border-white/5 text-white/25 line-through'
                              : 'border-brand-accent/40 text-white/80',
                          )}
                        >
                          {!semEstoque && <Plus size={14} className="text-brand-accent" />}
                          {[v.color, v.size].filter(Boolean).join(' / ') || 'Padrao'}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {aberto.isPersonalizable && (
                <p className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 text-sm font-bold text-white/60">
                  Esta peca pode ser personalizada com nome, marca ou arte.
                </p>
              )}
            </div>

            <div
              className="fixed inset-x-0 bottom-0 border-t border-white/10 bg-brand-bg/95 p-4 backdrop-blur"
              style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
            >
              <div className="mx-auto flex max-w-3xl gap-3">
                <AdminButton variant="ghost" className="h-14 flex-1 text-base" onClick={() => setAberto(null)}>
                  Voltar
                </AdminButton>

                {/* Soma e CONTINUA na ficha: o cliente costuma pedir "poe
                    dois desse" logo depois de ver a peca. */}
                <AdminButton className="h-14 flex-1 text-base" onClick={() => somar(aberto)}>
                  {somado === aberto.id ? (
                    <>
                      <CheckCircle2 size={18} /> Somado
                    </>
                  ) : (
                    <>
                      <Plus size={18} /> Somar ao carrinho
                    </>
                  )}
                </AdminButton>
              </div>

              {(noCarrinho.get(aberto.id) || 0) > 0 && (
                <p className="mx-auto mt-3 max-w-3xl text-center text-xs font-black uppercase tracking-widest text-brand-accent">
                  {noCarrinho.get(aberto.id)} no carrinho
                </p>
              )}
            </div>
          </motion.div>
        )}
      </Presence>
    </div>
  );
}

/**
 * Mostrar ou esconder os valores da comissao.
 *
 * O vendedor atende na rua, com o cliente do lado: um toque esconde o quanto
 * ele ganha. A escolha fica no aparelho, entao continua valendo na proxima
 * vez que ele abrir - esconder e lembrar e o que protege de quem chega sem
 * avisar.
 */
const CHAVE_VALORES_OCULTOS = 'jd_vendedor_ocultar_comissao';

function useValoresOcultos() {
  const [ocultos, setOcultos] = useState(() => {
    try {
      return window.localStorage.getItem(CHAVE_VALORES_OCULTOS) === '1';
    } catch {
      return false;
    }
  });

  const alternar = () => {
    setOcultos((atual) => {
      const proximo = !atual;
      try {
        window.localStorage.setItem(CHAVE_VALORES_OCULTOS, proximo ? '1' : '0');
      } catch {
        // navegador sem armazenamento: vale so para esta visita
      }
      return proximo;
    });
  };

  /** Troca o valor por um borrao do mesmo tamanho, para o layout nao pular. */
  const emReais = (valor: number) => (ocultos ? '••••••' : moeda(valor));

  return { ocultos, alternar, emReais };
}

// --- Comissao do proprio vendedor ---

function ComissaoVendedor() {
  const [dados, setDados] = useState<SellerSummary | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const { ocultos, alternar, emReais } = useValoresOcultos();

  const carregar = async () => {
    setCarregando(true);
    setErro('');

    try {
      setDados(await apiCargos<SellerSummary>('/api/seller/me'));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar o resumo.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    carregar();
  }, []);

  if (carregando) {
    return <p className="py-10 text-center text-sm font-bold uppercase tracking-widest text-white/40">Carregando...</p>;
  }

  if (erro) {
    return (
      <p role="alert" className="rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
        {erro}
      </p>
    );
  }

  if (!dados) return null;

  return (
    <div className="space-y-5">
      <section className="rounded-[2rem] border border-brand-accent/30 bg-brand-accent/10 p-6">
        <div className="flex items-start justify-between gap-4">
          <p className="text-[10px] font-black uppercase tracking-widest text-brand-accent/80">A receber neste mes</p>

          <button
            type="button"
            onClick={alternar}
            aria-pressed={ocultos}
            aria-label={ocultos ? 'Mostrar os valores' : 'Ocultar os valores'}
            title={ocultos ? 'Mostrar os valores' : 'Ocultar os valores'}
            className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-brand-accent/70 transition active:scale-95 hover:text-brand-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
          >
            {ocultos ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>

        <p className="mt-1 text-4xl font-black text-brand-accent sm:text-5xl">{emReais(dados.mesAtual.comissao)}</p>

        <p className="mt-3 text-sm font-bold text-white/50">
          {dados.mesAtual.pedidos} venda(s) · {emReais(dados.mesAtual.vendido)} vendidos ·{' '}
          {dados.vendedor.commissionPercent}% de comissao
        </p>

        {ocultos && (
          <p className="mt-3 text-[10px] font-bold uppercase tracking-widest text-white/35">
            Valores ocultos · toque no olho para ver
          </p>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
          <p className={rotuloVendedor}>Ticket medio</p>
          <p className="text-2xl font-black">{emReais(dados.mesAtual.ticketMedio)}</p>
        </div>
        <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
          <p className={rotuloVendedor}>Vendas no periodo</p>
          <p className="text-2xl font-black">{dados.resumo.pedidos}</p>
        </div>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[10px] font-black uppercase tracking-widest text-white/40">Suas vendas</h2>
          <button
            type="button"
            onClick={carregar}
            className="rounded-lg px-2 py-1 text-[10px] font-black uppercase tracking-widest text-brand-accent"
          >
            Atualizar
          </button>
        </div>

        {dados.vendas.length === 0 ? (
          <p className="rounded-3xl border border-white/10 bg-white/[0.03] px-5 py-10 text-center text-sm font-bold uppercase tracking-widest text-white/40">
            Nenhuma venda registrada ainda
          </p>
        ) : (
          <ul className="space-y-3">
            {dados.vendas.map((venda) => (
              <li key={venda.id} className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black uppercase">{venda.customerName}</p>
                    <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-white/35">
                      {new Date(venda.createdAt).toLocaleDateString('pt-BR')} · {venda.items.length} item(ns)
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-sm font-black">{emReais(venda.total)}</p>
                    <p className="mt-1 text-xs font-black text-brand-accent">{ocultos ? '••••' : `+${moeda(venda.commissionValue)}`}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// --- Perfil do vendedor ---

function PerfilVendedor({ user, onUserUpdated }: { user: AdminUser; onUserUpdated: (u: AdminUser) => void }) {
  const [nome, setNome] = useState(user.name || '');
  const [email, setEmail] = useState(user.email || '');
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  const [senhaAtual, setSenhaAtual] = useState('');
  const [senhaNova, setSenhaNova] = useState('');
  const [trocandoSenha, setTrocandoSenha] = useState(false);
  const [avisoSenha, setAvisoSenha] = useState('');
  const [erroSenha, setErroSenha] = useState('');

  const salvarCadastro = async () => {
    setSalvando(true);
    setAviso('');
    setErro('');

    try {
      const resposta = await apiCargos<{ message?: string; user?: AdminUser }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ name: nome, email }),
      });

      if (resposta.user) onUserUpdated(resposta.user);
      setAviso(resposta.message || 'Cadastro atualizado.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel salvar.');
    } finally {
      setSalvando(false);
    }
  };

  const trocarSenha = async () => {
    setTrocandoSenha(true);
    setAvisoSenha('');
    setErroSenha('');

    try {
      const resposta = await apiCargos<{ message?: string }>('/auth/password/change', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: senhaAtual, newPassword: senhaNova }),
      });

      setSenhaAtual('');
      setSenhaNova('');
      setAvisoSenha(resposta.message || 'Senha alterada.');
    } catch (e) {
      setErroSenha(e instanceof Error ? e.message : 'Nao foi possivel trocar a senha.');
    } finally {
      setTrocandoSenha(false);
    }
  };

  const comissao = Number(user.effectiveCommission ?? user.commissionPercent ?? 0);

  return (
    <div className="space-y-5">
      <section className="rounded-[2rem] border border-white/10 bg-white/[0.03] p-6">
        <p className={rotuloVendedor}>Seu cargo</p>
        <p className="text-xl font-black uppercase">{user.cargo?.name || 'Sem cargo definido'}</p>
        <p className="mt-2 text-sm font-bold text-brand-accent">{comissao}% de comissao</p>
        <p className="mt-3 text-xs font-medium leading-relaxed text-white/40">
          Cargo e comissao sao definidos por quem administra a loja. Fale com a empresa se algo estiver errado.
        </p>
      </section>

      <section className="space-y-4 rounded-3xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="text-[10px] font-black uppercase tracking-widest text-white/40">Seus dados</h2>

        <div>
          <label htmlFor="perfil-nome" className={rotuloVendedor}>
            Nome completo
          </label>
          <input id="perfil-nome" value={nome} onChange={(e) => setNome(e.target.value)} className={campoVendedor} />
        </div>

        <div>
          <label htmlFor="perfil-email" className={rotuloVendedor}>
            E-mail
          </label>
          <input
            id="perfil-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={campoVendedor}
          />
        </div>

        {erro && (
          <p role="alert" className="rounded-2xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">
            {erro}
          </p>
        )}

        {aviso && (
          <p className="rounded-2xl border border-brand-accent/40 bg-brand-accent/10 px-4 py-3 text-sm font-bold text-brand-accent">
            {aviso}
          </p>
        )}

        <AdminButton className="h-14 w-full text-base" onClick={salvarCadastro} disabled={salvando}>
          {salvando ? 'Salvando...' : 'Salvar cadastro'}
        </AdminButton>
      </section>

      <section className="space-y-4 rounded-3xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="text-[10px] font-black uppercase tracking-widest text-white/40">Trocar senha</h2>

        <div>
          <label htmlFor="perfil-senha-atual" className={rotuloVendedor}>
            Senha atual
          </label>
          <input
            id="perfil-senha-atual"
            type="password"
            autoComplete="current-password"
            value={senhaAtual}
            onChange={(e) => setSenhaAtual(e.target.value)}
            className={campoVendedor}
          />
        </div>

        <div>
          <label htmlFor="perfil-senha-nova" className={rotuloVendedor}>
            Nova senha
          </label>
          <input
            id="perfil-senha-nova"
            type="password"
            autoComplete="new-password"
            value={senhaNova}
            onChange={(e) => setSenhaNova(e.target.value)}
            className={campoVendedor}
          />
          <p className="mt-2 text-[10px] font-bold uppercase leading-relaxed text-white/35">Pelo menos 8 caracteres</p>
        </div>

        {erroSenha && (
          <p role="alert" className="rounded-2xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">
            {erroSenha}
          </p>
        )}

        {avisoSenha && (
          <p className="rounded-2xl border border-brand-accent/40 bg-brand-accent/10 px-4 py-3 text-sm font-bold text-brand-accent">
            {avisoSenha}
          </p>
        )}

        <AdminButton
          variant="ghost"
          className="h-14 w-full text-base"
          onClick={trocarSenha}
          disabled={trocandoSenha || !senhaAtual || !senhaNova}
        >
          {trocandoSenha ? 'Trocando...' : 'Trocar senha'}
        </AdminButton>
      </section>
    </div>
  );
}

// --- PDV do vendedor, pensado para o celular ---

type LinhaPdv = {
  lineId: string;
  produto: Product;
  variantId: string | null;
  variantLabel: string;
  quantidade: number;
  personalizado: boolean;
  personalizacao: string;
  /** Taxa de personalizacao por unidade, em reais. */
  taxa: string;
  arteUrl: string;
  arteNome: string;
  enviandoArte: boolean;
  erroArte: string;
};

async function enviarArte(arquivo: File) {
  const corpo = new FormData();
  corpo.append('arte', arquivo);

  const resposta = await fetch('/api/uploads/artes', {
    method: 'POST',
    headers: { Authorization: `Bearer ${getAuthToken()}` },
    body: corpo,
  });

  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error((dados as { message?: string }).message || 'Nao foi possivel enviar a arte.');

  return dados as { url: string; originalName: string };
}

function PdvVendedor({
  produtos,
  comissaoPercent,
  vendasAbertas,
  linhas,
  setLinhas,
  onAdicionar,
  onVendaRegistrada,
  onIrAoCatalogo,
}: {
  produtos: Product[];
  comissaoPercent: number;
  /** A loja pode suspender as vendas enquanto reorganiza o catalogo. */
  vendasAbertas: boolean;
  /** O carrinho mora no app do vendedor: o catalogo tambem mexe nele. */
  linhas: LinhaPdv[];
  setLinhas: React.Dispatch<React.SetStateAction<LinhaPdv[]>>;
  onAdicionar: (produto: Product, variante?: ProductVariant | null) => void;
  onVendaRegistrada: (venda: Order) => void;
  onIrAoCatalogo: () => void;
}) {
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<'cliente' | 'entrega' | 'pagamento' | null>(null);

  const [tipoDocumento, setTipoDocumento] = useState<'cpf' | 'cnpj'>('cpf');
  const [documento, setDocumento] = useState('');
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');

  const [rua, setRua] = useState('');
  const [numero, setNumero] = useState('');
  const [bairro, setBairro] = useState('');
  const [cidade, setCidade] = useState('');
  const [estado, setEstado] = useState('SC');
  const [cep, setCep] = useState('');

  // As formas liberadas para o vendedor externo vem da configuracao da loja
  const [formasDePagamento, setFormasDePagamento] = useState<string[]>(paymentMethods);
  const [pagamento, setPagamento] = useState(paymentMethods[0]);
  const [descontoPercent, setDescontoPercent] = useState('');
  const [observacoes, setObservacoes] = useState('');

  // Cliente ja cadastrado: some redigitacao e evita cadastro duplicado
  const [clienteSalvo, setClienteSalvo] = useState<Customer | null>(null);
  const [buscandoCliente, setBuscandoCliente] = useState(false);
  const [avisoCliente, setAvisoCliente] = useState('');

  useEffect(() => {
    carregarFormasDePagamento('seller').then((lista) => {
      setFormasDePagamento(lista);
      setPagamento((atual) => (lista.includes(atual) ? atual : lista[0]));
    });
  }, []);

  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [concluida, setConcluida] = useState<Order | null>(null);

  // Segue a escolha feita na aba de comissao: quem esconde la nao quer o
  // valor aparecendo aqui, de frente para o cliente
  const { ocultos: comissaoOculta } = useValoresOcultos();

  /** Somar item aqui e a mesma coisa que somar no catalogo. */
  const adicionar = (produto: Product, variante?: ProductVariant | null) => {
    setErro('');
    onAdicionar(produto, variante);
  };

  const atualizarLinha = (lineId: string, mudanca: Partial<LinhaPdv>) => {
    setLinhas((atual) => atual.map((l) => (l.lineId === lineId ? { ...l, ...mudanca } : l)));
  };

  const mudarQuantidade = (lineId: string, delta: number) => {
    setLinhas((atual) =>
      atual
        .map((l) => (l.lineId === lineId ? { ...l, quantidade: Math.max(0, l.quantidade + delta) } : l))
        .filter((l) => l.quantidade > 0),
    );
  };

  const escolherArte = async (lineId: string, arquivo: File | undefined) => {
    if (!arquivo) return;

    atualizarLinha(lineId, { enviandoArte: true, erroArte: '' });

    try {
      const enviada = await enviarArte(arquivo);
      atualizarLinha(lineId, {
        arteUrl: enviada.url,
        arteNome: enviada.originalName,
        enviandoArte: false,
      });
    } catch (e) {
      atualizarLinha(lineId, {
        enviandoArte: false,
        erroArte: e instanceof Error ? e.message : 'Falha ao enviar a arte.',
      });
    }
  };

  const taxaDaLinha = (linha: LinhaPdv) =>
    linha.personalizado ? Math.max(0, Number(String(linha.taxa).replace(',', '.')) || 0) : 0;

  const totalDaLinha = (linha: LinhaPdv) => {
    const variante = (linha.produto.variants || []).find((v) => v.id === linha.variantId) || null;
    const unitario = precoVendedor(linha.produto, linha.quantidade, variante);
    return Number(((unitario + taxaDaLinha(linha)) * linha.quantidade).toFixed(2));
  };

  const subtotal = Number(linhas.reduce((soma, linha) => soma + totalDaLinha(linha), 0).toFixed(2));
  const totalTaxas = Number(
    linhas.reduce((soma, linha) => soma + taxaDaLinha(linha) * linha.quantidade, 0).toFixed(2),
  );

  const percentual = Math.min(100, Math.max(0, Number(String(descontoPercent).replace(',', '.')) || 0));
  const descontoReais = Number(((subtotal * percentual) / 100).toFixed(2));
  const total = Number(Math.max(0, subtotal - descontoReais).toFixed(2));
  const comissao = Number(((total * comissaoPercent) / 100).toFixed(2));

  const digitos = onlyDigits(documento);
  const documentoValido =
    digitos.length === 0 || (tipoDocumento === 'cnpj' ? isValidCnpj(digitos) : isValidCpf(digitos));

  const sugestoes = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return [];
    return produtos.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(termo)).slice(0, 6);
  }, [busca, produtos]);

  // Sem rua nem cidade nao ha endereco: o estado vem preenchido por padrao e
  // sozinho nao diz nada
  const temEndereco = Boolean(rua.trim() || cidade.trim());
  const enderecoCompleto = temEndereco
    ? [
        [rua.trim(), numero.trim()].filter(Boolean).join(', '),
        bairro.trim(),
        [cidade.trim(), estado].filter(Boolean).join(' - '),
        cep.trim() ? `CEP ${cep.trim()}` : '',
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  /** Preenche o formulario com um cliente, venha do cadastro ou da Receita. */
  const aplicarCliente = (cliente: Customer, origem: 'cadastro' | 'receita') => {
    setNome(cliente.name || cliente.legalName || '');
    if (cliente.phone) setTelefone(cliente.phone);
    if (cliente.address) setRua(cliente.address);
    if (cliente.number) setNumero(cliente.number);
    if (cliente.district) setBairro(cliente.district);
    if (cliente.city) setCidade(cliente.city);
    if (cliente.uf) setEstado(cliente.uf);
    if (cliente.cep) setCep(cliente.cep);

    setClienteSalvo(origem === 'cadastro' ? cliente : null);
    setAvisoCliente(
      origem === 'cadastro' ? 'Cliente ja cadastrado: dados preenchidos.' : 'Dados trazidos da Receita Federal.',
    );
  };

  /** Ao sair do campo do documento, procura o cliente no cadastro. */
  const procurarCliente = async () => {
    const digitos = onlyDigits(documento);
    if (digitos.length < 11 || !documentoValido) return;

    setBuscandoCliente(true);
    setAvisoCliente('');

    try {
      const cliente = await buscarClientePorDocumento(digitos);
      if (cliente) aplicarCliente(cliente, 'cadastro');
      else setClienteSalvo(null);
    } finally {
      setBuscandoCliente(false);
    }
  };

  /** Traz os dados da empresa pelo CNPJ, sem o vendedor digitar nada. */
  const puxarDaReceita = async () => {
    setBuscandoCliente(true);
    setAvisoCliente('');
    setErro('');

    try {
      const consulta = await consultarCnpjNaReceita(documento);
      aplicarCliente(consulta.cliente, consulta.jaCadastrado ? 'cadastro' : 'receita');

      if (consulta.situacao && !/ativa/i.test(consulta.situacao)) {
        setAvisoCliente(`Atencao: situacao cadastral "${consulta.situacao}".`);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel consultar o CNPJ.');
    } finally {
      setBuscandoCliente(false);
    }
  };

  const limpar = () => {
    setLinhas([]);
    setClienteSalvo(null);
    setAvisoCliente('');
    setNome('');
    setTelefone('');
    setDocumento('');
    setRua('');
    setNumero('');
    setBairro('');
    setCidade('');
    setCep('');
    setDescontoPercent('');
    setObservacoes('');
    setPagamento(paymentMethods[0]);
    setAberto(null);
  };

  const finalizar = async () => {
    setErro('');

    if (!vendasAbertas) {
      return setErro('As vendas estao suspensas pela loja. Fale com a empresa antes de fechar o pedido.');
    }

    if (linhas.length === 0) return setErro('Adicione pelo menos um produto.');
    if (nome.trim().length < 3) {
      setAberto('cliente');
      return setErro('Informe o nome do cliente.');
    }
    if (onlyDigits(telefone).length < 10) {
      setAberto('cliente');
      return setErro('Informe um telefone valido.');
    }
    if (!documentoValido) {
      setAberto('cliente');
      return setErro(`${tipoDocumento.toUpperCase()} invalido.`);
    }
    if (linhas.some((l) => l.enviandoArte)) return setErro('Aguarde o envio da arte terminar.');

    setEnviando(true);

    try {
      const venda = await apiCargos<Order>('/api/orders/sales', {
        method: 'POST',
        body: JSON.stringify({
          customerType: tipoDocumento,
          customerDocument: documento,
          customerName: nome.trim(),
          phone: telefone.trim(),
          address: enderecoCompleto,
          paymentMethod: pagamento,
          // O servidor converte a porcentagem: o valor gravado nao depende da
          // conta feita aqui no celular
          discountPercent: percentual,
          notes: observacoes.trim(),
          items: linhas.map((linha) => ({
            productId: linha.produto.id,
            variantId: linha.variantId,
            quantity: linha.quantidade,
            isPersonalized: linha.personalizado,
            personalization: linha.personalizacao,
            personalizationFee: taxaDaLinha(linha),
            artworkUrl: linha.arteUrl,
          })),
        }),
      });

      // Guarda o cliente para a proxima venda. Depois do pedido registrado,
      // e de proposito: falhar aqui nao pode derrubar uma venda ja feita.
      if (onlyDigits(documento).length >= 11) {
        await guardarCliente({
          type: tipoDocumento,
          document: documento,
          name: nome.trim(),
          phone: telefone.trim(),
          cep,
          address: rua.trim(),
          number: numero.trim(),
          district: bairro.trim(),
          city: cidade.trim(),
          uf: estado,
          source: clienteSalvo ? clienteSalvo.source : 'pdv-vendedor',
        });
      }

      onVendaRegistrada(venda);
      setConcluida(venda);
      limpar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel registrar a venda.');
    } finally {
      setEnviando(false);
    }
  };

  if (concluida) {
    return (
      <div className="space-y-5 text-center">
        <div className="rounded-[2rem] border border-brand-accent/30 bg-brand-accent/10 p-8">
          <CheckCircle2 size={56} className="mx-auto text-brand-accent" />
          <h2 className="mt-5 text-2xl font-black uppercase">Venda registrada</h2>
          <p className="mt-2 text-sm font-bold text-white/50">{concluida.customerName}</p>

          <p className="mt-6 text-4xl font-black">{moeda(Number(concluida.total))}</p>

          <p className="mt-3 text-base font-black text-brand-accent">
            Sua comissao: {comissaoOculta ? '••••••' : moeda(Number(concluida.commissionValue || 0))}
          </p>
        </div>

        <AdminButton className="h-14 w-full text-base" onClick={() => setConcluida(null)}>
          Nova venda
        </AdminButton>

        <AdminButton variant="ghost" className="h-14 w-full text-base" onClick={onIrAoCatalogo}>
          Voltar ao catalogo
        </AdminButton>
      </div>
    );
  }

  const resumoCliente = nome.trim() ? `${nome.trim()}${telefone ? ` · ${telefone}` : ''}` : 'Toque para preencher';
  const resumoEntrega = enderecoCompleto || 'Opcional';
  const resumoPagamento = `${pagamento}${percentual > 0 ? ` · ${percentual}% off` : ''}`;

  return (
    <div className="space-y-4 pb-40">
      {/* Busca + atalho para o catalogo */}
      <div className="space-y-3">
        <label htmlFor="pdv-busca" className="sr-only">
          Buscar produto para adicionar
        </label>
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" />
          <input
            id="pdv-busca"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Adicionar produto"
            className={`${campoVendedor} pl-12`}
          />
        </div>

        {sugestoes.length > 0 && (
          <ul className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-2">
            {sugestoes.map((produto) => (
              <li key={produto.id}>
                <button
                  type="button"
                  onClick={() => {
                    adicionar(produto);
                    setBusca('');
                  }}
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-white/5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-black uppercase">{produto.name}</span>
                    <span className="block text-[10px] font-bold uppercase tracking-widest text-white/35">
                      {produto.sku} · {estoqueDoProduto(produto)} em estoque
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-black text-brand-accent">{moeda(precoVendedor(produto))}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <AdminButton variant="outline" className="h-14 w-full text-sm" onClick={onIrAoCatalogo}>
          <Package size={18} /> Abrir catalogo completo
        </AdminButton>
      </div>

      {/* Carrinho */}
      {linhas.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/15 px-5 py-10 text-center">
          <ShoppingBag size={32} className="mx-auto text-white/20" />
          <p className="mt-4 text-sm font-bold uppercase tracking-widest text-white/40">Carrinho vazio</p>
          <p className="mt-2 text-xs font-medium text-white/30">Busque acima ou abra o catalogo</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {linhas.map((linha) => {
            const variante = (linha.produto.variants || []).find((v) => v.id === linha.variantId) || null;
            const unitario = precoVendedor(linha.produto, linha.quantidade, variante);
            const variantes = linha.produto.variants || [];

            return (
              <li key={linha.lineId} className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-black uppercase leading-tight">{linha.produto.name}</p>
                    <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-white/35">
                      {moeda(unitario)} cada{linha.variantLabel ? ` · ${linha.variantLabel}` : ''}
                      {taxaDaLinha(linha) > 0 ? ` + ${moeda(taxaDaLinha(linha))} personalizacao` : ''}
                    </p>
                  </div>

                  <p className="shrink-0 text-base font-black text-brand-accent">{moeda(totalDaLinha(linha))}</p>
                </div>

                {variantes.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {variantes.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() =>
                          atualizarLinha(linha.lineId, {
                            variantId: v.id,
                            variantLabel: [v.color, v.size].filter(Boolean).join(' / '),
                          })
                        }
                        aria-pressed={linha.variantId === v.id}
                        className={cn(
                          'h-11 rounded-xl border px-4 text-xs font-black uppercase transition',
                          linha.variantId === v.id
                            ? 'border-brand-accent bg-brand-accent/15 text-brand-accent'
                            : 'border-white/10 text-white/50',
                        )}
                      >
                        {[v.color, v.size].filter(Boolean).join(' / ') || 'Padrao'}
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => mudarQuantidade(linha.lineId, -1)}
                      aria-label={`Diminuir ${linha.produto.name}`}
                      className="h-12 w-12 rounded-xl border border-white/10 text-xl font-black text-white/70 transition active:scale-95"
                    >
                      -
                    </button>
                    <span className="min-w-12 text-center text-xl font-black">{linha.quantidade}</span>
                    <button
                      type="button"
                      onClick={() => mudarQuantidade(linha.lineId, 1)}
                      aria-label={`Aumentar ${linha.produto.name}`}
                      className="h-12 w-12 rounded-xl border border-white/10 text-xl font-black text-white/70 transition active:scale-95"
                    >
                      +
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setLinhas((atual) => atual.filter((l) => l.lineId !== linha.lineId))}
                    aria-label={`Remover ${linha.produto.name}`}
                    className="flex h-12 w-12 items-center justify-center rounded-xl border border-red-400/25 text-red-300 transition active:scale-95"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>

                {/* Personalizacao: texto, taxa e arte */}
                <div className="mt-4 space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex items-center gap-3">
                    <input
                      id={`personalizar-${linha.lineId}`}
                      type="checkbox"
                      checked={linha.personalizado}
                      onChange={(e) => atualizarLinha(linha.lineId, { personalizado: e.target.checked })}
                      className="h-6 w-6 shrink-0 accent-brand-accent"
                    />
                    <label htmlFor={`personalizar-${linha.lineId}`} className="text-sm font-bold">
                      Produto personalizado
                    </label>
                  </div>

                  {linha.personalizado && (
                    <>
                      <div>
                        <label htmlFor={`texto-${linha.lineId}`} className={rotuloVendedor}>
                          O que gravar
                        </label>
                        <input
                          id={`texto-${linha.lineId}`}
                          value={linha.personalizacao}
                          placeholder="Nome, marca ou descricao da arte"
                          onChange={(e) => atualizarLinha(linha.lineId, { personalizacao: e.target.value })}
                          className={campoVendedor}
                        />
                      </div>

                      <div>
                        <label htmlFor={`taxa-${linha.lineId}`} className={rotuloVendedor}>
                          Taxa de personalizacao (R$ por unidade)
                        </label>
                        <input
                          id={`taxa-${linha.lineId}`}
                          value={linha.taxa}
                          inputMode="decimal"
                          placeholder="0,00"
                          onChange={(e) => atualizarLinha(linha.lineId, { taxa: e.target.value })}
                          className={campoVendedor}
                        />
                        {taxaDaLinha(linha) > 0 && (
                          <p className="mt-2 text-[10px] font-bold uppercase tracking-widest text-brand-accent">
                            + {moeda(taxaDaLinha(linha) * linha.quantidade)} no total deste item
                          </p>
                        )}
                      </div>

                      <div>
                        <span className={rotuloVendedor}>Arte do cliente</span>

                        {linha.arteUrl ? (
                          <div className="flex items-center gap-3 rounded-2xl border border-brand-accent/30 bg-brand-accent/5 p-3">
                            {/\.(png|jpe?g|webp|gif)$/i.test(linha.arteUrl) ? (
                              <img
                                src={linha.arteUrl}
                                alt={`Arte enviada para ${linha.produto.name}`}
                                className="h-14 w-14 shrink-0 rounded-xl object-cover"
                              />
                            ) : (
                              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/10">
                                <FileText size={22} className="text-brand-accent" />
                              </span>
                            )}

                            <span className="min-w-0 flex-1 truncate text-xs font-bold text-white/70">
                              {linha.arteNome}
                            </span>

                            <button
                              type="button"
                              onClick={() => atualizarLinha(linha.lineId, { arteUrl: '', arteNome: '' })}
                              aria-label="Remover arte"
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 text-white/50"
                            >
                              <X size={18} />
                            </button>
                          </div>
                        ) : (
                          <label
                            htmlFor={`arte-${linha.lineId}`}
                            className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-white/20 px-4 text-xs font-black uppercase tracking-widest text-white/50 transition active:scale-[0.99]"
                          >
                            <Upload size={18} />
                            {linha.enviandoArte ? 'Enviando...' : 'Enviar arte (imagem ou PDF)'}
                          </label>
                        )}

                        <input
                          id={`arte-${linha.lineId}`}
                          type="file"
                          accept="image/*,application/pdf"
                          className="sr-only"
                          onChange={(e) => {
                            escolherArte(linha.lineId, e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />

                        {linha.erroArte && (
                          <p role="alert" className="mt-2 text-xs font-bold text-red-300">
                            {linha.erroArte}
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Cliente */}
      <BlocoVendedor
        titulo="Cliente"
        resumo={resumoCliente}
        aberto={aberto === 'cliente'}
        onAlternar={() => setAberto(aberto === 'cliente' ? null : 'cliente')}
        alerta={Boolean(erro) && !nome.trim()}
      >
        <div className="flex gap-2">
          {(['cpf', 'cnpj'] as const).map((tipo) => (
            <button
              key={tipo}
              type="button"
              onClick={() => setTipoDocumento(tipo)}
              aria-pressed={tipoDocumento === tipo}
              className={cn(
                'h-12 flex-1 rounded-xl border text-xs font-black uppercase tracking-widest transition',
                tipoDocumento === tipo
                  ? 'border-brand-accent bg-brand-accent/15 text-brand-accent'
                  : 'border-white/10 text-white/50',
              )}
            >
              {tipo.toUpperCase()}
            </button>
          ))}
        </div>

        <div>
          <label htmlFor="pdv-nome" className={rotuloVendedor}>
            {tipoDocumento === 'cnpj' ? 'Razao social' : 'Nome do cliente'}
          </label>
          <input id="pdv-nome" value={nome} onChange={(e) => setNome(e.target.value)} className={campoVendedor} />
        </div>

        <div>
          <label htmlFor="pdv-documento" className={rotuloVendedor}>
            {tipoDocumento.toUpperCase()}
          </label>
          <div className="flex gap-2">
            <input
              id="pdv-documento"
              value={documento}
              inputMode="numeric"
              onChange={(e) =>
                setDocumento(tipoDocumento === 'cnpj' ? formatCnpj(e.target.value) : formatCpf(e.target.value))
              }
              onBlur={procurarCliente}
              placeholder={tipoDocumento === 'cnpj' ? '00.000.000/0000-00' : '000.000.000-00'}
              className={cn(campoVendedor, 'flex-1', !documentoValido && 'border-red-400/60')}
            />

            {/* So no CNPJ: a Receita nao tem base publica de CPF */}
            {tipoDocumento === 'cnpj' && (
              <button
                type="button"
                onClick={puxarDaReceita}
                disabled={buscandoCliente || !documentoValido || onlyDigits(documento).length < 14}
                className="h-14 shrink-0 rounded-2xl border border-brand-accent/40 bg-brand-accent/10 px-4 text-[10px] font-black uppercase tracking-widest text-brand-accent transition active:scale-95 disabled:opacity-40"
              >
                {buscandoCliente ? '...' : 'Buscar'}
              </button>
            )}
          </div>

          {!documentoValido && (
            <p className="mt-2 text-xs font-bold text-red-300">{tipoDocumento.toUpperCase()} invalido</p>
          )}

          {avisoCliente && (
            <p className="mt-2 text-xs font-bold text-brand-accent">{avisoCliente}</p>
          )}
        </div>

        <div>
          <label htmlFor="pdv-telefone" className={rotuloVendedor}>
            Telefone / WhatsApp
          </label>
          <input
            id="pdv-telefone"
            value={telefone}
            type="tel"
            inputMode="tel"
            onChange={(e) => setTelefone(e.target.value)}
            className={campoVendedor}
          />
        </div>
      </BlocoVendedor>

      {/* Entrega */}
      <BlocoVendedor
        titulo="Entrega"
        resumo={resumoEntrega}
        aberto={aberto === 'entrega'}
        onAlternar={() => setAberto(aberto === 'entrega' ? null : 'entrega')}
      >
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <div>
            <label htmlFor="pdv-rua" className={rotuloVendedor}>
              Rua
            </label>
            <input id="pdv-rua" value={rua} onChange={(e) => setRua(e.target.value)} className={campoVendedor} />
          </div>

          <div className="w-28">
            <label htmlFor="pdv-numero" className={rotuloVendedor}>
              Numero
            </label>
            <input
              id="pdv-numero"
              value={numero}
              inputMode="numeric"
              onChange={(e) => setNumero(e.target.value)}
              className={campoVendedor}
            />
          </div>
        </div>

        <div>
          <label htmlFor="pdv-bairro" className={rotuloVendedor}>
            Bairro
          </label>
          <input id="pdv-bairro" value={bairro} onChange={(e) => setBairro(e.target.value)} className={campoVendedor} />
        </div>

        <div className="grid grid-cols-[1fr_auto] gap-3">
          <div>
            <label htmlFor="pdv-cidade" className={rotuloVendedor}>
              Cidade
            </label>
            <input
              id="pdv-cidade"
              value={cidade}
              onChange={(e) => setCidade(e.target.value)}
              className={campoVendedor}
            />
          </div>

          <div className="w-28">
            <label htmlFor="pdv-estado" className={rotuloVendedor}>
              Estado
            </label>
            <select
              id="pdv-estado"
              value={estado}
              onChange={(e) => setEstado(e.target.value)}
              className={selectVendedor}
            >
              {ESTADOS_BR.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="pdv-cep" className={rotuloVendedor}>
            CEP
          </label>
          <input
            id="pdv-cep"
            value={cep}
            inputMode="numeric"
            maxLength={9}
            placeholder="00000-000"
            onChange={(e) => setCep(e.target.value)}
            className={campoVendedor}
          />
        </div>
      </BlocoVendedor>

      {/* Pagamento */}
      <BlocoVendedor
        titulo="Pagamento"
        resumo={resumoPagamento}
        aberto={aberto === 'pagamento'}
        onAlternar={() => setAberto(aberto === 'pagamento' ? null : 'pagamento')}
      >
        <div>
          <label htmlFor="pdv-pagamento" className={rotuloVendedor}>
            Forma de pagamento
          </label>
          <select
            id="pdv-pagamento"
            value={pagamento}
            onChange={(e) => setPagamento(e.target.value)}
            className={selectVendedor}
          >
            {formasDePagamento.map((metodo) => (
              <option key={metodo} value={metodo}>
                {metodo}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="pdv-desconto" className={rotuloVendedor}>
            Desconto (%)
          </label>
          <input
            id="pdv-desconto"
            value={descontoPercent}
            inputMode="decimal"
            placeholder="0"
            onChange={(e) => setDescontoPercent(e.target.value)}
            className={campoVendedor}
          />
          {percentual > 0 && (
            <p className="mt-2 text-[10px] font-bold uppercase tracking-widest text-brand-accent">
              {percentual}% = {moeda(descontoReais)} de desconto
            </p>
          )}
        </div>

        <div>
          <label htmlFor="pdv-observacoes" className={rotuloVendedor}>
            Observacoes
          </label>
          <input
            id="pdv-observacoes"
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            className={campoVendedor}
          />
        </div>
      </BlocoVendedor>

      {erro && (
        <p role="alert" className="rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
          {erro}
        </p>
      )}

      {/* Fechamento fixo: o total e o botao ficam sempre na mao */}
      {linhas.length > 0 && (
        <div
          className="fixed inset-x-0 bottom-[4.5rem] z-30 border-t border-white/10 bg-brand-bg/95 px-5 py-3 backdrop-blur"
          style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
        >
          <div className="mx-auto max-w-4xl">
            <div className="flex items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-white/40">
                  {linhas.length} item(ns)
                  {totalTaxas > 0 ? ` · ${moeda(totalTaxas)} em personalizacao` : ''}
                  {percentual > 0 ? ` · -${moeda(descontoReais)}` : ''}
                </p>
                <p className="text-2xl font-black leading-tight">{moeda(total)}</p>
                {comissaoPercent > 0 && (
                  <p className="text-xs font-black text-brand-accent">
                    Comissao {comissaoOculta ? '••••' : moeda(comissao)}
                  </p>
                )}
              </div>

              <AdminButton
                className="h-14 shrink-0 px-6 text-sm"
                onClick={finalizar}
                disabled={enviando || !vendasAbertas}
              >
                {!vendasAbertas ? 'Vendas suspensas' : enviando ? 'Enviando...' : 'Fechar venda'}
              </AdminButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// --- Casca do modulo ---

type PromptInstalacao = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

/**
 * Instalacao na tela inicial do celular.
 *
 * O service worker e registrado so aqui, dentro do modulo do vendedor: o
 * painel administrativo continua sendo uma pagina comum, sem cache de app.
 */
function useInstalacaoVendedor() {
  const [prompt, setPrompt] = useState<PromptInstalacao | null>(null);
  const [instalado, setInstalado] = useState(false);

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw-vendedor.js', { scope: '/' }).catch(() => undefined);
    }

    const aoPoderInstalar = (evento: Event) => {
      evento.preventDefault();
      setPrompt(evento as PromptInstalacao);
    };

    const aoInstalar = () => {
      setInstalado(true);
      setPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', aoPoderInstalar);
    window.addEventListener('appinstalled', aoInstalar);

    // Ja aberto como aplicativo: nao ha o que oferecer
    if (window.matchMedia('(display-mode: standalone)').matches) setInstalado(true);

    return () => {
      window.removeEventListener('beforeinstallprompt', aoPoderInstalar);
      window.removeEventListener('appinstalled', aoInstalar);
    };
  }, []);

  const instalar = async () => {
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    setPrompt(null);
  };

  return { podeInstalar: Boolean(prompt) && !instalado, instalar };
}

function SellerApp({
  user,
  onLogout,
  onUserUpdated,
}: {
  user: AdminUser;
  onLogout: () => void;
  onUserUpdated: (u: AdminUser) => void;
}) {
  const [aba, setAba] = useState<AbaVendedor>('catalogo');
  const [produtos, setProdutos] = useState<Product[]>([]);

  /**
   * O carrinho mora aqui, e nao dentro do PDV.
   *
   * O vendedor atende em pe, com o cliente do lado: ele mostra uma peca,
   * joga no carrinho, mostra outra, joga no carrinho. Com o carrinho dentro
   * da tela de fechamento, cada item adicionado empurrava ele para la e o
   * atendimento parava. Aqui o catalogo enxerga o que ja foi somado e o
   * vendedor so vai para o fechamento quando o cliente terminou de escolher.
   */
  const [linhas, setLinhas] = useState<LinhaPdv[]>([]);
  const [erro, setErro] = useState('');
  const { podeInstalar, instalar } = useInstalacaoVendedor();

  // Quando a loja suspende as vendas, o vendedor precisa saber antes de montar
  // o pedido inteiro - e nao so ao tentar fechar
  const [vendasAbertas, setVendasAbertas] = useState(true);

  const comissao = Number(user.effectiveCommission ?? user.commissionPercent ?? user.cargo?.commissionPercent ?? 0);

  /** Soma mais uma unidade, ou cria a linha se o item ainda nao estava la. */
  const adicionarAoCarrinho = (produto: Product, variante?: ProductVariant | null) => {
    setLinhas((atual) => {
      const mesma = atual.find((l) => l.produto.id === produto.id && l.variantId === (variante?.id || null));

      if (mesma) {
        return atual.map((l) => (l.lineId === mesma.lineId ? { ...l, quantidade: l.quantidade + 1 } : l));
      }

      const primeiraVariante = variante || (produto.variants || [])[0] || null;

      return [
        ...atual,
        {
          lineId: `${produto.id}-${primeiraVariante?.id || 'padrao'}-${Date.now()}`,
          produto,
          variantId: primeiraVariante?.id || null,
          variantLabel: primeiraVariante
            ? [primeiraVariante.color, primeiraVariante.size].filter(Boolean).join(' / ')
            : '',
          quantidade: 1,
          personalizado: Boolean(produto.isPersonalizable),
          personalizacao: '',
          // Ja vem preenchida com a taxa cadastrada no produto. Continua
          // editavel: na venda de balcao o vendedor as vezes fecha outro
          // valor, e tirar isso dele seria piorar o atendimento. O que
          // mudou e que ele nao precisa mais lembrar do numero.
          taxa: produto.personalizationFeeEfetiva ? String(produto.personalizationFeeEfetiva) : '',
          arteUrl: '',
          arteNome: '',
          enviandoArte: false,
          erroArte: '',
        },
      ];
    });
  };

  /** Quantas unidades de cada produto ja estao no carrinho, para o catalogo. */
  const quantidadePorProduto = useMemo(() => {
    const contagem = new Map<string, number>();

    for (const linha of linhas) {
      contagem.set(linha.produto.id, (contagem.get(linha.produto.id) || 0) + linha.quantidade);
    }

    return contagem;
  }, [linhas]);

  const totalDoCarrinho = useMemo(
    () => linhas.reduce((soma, l) => soma + precoVendedor(l.produto, l.quantidade) * l.quantidade, 0),
    [linhas],
  );

  const carregarProdutos = () =>
    apiCargos<Product[]>('/api/products')
      .then((lista) => setProdutos(Array.isArray(lista) ? lista.filter((p) => p.status !== 'inactive') : []))
      .catch(() => setErro('Nao foi possivel carregar o catalogo.'));

  const conferirVendas = () =>
    apiCargos<{ salesEnabled: boolean }>('/api/store-config')
      .then((config) => setVendasAbertas(config.salesEnabled))
      .catch(() => undefined);

  useEffect(() => {
    carregarProdutos();
    conferirVendas();

    // A loja pode suspender enquanto o vendedor esta na rua: reconfere de
    // tempos em tempos e sempre que o app volta ao primeiro plano
    const relogio = window.setInterval(conferirVendas, 60_000);
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') conferirVendas();
    };

    document.addEventListener('visibilitychange', aoVoltar);

    return () => {
      window.clearInterval(relogio);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, []);

  // A barra de endereco do celular some: a cor de fundo do app fica consistente
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', '#001018');
  }, []);

  const abas: { id: AbaVendedor; label: string; icon: typeof ShoppingBag }[] = [
    { id: 'catalogo', label: 'Catalogo', icon: Package },
    { id: 'venda', label: 'Vender', icon: ShoppingBag },
    { id: 'clientes', label: 'Clientes', icon: User },
    { id: 'comissao', label: 'Comissao', icon: Percent },
    { id: 'perfil', label: 'Perfil', icon: Users },
  ];

  return (
    <div className="min-h-screen bg-brand-bg font-sans text-white">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-brand-bg/95 backdrop-blur">
        <div
          className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-5 py-3"
          style={{ paddingTop: 'calc(0.75rem + env(safe-area-inset-top))' }}
        >
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-widest text-brand-accent">Modulo do vendedor</p>
            <p className="truncate text-base font-black uppercase leading-tight">{user.name}</p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {podeInstalar && (
              <button
                type="button"
                onClick={instalar}
                className="h-11 rounded-xl border border-brand-accent/40 bg-brand-accent/10 px-4 text-[10px] font-black uppercase tracking-widest text-brand-accent transition active:scale-95"
              >
                Instalar
              </button>
            )}

            <button
              type="button"
              onClick={onLogout}
              aria-label="Sair"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 text-white/60 transition active:scale-95"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      <main id="conteudo" className="mx-auto max-w-4xl px-4 py-5 pb-28">
        {erro && (
          <p role="alert" className="mb-5 rounded-2xl border border-red-400/40 bg-red-500/10 px-5 py-4 text-sm font-bold text-red-200">
            {erro}
          </p>
        )}

        {/* Vendas suspensas pela loja: o catalogo continua a vista, para o
            vendedor nao ficar sem o que mostrar, mas fechar pedido fica
            bloqueado - no servidor tambem, nao so aqui. */}
        {!vendasAbertas && (
          <div
            role="status"
            className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-300/40 bg-amber-300/10 px-5 py-4"
          >
            <AlertTriangle size={20} className="mt-0.5 shrink-0 text-amber-200" />
            <div>
              <p className="text-xs font-black uppercase tracking-widest text-amber-200">Vendas suspensas</p>
              <p className="mt-1 text-sm font-medium leading-relaxed text-amber-100/80">
                A loja suspendeu as vendas, normalmente para reorganizar o catalogo. Voce ainda pode mostrar os
                produtos, mas nao consegue fechar pedido. Fale com a empresa.
              </p>
            </div>
          </div>
        )}

        {aba === 'catalogo' && (
          <CatalogoVendedor
            produtos={produtos}
            noCarrinho={quantidadePorProduto}
            itensNoCarrinho={linhas.reduce((soma, l) => soma + l.quantidade, 0)}
            totalDoCarrinho={totalDoCarrinho}
            onAdicionar={adicionarAoCarrinho}
            onFinalizar={() => setAba('venda')}
          />
        )}

        {aba === 'venda' && (
          <PdvVendedor
            produtos={produtos}
            comissaoPercent={comissao}
            vendasAbertas={vendasAbertas}
            linhas={linhas}
            setLinhas={setLinhas}
            onAdicionar={adicionarAoCarrinho}
            onVendaRegistrada={() => {
              carregarProdutos();
              conferirVendas();
            }}
            onIrAoCatalogo={() => setAba('catalogo')}
          />
        )}

        {aba === 'clientes' && <CustomerManagement currentUser={user} />}

        {aba === 'comissao' && <ComissaoVendedor />}

        {aba === 'perfil' && <PerfilVendedor user={user} onUserUpdated={onUserUpdated} />}
      </main>

      <nav
        aria-label="Modulo do vendedor"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-brand-bg/95 backdrop-blur"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto flex max-w-4xl">
          {abas.map((item) => {
            const Icone = item.icon;
            const ativa = aba === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setAba(item.id)}
                aria-current={ativa ? 'page' : undefined}
                className={cn(
                  'flex min-h-16 flex-1 flex-col items-center justify-center gap-1 text-[10px] font-black uppercase tracking-widest transition',
                  ativa ? 'text-brand-accent' : 'text-white/40',
                )}
              >
                <Icone size={22} />
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function InviteAcceptPage() {
  const inviteToken = new URLSearchParams(window.location.search).get('token') || '';
  const [form, setForm] = useState<InviteAcceptFormState>(initialInviteAcceptForm);
  const [inviteDetails, setInviteDetails] = useState<InviteDetailsResponse | null>(null);
  const [isLoadingInvite, setIsLoadingInvite] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (!inviteToken) {
      setMessage('Link de convite invalido.');
      setIsLoadingInvite(false);
      return;
    }

    fetch(`/auth/invite/${inviteToken}`)
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as InviteDetailsResponse;
        if (!response.ok) throw new Error(data.message || 'Convite invalido.');
        setInviteDetails(data);
      })
      .catch((error) => {
        setMessage(error instanceof Error ? error.message : 'Convite invalido.');
      })
      .finally(() => setIsLoadingInvite(false));
  }, [inviteToken]);

  const updateField = <K extends keyof InviteAcceptFormState>(field: K, value: InviteAcceptFormState[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const showInviteMessage = (text: string, success = false) => {
    setMessage(text);
    setIsSuccess(success);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage('');
    setIsSuccess(false);

    if (!inviteToken || !inviteDetails?.role) {
      showInviteMessage('Link de convite invalido ou expirado.');
      setIsSubmitting(false);
      return;
    }

    if (!form.name.trim() || !form.email.trim() || !form.password.trim()) {
      showInviteMessage('Preencha nome, email e senha para concluir o cadastro.');
      setIsSubmitting(false);
      return;
    }

    if (form.password.length < 8) {
      showInviteMessage('A senha deve ter pelo menos 8 caracteres.');
      setIsSubmitting(false);
      return;
    }

    if (form.password !== form.confirmPassword) {
      showInviteMessage('As senhas informadas nao conferem.');
      setIsSubmitting(false);
      return;
    }

    try {
      const response = await fetch(`/auth/invite/${inviteToken}/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as InviteAcceptResponse;

      if (!response.ok) {
        throw new Error(data.message || 'Nao foi possivel concluir o cadastro.');
      }

      setForm(initialInviteAcceptForm);
      showInviteMessage(data.message || 'Cadastro concluido com sucesso.', true);
      window.setTimeout(() => {
        window.location.href = '/';
      }, 1800);
    } catch (error) {
      showInviteMessage(error instanceof Error ? error.message : 'Nao foi possivel concluir o cadastro.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#050505] px-6 py-10 font-sans text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(255,194,0,0.12),transparent_30%),radial-gradient(circle_at_80%_10%,rgba(0,255,204,0.08),transparent_24%),linear-gradient(135deg,rgba(0,21,41,0.96),rgba(0,0,0,0.92))]" />
      <div className="absolute inset-x-0 bottom-0 h-px bg-brand-accent/30" />

      <motion.section
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass relative z-10 grid w-full max-w-5xl overflow-hidden rounded-[3rem] lg:grid-cols-[1fr_440px]"
      >
        <div className="relative hidden min-h-[600px] overflow-hidden bg-brand-bg/60 p-10 lg:block">
          <div className="absolute inset-0 opacity-20">
            <div className="absolute left-10 top-16 h-40 w-40 rounded-full border border-brand-accent/40" />
            <div className="absolute bottom-14 right-12 h-56 w-56 rounded-full border border-white/20" />
            <div className="absolute left-24 top-48 h-1 w-72 rotate-[-18deg] bg-brand-accent/50" />
          </div>
          <div className="relative flex h-full flex-col justify-between">
            <div>
              <img src={companyLogo} alt="JD Personalizacoes" className="mb-3 h-24 w-auto object-contain" />
              <div className="text-[10px] font-bold uppercase tracking-widest text-white/25">Admin Panel v2.0</div>
            </div>

            <div>
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-accent text-brand-bg">
                <UserPlus size={28} />
              </div>
              <h1 className="max-w-md text-3xl font-black uppercase leading-none sm:text-5xl">Convite de acesso</h1>
              <p className="mt-5 max-w-sm text-sm leading-relaxed text-white/45">
                Preencha seus dados para entrar na operacao interna com uma conta segura.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {[
                { label: 'Usuario', icon: Users },
                { label: 'Senha', icon: KeyRound },
                { label: 'Acesso', icon: ShieldCheck },
              ].map((item) => (
                <div key={item.label} className="rounded-2xl border border-white/5 bg-white/[0.03] p-4">
                  <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-xl bg-brand-accent/10 text-brand-accent">
                    <item.icon size={16} strokeWidth={2} />
                  </div>
                  <div className="text-[9px] font-black uppercase tracking-widest text-white/30">{item.label}</div>
                  <div className="mt-2 h-1.5 rounded-full bg-brand-accent/70" />
                </div>
              ))}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-5 p-6 sm:p-10">
          <div>
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-accent/15 text-brand-accent lg:hidden">
              <UserPlus size={24} />
            </div>
            <div className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">Convite interno</div>
            <h2 className="text-3xl font-black uppercase tracking-tight">Criar conta</h2>
            <p className="mt-3 text-sm leading-relaxed text-white/45">
              {isLoadingInvite
                ? 'Validando convite...'
                : inviteDetails?.roleName
                  ? `Voce entra como ${inviteDetails.roleName}.`
                  : inviteDetails?.role
                    ? `Acesso como ${roleLabels[inviteDetails.role]}.`
                    : 'Nao foi possivel validar este convite.'}
            </p>
          </div>

          <label className="block space-y-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Nome completo</span>
            <div className="relative">
              <User className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={18} />
              <input
                required
                value={form.name}
                onChange={(event) => updateField('name', event.target.value)}
                className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-12 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                placeholder="Seu nome"
              />
            </div>
          </label>

          <label className="block space-y-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Email</span>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={18} />
              <input
                required
                type="email"
                value={form.email}
                onChange={(event) => updateField('email', event.target.value)}
                className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-12 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                placeholder="seu@email.com"
              />
            </div>
          </label>

          <label className="block space-y-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Nova senha</span>
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={18} />
              <input
                required
                type={showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={(event) => updateField('password', event.target.value)}
                className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-12 pr-12 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                placeholder="Nova senha"
              />
              <button
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-white/35 transition hover:bg-white/5 hover:text-white"
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>

          <label className="block space-y-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Confirmar senha</span>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={18} />
              <input
                required
                type={showConfirmPassword ? 'text' : 'password'}
                value={form.confirmPassword}
                onChange={(event) => updateField('confirmPassword', event.target.value)}
                className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-12 pr-12 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                placeholder="Repita a senha"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((current) => !current)}
                className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-white/35 transition hover:bg-white/5 hover:text-white"
                aria-label={showConfirmPassword ? 'Ocultar confirmacao' : 'Mostrar confirmacao'}
              >
                {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>

          <AdminButton type="submit" disabled={isSubmitting || isSuccess || isLoadingInvite || !inviteDetails?.role} className="h-12 w-full disabled:cursor-not-allowed disabled:opacity-50">
            {isSuccess ? <CheckCircle2 size={16} /> : <ShieldCheck size={16} />}
            {isSubmitting ? 'Criando' : isSuccess ? 'Conta criada' : 'Criar conta'}
          </AdminButton>

          {isSuccess && (
            <button
              type="button"
              onClick={() => {
                window.location.href = '/';
              }}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-brand-accent/30 text-xs font-black uppercase text-brand-accent transition hover:border-brand-accent"
            >
              <LogIn size={16} />
              Ir para login
            </button>
          )}
        </form>
      </motion.section>

      <Presence>
        {message && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            className={cn(
              'fixed bottom-6 right-6 z-50 flex max-w-sm items-start gap-3 rounded-2xl p-4 pr-5 shadow-[0_20px_70px_rgba(0,0,0,0.25)] backdrop-blur-xl',
              isSuccess
                ? 'border border-green-400/25 bg-green-500/15 text-green-100'
                : 'border border-red-400/25 bg-red-500/15 text-red-100',
            )}
          >
            <div className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white', isSuccess ? 'bg-green-500' : 'bg-red-500')}>
              {isSuccess ? <CheckCircle2 size={16} /> : <LockKeyhole size={16} />}
            </div>
            <div>
              <div className={cn('text-[10px] font-black uppercase tracking-[0.2em]', isSuccess ? 'text-green-200/70' : 'text-red-200/70')}>
                {isSuccess ? 'Cadastro concluido' : 'Aviso do convite'}
              </div>
              <div className="mt-1 text-sm font-bold leading-relaxed">{message}</div>
            </div>
          </motion.div>
        )}
      </Presence>
    </div>
  );
}

/**
 * Recuperacao de senha de quem trabalha no painel.
 *
 * Uma tela para os dois momentos, porque e a mesma jornada: sem token na URL
 * ela pede o e-mail; com token, ela cria a senha nova. Separar em duas rotas
 * so daria mais um caminho para alguem se perder no meio.
 */
function RecuperarSenhaPage() {
  const token = new URLSearchParams(window.location.search).get('token') || '';

  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [conferindoLink, setConferindoLink] = useState(Boolean(token));
  const [linkValido, setLinkValido] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [deuCerto, setDeuCerto] = useState(false);

  // Conferir antes de mostrar o formulario evita a pior cena: a pessoa digita
  // a senha nova duas vezes para so entao descobrir que o link venceu.
  useEffect(() => {
    if (!token) return;

    fetch(`/auth/password/reset/${token}`)
      .then(async (resposta) => {
        const dados = (await resposta.json().catch(() => ({}))) as { message?: string };
        if (!resposta.ok) throw new Error(dados.message || 'Link invalido ou expirado.');
        setLinkValido(true);
      })
      .catch((erro) => {
        setMensagem(erro instanceof Error ? erro.message : 'Link invalido ou expirado.');
      })
      .finally(() => setConferindoLink(false));
  }, [token]);

  const pedirLink = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setEnviando(true);
    setMensagem('');

    try {
      const resposta = await fetch('/auth/password/forgot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });

      const dados = (await resposta.json().catch(() => ({}))) as { message?: string };
      if (!resposta.ok) throw new Error(dados.message || 'Nao foi possivel enviar o e-mail.');

      setDeuCerto(true);
      setMensagem(dados.message || 'Se o e-mail estiver cadastrado, enviaremos as instrucoes.');
    } catch (erro) {
      setMensagem(erro instanceof Error ? erro.message : 'Nao foi possivel enviar o e-mail.');
    } finally {
      setEnviando(false);
    }
  };

  const salvarSenha = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setMensagem('');

    if (senha.length < 8) {
      setMensagem('A senha deve ter pelo menos 8 caracteres.');
      return;
    }

    if (senha !== confirmacao) {
      setMensagem('As senhas informadas nao conferem.');
      return;
    }

    setEnviando(true);

    try {
      const resposta = await fetch(`/auth/password/reset/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: senha }),
      });

      const dados = (await resposta.json().catch(() => ({}))) as { message?: string };
      if (!resposta.ok) throw new Error(dados.message || 'Nao foi possivel redefinir a senha.');

      setDeuCerto(true);
      setMensagem(dados.message || 'Senha redefinida.');
      window.setTimeout(() => {
        window.location.href = '/';
      }, 1800);
    } catch (erro) {
      setMensagem(erro instanceof Error ? erro.message : 'Nao foi possivel redefinir a senha.');
    } finally {
      setEnviando(false);
    }
  };

  const criandoSenha = Boolean(token);

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#050505] px-6 py-10 font-sans text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(255,194,0,0.12),transparent_30%),radial-gradient(circle_at_80%_10%,rgba(0,255,204,0.08),transparent_24%),linear-gradient(135deg,rgba(0,21,41,0.96),rgba(0,0,0,0.92))]" />
      <div className="absolute inset-x-0 bottom-0 h-px bg-brand-accent/30" />

      <motion.section
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass relative z-10 w-full max-w-md overflow-hidden rounded-[2.5rem] p-6 sm:p-10"
      >
        <img src={companyLogo} alt="JD Personalizacoes" className="mb-6 h-16 w-auto object-contain" />

        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-accent/15 text-brand-accent">
          <KeyRound size={24} />
        </div>

        <div className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">Acesso ao painel</div>
        <h2 className="text-3xl font-black uppercase tracking-tight">
          {criandoSenha ? 'Nova senha' : 'Recuperar senha'}
        </h2>

        {!criandoSenha && (
          <form onSubmit={pedirLink} noValidate className="mt-6 space-y-5">
            <p className="text-sm leading-relaxed text-white/45">
              Informe o e-mail da sua conta. Enviaremos um link para voce criar uma senha nova.
            </p>

            <label className="block space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-white/40">E-mail</span>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(evento) => setEmail(evento.target.value)}
                  disabled={deuCerto}
                  className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-12 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent disabled:opacity-50"
                  placeholder="seu@email.com"
                />
              </div>
            </label>

            <AdminButton type="submit" disabled={enviando || deuCerto} className="h-12 w-full disabled:cursor-not-allowed disabled:opacity-50">
              {deuCerto ? <CheckCircle2 size={16} /> : <Mail size={16} />}
              {enviando ? 'Enviando' : deuCerto ? 'E-mail enviado' : 'Enviar link'}
            </AdminButton>

            {deuCerto && (
              <p className="text-xs leading-relaxed text-white/40">
                O link vale 1 hora e so pode ser usado uma vez. Nao chegou? Confira a caixa
                de spam, ou peca para o responsavel pelo sistema gerar um link para voce.
              </p>
            )}
          </form>
        )}

        {criandoSenha && (
          <form onSubmit={salvarSenha} noValidate className="mt-6 space-y-5">
            <p className="text-sm leading-relaxed text-white/45">
              {conferindoLink
                ? 'Conferindo o link...'
                : linkValido
                  ? 'Escolha a senha que voce vai usar daqui em diante.'
                  : 'Este link nao vale mais. Peca um novo na tela de recuperacao.'}
            </p>

            {linkValido && !deuCerto && (
              <>
                <label className="block space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Nova senha</span>
                  <div className="relative">
                    <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                    <input
                      required
                      type={mostrarSenha ? 'text' : 'password'}
                      value={senha}
                      onChange={(evento) => setSenha(evento.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-12 pr-12 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                      placeholder="Pelo menos 8 caracteres"
                    />
                    <button
                      type="button"
                      onClick={() => setMostrarSenha((atual) => !atual)}
                      className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-white/35 transition hover:bg-white/5 hover:text-white"
                      aria-label={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {mostrarSenha ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </label>

                <label className="block space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Confirmar senha</span>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                    <input
                      required
                      type={mostrarSenha ? 'text' : 'password'}
                      value={confirmacao}
                      onChange={(evento) => setConfirmacao(evento.target.value)}
                      className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-12 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                      placeholder="Repita a senha"
                    />
                  </div>
                </label>
              </>
            )}

            <AdminButton
              type="submit"
              disabled={enviando || deuCerto || conferindoLink || !linkValido}
              className="h-12 w-full disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deuCerto ? <CheckCircle2 size={16} /> : <ShieldCheck size={16} />}
              {enviando ? 'Salvando' : deuCerto ? 'Senha trocada' : 'Salvar senha'}
            </AdminButton>
          </form>
        )}

        <button
          type="button"
          onClick={() => {
            window.location.href = '/';
          }}
          className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/10 text-xs font-black uppercase text-white/50 transition hover:border-white/25 hover:text-white"
        >
          <ArrowLeft size={15} />
          Voltar ao login
        </button>
      </motion.section>

      <Presence>
        {mensagem && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            className={cn(
              'fixed bottom-6 right-6 z-50 flex max-w-sm items-start gap-3 rounded-2xl p-4 pr-5 shadow-[0_20px_70px_rgba(0,0,0,0.25)] backdrop-blur-xl',
              deuCerto
                ? 'border border-green-400/25 bg-green-500/15 text-green-100'
                : 'border border-red-400/25 bg-red-500/15 text-red-100',
            )}
          >
            <div className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white', deuCerto ? 'bg-green-500' : 'bg-red-500')}>
              {deuCerto ? <CheckCircle2 size={16} /> : <LockKeyhole size={16} />}
            </div>
            <div>
              <div className={cn('text-[10px] font-black uppercase tracking-[0.2em]', deuCerto ? 'text-green-200/70' : 'text-red-200/70')}>
                {deuCerto ? 'Tudo certo' : 'Aviso'}
              </div>
              <div className="mt-1 text-sm font-bold leading-relaxed">{mensagem}</div>
            </div>
          </motion.div>
        )}
      </Presence>
    </div>
  );
}

function LoginPage({ onLogin }: { onLogin: (token: string, user?: AdminUser) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');

  const showLoginError = (text: string) => {
    setMessage(text);
    window.setTimeout(() => {
      setMessage((current) => (current === text ? '' : current));
    }, 4500);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage('');

    if (!email.trim() || !password.trim()) {
      showLoginError('Informe usuario e senha para acessar.');
      setIsSubmitting(false);
      return;
    }

    try {
      const response = await fetch('/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as LoginResponse;

      if (!response.ok || !data.token) {
        const isInvalidCredentials = response.status === 400 || response.status === 401;
        throw new Error(isInvalidCredentials ? 'Usuario ou senha incorretos.' : data.message || 'Nao foi possivel entrar.');
      }

      onLogin(data.token, data.user);
    } catch (error) {
      showLoginError(error instanceof Error ? error.message : 'Nao foi possivel entrar.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#050505] px-6 py-10 font-sans text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(255,194,0,0.12),transparent_30%),radial-gradient(circle_at_80%_10%,rgba(0,255,204,0.08),transparent_24%),linear-gradient(135deg,rgba(0,21,41,0.96),rgba(0,0,0,0.92))]" />
      <div className="absolute inset-x-0 bottom-0 h-px bg-brand-accent/30" />

      <motion.section
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass relative z-10 grid w-full max-w-5xl overflow-hidden rounded-[3rem] lg:grid-cols-[1fr_440px]"
      >
        <div className="relative hidden min-h-[560px] overflow-hidden bg-brand-bg/60 p-10 lg:block">
          <div className="absolute inset-0 opacity-20">
            <div className="absolute left-10 top-16 h-40 w-40 rounded-full border border-brand-accent/40" />
            <div className="absolute bottom-14 right-12 h-56 w-56 rounded-full border border-white/20" />
            <div className="absolute left-24 top-48 h-1 w-72 rotate-[-18deg] bg-brand-accent/50" />
          </div>
          <div className="relative flex h-full flex-col justify-between">
            <div>
              <img src={companyLogo} alt="JD Personalizacoes" className="mb-3 h-24 w-auto object-contain" />
              <div className="text-[10px] font-bold uppercase tracking-widest text-white/25">Admin Panel v2.0</div>
            </div>

            <div>
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-accent text-brand-bg">
                <ShieldCheck size={28} />
              </div>
              <h1 className="max-w-md text-3xl font-black uppercase leading-none sm:text-5xl">Acesso administrativo</h1>
              <p className="mt-5 max-w-sm text-sm leading-relaxed text-white/45">
                Entre para acompanhar vendas, produtos, pedidos e operacao interna em tempo real.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {[
                { label: 'Estoque', icon: Package },
                { label: 'Pedidos', icon: ShoppingCart },
                { label: 'Usuarios', icon: Users },
              ].map((item) => (
                <div key={item.label} className="rounded-2xl border border-white/5 bg-white/[0.03] p-4">
                  <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-xl bg-brand-accent/10 text-brand-accent">
                    <item.icon size={16} strokeWidth={2} />
                  </div>
                  <div className="text-[9px] font-black uppercase tracking-widest text-white/30">{item.label}</div>
                  <div className="mt-2 h-1.5 rounded-full bg-brand-accent/70" />
                </div>
              ))}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-6 p-6 sm:p-10">
          <div>
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-accent/15 text-brand-accent lg:hidden">
              <ShieldCheck size={24} />
            </div>
            <div className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">Login seguro</div>
            <h2 className="text-3xl font-black uppercase tracking-tight">Entrar no painel</h2>
          </div>

          <label className="block space-y-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Usuario ou email</span>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={18} />
              <input
                required
                type="text"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-12 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                placeholder="Nome do usuario"
              />
            </div>
          </label>

          <label className="block space-y-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Senha</span>
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" size={18} />
              <input
                required
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="h-12 w-full rounded-xl border border-white/10 bg-white/5 pl-12 pr-4 text-sm font-bold text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
                placeholder="Sua senha"
              />
            </div>
          </label>

          <AdminButton type="submit" disabled={isSubmitting} className="h-12 w-full disabled:cursor-not-allowed disabled:opacity-50">
            <LogIn size={16} />
            {isSubmitting ? 'Entrando' : 'Acessar painel'}
          </AdminButton>

          <button
            type="button"
            onClick={() => {
              window.location.href = '/recuperar-senha';
            }}
            className="w-full text-center text-[11px] font-black uppercase tracking-widest text-white/35 transition hover:text-brand-accent"
          >
            Esqueci minha senha
          </button>

        </form>
      </motion.section>

      <Presence>
        {message && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            className="fixed bottom-6 right-6 z-50 flex max-w-sm items-start gap-3 rounded-2xl border border-red-400/25 bg-red-500/15 p-4 pr-5 text-red-100 shadow-[0_20px_70px_rgba(239,68,68,0.25)] backdrop-blur-xl"
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-500 text-white">
              <LockKeyhole size={16} />
            </div>
            <div>
              <div className="text-[10px] font-black uppercase tracking-[0.2em] text-red-200/70">Erro no login</div>
              <div className="mt-1 text-sm font-bold leading-relaxed">{message}</div>
            </div>
          </motion.div>
        )}
      </Presence>
    </div>
  );
}

// --- Sistema em atualizacao ------------------------------------------------

type AtualizacaoEmCurso = {
  atualizando: boolean;
  situacao: string;
  passo: number;
  total: number;
  nome: string;
  percentual: number;
};

const SEM_ATUALIZACAO: AtualizacaoEmCurso = {
  atualizando: false,
  situacao: '',
  passo: 0,
  total: 0,
  nome: '',
  percentual: 0,
};

/**
 * Acompanha a atualizacao do sistema.
 *
 * Pergunta a este servidor, nao ao back-end: durante a atualizacao o back-end
 * e justamente quem esta fora do ar. Perguntar a quem nao pode responder foi o
 * que ja deixou a tela parada no mesmo passo sem nunca dizer o que houve.
 */
const useAtualizacaoDoSistema = () => {
  const [estado, setEstado] = useState<AtualizacaoEmCurso>(SEM_ATUALIZACAO);

  useEffect(() => {
    let valendo = true;
    let estavaAtualizando = false;

    const perguntar = async () => {
      try {
        const resposta = await fetch('/estado-do-sistema', { cache: 'no-store' });
        if (!resposta.ok || !valendo) return;

        const dados = (await resposta.json()) as AtualizacaoEmCurso;

        // Terminou: recarrega para o painel vir na versao nova, em vez de
        // seguir com os arquivos antigos ja carregados.
        if (estavaAtualizando && !dados.atualizando) {
          window.location.reload();
          return;
        }

        estavaAtualizando = dados.atualizando;
        setEstado(dados.atualizando ? dados : SEM_ATUALIZACAO);
      } catch {
        // Servidor reiniciando. A proxima pergunta responde.
      }
    };

    void perguntar();
    const relogio = window.setInterval(perguntar, 4000);

    return () => {
      valendo = false;
      window.clearInterval(relogio);
    };
  }, []);

  return estado;
};

/**
 * O que a equipe ve enquanto o suporte atualiza o sistema.
 *
 * Mostra o passo de verdade, nao um relogio: quem esta esperando merece saber
 * se esta no comeco ou no fim. Quem atualiza - o suporte - nao ve esta tela,
 * porque e justamente quem precisa do painel inteiro nessa hora.
 */
const TelaDeAtualizacaoDoPainel = ({ estado }: { estado: AtualizacaoEmCurso }) => (
  <div className="flex min-h-screen flex-col items-center justify-center bg-[#050505] px-6 text-center font-sans text-white">
    <div className="mb-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-brand-accent">
      <RefreshCw size={16} className="animate-spin" /> Atualizando o sistema
    </div>

    <h1 className="text-2xl font-black uppercase tracking-tight sm:text-3xl">Já voltamos</h1>

    <p className="mt-3 max-w-md text-sm font-medium leading-relaxed text-white/50">
      O suporte está instalando uma versão nova. Esta tela sai sozinha assim que terminar — não precisa recarregar
      nem sair do sistema.
    </p>

    <div className="mt-9 w-full max-w-sm">
      <div className="h-2 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-brand-accent transition-[width] duration-700 ease-out"
          style={{ width: `${Math.max(estado.percentual, 3)}%` }}
        />
      </div>

      <div className="mt-3 flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-white/35">
        <span>{estado.nome || 'Preparando'}</span>
        {estado.total > 0 && (
          <span>
            {estado.passo} de {estado.total}
          </span>
        )}
      </div>
    </div>
  </div>
);

export default function App() {
  const isInviteRoute = window.location.pathname === '/invite';
  const isRecuperarSenhaRoute = window.location.pathname === '/recuperar-senha';
  const atualizacao = useAtualizacaoDoSistema();
  const [mostrarLoginNaAtualizacao, setMostrarLoginNaAtualizacao] = useState(false);
  const [authToken, setAuthToken] = useState(() => getAuthToken());
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(() => getStoredAdminUser());
  const [isCheckingAuth, setIsCheckingAuth] = useState(() => Boolean(getAuthToken()));
  const [activeView, setActiveView] = useState('dashboard');
  const [productEditRequest, setProductEditRequest] = useState<Product | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (isInviteRoute || isRecuperarSenhaRoute) return;

    if (!authToken) {
      clearStoredAuthToken();
      setCurrentUser(null);
      setIsCheckingAuth(false);
      return;
    }

    let isCurrent = true;
    setIsCheckingAuth(true);

    fetch('/auth/me', {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    })
      .then(async (response) => {
        // Sessao recusada: ai sim e para sair.
        if (response.status === 401 || response.status === 403) {
          throw Object.assign(new Error('Token invalido ou expirado.'), { sessaoRecusada: true });
        }

        if (!response.ok) {
          // API fora do ar nao e sessao invalida. O painel devolve 502
          // enquanto o back-end reinicia - e durante uma atualizacao isso e
          // o normal, nao uma excecao. Deslogar a equipe toda por causa de
          // alguns segundos de indisponibilidade seria trocar um problema
          // curto por um transtorno longo.
          //
          // Sem usuario guardado nao da para seguir sem saber quem e: ai cai
          // no login, como antes.
          if (!getStoredAdminUser()) {
            throw Object.assign(new Error('Sem sessao guardada.'), { sessaoRecusada: true });
          }

          return;
        }

        const data = (await response.json().catch(() => ({}))) as { user?: AdminUser };
        if (data.user) {
          setCurrentUser((current) => ({ ...current, ...data.user }) as AdminUser);
          window.localStorage.setItem('admin_user', JSON.stringify(data.user));
        }
      })
      .catch((erro) => {
        if (!isCurrent) return;

        // Rede fora, servidor reiniciando: mantem a sessao. Quem nao foi
        // recusado nao precisa entrar de novo.
        if (!erro?.sessaoRecusada && getStoredAdminUser()) return;

        clearStoredAuthToken();
        setAuthToken('');
        setActiveView('dashboard');
        setProducts([]);
        setCategories([]);
        setOrders([]);
        setInvoices([]);
        setUsers([]);
        setCurrentUser(null);
      })
      .finally(() => {
        if (isCurrent) {
          setIsCheckingAuth(false);
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [authToken, isInviteRoute, isRecuperarSenhaRoute]);

  useEffect(() => {
    if (!authToken || isCheckingAuth) return;

    const requestOptions = {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    };

    const usersRequest = currentUser?.role === 'admin' ? listUsers() : Promise.resolve<AdminUser[]>([]);

    Promise.all([
      fetch('/api/products', requestOptions),
      fetch('/api/categories', requestOptions),
      fetch('/api/orders', requestOptions),
      fetch('/api/invoices', requestOptions),
      usersRequest,
    ])
      .then(async ([productsResponse, categoriesResponse, ordersResponse, invoicesResponse, listedUsers]) => {
        setProducts(await productsResponse.json());
        setCategories(await categoriesResponse.json());
        setOrders(await ordersResponse.json());
        setInvoices(await invoicesResponse.json());
        setUsers(listedUsers);
      })
      .catch((error) => {
        console.error('Nao foi possivel carregar a dashboard.', error);
      });
  }, [authToken, currentUser?.role, isCheckingAuth]);

  useEffect(() => {
    if (!currentUser || canAccessView(currentUser, activeView)) return;
    setActiveView(defaultViewFor(currentUser));
  }, [activeView, currentUser]);

  // O provedor de OAuth devolve o navegador para a raiz do painel, nao para a
  // tela de integracoes. Sem isto o lojista autorizaria e cairia na dashboard
  // sem saber se deu certo. So le o parametro: quem limpa a URL e a propria
  // tela de integracoes, depois de mostrar o resultado.
  const voltouDeOAuth = useRef(false);

  useEffect(() => {
    if (voltouDeOAuth.current || !currentUser) return;
    if (!new URLSearchParams(window.location.search).get('integracao')) return;
    if (!canAccessView(currentUser, 'integrations')) return;

    voltouDeOAuth.current = true;
    setActiveView('integrations');
  }, [currentUser]);

  const handleLogin = (token: string, user?: AdminUser) => {
    window.localStorage.setItem('token', token);
    window.localStorage.setItem('admin_auth_token', token);
    if (user) {
      window.localStorage.setItem('admin_user', JSON.stringify(user));
      setCurrentUser(user);
      setActiveView(defaultViewFor(user));
    }
    setAuthToken(token);
  };

  const handleLogout = () => {
    clearStoredAuthToken();
    setAuthToken('');
    setActiveView('dashboard');
    setProducts([]);
    setCategories([]);
    setOrders([]);
    setInvoices([]);
    setUsers([]);
    setCurrentUser(null);
  };

  // Verifica se um pedido foi faturado (statusizado como pago/enviado/entregue)
  const isBilled = (order: Order) => ['paid', 'shipped', 'delivered'].includes(order.status);

  // Apenas pedidos faturados (cancelados NÃO contam)
  const billedOrders = orders.filter(isBilled);
  const totalRevenue = billedOrders.reduce((sum, order) => sum + order.total, 0);
  const pendingOrders = orders.filter((order) => order.status === 'pending').length;
  const cancelledOrders = orders.filter((order) => order.status === 'cancelled').length;
  const lowStock = products.filter((product) => product.stock <= 15).length;

  const revenueChartData = useMemo(() => {
    const totals = new Map<string, number>();

    // Apenas pedidos faturados (pagos, enviados ou entregues)
    billedOrders.forEach((order) => {
      const date = new Date(order.createdAt);
      const key = Number.isNaN(date.getTime())
        ? 'Sem data'
        : new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(date);

      totals.set(key, (totals.get(key) || 0) + order.total);
    });

    return Array.from(totals, ([name, value]) => ({ name, value }));
  }, [billedOrders]);

  const pieData = useMemo(() => {
    const totals = products.reduce<Record<string, number>>((acc, product) => {
      acc[product.category] = (acc[product.category] || 0) + product.stock;
      return acc;
    }, {});

    return Object.entries(totals).map(([name, value]) => ({ name, value }));
  }, [products]);

  const visibleProducts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return products.slice(0, 6);

    return products
      .filter((product) =>
        [product.name, product.category, product.description].some((field) => field.toLowerCase().includes(normalizedQuery)),
      )
      .slice(0, 6);
  }, [products, query]);
  const notifications = useMemo(() => buildNotifications(products, orders), [products, orders]);
  const currentMenuLabel = menuItems.find((item) => item.id === activeView)?.label || activeView;
  const visibleActiveView = currentUser && !canAccessView(currentUser, activeView) ? defaultViewFor(currentUser) : activeView;

  // Quem tem o modulo do vendedor fica nele: o modulo e completo, nao precisa
  // alternar para o painel
  const usarModuloVendedor = temPermissao(currentUser, 'seller.module');
  const handleCategorySaved = (category: Category, mode: 'create' | 'edit') => {
    setCategories((current) => {
      const next =
        mode === 'create'
          ? [...current, category]
          : current.map((item) => (item.id === category.id ? { ...item, ...category } : item));

      return next.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    });
  };

  const handleProductSaved = (product: Product, mode: 'create' | 'edit') => {
    // Quem editou veio da lista e quer voltar para ela. Ficar na tela de
    // cadastro, agora em branco, parece que o salvo virou um produto novo.
    // Cadastrar segue como estava: quem cadastra costuma cadastrar outro.
    if (mode === 'edit') setActiveView('product-list');

    setProducts((current) => {
      const nextProducts = mode === 'create' ? [product, ...current] : current.map((item) => (item.id === product.id ? product : item));
      const counts = new Map<string, number>();

      nextProducts.forEach((item) => {
        if (item.categoryName) counts.set(item.categoryName, (counts.get(item.categoryName) || 0) + 1);
      });

      setCategories((currentCategories) => currentCategories.map((category) => ({ ...category, productCount: counts.get(category.name) || 0 })));
      return nextProducts;
    });
  };

  if (isInviteRoute) {
    return <InviteAcceptPage />;
  }

  if (isRecuperarSenhaRoute) {
    return <RecuperarSenhaPage />;
  }

  // Quem ainda nao entrou veria o login falhar sem explicacao, porque o
  // back-end esta reiniciando. O suporte precisa passar mesmo assim: e ele
  // quem esta conduzindo a atualizacao.
  if (atualizacao.atualizando && !authToken && !mostrarLoginNaAtualizacao) {
    return (
      <>
        <TelaDeAtualizacaoDoPainel estado={atualizacao} />
        <button
          type="button"
          onClick={() => setMostrarLoginNaAtualizacao(true)}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 rounded-full px-4 py-2 text-[10px] font-bold uppercase tracking-widest text-white/25 transition-colors hover:text-white/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
        >
          Entrar mesmo assim
        </button>
      </>
    );
  }

  if (!authToken) {
    return <LoginPage onLogin={handleLogin} />;
  }

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050505] font-sans text-white">
        <div className="text-xs font-black uppercase tracking-[0.2em] text-brand-accent">Validando acesso...</div>
      </div>
    );
  }

  // Com o sistema atualizando, o back-end cai no meio: cada tela mostraria um
  // erro diferente para o mesmo motivo. O suporte continua com tudo - e ele
  // quem acompanha o andamento na tela de Atualizacoes.
  if (atualizacao.atualizando && currentUser && !currentUser.isSupportMaster) {
    return <TelaDeAtualizacaoDoPainel estado={atualizacao} />;
  }

  // Quem tem o cargo de vendedor externo cai direto no modulo proprio, feito
  // para o celular. Quem tambem administra a loja alterna com o botao Painel.
  if (currentUser && usarModuloVendedor) {
    return (
      <SellerApp
        user={currentUser}
        onLogout={handleLogout}
        onUserUpdated={(atualizado) => {
          setCurrentUser((atual) => ({ ...(atual as AdminUser), ...atualizado }));
          window.localStorage.setItem('admin_user', JSON.stringify({ ...currentUser, ...atualizado }));
        }}
      />
    );
  }

  return (
    <div className="flex min-h-screen bg-[#050505] font-sans text-white">
      <AdminSidebar
        activeView={visibleActiveView}
        setView={setActiveView}
        onLogout={handleLogout}
        currentUser={currentUser}
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
      />

      <main className="flex-1 lg:ml-72">
        <header className="sticky top-0 z-50 flex min-h-20 flex-col gap-4 border-b border-white/5 bg-black/50 px-6 py-4 backdrop-blur-md lg:flex-row lg:items-center lg:justify-between lg:px-12">
          <div className="flex items-center gap-3 text-white/40">
            <button
              type="button"
              onClick={() => setIsMenuOpen(true)}
              aria-label="Abrir menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 text-white/60 transition hover:border-brand-accent/50 hover:text-brand-accent lg:hidden"
            >
              <Menu size={18} />
            </button>
            <LayoutDashboard size={18} className="hidden sm:block" />
            <ChevronRight size={14} className="hidden sm:block" />
            <span className="truncate text-sm font-bold uppercase tracking-widest text-white">{currentMenuLabel}</span>
          </div>

          <div className="flex flex-col gap-4 md:flex-row md:items-center">
            <label className="relative block w-full md:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar produto"
                className="h-10 w-full rounded-full border border-white/10 bg-white/5 pl-10 pr-4 text-xs font-bold uppercase text-white outline-none transition placeholder:text-white/20 focus:border-brand-accent"
              />
            </label>

            <div className="flex gap-2">
              <NotificationBell notifications={notifications} onOpenView={setActiveView} />
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
                title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
                className="glass rounded-full p-2 text-white/40 transition hover:text-white"
              >
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-7xl space-y-12 p-6 lg:p-12">
          {visibleActiveView === 'dashboard' ? (
            <AnimatePresence mode="wait">
              <motion.div
                key="dashboard"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className="space-y-12"
              >
                <div className="glass relative overflow-hidden rounded-[3rem] border-brand-accent/20 bg-brand-accent/[0.03] p-8 lg:p-10">
                  <div className="absolute right-12 top-1/2 hidden -translate-y-1/2 opacity-10 lg:block">
                    <Star size={200} />
                  </div>
                  <div className="relative z-10">
                    <h1 className="mb-4 text-4xl font-black uppercase">Ola, Administrador</h1>
                    <p className="mb-8 max-w-lg text-base normal-case leading-relaxed text-white/50">
                      Monitore vendas, acompanhe pedidos e veja os principais sinais da operacao em tempo real.
                    </p>
                    <div className="flex flex-wrap gap-4">
                      <AdminButton className="h-12 px-8">Assistente IA</AdminButton>
                      <AdminButton variant="outline" className="h-12 px-8" onClick={() => setActiveView('products')}>
                        Cadastrar Produtos
                      </AdminButton>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
                  <StatCard
                    title="Faturados"
                    value={String(billedOrders.length)}
                    change={String((billedOrders.length / (orders.length || 1) * 100).toFixed(0)) + '%'}
                    trend="up"
                    icon={ShoppingCart}
                  />
                  <StatCard
                    title="Receita Total"
                    value={currency.format(totalRevenue)}
                    change={String((billedOrders.length > 0 ? ((totalRevenue / (billedOrders.length)) * 100 - 100).toFixed(1) : 0)) + '%'}
                    trend="up"
                    icon={CreditCard}
                  />
                  <StatCard
                    title="Cancelados"
                    value={String(cancelledOrders)}
                    change={String((cancelledOrders / (orders.length || 1) * 100).toFixed(0)) + '%'}
                    trend={cancelledOrders > 0 ? 'down' : 'up'}
                    icon={ShoppingCart}
                  />
                  <StatCard
                    title="Alertas Estoque"
                    value={String(lowStock)}
                    change={String((lowStock > 0 ? 'critico' : 'ok'))}
                    trend={lowStock > 0 ? 'down' : 'up'}
                    icon={BarChart}
                  />
                </div>

                <div className="glass rounded-[3rem] p-6 lg:p-8">
                  <h2 className="mb-6 text-xl font-black uppercase tracking-tight">Resumo de Status dos Pedidos</h2>
                  <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
                    <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-4 text-center">
                      <div className="text-sm font-black text-emerald-300">Faturados</div>
                      <div className="mt-2 text-3xl font-black text-emerald-400">{billedOrders.length}</div>
                      <div className="mt-1 text-xs text-emerald-300/60">{currency.format(totalRevenue)}</div>
                    </div>
                    <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-4 text-center">
                      <div className="text-sm font-black text-amber-300">Pendentes</div>
                      <div className="mt-2 text-3xl font-black text-amber-400">{pendingOrders}</div>
                      <div className="mt-1 text-xs text-amber-300/60">aguardando pagamento</div>
                    </div>
                    <div className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-4 text-center">
                      <div className="text-sm font-black text-red-300">Cancelados</div>
                      <div className="mt-2 text-3xl font-black text-red-400">{cancelledOrders}</div>
                      <div className="mt-1 text-xs text-red-300/60">nao contam</div>
                    </div>
                    <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/10 px-4 py-4 text-center">
                      <div className="text-sm font-black text-cyan-300">Total</div>
                      <div className="mt-2 text-3xl font-black text-cyan-400">{orders.length}</div>
                      <div className="mt-1 text-xs text-cyan-300/60">todos os pedidos</div>
                    </div>
                  </div>
                </div>

                <div className="grid gap-8 lg:grid-cols-12">
                  <div className="glass space-y-8 rounded-[3rem] p-6 lg:col-span-8 lg:p-10">
                    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                      <h2 className="text-xl font-black uppercase tracking-tight">Faturamento Semanal (Apenas Faturados)</h2>
                      <div className="flex gap-4">
                        <div className="flex items-center gap-2 text-[10px] font-bold uppercase text-white/40">
                          <span className="h-2 w-2 rounded-full bg-brand-accent" /> Renda Total
                        </div>
                        <div className="flex items-center gap-2 text-[10px] font-bold uppercase text-white/40">
                          <span className="h-2 w-2 rounded-full bg-white/20" /> Despesas
                        </div>
                      </div>
                    </div>
                    <div className="h-[300px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={revenueChartData}>
                          <defs>
                            <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#FFC200" stopOpacity={0.3} />
                              <stop offset="95%" stopColor="#FFC200" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#666', fontSize: 10 }} dy={10} />
                          <YAxis hide />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#121212',
                              borderRadius: '16px',
                              border: '1px solid rgba(255,194,0,0.2)',
                              color: '#fff',
                            }}
                            itemStyle={{ color: '#FFC200' }}
                            formatter={(value) => currency.format(Number(value))}
                          />
                          <Area type="monotone" dataKey="value" stroke="#FFC200" fillOpacity={1} fill="url(#colorValue)" strokeWidth={3} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="grid grid-cols-3 gap-8 border-t border-white/5 pt-8">
                      <div>
                        <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-white/20">Renda Total</div>
                        <div className="text-2xl font-black">{currency.format(totalRevenue)}</div>
                      </div>
                      <div>
                        <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-white/20">Ticket Médio</div>
                        <div className="text-2xl font-black text-emerald-300">{currency.format(billedOrders.length > 0 ? totalRevenue / billedOrders.length : 0)}</div>
                      </div>
                      <div>
                        <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-white/20">Pedidos Pendentes</div>
                        <div className="text-2xl font-black text-amber-300">{pendingOrders}</div>
                      </div>
                    </div>
                  </div>

                  <div className="glass flex flex-col space-y-8 rounded-[3rem] p-6 lg:col-span-4 lg:p-10">
                    <h2 className="text-xl font-black uppercase tracking-tight">Estoque por Categoria</h2>
                    <div className="flex flex-1 items-center justify-center">
                      <ResponsiveContainer width="100%" height={240}>
                        <PieChart>
                          <Pie data={pieData} cx="50%" cy="50%" innerRadius={60} outerRadius={82} paddingAngle={8} dataKey="value">
                            {pieData.map((entry, index) => (
                              <Cell key={entry.name} fill={colors[index % colors.length]} />
                            ))}
                          </Pie>
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-4">
                      {pieData.map((item, index) => (
                        <div key={item.name} className="flex items-center justify-between text-xs font-bold uppercase">
                          <div className="flex items-center gap-3">
                            <div className="h-2 w-2 rounded-full" style={{ backgroundColor: colors[index % colors.length] }} />
                            <span className="text-white/40">{item.name}</span>
                          </div>
                          <span>{item.value} un.</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid gap-8 lg:grid-cols-12">
                  <section className="glass rounded-[3rem] p-6 lg:col-span-7 lg:p-8">
                    <h2 className="mb-6 text-xl font-black uppercase">Pedidos Recentes</h2>
                    <div className="space-y-3">
                      {orders.length === 0 ? (
                        <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-6 text-sm font-bold uppercase text-white/30">
                          Nenhum pedido registrado ainda
                        </div>
                      ) : (
                        orders.slice(0, 5).map((order) => (
                          <div key={order.id} className="grid gap-3 rounded-2xl border border-white/5 bg-white/[0.03] p-4 text-sm md:grid-cols-[1fr_auto_auto] md:items-center">
                            <div>
                              <div className="font-bold uppercase">{order.customerName}</div>
                              <div className="mt-1 text-[10px] font-bold uppercase tracking-widest text-white/30">{order.items.length} itens</div>
                            </div>
                            <div className="font-black text-brand-accent">{currency.format(order.total)}</div>
                            <div className="rounded-full border border-white/10 px-3 py-1 text-[10px] font-black uppercase text-white/40">
                              {statusLabels[order.status]}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </section>

                  <section className="glass rounded-[3rem] p-6 lg:col-span-5 lg:p-8">
                    <h2 className="mb-6 text-xl font-black uppercase">Produtos em Destaque</h2>
                    <div className="space-y-3">
                      {visibleProducts.map((product) => (
                        <div key={product.id} className="flex items-center justify-between gap-4 rounded-2xl border border-white/5 bg-white/[0.03] p-4">
                          <div>
                            <div className="text-sm font-bold uppercase">{product.name}</div>
                            <div className="mt-1 text-[10px] font-bold uppercase tracking-widest text-white/30">{product.category}</div>
                          </div>
                          <div className="text-right">
                            <div className="text-sm font-black text-brand-accent">{currency.format(product.price)}</div>
                            <div className="text-[10px] font-bold uppercase text-white/30">{product.stock} un.</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </motion.div>
            </AnimatePresence>
          ) : visibleActiveView === 'sales' ? (
            <SalesManagement
              products={products}
              orders={orders}
              currentUser={currentUser}
              onSaleRegistered={(order) => {
                setOrders((current) => [order, ...current]);
                // A venda baixa estoque: refaz a lista de produtos
                fetch('/api/products')
                  .then((response) => (response.ok ? response.json() : null))
                  .then((data) => {
                    if (Array.isArray(data)) setProducts(data);
                  })
                  .catch(() => undefined);
              }}
              onGoToProducts={() => setActiveView('products')}
            />
          ) : visibleActiveView === 'products' ? (
            <ProductManagement
              mode="register"
              products={products}
              categories={categories}
              currentUser={currentUser}
              onCategorySaved={handleCategorySaved}
              onProductSaved={handleProductSaved}
              onProductDeleted={(productId) => setProducts((current) => current.filter((product) => product.id !== productId))}
              editRequest={productEditRequest}
              onEditRequestConsumed={() => setProductEditRequest(null)}
            />
          ) : visibleActiveView === 'product-list' ? (
            <ProductManagement
              mode="list"
              products={products}
              categories={categories}
              currentUser={currentUser}
              onCategorySaved={handleCategorySaved}
              onProductSaved={handleProductSaved}
              onProductDeleted={(productId) => setProducts((current) => current.filter((product) => product.id !== productId))}
              onRequestEdit={(product) => {
                setProductEditRequest(product);
                setActiveView('products');
              }}
              onGoToRegister={() => setActiveView('products')}
            />
          ) : visibleActiveView === 'categories' ? (
            <CategoryManagement
              categories={categories}
              currentUser={currentUser}
              onCategoriesReloaded={(nextCategories) => setCategories(nextCategories)}
              onCategorySaved={handleCategorySaved}
              onCategoryDeleted={(categoryId) => setCategories((current) => current.filter((category) => category.id !== categoryId))}
            />
          ) : visibleActiveView === 'invoices' ? (
            <InvoiceManagement
              invoices={invoices}
              onInvoiceUpdated={(updatedInvoice) => setInvoices((current) => current.map((invoice) => (invoice.id === updatedInvoice.id ? updatedInvoice : invoice)))}
            />
          ) : visibleActiveView === 'users' ? (
            <UserManagement
              users={users}
              onUserUpdated={(updatedUser) => setUsers((current) => current.map((user) => (user.id === updatedUser.id ? updatedUser : user)))}
              onUserDeleted={(userId) => setUsers((current) => current.filter((user) => user.id !== userId))}
            />
          ) : visibleActiveView === 'orders' ? (
            <OrderManagement
              orders={orders}
              currentUser={currentUser}
              onOrderUpdated={(updated) =>
                setOrders((current) => current.map((order) => (order.id === updated.id ? updated : order)))
              }
              onProductsChanged={() =>
                fetch('/api/products')
                  .then((response) => (response.ok ? response.json() : null))
                  .then((data) => {
                    if (Array.isArray(data)) setProducts(data);
                  })
                  .catch(() => undefined)
              }
            />
          ) : visibleActiveView === 'updates' ? (
            <SystemUpdates />
          ) : visibleActiveView === 'customers' ? (
            <CustomerManagement currentUser={currentUser} />
          ) : visibleActiveView === 'roles' ? (
            <RoleManagement />
          ) : visibleActiveView === 'commissions' ? (
            <CommissionManagement />
          ) : visibleActiveView === 'integrations' ? (
            <IntegrationManagement />
          ) : visibleActiveView === 'taxes' ? (
            <TaxManagement categories={categories} />
          ) : visibleActiveView === 'settings' ? (
            <SettingsManagement currentUser={currentUser} products={products} categories={categories} />
          ) : (
            <ModulePlaceholder activeView={visibleActiveView} onBack={() => setActiveView(currentUser ? defaultViewFor(currentUser) : 'products')} />
          )}
        </div>
      </main>
    </div>
  );
}
