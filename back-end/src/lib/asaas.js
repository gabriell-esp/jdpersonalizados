const prisma = require("./prisma");
const { PROVIDERS, decryptSecret } = require("./integrations");

// Conversa com a Asaas usando a credencial guardada (e cifrada) na area de
// integracoes do suporte. Nada de chave em codigo ou em variavel de ambiente.

async function loadProvider(provider) {
  const row = await prisma.integration.findUnique({ where: { provider } });
  const definition = PROVIDERS[provider];

  let secret = decryptSecret(row?.secret);

  // A nota fiscal usa a chave da conta de pagamentos quando nao tem a propria
  if (!secret && definition.inheritsFrom) {
    const parent = await prisma.integration.findUnique({ where: { provider: definition.inheritsFrom } });
    secret = decryptSecret(parent?.secret);
  }

  if (!row?.isActive) return { ready: false, reason: `Integracao ${definition.label} esta inativa.` };
  if (!secret) return { ready: false, reason: `Integracao ${definition.label} sem credencial.` };

  return {
    ready: true,
    secret,
    baseUrl: definition.baseUrl(row.environment || "sandbox"),
    settings: row.settings || {},
  };
}

async function asaasRequest(provider, path, options = {}) {
  const config = await loadProvider(provider);
  if (!config.ready) throw Object.assign(new Error(config.reason), { notConfigured: true });

  const response = await fetch(`${config.baseUrl}${path}`, {
    method: options.method || "GET",
    headers: {
      access_token: config.secret,
      accept: "application/json",
      ...(options.body ? { "content-type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(20000),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data?.errors?.[0]?.description || `Asaas respondeu HTTP ${response.status}`);
  }

  return { data, settings: config.settings };
}

function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

/** Cria (ou reaproveita) o cliente na Asaas a partir dos dados do pedido. */
async function ensureCustomer(order) {
  const document = onlyDigits(order.document);

  if (document) {
    const { data } = await asaasRequest("asaas_payments", `/customers?cpfCnpj=${document}`);
    if (data?.data?.length > 0) return data.data[0].id;
  }

  const { data } = await asaasRequest("asaas_payments", "/customers", {
    method: "POST",
    body: {
      name: order.customerName,
      cpfCnpj: document || undefined,
      email: order.customerEmail || undefined,
      mobilePhone: onlyDigits(order.phone) || undefined,
      notificationDisabled: true,
    },
  });

  return data.id;
}

/**
 * Gera a cobranca do pedido.
 *
 * Por padrao a cobranca e aberta (UNDEFINED): o comprador escolhe entre PIX,
 * boleto e cartao na pagina. Quando a venda ja foi fechada no boleto - o
 * vendedor combinou assim com o cliente -, vale pedir BOLETO mesmo, para o
 * link abrir direto no documento com codigo de barras em vez de devolver o
 * cliente a uma escolha que ele ja fez.
 *
 * O `diasParaVencer` muda o vencimento: tres dias serve para a loja, mas uma
 * venda da rua costuma combinar prazo maior.
 */
async function createCharge(order, { billingType = "UNDEFINED", diasParaVencer = 3 } = {}) {
  const customerId = await ensureCustomer(order);
  const vencimento = new Date(Date.now() + diasParaVencer * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const { data } = await asaasRequest("asaas_payments", "/payments", {
    method: "POST",
    body: {
      customer: customerId,
      billingType,
      value: Number(order.total),
      dueDate: vencimento,
      description: `Pedido ${order.reference}`,
      externalReference: order.reference,
    },
  });

  return {
    paymentId: data.id,
    // No boleto o bankSlipUrl e o documento em si; a invoiceUrl e a pagina
    // da cobranca. Para quem vai pagar no banco, o documento vem primeiro.
    paymentUrl:
      billingType === "BOLETO"
        ? data.bankSlipUrl || data.invoiceUrl || ""
        : data.invoiceUrl || data.bankSlipUrl || "",
    status: data.status,
    vencimento,
  };
}

async function getCharge(paymentId) {
  const { data } = await asaasRequest("asaas_payments", `/payments/${paymentId}`);
  return data;
}

// A emissao de nota saiu daqui: a conta Asaas nao tem esse recurso, entao a
// integracao nunca poderia funcionar. Quem emite agora e a Spedy, em
// lib/notaFiscal.js.

module.exports = { createCharge, getCharge };
