// Qual provedor cobra.
//
// Ate aqui havia um so (Asaas) e o codigo chamava a biblioteca dele direto.
// Com a Cielo entrando, a escolha precisa de um lugar - e esse lugar nao pode
// ser "o primeiro if que alguem escreveu no meio do fluxo do pedido".
//
// A regra e simples e explicita: vale o provedor que o suporte deixou ATIVO.
// Havendo os dois, vale a ordem de PREFERENCIA abaixo. Nenhum palpite: sem
// provedor ativo, a cobranca nao e gerada e o recado diz exatamente isso.
//
// Por que a Cielo vem primeiro: quem configura a Cielo ja tem conta de
// adquirencia e tarifa negociada; a Asaas tende a ser o caminho de quem ainda
// nao tem. Trocar a ordem e mudar esta lista, nada mais.

const prisma = require("./prisma");
const asaas = require("./asaas");
const cielo = require("./cielo");

const PREFERENCIA = ["cielo_payments", "asaas_payments"];

/** Provedor de cobranca ativo, ou null quando nenhum esta. */
async function provedorAtivo() {
  const linhas = await prisma.integration.findMany({
    where: { provider: { in: PREFERENCIA }, isActive: true },
    select: { provider: true },
  });

  const ativos = new Set(linhas.map((linha) => linha.provider));
  const provedor = PREFERENCIA.find((provedor) => ativos.has(provedor)) || null;

  console.log("[cobranca] Provedores ativos encontrados:", Array.from(ativos));
  console.log("[cobranca] Provedor selecionado:", provedor);

  return provedor;
}

/**
 * Gera a cobranca de um pedido no provedor ativo.
 *
 * `pedido` e o mesmo formato que o fluxo da loja ja usava: reference,
 * customerName, document, customerEmail, phone, total e, quando houver, o
 * endereco em partes (a Cielo exige endereco no boleto).
 *
 * `forma` diz o que o cliente combinou: "boleto", "pix" ou vazio (deixa o
 * cliente escolher na pagina do provedor, quando ele oferece isso).
 */
async function gerarCobranca(pedido, { forma = "", diasParaVencer = 5 } = {}) {
  const provedor = await provedorAtivo();

  if (!provedor) {
    throw Object.assign(new Error("Nenhuma conta de pagamentos esta ativa em Integracoes."), {
      notConfigured: true,
    });
  }

  const tipo = String(forma || "").toLowerCase();

  if (provedor === "cielo_payments") {
    // A Cielo da API 3.0 nao tem pagina de pagamento: cada meio e uma chamada
    // propria. Sem forma combinada, boleto - e o unico que o comprador
    // consegue pagar depois, sem estar na frente da tela.
    const resultado = tipo.includes("pix")
      ? await cielo.criarPix(pedido)
      : await cielo.criarBoleto(pedido, { diasParaVencer });

    return { provedor, ...resultado };
  }

  const resultado = await asaas.createCharge(pedido, {
    billingType: tipo.includes("boleto") ? "BOLETO" : "UNDEFINED",
    diasParaVencer,
  });

  return { provedor, ...resultado };
}

/** Situacao de uma cobranca, perguntando ao provedor que a gerou. */
async function consultarCobranca(provedor, paymentId) {
  if (provedor === "cielo_payments") return cielo.consultar(paymentId);

  const dados = await asaas.getCharge(paymentId);

  return {
    paymentId,
    status: ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"].includes(dados?.status) ? "paid" : "pending",
    statusProvedor: dados?.status,
  };
}

module.exports = { PREFERENCIA, consultarCobranca, gerarCobranca, provedorAtivo };
