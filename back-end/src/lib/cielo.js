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
    merchantKey: String(secret || "").trim(),
    base: definicao.baseUrl(ambiente),
    query: definicao.queryUrl(ambiente),
    // Par do Silent Order Post (cartao). E OUTRO par de chaves, separado do
    // MerchantId/MerchantKey, gerado no microsservico do Site Cielo. Quem
    // so usa PIX e boleto nunca preenche isto, e o cartao fica desligado.
    sopClientId: String(settings.sopClientId || "").trim(),
    sopClientSecret: String(decryptSecret(row?.extraSecret) || "").trim(),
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

    console.error(`[cielo] ERRO ${resposta.status} em ${metodo} ${caminho}:`, detalhe);
    console.error("[cielo] Resposta completa:", JSON.stringify(dados, null, 2));

    throw Object.assign(new Error(detalhe), { status: resposta.status, codigo: primeiro?.Code });
  }

  return dados;
}

/**
 * Endereco da loja, para quando o pedido nao tem um.
 *
 * Retirada no balcao nao pede endereco ao cliente - e o boleto da Cielo exige
 * um, senao recusa a cobranca inteira. O endereco do cadastro da empresa
 * resolve: num pedido de retirada, a loja e mesmo onde a compra acontece.
 */
async function enderecoDaLoja() {
  const empresa = await prisma.companyConfig
    .findFirst({ orderBy: { createdAt: "desc" } })
    .catch(() => null);

  if (!empresa?.cep || !empresa?.address) return null;

  return {
    Street: String(empresa.address).slice(0, 255),
    // Endereco sem numero e comum, e o boleto nao pode cair por isso.
    Number: String(empresa.number || "S/N").slice(0, 15),
    Complement: String(empresa.complement || "").slice(0, 50),
    ZipCode: soDigitos(empresa.cep).slice(0, 8),
    District: String(empresa.district || "").slice(0, 50),
    City: String(empresa.city || "").slice(0, 50),
    State: String(empresa.uf || "").slice(0, 2),
    Country: "BRA",
  };
}

/** O bloco Customer, montado do pedido. A Cielo recusa sem ele. */
function compradorDoPedido(pedido, { reserva = null } = {}) {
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
  } else if (reserva) {
    comprador.Address = reserva;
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

  // Sem endereco nenhum a Cielo responde "Customer Address is required", que
  // nao diz ao lojista o que fazer. Melhor dizer aqui.
  const reserva = await enderecoDaLoja();
  if (!pedido.postalCode && !reserva) {
    throw new Error(
      "O boleto precisa de um endereco. Preencha o endereco da empresa no cadastro para cobrir os pedidos de retirada na loja.",
    );
  }

  const provider = String(config.settings.boletoProvider || "Bradesco2").trim();
  const assignor = nomeLimpo(config.settings.assignor) || undefined;

  console.log("[cielo/boleto] ========== INICIANDO ==========");
  console.log("[cielo/boleto] Configuração:", {
    provider,
    assignor,
    ambiente: config.ambiente,
    merchantId: config.merchantId ? `...${config.merchantId.slice(-4)}` : "(vazio)",
  });

  const corpoRequisicao = {
    MerchantOrderId: referenciaLimpa(pedido.reference),
    Customer: compradorDoPedido(pedido, { reserva }),
    Payment: {
      Type: "Boleto",
      Amount: emCentavos(pedido.total),
      Provider: provider,
      Assignor: assignor,
      ExpirationDate: vencimento,
      Demonstrative: `Pedido ${referenciaLimpa(pedido.reference)}`.slice(0, 255),
      Instructions: "Aceitar somente ate o vencimento.",
    },
  };

  console.log("[cielo/boleto] Request body:", JSON.stringify(corpoRequisicao, null, 2));

  const dados = await request("/1/sales/", {
    metodo: "POST",
    corpo: corpoRequisicao,
  });

  console.log("[cielo/boleto] Response:", JSON.stringify(dados, null, 2));
  console.log("[cielo/boleto] ========== FINALIZANDO ==========");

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
  // Mesma rede do boleto. Nao esta provado que o PIX exige endereco - o
  // sandbox estava fora na hora de conferir -, mas se exigir, a retirada no
  // balcao cairia igual, e mandar o endereco da loja nao custa nada.
  const config = await configuracao();
  console.log("[cielo/pix] MerchantId tamanho:", config.merchantId?.length || 0);
  console.log("[cielo/pix] MerchantKey tamanho:", config.merchantKey?.length || 0);

  const endereco = await enderecoDaLoja();

  // Contas habilitadas a partir de 01/09/2025 usam a integracao nova do PIX,
  // que exige Provider "Cielo2". Sem ele a Cielo responde 129 "Affiliation
  // not found" (meio de pagamento nao vinculado a loja). O sandbox ainda nao
  // tem o Cielo2 e la o PIX antigo (sem Provider) continua sendo o caminho.
  const provider = config.ambiente === "production" ? "Cielo2" : undefined;

  // Diagnostico do 129: o MerchantId nao e segredo (sozinho nao abre nada),
  // entao vai inteiro; da MerchantKey so o final, para conferir qual esta salva.
  console.log("[cielo/pix] Enviando:", {
    ambiente: config.ambiente,
    host: config.base,
    merchantId: config.merchantId,
    merchantKeyFinal: config.merchantKey ? `...${config.merchantKey.slice(-4)}` : "(vazia)",
    provider: provider || "(sem Provider)",
  });

  const corpo = {
    MerchantOrderId: referenciaLimpa(pedido.reference),
    Customer: compradorDoPedido(pedido, { reserva: endereco }),
    Payment: { Type: "Pix", Provider: provider, Amount: emCentavos(pedido.total) },
  };

  console.log("[cielo/pix] Request:", JSON.stringify(corpo, null, 2));

  const dados = await request("/1/sales/", {
    metodo: "POST",
    corpo,
  });

  console.log("[cielo/pix] Response:", JSON.stringify(dados, null, 2));

  const pagamento = dados?.Payment || {};

  return {
    paymentId: pagamento.PaymentId || "",
    paymentUrl: "",
    copiaECola: pagamento.QrCodeString || "",
    // A integracao nova escreve QrCodeBase64Image; a antiga, QrcodeBase64Image.
    qrCodeBase64: pagamento.QrCodeBase64Image || pagamento.QrcodeBase64Image || "",
    status: SITUACOES[pagamento.Status] || "pending",
    statusCielo: pagamento.Status,
  };
}

// --- Cartao de credito, pelo Silent Order Post ---
//
// O numero do cartao NUNCA chega aqui. O caminho e:
//
//   1. este lado pede um AccessToken curto a Cielo (as duas chamadas abaixo);
//   2. o navegador do cliente manda o cartao direto para a Cielo com esse
//      token e recebe de volta um PaymentToken de uso unico;
//   3. este lado autoriza a venda com o PaymentToken.
//
// Nada de PAN, validade ou CVV passa pelo nosso servidor em momento algum, e
// e por isso que a loja nao entra no escopo pesado do PCI-DSS.

/** Enderecos do SOP. Nao sao os mesmos da API de vendas. */
const SOP = {
  oauth: (ambiente) =>
    ambiente === "production"
      ? "https://auth.braspag.com.br/oauth2/token"
      : "https://authsandbox.braspag.com.br/oauth2/token",
  accessToken: (ambiente) =>
    ambiente === "production"
      ? "https://transaction.pagador.com.br/post/api/public/v2/accesstoken"
      : "https://transactionsandbox.pagador.com.br/post/api/public/v2/accesstoken",
  // O script que o navegador carrega. Vem daqui, e nao fixo no site, porque
  // depende do ambiente e porque a documentacao da Cielo e o exemplo oficial
  // deles divergem no endereco de producao: mudando, muda num lugar so.
  script: (ambiente) =>
    ambiente === "production"
      ? "https://www.pagador.com.br/post/scripts/silentorderpost-1.0.min.js"
      : "https://transactionsandbox.pagador.com.br/post/Scripts/silentorderpost-1.0.min.js",
};

/**
 * AccessToken para o navegador tokenizar o cartao.
 *
 * Dura cerca de 20 minutos e serve para UM cartao. Nao e credencial de
 * verdade: sozinho, ele so permite guardar um cartao na Cielo, nunca cobrar.
 * Por isso pode ir para o navegador - o que nao pode ir e o ClientSecret,
 * que fica deste lado.
 */
async function sopAccessToken() {
  const config = await configuracao();
  if (!config.ready) throw Object.assign(new Error(config.reason), { notConfigured: true });

  if (!config.sopClientId || !config.sopClientSecret) {
    throw Object.assign(new Error("O pagamento com cartao nao esta configurado."), { notConfigured: true });
  }

  console.log("[cielo/sop] ClientId tamanho:", config.sopClientId.length);
  console.log("[cielo/sop] ClientSecret tamanho:", config.sopClientSecret.length);

  const basico = Buffer.from(`${config.sopClientId}:${config.sopClientSecret}`).toString("base64");

  const oauth = await fetch(SOP.oauth(config.ambiente), {
    method: "POST",
    headers: {
      Authorization: `Basic ${basico}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });

  const credencial = await oauth.json().catch(() => ({}));

  if (!oauth.ok || !credencial.access_token) {
    throw new Error("A Cielo recusou as credenciais do cartao (Silent Order Post).");
  }

  const resposta = await fetch(SOP.accessToken(config.ambiente), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${credencial.access_token}`,
      MerchantId: config.merchantId,
      "Content-Type": "application/json",
    },
    body: "{}",
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });

  const dados = await resposta.json().catch(() => ({}));

  if (!resposta.ok || !dados.AccessToken) {
    throw new Error("Nao foi possivel preparar o formulario de cartao.");
  }

  return {
    accessToken: dados.AccessToken,
    expiraEm: dados.ExpiresIn || "",
    ambiente: config.ambiente === "production" ? "production" : "sandbox",
    script: SOP.script(config.ambiente),
  };
}

/** O cartao esta configurado? Usado para a loja saber se pode oferecer. */
async function cartaoConfigurado() {
  const config = await configuracao();

  return Boolean(config.ready && config.sopClientId && config.sopClientSecret);
}

/**
 * Autoriza e captura uma venda no cartao, usando o PaymentToken.
 *
 * Captura junto (`Capture: true`): produto personalizado entra em producao
 * assim que o pedido e aceito, e autorizar sem capturar deixaria o dinheiro
 * presente mas nao recebido, com prazo para cair sozinho.
 */
async function criarCartao(pedido, { paymentToken, parcelas = 1, bandeira = "" } = {}) {
  const config = await configuracao();
  if (!config.ready) throw Object.assign(new Error(config.reason), { notConfigured: true });

  if (!paymentToken) throw Object.assign(new Error("Faltou o cartao."), { pedidoRuim: true });

  const vezes = Math.min(Math.max(Number(parcelas) || 1, 1), 12);

  const dados = await request("/1/sales/", {
    metodo: "POST",
    corpo: {
      MerchantOrderId: referenciaLimpa(pedido.reference),
      Customer: compradorDoPedido(pedido),
      Payment: {
        Type: "CreditCard",
        Amount: emCentavos(pedido.total),
        Installments: vezes,
        // Parcelado sem juros para quem compra: o custo e da loja. Mudar
        // para "ByIssuer" joga os juros para o cliente.
        Interest: vezes > 1 ? "ByMerchant" : undefined,
        Capture: true,
        SoftDescriptor: nomeLimpo(config.settings.softDescriptor).replace(/ /g, "").slice(0, 13) || undefined,
        CreditCard: {
          PaymentToken: paymentToken,
          // A bandeira vem da consulta de BIN que o proprio script faz no
          // navegador. Nao e dado de cartao: e so o nome do arranjo.
          Brand: bandeira || undefined,
        },
      },
    },
  });

  const pagamento = dados?.Payment || {};

  return {
    paymentId: pagamento.PaymentId || "",
    paymentUrl: "",
    status: SITUACOES[pagamento.Status] || "pending",
    statusCielo: pagamento.Status,
    // Quando nega, o motivo do emissor e a unica coisa util para o cliente.
    retorno: pagamento.ReturnMessage || "",
    codigoDeRetorno: pagamento.ReturnCode || "",
    parcelas: vezes,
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
  cartaoConfigurado,
  criarBoleto,
  criarCartao,
  criarPix,
  sopAccessToken,
  emCentavos,
  referenciaLimpa,
};
