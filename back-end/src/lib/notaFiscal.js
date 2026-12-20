// Nota fiscal dos pedidos da loja, pela Spedy.
//
// Antes isto era do Asaas, que na conta da JD nao tem emissao de nota: a
// integracao existia na tela e nunca poderia funcionar. A Spedy e uma API
// fiscal de verdade - emite NF-e (produto, modelo 55), NFC-e e NFS-e - e a
// chave e o ambiente ficam em SUPORTE > Integracoes, como as demais.
//
// A emissao na Spedy e assincrona: uma resposta 2xx quer dizer que o pedido
// de emissao foi aceito, nao que a SEFAZ autorizou. Quem confirma depois e
// uma consulta pelo id devolvido (GET /v1/product-invoices/{id}).
//
// Os codigos fiscais (CFOP, CSOSN, CST de PIS e COFINS) NAO tem valor padrao
// aqui de proposito. Eles dependem do regime tributario da empresa e quem
// decide e o contador. Uma nota autorizada com codigo errado e documento
// legal errado - tem de ser cancelada ou corrigida depois. Sem eles
// preenchidos em Integracoes, a emissao recusa e diz o que falta.

const prisma = require("./prisma");
const { PROVIDERS, decryptSecret } = require("./integrations");

const PROVEDOR = "spedy_invoices";
const TEMPO_LIMITE_MS = 20000;

/** Situacoes da Spedy traduzidas para o que o pedido guarda em invoiceStatus. */
const SITUACOES = {
  created: "processing",
  enqueued: "processing",
  received: "processing",
  inContingent: "processing",
  authorized: "authorized",
  rejected: "rejected",
  denied: "rejected",
  canceled: "cancelled",
  removed: "error",
  disabled: "error",
};

/** Meio de pagamento do pedido para o enum da Spedy (SefazInvoicePaymentMethod). */
const MEIOS = {
  pix: "pix",
  boleto: "billetBanking",
  cartao: "creditCard",
};

const soDigitos = (valor) => String(valor || "").replace(/\D/g, "");
const dinheiro = (valor) => Number((Number(valor) || 0).toFixed(2));

/** Chave, endereco e ajustes da Spedy, ou o motivo de nao dar para emitir. */
async function configuracao() {
  const row = await prisma.integration.findUnique({ where: { provider: PROVEDOR } });
  const definicao = PROVIDERS[PROVEDOR];

  if (!row?.isActive) return { pronta: false, motivo: "A emissao de nota fiscal (Spedy) esta desligada em Integracoes." };

  const secret = decryptSecret(row.secret).trim();
  if (!secret) return { pronta: false, motivo: "A Spedy esta ligada, mas sem chave de API." };

  return {
    pronta: true,
    secret,
    baseUrl: definicao.baseUrl(row.environment || "sandbox"),
    settings: row.settings || {},
  };
}

/**
 * Codigos fiscais configurados em Integracoes > Spedy.
 *
 * Devolve os codigos e a lista do que falta. Nada aqui tem padrao: ver o
 * comentario no topo do arquivo.
 */
function codigosFiscais(settings) {
  const inteiro = (valor) => {
    const texto = soDigitos(valor);
    return texto ? Number(texto) : null;
  };

  const codigos = {
    naturezaDaOperacao: String(settings.operationNature || "").trim() || "Venda de mercadoria",
    cfopInterno: inteiro(settings.cfopInterno),
    cfopInterestadual: inteiro(settings.cfopInterestadual),
    csosn: inteiro(settings.icmsCsosn),
    pisCst: inteiro(settings.pisCst),
    cofinsCst: inteiro(settings.cofinsCst),
  };

  const faltando = [
    [codigos.cfopInterno, "CFOP dentro do estado"],
    [codigos.cfopInterestadual, "CFOP para outro estado"],
    [codigos.csosn, "CSOSN do ICMS"],
    [codigos.pisCst, "CST do PIS"],
    [codigos.cofinsCst, "CST da COFINS"],
  ]
    .filter(([valor]) => valor === null)
    .map(([, nome]) => nome);

  return { codigos, faltando };
}

/**
 * Campos do destinatario que a NF-e exige e o pedido precisa trazer.
 *
 * Uma nota fiscal e documento legal: sai certa ou nao sai. Emitir com o
 * endereco pela metade seria pedir rejeicao na SEFAZ - ou, pior, uma nota
 * autorizada errada, que depois tem de ser cancelada.
 */
function faltaNoPedido(order) {
  const obrigatorios = [
    ["document", "CPF ou CNPJ do cliente"],
    ["postalCode", "CEP"],
    ["street", "logradouro"],
    ["number", "numero"],
    ["district", "bairro"],
    ["city", "cidade"],
    ["uf", "UF"],
  ];

  return obrigatorios
    .filter(([campo]) => !String(order?.[campo] || "").trim())
    .map(([, nome]) => nome);
}

/** Erro da Spedy em texto legivel. O formato varia entre validacao e SEFAZ. */
function mensagemDeErro(corpo, status) {
  if (!corpo) return `A Spedy respondeu HTTP ${status}.`;
  if (typeof corpo === "string") return corpo.slice(0, 300) || `A Spedy respondeu HTTP ${status}.`;

  const lista = Array.isArray(corpo.errors)
    ? corpo.errors.map((erro) => erro?.message || erro?.description || erro).filter(Boolean)
    : corpo.errors && typeof corpo.errors === "object"
      ? Object.values(corpo.errors).flat()
      : [];

  return (
    [corpo.message || corpo.title || corpo.detail, ...lista].filter(Boolean).join(" ").slice(0, 500) ||
    `A Spedy respondeu HTTP ${status}.`
  );
}

/** Chamada a Spedy. Erro vira excecao com o texto que ela deu. */
async function request(caminho, { metodo = "GET", corpo, config } = {}) {
  const conf = config || (await configuracao());
  if (!conf.pronta) throw Object.assign(new Error(conf.motivo), { notConfigured: true });

  const resposta = await fetch(`${conf.baseUrl}${caminho}`, {
    method: metodo,
    headers: {
      "X-Api-Key": conf.secret,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });

  const texto = await resposta.text();
  let dados = null;

  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = texto;
  }

  if (!resposta.ok) {
    const detalhe = mensagemDeErro(dados, resposta.status);
    console.error(`[spedy] ERRO ${resposta.status} em ${metodo} ${caminho}:`, detalhe);
    throw Object.assign(new Error(detalhe), { status: resposta.status });
  }

  return dados;
}

/** Nota da Spedy no formato que o pedido usa. */
function resumoDaNota(dados, config) {
  const id = dados?.id || "";
  const status = SITUACOES[dados?.status] || "processing";
  const detalhe = dados?.processingDetail || {};

  return {
    invoiceId: id,
    status,
    statusSpedy: dados?.status || "",
    // O PDF da Spedy e publico pelo id (nao pede a chave). So vira link do
    // pedido depois de autorizada: antes disso nao e nota, e rascunho.
    invoiceUrl: id && status === "authorized" ? `${config.baseUrl}/v1/product-invoices/${id}/pdf` : "",
    numero: dados?.number ?? null,
    serie: dados?.series ?? null,
    chave: dados?.accessKey || "",
    // Em rejeicao, e aqui que vem o motivo da SEFAZ (ou da pre-validacao da
    // Spedy, quando o codigo comeca com SPD).
    mensagem: [detalhe.code, detalhe.message].filter(Boolean).join(" - "),
  };
}

/**
 * Corpo da NF-e (POST /v1/product-invoices) a partir do pedido da loja.
 *
 * NCM, CEST e origem vem do cadastro do produto no sistema interno - o
 * pedido da loja so guarda o que o cliente viu.
 */
async function montarNota(order, { codigos, integrationId }) {
  const empresa = await prisma.companyConfig.findFirst({ orderBy: { createdAt: "desc" } }).catch(() => null);
  const ufEmpresa = String(empresa?.uf || "").trim().toUpperCase();
  const ufCliente = String(order.uf || "").trim().toUpperCase();

  if (!ufEmpresa) {
    throw Object.assign(new Error("Preencha a UF no cadastro da empresa: sem ela nao da para escolher o CFOP."), {
      notConfigured: true,
    });
  }

  const dentroDoEstado = ufEmpresa === ufCliente;
  const cfop = dentroDoEstado ? codigos.cfopInterno : codigos.cfopInterestadual;

  const itensDoPedido = (Array.isArray(order.items) ? order.items : []).filter(
    (item) => item?.productId && Number(item?.quantity) > 0,
  );

  if (itensDoPedido.length === 0) throw new Error("O pedido nao tem itens para a nota.");

  const ids = [...new Set(itensDoPedido.map((item) => String(item.productId)))];
  const produtos = await prisma.product.findMany({
    where: { id: { in: ids } },
    select: { id: true, sku: true, name: true, ncm: true, cest: true, origin: true, unit: true },
  });
  const porId = new Map(produtos.map((produto) => [produto.id, produto]));

  const semCadastro = itensDoPedido.filter((item) => !porId.get(String(item.productId))).map((item) => item.name);
  if (semCadastro.length > 0) {
    throw new Error(`Produto(s) sem cadastro no sistema: ${semCadastro.join(", ")}.`);
  }

  const semNcm = produtos.filter((produto) => soDigitos(produto.ncm).length !== 8).map((produto) => produto.name);
  if (semNcm.length > 0) {
    throw Object.assign(new Error(`Produto(s) sem NCM valido no cadastro: ${semNcm.join(", ")}.`), {
      notConfigured: true,
    });
  }

  const itens = itensDoPedido.map((item) => {
    const produto = porId.get(String(item.productId));
    const quantidade = Number(item.quantity);
    // lineTotal ja inclui a gravacao: a personalizacao e parte do produto
    // vendido, nao um servico a parte.
    const total = dinheiro(item.lineTotal ?? Number(item.unitPrice) * quantidade);
    const unitario = Number((total / quantidade).toFixed(6));
    const descricao = [produto.name, item.variantLabel].filter(Boolean).join(" - ").slice(0, 120);
    const unidade = String(produto.unit || "UN").trim().toUpperCase() || "UN";

    return {
      code: String(produto.sku || produto.id).slice(0, 60),
      description: descricao,
      ncm: soDigitos(produto.ncm),
      cest: soDigitos(produto.cest) || undefined,
      cfop,
      unit: unidade,
      quantity: quantidade,
      unitAmount: unitario,
      totalAmount: total,
      // Item sem produto cadastrado na Spedy precisa do trio tributavel.
      unitTax: unidade,
      quantityTax: quantidade,
      unitTaxAmount: unitario,
      taxes: {
        icms: { origin: Number(soDigitos(produto.origin) || 0), csosn: codigos.csosn },
        pis: { cst: codigos.pisCst },
        cofins: { cst: codigos.cofinsCst },
      },
    };
  });

  // O frete cobrado do cliente entra na nota, rateado pelos itens pelo valor
  // (vFrete por item, como a SEFAZ soma). O resto do arredondamento vai no
  // ultimo item para a soma bater com o que foi cobrado.
  const frete = order.deliveryMethod === "pickup" ? 0 : dinheiro(order.shippingPrice);
  const somaDosItens = dinheiro(itens.reduce((soma, item) => soma + item.totalAmount, 0));

  if (frete > 0 && somaDosItens > 0) {
    let distribuido = 0;

    itens.forEach((item, indice) => {
      const parte =
        indice === itens.length - 1
          ? dinheiro(frete - distribuido)
          : dinheiro((frete * item.totalAmount) / somaDosItens);
      item.freightAmount = parte;
      distribuido = dinheiro(distribuido + parte);
    });
  }

  const totalDaNota = dinheiro(somaDosItens + frete);
  const documento = soDigitos(order.document);

  return {
    integrationId,
    operationNature: codigos.naturezaDaOperacao,
    // Venda pela loja: o comprador e consumidor final e nao contribuinte do
    // ICMS (o checkout nao pede inscricao estadual).
    isFinalCustomer: true,
    destination: dentroDoEstado ? "internal" : "interstate",
    presenceType: "internet",
    sendEmailToCustomer: false,
    receiver: {
      name: String(order.customerName || "").trim().slice(0, 60),
      federalTaxNumber: documento,
      stateTaxNumberIndicator: "nonTaxPayer",
      email: order.customerEmail || undefined,
      phoneNumber: soDigitos(order.phone).slice(0, 14) || undefined,
      address: {
        street: String(order.street).trim().slice(0, 100),
        number: String(order.number).trim().slice(0, 10),
        additionalInformation: String(order.complement || "").trim().slice(0, 150) || undefined,
        district: String(order.district).trim().slice(0, 100),
        postalCode: soDigitos(order.postalCode).slice(0, 8),
        city: { name: String(order.city).trim(), state: ufCliente },
        country: "BRA",
      },
    },
    transport: { freightModality: frete > 0 ? "byIssuer" : "free" },
    payments: [{ method: MEIOS[String(order.paymentMethod || "").toLowerCase()] || "other", amount: totalDaNota }],
    items: itens,
  };
}

/**
 * Emite (ou reemite) a nota do pedido.
 *
 * Levanta erro com `notConfigured` quando falta configuracao ou dado: o fluxo
 * do pedido trata isso como pendente, nao como falha - o pedido segue vivo e
 * a nota sai quando o que falta chegar.
 *
 * `integrationId` e a chave de idempotencia da Spedy: reenviar com a mesma
 * atualiza a nota em vez de criar outra (e e assim que se corrige uma
 * rejeitada). So uma nota CANCELADA pede chave nova.
 */
async function emitirNota(order, { novaChave = false } = {}) {
  const config = await configuracao();
  if (!config.pronta) throw Object.assign(new Error(config.motivo), { notConfigured: true });

  const faltando = faltaNoPedido(order);

  if (faltando.length > 0) {
    throw Object.assign(
      new Error(`O pedido nao tem ${faltando.join(", ")} - a nota nao pode ser emitida sem isso.`),
      { notConfigured: true, faltaEndereco: true },
    );
  }

  const { codigos, faltando: faltamCodigos } = codigosFiscais(config.settings);

  if (faltamCodigos.length > 0) {
    throw Object.assign(
      new Error(
        `Faltam os codigos fiscais da Spedy em Integracoes: ${faltamCodigos.join(", ")}. ` +
          "Peca ao contador - eles dependem do regime tributario da empresa.",
      ),
      { notConfigured: true },
    );
  }

  const referencia = String(order.reference || order.id);
  const integrationId = (novaChave ? `${referencia}-${Date.now().toString(36)}` : referencia).slice(0, 36);

  const corpo = await montarNota(order, { codigos, integrationId });

  console.log(`[spedy] emitindo nota do pedido ${referencia} (integrationId ${integrationId})`);

  const dados = await request("/v1/product-invoices", { metodo: "POST", corpo, config });
  const nota = resumoDaNota(dados, config);

  console.log(`[spedy] pedido ${referencia}: nota ${nota.invoiceId} ${nota.statusSpedy}`, nota.mensagem || "");

  return nota;
}

/** Situacao atual da nota na Spedy. */
async function consultarNota(invoiceId) {
  const config = await configuracao();
  const dados = await request(`/v1/product-invoices/${encodeURIComponent(invoiceId)}`, { config });

  return resumoDaNota(dados, config);
}

/**
 * Pede o cancelamento da nota. Assincrono como a emissao: a resposta costuma
 * voltar ainda em processamento, e o "canceled" chega na consulta seguinte.
 */
async function cancelarNota(invoiceId, motivo) {
  const config = await configuracao();
  const dados = await request(`/v1/product-invoices/${encodeURIComponent(invoiceId)}`, {
    metodo: "DELETE",
    corpo: { reason: String(motivo).trim().slice(0, 255) },
    config,
  });

  return resumoDaNota(dados, config);
}

/** PDF (DANFE) ou XML da nota, para o painel entregar ao lojista. */
async function baixarNota(invoiceId, formato = "pdf") {
  const config = await configuracao();
  if (!config.pronta) throw Object.assign(new Error(config.motivo), { notConfigured: true });

  const tipo = formato === "xml" ? "xml" : "pdf";
  const resposta = await fetch(`${config.baseUrl}/v1/product-invoices/${encodeURIComponent(invoiceId)}/${tipo}`, {
    headers: { "X-Api-Key": config.secret },
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });

  if (!resposta.ok) {
    const corpo = await resposta.text().catch(() => "");
    throw Object.assign(new Error(mensagemDeErro(corpo, resposta.status)), { status: resposta.status });
  }

  return {
    conteudo: Buffer.from(await resposta.arrayBuffer()),
    tipo: resposta.headers.get("content-type") || (tipo === "xml" ? "application/xml" : "application/pdf"),
    extensao: tipo,
  };
}

module.exports = {
  PROVEDOR,
  SITUACOES,
  baixarNota,
  cancelarNota,
  codigosFiscais,
  configuracao,
  consultarNota,
  emitirNota,
  faltaNoPedido,
  montarNota,
};
