// Permissoes do painel.
//
// Cada modulo da tela tem uma chave aqui. O cargo guarda uma lista dessas
// chaves e o painel decide o que mostrar a partir dela.
//
// Tributacao e integracoes NAO estao nesta lista de proposito: sao exclusivas
// do login master de suporte e nao podem ser concedidas por cargo nenhum.

const PERMISSIONS = [
  {
    key: "dashboard.view",
    label: "Ver o painel inicial",
    group: "Visao geral",
    description: "Numeros de vendas, pedidos e estoque na tela inicial.",
  },
  {
    key: "sales.create",
    label: "Registrar vendas (PDV)",
    group: "Vendas",
    description: "Lancar venda direta, com cliente, itens e forma de pagamento.",
  },
  {
    key: "seller.module",
    label: "Usar o modulo do vendedor",
    group: "Vendas",
    description: "Catalogo para mostrar ao cliente, PDV e acompanhamento da propria comissao.",
  },
  {
    key: "orders.view",
    label: "Ver pedidos",
    group: "Vendas",
    description: "Lista de pedidos da loja e das vendas diretas.",
  },
  {
    key: "orders.manage",
    label: "Mudar status de pedidos",
    group: "Vendas",
    description: "Avancar ou cancelar pedidos.",
  },
  {
    key: "products.create",
    label: "Cadastrar produtos",
    group: "Catalogo",
    description: "Criar e editar produtos, precos e variacoes.",
  },
  {
    key: "products.view",
    label: "Ver a lista de produtos",
    group: "Catalogo",
    description: "Consultar o catalogo e o estoque.",
  },
  {
    key: "categories.manage",
    label: "Gerenciar categorias",
    group: "Catalogo",
    description: "Criar, renomear e organizar categorias.",
  },
  {
    key: "invoices.view",
    label: "Ver notas fiscais",
    group: "Financeiro",
    description: "Consultar as notas emitidas.",
  },
  {
    key: "commissions.viewAll",
    label: "Ver a comissao de todos",
    group: "Financeiro",
    description: "Acompanhar quanto cada vendedor tem a receber. Sem isso, a pessoa so ve a propria.",
  },
  {
    key: "reports.view",
    label: "Ver relatorios",
    group: "Financeiro",
    description: "Relatorios de venda e faturamento.",
  },
  {
    key: "users.manage",
    label: "Gerenciar usuarios",
    group: "Administracao",
    description: "Convidar pessoas, trocar cargo e definir comissao.",
  },
  {
    key: "roles.manage",
    label: "Gerenciar cargos",
    group: "Administracao",
    description: "Criar cargos e escolher o que cada um pode fazer.",
  },
  {
    key: "settings.manage",
    label: "Configuracoes da loja",
    group: "Administracao",
    description: "Dados da empresa, e-mail e marketing.",
  },
];

const PERMISSION_KEYS = PERMISSIONS.map((item) => item.key);

/** Administrador da loja: tudo, menos o que e exclusivo do suporte. */
const ADMIN_PERMISSIONS = PERMISSION_KEYS.filter((key) => key !== "seller.module");

/** Vendedor externo: o modulo proprio e o que ele precisa para vender. */
const SELLER_PERMISSIONS = [
  "seller.module",
  "sales.create",
  "products.view",
  "orders.view",
];

/**
 * Permissoes que exigem o nivel administrativo nas rotas antigas do sistema,
 * que ainda olham para "admin"/"seller".
 *
 * O nivel e deduzido daqui em vez de ser perguntado ao lojista: marcar
 * "gerenciar usuarios" e esquecer de trocar o nivel deixaria o cargo com uma
 * permissao que nao funciona na pratica.
 */
const PERMISSOES_ADMINISTRATIVAS = [
  "users.manage",
  "roles.manage",
  "settings.manage",
  "products.create",
  "categories.manage",
  "invoices.view",
  "reports.view",
  "commissions.viewAll",
];

function baseRoleFor(permissions) {
  const lista = sanitizePermissions(permissions);
  return lista.some((key) => PERMISSOES_ADMINISTRATIVAS.includes(key)) ? "admin" : "seller";
}

/** Descarta chave que nao existe - inclusive as do suporte, se alguem tentar. */
function sanitizePermissions(lista) {
  if (!Array.isArray(lista)) return [];
  return [...new Set(lista.map(String).filter((key) => PERMISSION_KEYS.includes(key)))];
}

/**
 * Permissoes efetivas de quem esta logado.
 * O master de suporte e o admin sem cargo mantem o acesso de sempre, para
 * ninguem ficar trancado para fora depois da atualizacao.
 */
function effectivePermissions(user) {
  if (!user) return [];
  // O suporte enxerga o painel como administrador. O modulo do vendedor fica
  // de fora de proposito: quem tem essa chave fica preso dentro dele.
  if (user.supportMaster) return [...ADMIN_PERMISSIONS];

  const doCargo = sanitizePermissions(user.cargo?.permissions);
  if (doCargo.length > 0) return doCargo;

  if (user.role === "admin") return [...ADMIN_PERMISSIONS];
  if (user.role === "seller") return [...SELLER_PERMISSIONS];
  return [];
}

function slugify(texto) {
  return String(texto)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

module.exports = {
  ADMIN_PERMISSIONS,
  baseRoleFor,
  PERMISSIONS,
  PERMISSION_KEYS,
  SELLER_PERMISSIONS,
  effectivePermissions,
  sanitizePermissions,
  slugify,
};
