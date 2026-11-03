const { storeDb } = require("../lib/storeDb");
const { createCharge } = require("../lib/asaas");
const { emitirNota } = require("../lib/notaFiscal");
const { confirmationEmail, invoiceEmail, paymentEmail, sendEmail } = require("../lib/mailer");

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

/** Marco 1: cobranca + e-mail de pagamento. */
async function preparePayment(order) {
  const store = storeDb();
  if (!store) return { ok: false, reason: "Loja nao configurada." };

  let atualizado = order;

  if (!order.paymentId) {
    try {
      const cobranca = await createCharge(order);
      atualizado = await store.storeOrder.update({
        where: { id: order.id },
        data: {
          paymentId: cobranca.paymentId,
          paymentUrl: cobranca.paymentUrl,
          paymentStatus: "awaiting",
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

  const pendentes = await store.storeOrder.findMany({
    where: { paymentId: null, status: { notIn: ["cancelled"] } },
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
