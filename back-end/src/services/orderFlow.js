const prisma = require("../lib/prisma");
const { storeDb } = require("../lib/storeDb");
const { gerarCobranca } = require("../lib/cobranca");
const melhorEnvio = require("../lib/melhorEnvio");
const { emitirNota } = require("../lib/notaFiscal");
const { confirmationEmail, invoiceEmail, paymentEmail, sendEmail } = require("../lib/mailer");
const { enviarCompra } = require("../lib/metaConversions");

// Fluxo do pedido da loja, em tres marcos:
//   1. pedido registrado  -> cria a cobranca e manda o e-mail de pagamento
//   2. pagamento confirmado -> manda o e-mail de confirmacao
//   3. nota emitida        -> manda o e-mail com a nota
//
// Cada marco anota em `emailsSent` o que ja saiu, para o cliente nunca receber
// a mesma mensagem duas vezes se o fluxo rodar de novo.

function marcar(order, chave) {
  return { ...(order.emailsSent || {}), [chave]: new Date().toISOString() };
}

function jaEnviou(order, chave) {
  return Boolean((order.emailsSent || {})[chave]);
}

/**
 * Confere o frete antes de cobrar.
 *
 * O preco mostrado no checkout foi cotado no navegador do cliente e pode ter
 * envelhecido - tabela reajustada, promocao da transportadora encerrada. Como
 * a cobranca e feita aqui, aqui e o ultimo lugar onde ainda da para acertar o
 * valor: depois dela o cliente ja viu o boleto.
 *
 * Diferenca pequena nao mexe em nada. Abaixo do limite, remexer no total de um
 * pedido por alguns centavos causa mais confusao do que resolve - e a loja ja
 * avisa que o frete e confirmado junto com o link de pagamento.
 *
 * Falha na cotacao nao segura o pedido: vale o que foi cotado no checkout. Um
 * pedido parado porque a transportadora esta fora do ar e pior do que um frete
 * alguns centavos defasado.
 */
const DIFERENCA_QUE_IMPORTA = 0.5;

async function reconferirFrete(order) {
  const store = storeDb();

  if (!order.shippingServiceId || !order.postalCode) return order;

  try {
    const opcoes = await melhorEnvio.cotar({
      cepDestino: order.postalCode,
      itens: await itensParaCotacao(order),
    });

    const escolhida = opcoes.find((opcao) => opcao.id === order.shippingServiceId);

    if (!escolhida) {
      console.error(
        `[pedido ${order.reference}] a opcao de frete escolhida nao esta mais disponivel; ` +
          "mantido o valor do checkout.",
      );
      return order;
    }

    const antes = Number(order.shippingPrice) || 0;
    if (Math.abs(escolhida.preco - antes) < DIFERENCA_QUE_IMPORTA) return order;

    const subtotal = Number(order.subtotal) || 0;

    console.log(
      `[pedido ${order.reference}] frete reconferido: ${antes.toFixed(2)} -> ${escolhida.preco.toFixed(2)}`,
    );

    return store.storeOrder.update({
      where: { id: order.id },
      data: {
        shippingPrice: escolhida.preco,
        // Arredondado aqui, nao no banco: somar dinheiro em ponto flutuante
        // da 227.10000000000002, e contar com a coluna para limpar isso e
        // deixar o certo depender de um detalhe de outra camada.
        total: Number((subtotal + escolhida.preco).toFixed(2)),
      },
    });
  } catch (error) {
    console.error(`[pedido ${order.reference}] nao foi possivel reconferir o frete:`, error.message);
    return order;
  }
}

/** Produtos do pedido com as medidas do cadastro, para cotar de novo. */
async function itensParaCotacao(order) {
  const itens = Array.isArray(order.items) ? order.items : [];
  const quantidadePorProduto = new Map();

  for (const item of itens) {
    const id = String(item?.productId || "");
    const quantidade = Math.floor(Number(item?.quantity) || 0);

    if (!id || quantidade < 1) continue;
    quantidadePorProduto.set(id, (quantidadePorProduto.get(id) || 0) + quantidade);
  }

  const produtos = await prisma.product.findMany({
    where: { id: { in: [...quantidadePorProduto.keys()] } },
    select: { id: true, name: true, length: true, width: true, height: true, weight: true, salePrice: true },
  });

  return produtos.map((produto) => ({ produto, quantidade: quantidadePorProduto.get(produto.id) }));
}

/** Marco 1: cobranca + e-mail de pagamento. */
async function preparePayment(order) {
  const store = storeDb();
  if (!store) return { ok: false, reason: "Loja nao configurada." };

  let atualizado = await reconferirFrete(order);

  if (!atualizado.paymentId) {
    try {
      // Quem cobra e o provedor ativo em Integracoes. A escolha mora em
      // lib/cobranca; aqui so se usa o que ela devolve.
      const cobranca = await gerarCobranca(atualizado);

      atualizado = await store.storeOrder.update({
        where: { id: atualizado.id },
        data: {
          paymentId: cobranca.paymentId,
          // PIX nao tem pagina: vale o copia-e-cola.
          paymentUrl: cobranca.paymentUrl || cobranca.copiaECola || "",
          paymentStatus: "awaiting",
          // Sem gravar isto, a tela do cliente nao reconheceria a cobranca
          // como dela e geraria outra.
          paymentProvider: cobranca.provedor || "",
          paymentMethod: cobranca.provedor === "cielo_payments" ? "boleto" : "link",
          paymentDetails: {
            copiaECola: cobranca.copiaECola || "",
            qrCodeBase64: cobranca.qrCodeBase64 || "",
            linhaDigitavel: cobranca.linhaDigitavel || "",
            codigoDeBarras: cobranca.codigoDeBarras || "",
          },
        },
      });
    } catch (error) {
      if (error.notConfigured) return { ok: false, reason: error.message, pending: true };

      console.error(`[pedido ${order.reference}] falha ao criar cobranca:`, error.message);
      return { ok: false, reason: error.message };
    }
  }

  if (!jaEnviou(atualizado, "payment")) {
    const mensagem = paymentEmail(atualizado);
    const envio = await sendEmail({ to: atualizado.customerEmail, ...mensagem });

    if (envio.sent) {
      atualizado = await store.storeOrder.update({
        where: { id: atualizado.id },
        data: { emailsSent: marcar(atualizado, "payment") },
      });
    }
  }

  return { ok: true, order: atualizado };
}

/** Marco 2: confirmacao do pagamento. */
async function confirmPayment(order) {
  const store = storeDb();
  if (!store) return { ok: false, reason: "Loja nao configurada." };

  let atualizado = await store.storeOrder.update({
    where: { id: order.id },
    data: { paymentStatus: "paid", status: "paid", paidAt: new Date() },
  });

  if (!jaEnviou(atualizado, "confirmation")) {
    const envio = await sendEmail({ to: atualizado.customerEmail, ...confirmationEmail(atualizado) });

    if (envio.sent) {
      atualizado = await store.storeOrder.update({
        where: { id: atualizado.id },
        data: { emailsSent: marcar(atualizado, "confirmation") },
      });
    }
  }

  // Avisa a Meta da venda pelo nosso servidor.
  //
  // Marcado no pedido como os e-mails: esta funcao e reentrante de proposito
  // (o webhook costuma chegar depois de o cliente ja ter pago na tela) e uma
  // venda contada duas vezes estraga o custo por conversao da campanha.
  if (!jaEnviou(atualizado, "metaPurchase")) {
    // Nada daqui pode derrubar a confirmacao: o dinheiro ja entrou.
    const aviso = await enviarCompra(atualizado).catch((erro) => {
      console.error(`[pedido ${atualizado.reference}] aviso a Meta:`, erro.message);
      return { enviado: false };
    });

    if (aviso.enviado) {
      atualizado = await store.storeOrder.update({
        where: { id: atualizado.id },
        data: { emailsSent: marcar(atualizado, "metaPurchase") },
      });
    }
  }

  return { ok: true, order: atualizado };
}

/** Marco 3: nota fiscal + e-mail com o documento. */
async function issueInvoice(order) {
  const store = storeDb();
  if (!store) return { ok: false, reason: "Loja nao configurada." };

  let atualizado = order;

  if (!order.invoiceId) {
    try {
      const nota = await emitirNota(order);
      atualizado = await store.storeOrder.update({
        where: { id: order.id },
        data: { invoiceId: nota.invoiceId, invoiceUrl: nota.invoiceUrl, invoiceStatus: nota.status || "issued" },
      });
    } catch (error) {
      if (error.notConfigured) return { ok: false, reason: error.message, pending: true };

      console.error(`[pedido ${order.reference}] falha ao emitir nota:`, error.message);
      await store.storeOrder.update({ where: { id: order.id }, data: { invoiceStatus: "error" } });
      return { ok: false, reason: error.message };
    }
  }

  if (!jaEnviou(atualizado, "invoice")) {
    const envio = await sendEmail({ to: atualizado.customerEmail, ...invoiceEmail(atualizado) });

    if (envio.sent) {
      atualizado = await store.storeOrder.update({
        where: { id: atualizado.id },
        data: { emailsSent: marcar(atualizado, "invoice") },
      });
    }
  }

  return { ok: true, order: atualizado };
}

/**
 * Varre os pedidos novos da loja e prepara o pagamento de cada um.
 * O sistema interno puxa: a loja nunca precisa alcancar daqui para dentro.
 */
async function processPendingOrders() {
  const store = storeDb();
  if (!store) return { skipped: true };

  // Carencia antes de cobrar por fora.
  //
  // O cliente agora paga no proprio checkout, e a cobranca nasce la. Esta
  // fila virou a REDE para quem fechou o pedido e saiu sem pagar. Varrer
  // pedido recem-criado faria duas cobrancas do mesmo pedido correrem juntas
  // - uma na tela do cliente, outra no e-mail - e duas cobrancas abertas e o
  // tipo de erro que so aparece quando alguem paga as duas.
  const carencia = Number(process.env.PEDIDO_CARENCIA_MINUTOS || 20);

  const pendentes = await store.storeOrder.findMany({
    where: {
      paymentId: null,
      status: { notIn: ["cancelled"] },
      createdAt: { lt: new Date(Date.now() - carencia * 60 * 1000) },
    },
    orderBy: { createdAt: "asc" },
    take: 20,
  });

  const resultado = { processados: 0, pendentes: 0, falhas: 0 };

  for (const pedido of pendentes) {
    const saida = await preparePayment(pedido);
    if (saida.ok) resultado.processados += 1;
    else if (saida.pending) resultado.pendentes += 1;
    else resultado.falhas += 1;
  }

  return resultado;
}

module.exports = { confirmPayment, issueInvoice, preparePayment, processPendingOrders };
