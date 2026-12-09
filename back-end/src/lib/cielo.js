// Cielo e-Commerce, API 3.0.
//
// Conversa com a Cielo usando as credenciais guardadas (e cifradas) na area de
// integracoes do suporte. Nada de chave em codigo ou em variavel de ambiente.
//
// Duas coisas desta API moldam o arquivo inteiro:
//
//   1. Sao DOIS enderecos. Criar, capturar e cancelar vao para o host
//      transacional; consultar vai para o de consulta. Mandar a consulta para
//      o host errado responde erro sem explicar o motivo.
//
//   2. O valor vai em CENTAVOS, inteiro. Um real a mais ou a menos aqui e
//      cobranca errada no cartao de alguem, entao a conversao acontece num
//      lugar so (`emCentavos`) e nunca na mao, espalhada pelo codigo.
//
// O cartao de credito NAO esta aqui de proposito: receber numero de cartao no
// nosso servidor coloca a loja inteira no escopo do PCI-DSS. Para cartao, o
// caminho e o Cartao Protegido / Silent Order Post da propria Cielo, em que o
// dado vai do navegador direto para eles e o servidor so recebe um token.

const prisma = require("./prisma");
const { PROVIDERS, decryptSecret } = require("./integrations");

const PROVEDOR = "cielo_payments";
const TEMPO_LIMITE_MS = 20000;

/**
 * Situacoes que a Cielo devolve, traduzidas para o que o sistema usa.
 *
 * A lista deles mistura o ciclo do cartao com o do boleto. Para o pedido so
 * importa se esta esperando, pago ou morto.
 */
const SITUACOES = {
  0: "pending", // NotFinished
  1: "pending", // Authorized (cartao autorizado; boleto registrado)
  2: "paid", // PaymentConfirmed
  3: "failed", // Denied
  10: "cancelled", // Voided
  11: "cancelled", // Refunded
  12: "pending", // Pending (PIX gerado, aguardando)
  13: "failed", // Aborted
  20: "pending", // Scheduled
};

/** Reais para centavos, sem o arredondamento errado do ponto flutuante. */
function emCentavos(valor) {
  const numero = Number(valor);
  if (!Number.isFinite(numero) || numero < 0) throw new Error("Valor invalido para a cobranca.");

  return Math.round(numero * 100);
}

/** So letras e digitos, que e o que a Cielo aceita no MerchantOrderId. */
function referenciaLimpa(valor) {
  const limpo = String(valor || "").replace(/[^a-zA-Z0-9]/g, "");

  // Ate 20 caracteres: acima disso a Cielo troca por um id dela e a
  // conciliacao pelo nosso numero deixa de funcionar.
  return limpo.slice(0, 20) || `pedido${Date.now()}`.slice(0, 20);
}

/** Nome que a Cielo aceita: so letras e espaco. */
function nomeLimpo(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z ]/g, "")
    .trim()
    .slice(0, 120);
}

const soDigitos = (valor) => String(valor || "").replace(/\D/g, "");

async function configuracao() {
  const row = await prisma.integration.findUnique({ where: { provider: PROVEDOR } });
  const definicao = PROVIDERS[PROVEDOR];
  const secret = decryptSecret(row?.secret);
  const settings = row?.settings || {};

  if (!row?.isActive) return { ready: false, reason: "A integracao da Cielo esta inativa." };
  if (!secret) return { ready: false, reason: "A Cielo esta sem o MerchantKey." };
  if (!settings.merchantId) return { ready: false, reason: "A Cielo esta sem o MerchantId." };

  const ambiente = row.environment || "sandbox";

  return {
    ready: true,
    merchantId: String(settings.merchantId).trim(),
    merchantKey: secret,
    base: definicao.baseUrl(ambiente),
    query: definicao.queryUrl(ambiente),
    settings,
    ambiente,
  };
}

const configurada = async () => (await configuracao()).ready;

/**
 * Chamada a Cielo. `leitura: true` manda para o host de consulta.
 *
 * Erro vira excecao com o texto que a Cielo deu - a resposta de erro vem como
 * lista de { Code, Message }, e e esse Message que diz o que fazer.
 */
async function request(caminho, { metodo = "GET", corpo, leitura = false } = {}) {
  const config = await configuracao();
  if (!config.ready) throw Object.assign(new Error(config.reason), { notConfigured: true });

  const base = leitura ? config.query : config.base;

  const resposta = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: {
      MerchantId: config.merchantId,
      MerchantKey: config.merchantKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });

  const texto = await resposta.text();
  const dados = texto ? JSON.parse(texto) : null;

  if (!resposta.ok) {
    const primeiro = Array.isArray(dados) ? dados[0] : dados;
    const detalhe = primeiro?.Message || primeiro?.message || `Cielo respondeu HTTP ${resposta.status}`;

    throw Object.assign(new Error(detalhe), { status: resposta.status, codigo: primeiro?.Code });
  }

  return dados;
}

/** O bloco Customer, montado do pedido. A Cielo recusa sem ele. */
function compradorDoPedido(pedido) {
  const documento = soDigitos(pedido.document);

  const comprador = {
    Name: nomeLimpo(pedido.customerName) || "Cliente",
    Identity: documento || undefined,
    IdentityType: documento.length > 11 ? "CNPJ" : "CPF",
    Email: pedido.customerEmail || undefined,
  };

  // Endereco so quando ha: no boleto a Cielo exige, e um endereco pela metade
  // e recusado com erro de campo, nao com erro de endereco.
  if (pedido.postalCode && pedido.street && pedido.number) {
    comprador.Address = {
      Street: String(pedido.street).slice(0, 255),
      Number: String(pedido.number).slice(0, 15),
      Complement: String(pedido.complement || "").slice(0, 50),
      ZipCode: soDigitos(pedido.postalCode).slice(0, 8),
      District: String(pedido.district || "").slice(0, 50),
      City: String(pedido.city || "").slice(0, 50),
      State: String(pedido.uf || "").slice(0, 2),
      Country: "BRA",
    };
  }

  return comprador;
}

/**
 * Gera um boleto.
 *
 * O banco vem da configuracao: Bradesco2 ou BancoDoBrasil3. Sem ele a Cielo
 * nao sabe qual boleto emitir, e o erro que devolve nao diz isso.
 */
async function criarBoleto(pedido, { diasParaVencer = 5 } = {}) {
  const config = await configuracao();
  if (!config.ready) throw Object.assign(new Error(config.reason), { notConfigured: true });

  const vencimento = new Date(Date.now() + diasParaVencer * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const dados = await request("/1/sales/", {
    metodo: "POST",
    corpo: {
      MerchantOrderId: referenciaLimpa(pedido.reference),
      Customer: compradorDoPedido(pedido),
      Payment: {
        Type: "Boleto",
        Amount: emCentavos(pedido.total),
        Provider: String(config.settings.boletoProvider || "Bradesco2").trim(),
        Assignor: nomeLimpo(config.settings.assignor) || undefined,
        ExpirationDate: vencimento,
        Demonstrative: `Pedido ${referenciaLimpa(pedido.reference)}`.slice(0, 255),
        Instructions: "Aceitar somente ate o vencimento.",
      },
    },
  });

  const pagamento = dados?.Payment || {};

  return {
    paymentId: pagamento.PaymentId || "",
    // No boleto a Url e o documento em si, que e o que o cliente abre.
    paymentUrl: pagamento.Url || "",
    linhaDigitavel: pagamento.DigitableLine || "",
    codigoDeBarras: pagamento.BarCodeNumber || "",
    status: SITUACOES[pagamento.Status] || "pending",
    statusCielo: pagamento.Status,
    vencimento,
  };
}

/**
 * Gera um PIX.
 *
 * Volta o copia-e-cola e a imagem do QR em base64. No sandbox a situacao fica
 * sempre pendente (12): a Cielo nao simula o pagamento de PIX.
 */
async function criarPix(pedido) {
  const dados = await request("/1/sales/", {
    metodo: "POST",
    corpo: {
      MerchantOrderId: referenciaLimpa(pedido.reference),
      Customer: compradorDoPedido(pedido),
      Payment: { Type: "Pix", Amount: emCentavos(pedido.total) },
    },
  });

  const pagamento = dados?.Payment || {};

  return {
    paymentId: pagamento.PaymentId || "",
    // O PIX nao tem pagina: o que o cliente usa e o copia-e-cola e a imagem.
    paymentUrl: "",
    copiaECola: pagamento.QrCodeString || "",
    // QrCodeBase64Image, com C maiusculo em "Code": a documentacao escreve
    // "QrcodeBase64Image" e o campo nunca chegava. Conferido contra a
    // resposta real do sandbox.
    qrCodeBase64: pagamento.QrCodeBase64Image || "",
    status: SITUACOES[pagamento.Status] || "pending",
    statusCielo: pagamento.Status,
  };
}

/** Situacao de uma cobranca. Vai para o host de CONSULTA. */
async function consultar(paymentId) {
  const dados = await request(`/1/sales/${encodeURIComponent(paymentId)}`, { leitura: true });
  const pagamento = dados?.Payment || {};

  return {
    paymentId: pagamento.PaymentId || paymentId,
    status: SITUACOES[pagamento.Status] || "pending",
    statusCielo: pagamento.Status,
    pagoEm: pagamento.CapturedDate || null,
    valor: Number(pagamento.Amount || 0) / 100,
    reference: dados?.MerchantOrderId || "",
  };
}

/** Cancela (ou estorna) uma cobranca. Valor em reais; vazio cancela tudo. */
async function cancelar(paymentId, valor) {
  const parametro = valor === undefined ? "" : `?amount=${emCentavos(valor)}`;
  const dados = await request(`/1/sales/${encodeURIComponent(paymentId)}/void${parametro}`, {
    metodo: "PUT",
  });

  const pagamento = dados?.Payment || {};

  return { status: SITUACOES[pagamento.Status] || "cancelled", statusCielo: pagamento.Status };
}

module.exports = {
  PROVEDOR,
  SITUACOES,
  cancelar,
  configurada,
  configuracao,
  consultar,
  criarBoleto,
  criarPix,
  emCentavos,
  referenciaLimpa,
};
