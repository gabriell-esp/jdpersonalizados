// Pagamento do pedido da loja, feito na hora do checkout.
//
// Esta e a segunda rota publica do sistema interno, pelo mesmo motivo da
// cotacao de frete: as credenciais da Cielo e da Asaas moram AQUI, cifradas
// em Integracoes, e nao podem atravessar para o lado exposto. A loja manda a
// referencia do pedido; quem fala com o provedor e este lado.
//
// Como se prova que o pedido e de quem esta pedindo:
//
//   referencia + telefone, o mesmo par que o acompanhamento do pedido ja
//   usa. So a referencia nao bastaria - ela e curta e sequencial o bastante
//   para alguem tentar na sorte, e a cobranca de um estranho apareceria na
//   tela dele com nome e valor.
//
// O que o navegador NUNCA decide: o valor. Ele vem do pedido gravado. Aceitar
// o total do navegador seria deixar qualquer um comprar por um real.

const express = require("express");
const rateLimit = require("express-rate-limit");
const { storeDb } = require("../lib/storeDb");
const { consultarCobranca, gerarCobranca, provedorAtivo } = require("../lib/cobranca");
const cielo = require("../lib/cielo");
const { confirmPayment, issueInvoice } = require("../services/orderFlow");

const router = express.Router();

const soDigitos = (valor) => String(valor || "").replace(/\D/g, "");

// Gerar cobranca custa uma chamada ao provedor e cria documento de verdade.
// Limite curto, por IP: nao e uma rota para se martelar.
const limite = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.PAGAMENTO_LIMITE_POR_MINUTO || 12),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Muitas tentativas seguidas. Aguarde um instante." },
});

// Consultar e barato e o navegador repete enquanto a tela do PIX esta aberta.
const limiteDeConsulta = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.PAGAMENTO_CONSULTA_POR_MINUTO || 120),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Muitas consultas seguidas." },
});

/**
 * Acha o pedido conferindo referencia + telefone.
 *
 * Devolve sempre o mesmo recado quando nao bate, seja porque a referencia nao
 * existe ou porque o telefone e outro: dizer qual dos dois errou entrega a
 * quem esta tentando adivinhar a informacao de que a referencia existe.
 */
async function pedidoDoCliente(loja, reference, phone) {
  const referencia = String(reference || "").trim().toUpperCase();
  const telefone = soDigitos(phone);

  console.log("[pedidoDoCliente] Validação:", {
    reference,
    phone,
    referencia: referencia || "(vazio)",
    telefone: telefone || "(vazio)",
    telefoneLenght: telefone.length,
    validacao: !referencia || telefone.length < 10
  });

  if (!referencia || telefone.length < 10) {
    console.error("[pedidoDoCliente] ERRO 400: reference ou phone inválidos");
    throw Object.assign(new Error("Informe o codigo do pedido e o telefone."), { status: 400 });
  }

  const pedido = await loja.storeOrder.findUnique({ where: { reference: referencia } });

  if (!pedido || soDigitos(pedido.phone) !== telefone) {
    throw Object.assign(new Error("Pedido nao encontrado."), { status: 404 });
  }

  return pedido;
}

/** O que a loja mostra na tela, a partir do que esta gravado no pedido. */
function cobrancaNaTela(pedido) {
  const detalhes = pedido.paymentDetails || {};

  const retorno = {
    reference: pedido.reference,
    total: Number(pedido.total),
    meio: pedido.paymentMethod || "",
    situacao: pedido.paymentStatus || "pending",
    pagoEm: pedido.paidAt,
    vence: pedido.paymentExpiresAt,
    url: pedido.paymentUrl || "",
    copiaECola: detalhes.copiaECola || "",
    qrCodeBase64: detalhes.qrCodeBase64 || "",
    linhaDigitavel: detalhes.linhaDigitavel || "",
    codigoDeBarras: detalhes.codigoDeBarras || "",
  };

  console.log("[cobrancaNaTela] Retornando para o cliente:", {
    reference: retorno.reference,
    meio: retorno.meio,
    temCopiaECola: !!retorno.copiaECola,
    temLinhaDigitavel: !!retorno.linhaDigitavel,
    temUrl: !!retorno.url,
  });

  return retorno;
}

/**
 * Fecha o pagamento pelo mesmo caminho do webhook.
 *
 * Marcar paymentStatus na mao aqui deixaria o pedido pago sem confirmacao
 * por e-mail e sem nota fiscal - o webhook e quem fazia isso, e pagando na
 * loja ele pode nem chegar (no cartao a resposta ja vem pronta). Entao o
 * caminho e um so, e os dois lados passam por ele.
 *
 * Reentrante de proposito: o webhook costuma chegar depois e passar por aqui
 * de novo. O envio de e-mail e marcado no pedido, entao nao sai duas vezes.
 */
async function registrarPagamento(pedido) {
  const confirmado = await confirmPayment(pedido);
  if (!confirmado.ok) return pedido;

  // A nota nao pode derrubar a resposta: o dinheiro ja entrou, e emitir de
  // novo depois e trivial perto de dizer ao cliente que deu errado.
  issueInvoice(confirmado.order).catch((erro) =>
    console.error("[pagamento] nota fiscal:", erro.message)
  );

  return confirmado.order;
}

/**
 * Meios que o provedor ativo realmente entrega.
 *
 * A loja pergunta antes de desenhar o checkout: oferecer PIX numa conta que
 * so faz boleto e prometer o que nao existe, e o cliente so descobre depois
 * de fechar o pedido.
 */
router.get("/meios", limiteDeConsulta, async (_req, res) => {
  try {
    const provedor = await provedorAtivo();

    console.log("[GET /meios] ========== INICIANDO ==========");
    console.log("[GET /meios] Provedor ativo:", provedor);

    if (!provedor) {
      console.warn("[GET /meios] Nenhum provedor ativo");
      return res.json({ disponivel: false, meios: [] });
    }

    // A Cielo da API 3.0 entrega cada meio por uma chamada propria. A Asaas
    // entrega uma pagina onde o proprio cliente escolhe - para a loja isso e
    // um meio so, "link".
    //
    // O cartao so entra quando o Silent Order Post esta configurado: ele
    // exige um segundo par de chaves, e quem nao gerou esse par na Cielo
    // ainda nao tem cartao para oferecer.
    const temCartao = await cielo.cartaoConfigurado();
    console.log("[GET /meios] Tem cartão configurado:", temCartao);

    const meios =
      provedor === "cielo_payments"
        ? ["pix", "boleto", ...((await cielo.cartaoConfigurado()) ? ["cartao"] : [])]
        : ["link"];

    console.log("[GET /meios] Meios retornados:", meios);
    console.log("[GET /meios] ========== FINALIZANDO ==========");

    return res.json({ disponivel: true, provedor, meios });
  } catch (error) {
    console.error("[pagamento] meios:", error.message);
    return res.status(500).json({ message: "Nao foi possivel consultar as formas de pagamento." });
  }
});

/**
 * Gera (ou devolve) a cobranca do pedido.
 *
 * Idempotente de proposito: recarregar a pagina do PIX nao pode criar uma
 * segunda cobranca. Havendo cobranca do mesmo meio ainda viva, ela volta como
 * esta; so um meio diferente gera outra.
 */
router.post("/cobrar", limite, async (req, res) => {
  console.log("🔥🔥🔥 [POST /cobrar] REQUISIÇÃO RECEBIDA! 🔥🔥🔥");
  console.log("Body:", JSON.stringify(req.body));

  const loja = storeDb();
  if (!loja) return res.status(503).json({ message: "A loja nao esta configurada." });

  try {
    console.log("[POST /cobrar] Dados recebidos:", {
      reference: req.body?.reference,
      phone: req.body?.phone,
      meio: req.body?.meio,
      bodyCompleto: req.body
    });

    const pedido = await pedidoDoCliente(loja, req.body?.reference, req.body?.phone);

    if (pedido.paymentStatus === "paid") {
      return res.json({ jaPago: true, cobranca: cobrancaNaTela(pedido) });
    }

    const meio = String(req.body?.meio || "").toLowerCase();
    const meioValido = ["pix", "boleto", "link", "cartao"].includes(meio) ? meio : "";

    console.log("[POST /cobrar] ROTEAMENTO:", {
      meioRecebido: req.body?.meio,
      meioLowercase: meio,
      meioValido: meioValido,
      estaNaLista: ["pix", "boleto", "link", "cartao"].includes(meio),
    });

    if (!meioValido) {
      return res.status(400).json({ message: "Escolha como quer pagar." });
    }

    // Ja existe cobranca deste mesmo meio: devolve a que esta la. Gerar outra
    // deixaria dois boletos do mesmo pedido circulando.
    if (pedido.paymentId && pedido.paymentMethod === meioValido) {
      return res.json({ cobranca: cobrancaNaTela(pedido) });
    }

    // Se o cliente mudar de meio, limpar o anterior e gerar novo
    if (pedido.paymentId && pedido.paymentMethod !== meioValido) {
      console.log("[POST /cobrar] Mudança de meio detectada:", {
        meioanterior: pedido.paymentMethod,
        meioNovo: meioValido,
        paymentIdAnterior: pedido.paymentId,
      });

      // Limpar a cobrança anterior para gerar uma nova
      await loja.storeOrder.update({
        where: { id: pedido.id },
        data: {
          paymentId: null,
          paymentUrl: "",
          paymentMethod: "",
          paymentDetails: {},
        },
      });

      // Atualizar o objeto local para continuar o fluxo
      pedido.paymentId = null;
      pedido.paymentMethod = "";
    }

    // Uma cobranca viva por pedido DO MESMO MEIO
    if (pedido.paymentId && pedido.paymentMethod === meioValido) {
      return res.json({ cobranca: cobrancaNaTela(pedido) });
    }

    // Cartão requer sessão separada (Silent Order Post)
    if (meioValido === "cartao") {
      console.log("[POST /cobrar] Cartão detectado, retornando instruções para sessão...");

      try {
        const sessao = await cielo.sopAccessToken();
        return res.json({
          cartaoSessao: true,
          ...sessao,
          cobranca: {
            reference: pedido.reference,
            total: Number(pedido.total),
            meio: "cartao"
          }
        });
      } catch (erro) {
        console.error("[POST /cobrar] Erro ao gerar sessão do cartão:", erro.message);
        return res.status(503).json({
          message: "Pagamento com cartão não está disponível no momento."
        });
      }
    }

    console.log("[POST /cobrar] Preparando cobranca:", {
      reference: pedido.reference,
      meioValido,
      formaEnviada: meioValido === "link" ? "" : meioValido,
    });

    const resultado = await gerarCobranca(
      {
        reference: pedido.reference,
        customerName: pedido.customerName,
        customerEmail: pedido.customerEmail,
        document: pedido.document,
        documentType: pedido.documentType,
        phone: pedido.phone,
        total: Number(pedido.total),
        postalCode: pedido.postalCode,
        street: pedido.street,
        number: pedido.number,
        complement: pedido.complement,
        district: pedido.district,
        city: pedido.city,
        uf: pedido.uf,
      },
      { forma: meioValido === "link" ? "" : meioValido }
    );

    console.log("[POST /cobrar] Resultado de gerarCobranca:", {
      reference: pedido.reference,
      meioSolicitado: meioValido,
      resultadoProvedor: resultado.provedor,
      paymentId: resultado.paymentId,
      status: resultado.status,
      temCopiaECola: !!resultado.copiaECola,
      temLinhaDigitavel: !!resultado.linhaDigitavel,
      temPaymentUrl: !!resultado.paymentUrl,
    });

    // Cobranca que veio sem o que o cliente usa para pagar e cobranca
    // quebrada, e nao pode ser gravada.
    //
    // O estrago de gravar era maior que a tela vazia: com o paymentId no
    // pedido, a regra de "uma cobranca viva" passava a devolver essa mesma
    // casca em toda tentativa seguinte. O cliente ficava presto a um PIX sem
    // codigo para sempre, e nem recarregar a pagina resolvia.
    //
    // Acontece quando a conta da Cielo nao tem o meio liberado (PIX sem chave
    // cadastrada e o caso comum) ou quando o ambiente esta em sandbox com o
    // servico fora. Nos tres casos o certo e nao gravar nada e dizer que nao
    // deu, para a loja combinar o pagamento por fora.
    //
    // Cobranca que ja nasce paga passa direto: nao ha codigo para mostrar
    // porque nao ha mais o que pagar, e barrar aqui recusaria um pedido que
    // deu certo.
    const inutil =
      resultado.status !== "paid" &&
      ((meioValido === "pix" && !resultado.copiaECola) ||
        (meioValido === "boleto" && !resultado.linhaDigitavel && !resultado.paymentUrl) ||
        (meioValido === "link" && !resultado.paymentUrl));

    if (inutil) {
      console.error(
        `[pagamento] ${pedido.reference}: ${meioValido} voltou sem codigo do provedor ` +
          `${resultado.provedor || "?"}. Cobranca descartada, nada gravado no pedido.`,
      );

      return res.status(502).json({
        message:
          "O provedor nao devolveu o codigo de pagamento. Verifique se o meio esta liberado na conta.",
      });
    }

    console.log("[POST /cobrar] Gravando pedido com:", {
      reference: pedido.reference,
      paymentMethod: meioValido,
      paymentProvider: resultado.provedor,
      paymentId: resultado.paymentId,
      paymentStatus: resultado.status === "paid" ? "paid" : "pending",
    });

    const atualizado = await loja.storeOrder.update({
      where: { id: pedido.id },
      data: {
        paymentId: resultado.paymentId || null,
        paymentUrl: resultado.paymentUrl || "",
        paymentProvider: resultado.provedor || "",
        paymentMethod: meioValido,
        paymentStatus: resultado.status === "paid" ? "paid" : "pending",
        paymentExpiresAt: resultado.vencimento ? new Date(resultado.vencimento) : null,
        paymentDetails: {
          copiaECola: resultado.copiaECola || "",
          qrCodeBase64: resultado.qrCodeBase64 || "",
          linhaDigitavel: resultado.linhaDigitavel || "",
          codigoDeBarras: resultado.codigoDeBarras || "",
        },
      },
    });

    console.log("[POST /cobrar] Pedido gravado, retornando cobrancaNaTela:", {
      reference: atualizado.reference,
      meio: atualizado.paymentMethod,
      situacao: atualizado.paymentStatus,
    });

    return res.json({ cobranca: cobrancaNaTela(atualizado) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });

    if (error.notConfigured) {
      console.error("[pagamento] sem provedor:", error.message);
      return res.status(503).json({
        message: "O pagamento online esta indisponivel no momento. Fale com a loja para combinar.",
      });
    }

    console.error("[pagamento] cobrar:", error.message);
    return res.status(502).json({ message: "Nao foi possivel gerar a cobranca agora." });
  }
});

/**
 * Situacao da cobranca.
 *
 * Le do pedido, que o webhook mantem em dia. Quando o webhook ainda nao
 * chegou - e com PIX o cliente costuma olhar a tela antes disso - pergunta ao
 * provedor e grava a resposta.
 */
router.get("/situacao", limiteDeConsulta, async (req, res) => {
  const loja = storeDb();
  if (!loja) return res.status(503).json({ message: "A loja nao esta configurada." });

  try {
    const pedido = await pedidoDoCliente(loja, req.query?.reference, req.query?.phone);

    if (pedido.paymentStatus === "paid" || !pedido.paymentId) {
      return res.json({ cobranca: cobrancaNaTela(pedido) });
    }

    let atual = pedido;

    try {
      const situacao = await consultarCobranca(pedido.paymentProvider, pedido.paymentId);

      if (situacao.status === "paid" && pedido.paymentStatus !== "paid") {
        atual = await registrarPagamento(pedido);
      }
    } catch (erro) {
      // O provedor fora do ar nao pode derrubar a tela do cliente: ele ainda
      // tem o codigo do PIX na mao e o webhook continua vindo.
      console.error("[pagamento] consulta ao provedor:", erro.message);
    }

    return res.json({ cobranca: cobrancaNaTela(atual) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });

    console.error("[pagamento] situacao:", error.message);
    return res.status(500).json({ message: "Nao foi possivel consultar o pagamento." });
  }
});

/**
 * Abre a sessao para o navegador tokenizar o cartao.
 *
 * Devolve um AccessToken curto, de uso unico, e o endereco do script da
 * Cielo. O ClientSecret que gerou esse token NAO sai daqui - sozinho, o
 * AccessToken so permite guardar um cartao na Cielo, nunca cobrar.
 */
router.post("/cartao/sessao", limite, async (req, res) => {
  const loja = storeDb();
  if (!loja) return res.status(503).json({ message: "A loja nao esta configurada." });

  try {
    const pedido = await pedidoDoCliente(loja, req.body?.reference, req.body?.phone);

    if (pedido.paymentStatus === "paid") {
      return res.status(409).json({ message: "Este pedido ja esta pago." });
    }

    return res.json(await cielo.sopAccessToken());
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });

    if (error.notConfigured) {
      return res.status(503).json({ message: "O pagamento com cartao nao esta disponivel." });
    }

    console.error("[pagamento] sessao do cartao:", error.message);
    return res.status(502).json({ message: "Nao foi possivel abrir o pagamento com cartao." });
  }
});

/**
 * Cobra no cartao com o token que o navegador trouxe.
 *
 * O numero do cartao nunca passou por aqui: o que chega e um PaymentToken de
 * uso unico que a Cielo entregou direto ao navegador do cliente.
 */
router.post("/cartao", limite, async (req, res) => {
  const loja = storeDb();
  if (!loja) return res.status(503).json({ message: "A loja nao esta configurada." });

  try {
    const pedido = await pedidoDoCliente(loja, req.body?.reference, req.body?.phone);

    if (pedido.paymentStatus === "paid") {
      return res.json({ jaPago: true, cobranca: cobrancaNaTela(pedido) });
    }

    const paymentToken = String(req.body?.paymentToken || "").trim();
    if (!paymentToken) return res.status(400).json({ message: "Faltou o cartao." });

    const resultado = await cielo.criarCartao(
      {
        reference: pedido.reference,
        customerName: pedido.customerName,
        customerEmail: pedido.customerEmail,
        document: pedido.document,
        documentType: pedido.documentType,
        total: Number(pedido.total),
        postalCode: pedido.postalCode,
        street: pedido.street,
        number: pedido.number,
        complement: pedido.complement,
        district: pedido.district,
        city: pedido.city,
        uf: pedido.uf,
      },
      {
        paymentToken,
        parcelas: req.body?.parcelas,
        bandeira: String(req.body?.bandeira || "").trim(),
      }
    );

    const negado = resultado.status === "failed";

    let atualizado = await loja.storeOrder.update({
      where: { id: pedido.id },
      data: {
        paymentId: resultado.paymentId || null,
        paymentProvider: "cielo_payments",
        paymentMethod: "cartao",
        // Negado nao vira "pending": deixaria o pedido parecendo que ha uma
        // cobranca viva esperando pagamento, e nao ha.
        paymentStatus: negado ? "failed" : "pending",
        paymentDetails: { parcelas: resultado.parcelas, retorno: resultado.retorno },
      },
    });

    // Capturado na hora: segue pelo mesmo caminho do webhook, que e quem
    // manda a confirmacao e emite a nota.
    if (resultado.status === "paid") atualizado = await registrarPagamento(atualizado);

    if (negado) {
      return res.status(402).json({
        negado: true,
        // O motivo vem do emissor do cartao. E a unica coisa util para quem
        // esta na tela: "tente outro cartao" sem motivo nenhum nao ajuda.
        message: resultado.retorno || "O cartao foi recusado pelo emissor.",
      });
    }

    return res.json({ cobranca: cobrancaNaTela(atualizado) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    if (error.pedidoRuim) return res.status(400).json({ message: error.message });

    if (error.notConfigured) {
      return res.status(503).json({ message: "O pagamento com cartao nao esta disponivel." });
    }

    console.error("[pagamento] cartao:", error.message);
    return res.status(502).json({ message: "Nao foi possivel cobrar no cartao agora." });
  }
});

// DEBUG: Endpoint para ver configuração da Cielo
router.get("/debug/cielo", async (req, res) => {
  try {
    const config = await require("../lib/cielo").configuracao();
    return res.json({
      ready: config.ready,
      reason: config.reason,
      environment: config.ambiente,
      boletoProvider: config.settings?.boletoProvider || "(não configurado)",
      assignor: config.settings?.assignor || "(não configurado)",
      hasCartaoConfig: !!(config.sopClientId && config.sopClientSecret),
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

module.exports = router;
