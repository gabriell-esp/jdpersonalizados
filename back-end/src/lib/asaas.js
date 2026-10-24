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
 * Gera a cobranca do pedido. Devolve o id e a pagina de pagamento, que serve
 * para PIX, boleto e cartao.
 */
async function createCharge(order) {
  const customerId = await ensureCustomer(order);
  const vencimento = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const { data } = await asaasRequest("asaas_payments", "/payments", {
    method: "POST",
    body: {
      customer: customerId,
      billingType: "UNDEFINED",
      value: Number(order.total),
      dueDate: vencimento,
      description: `Pedido ${order.reference}`,
      externalReference: order.reference,
    },
  });

  return {
    paymentId: data.id,
    paymentUrl: data.invoiceUrl || data.bankSlipUrl || "",
    status: data.status,
  };
}

async function getCharge(paymentId) {
  const { data } = await asaasRequest("asaas_payments", `/payments/${paymentId}`);
  return data;
}

/** Emite a nota fiscal de servico do pedido. */
async function emitInvoice(order) {
  // Os dados do servico municipal vem da tela de integracoes e precisam estar
  // em maos antes de montar o corpo da requisicao.
  const config = await loadProvider("asaas_invoices");
  if (!config.ready) throw Object.assign(new Error(config.reason), { notConfigured: true });

  const { data } = await asaasRequest("asaas_invoices", "/invoices", {
    method: "POST",
    body: {
      payment: order.paymentId,
      serviceDescription: `Pedido ${order.reference} - produtos personalizados`,
      observations: order.notes || undefined,
      value: Number(order.total),
      deductions: 0,
      effectiveDate: new Date().toISOString().slice(0, 10),
      municipalServiceCode: config.settings.municipalServiceCode || undefined,
      municipalServiceName: config.settings.municipalServiceName || undefined,
    },
  });

  return { invoiceId: data.id, invoiceUrl: data.pdfUrl || data.xmlUrl || "", status: data.status };
}

module.exports = { createCharge, emitInvoice, getCharge };
