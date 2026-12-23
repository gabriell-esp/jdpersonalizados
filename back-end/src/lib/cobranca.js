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

/** Provedores de cobranca ativos. */
async function provedoresAtivos() {
  const linhas = await prisma.integration.findMany({
    where: { provider: { in: PREFERENCIA }, isActive: true },
    select: { provider: true },
  });

  const ativos = new Set(linhas.map((linha) => linha.provider));

  console.log("[cobranca] Provedores ativos encontrados:", Array.from(ativos));

  return ativos;
}

/** Provedor de cobranca ativo, ou null quando nenhum esta. */
async function provedorAtivo() {
  const ativos = await provedoresAtivos();
  const provedor = PREFERENCIA.find((provedor) => ativos.has(provedor)) || null;

  console.log("[cobranca] Provedor selecionado (prioritario):", provedor);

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
 *
 * Regra de roteamento:
 * - "link" (vazio) = sempre Asaas, porque e a pagina de escolha
 * - "pix" = sempre Cielo se disponivel, senao Asaas
 * - "boleto" = sempre Cielo se disponivel, senao Asaas
 */
async function gerarCobranca(pedido, { forma = "", diasParaVencer = 5 } = {}) {
  const ativos = await provedoresAtivos();
  const tipo = String(forma || "").toLowerCase();

  console.log("[cobranca] gerarCobranca chamada com:", {
    provedoresAtivos: Array.from(ativos),
    forma,
    tipo,
    reference: pedido.reference,
  });

  if (ativos.size === 0) {
    throw Object.assign(new Error("Nenhuma conta de pagamentos esta ativa em Integracoes."), {
      notConfigured: true,
    });
  }

  // "link" (vazio) = sempre Asaas, a pagina onde o cliente escolhe
  if (!tipo) {
    if (!ativos.has("asaas_payments")) {
      throw Object.assign(
        new Error("O pagamento por link nao esta disponivel. Configure a Asaas em Integracoes."),
        { notConfigured: true }
      );
    }

    console.log("[cobranca] Usando Asaas para link (pagina de escolha)");

    const resultado = await asaas.createCharge(pedido, {
      billingType: "UNDEFINED",
      diasParaVencer,
    });

    console.log("[cobranca] Resultado Asaas (link):", {
      reference: pedido.reference,
      paymentId: resultado.paymentId,
      status: resultado.status,
      provedor: "asaas_payments",
    });

    return { provedor: "asaas_payments", ...resultado };
  }

  // "pix" ou "boleto" = preferir Cielo, cair para Asaas
  if (ativos.has("cielo_payments")) {
    console.log("[cobranca] Tentando Cielo para meio:", tipo);

    try {
      const resultado = tipo.includes("pix")
        ? await cielo.criarPix(pedido)
        : await cielo.criarBoleto(pedido, { diasParaVencer });

      console.log("[cobranca] Resultado Cielo OK:", {
        reference: pedido.reference,
        meio: tipo,
        paymentId: resultado.paymentId,
        status: resultado.status,
      });

      return { provedor: "cielo_payments", ...resultado };
    } catch (erro) {
      console.error("[cobranca] Cielo falhou para boleto:", erro.message);
      console.log("[cobranca] Tentando fallback para Asaas...");

      // Se Cielo falhou e é boleto, tentar Asaas
      if (tipo.includes("boleto") && ativos.has("asaas_payments")) {
        try {
          const resultado = await asaas.createCharge(pedido, {
            billingType: "BOLETO",
            diasParaVencer,
          });

          console.log("[cobranca] Fallback Asaas OK para boleto");
          return { provedor: "asaas_payments", ...resultado };
        } catch (erroAsaas) {
          console.error("[cobranca] Asaas também falhou:", erroAsaas.message);
          throw erro; // Lançar o erro original da Cielo
        }
      }

      // Se não é boleto ou Asaas não está ativo, lançar erro da Cielo
      throw erro;
    }
  }

  // Cielo nao disponivel, tentar Asaas
  if (ativos.has("asaas_payments")) {
    console.log("[cobranca] Cielo nao disponivel, usando Asaas para meio:", tipo);

    const resultado = await asaas.createCharge(pedido, {
      billingType: tipo.includes("boleto") ? "BOLETO" : "UNDEFINED",
      diasParaVencer,
    });

    console.log("[cobranca] Resultado Asaas:", {
      reference: pedido.reference,
      meio: tipo,
      paymentId: resultado.paymentId,
      status: resultado.status,
    });

    return { provedor: "asaas_payments", ...resultado };
  }

  throw Object.assign(new Error("Nenhum provedor de pagamento esta disponivel para o meio escolhido."), {
    notConfigured: true,
  });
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
