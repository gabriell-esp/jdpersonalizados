const express = require("express");
const prisma = require("../lib/prisma");
const { storeDb } = require("../lib/storeDb");
const { decryptSecret } = require("../lib/integrations");
const { confirmPayment, issueInvoice } = require("../services/orderFlow");
const cielo = require("../lib/cielo");

const router = express.Router();

// Avisos de pagamento vindos da Asaas. E a unica rota desta API aberta para
// fora, e mesmo assim exige o token combinado na tela de integracoes.

const PAID_EVENTS = ["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED"];
const CANCELLED_EVENTS = ["PAYMENT_REFUNDED", "PAYMENT_DELETED", "PAYMENT_CHARGEBACK_REQUESTED"];

async function isAuthorized(req) {
  const row = await prisma.integration.findUnique({ where: { provider: "asaas_payments" } });
  const expected = String(row?.settings?.webhookToken || "").trim();

  // Sem token cadastrado a rota fica fechada: melhor recusar do que aceitar
  // aviso de qualquer origem.
  if (!expected) return false;

  const received = String(req.headers["asaas-access-token"] || req.headers["asaas-token"] || "").trim();
  return received === expected;
}

router.post("/asaas", async (req, res) => {
  if (!(await isAuthorized(req))) {
    return res.status(401).json({ message: "Webhook nao autorizado." });
  }

  const evento = String(req.body?.event || "");
  const paymentId = req.body?.payment?.id;

  // Responder rapido evita reenvio da Asaas; o processamento segue depois
  res.json({ received: true });

  if (!paymentId) return;

  const store = storeDb();
  if (!store) return;

  try {
    const pedido = await store.storeOrder.findFirst({ where: { paymentId } });
    if (!pedido) {
      console.warn(`[webhook] pagamento ${paymentId} sem pedido correspondente.`);
      return;
    }

    if (PAID_EVENTS.includes(evento)) {
      const confirmado = await confirmPayment(pedido);

      // Pago: emite a nota e manda o terceiro e-mail
      if (confirmado.ok) await issueInvoice(confirmado.order);
      return;
    }

    if (CANCELLED_EVENTS.includes(evento)) {
      await store.storeOrder.update({
        where: { id: pedido.id },
        data: { paymentStatus: "refunded", status: "cancelled" },
      });
    }
  } catch (error) {
    console.error("[webhook] falha ao processar aviso da Asaas:", error.message);
  }
});

/**
 * Aviso de mudanca de status da Cielo ("Post de Notificacao").
 *
 * O corpo que a Cielo manda NAO diz o status - so vem o PaymentId e um
 * ChangeType. Quem quer saber o que aconteceu tem que perguntar a API, e
 * e exatamente isso que se faz aqui.
 *
 * Isso tambem resolve a autenticidade: a Cielo nao assina a notificacao,
 * entao nao ha como provar que ela veio de la. Como nada do corpo e
 * aproveitado alem do identificador, um aviso forjado consegue, no maximo,
 * fazer o sistema perguntar a propria Cielo sobre um pagamento - que
 * responde a verdade, ou que aquele id nao existe.
 *
 * A Cielo permite configurar cabecalhos fixos na URL de notificacao. Quando
 * o suporte preenche `webhookToken`, ele tambem e exigido: barra o ruido
 * antes de gastar uma consulta.
 */
router.post("/cielo", async (req, res) => {
  const linha = await prisma.integration.findUnique({ where: { provider: cielo.PROVEDOR } });
  const esperado = String(linha?.settings?.webhookToken || "").trim();

  if (esperado) {
    const recebido = String(req.headers["x-jd-token"] || req.headers["cielo-token"] || "").trim();

    if (recebido !== esperado) return res.status(401).json({ message: "Webhook nao autorizado." });
  }

  const paymentId = String(req.body?.PaymentId || req.body?.paymentId || "").trim();
  const tipo = Number(req.body?.ChangeType ?? req.body?.changeType ?? 0);

  // 200 na hora: a Cielo espera isso e reenvia se demorar. O trabalho
  // continua depois de responder.
  res.json({ received: true });

  // ChangeType 1 = mudou o status da transacao. 25 = cancelada ou estornada
  // parcialmente. O resto (recorrencia, antifraude, chargeback) nao muda o
  // estado de um pedido desta loja.
  if (!paymentId || ![1, 25].includes(tipo)) return;

  const store = storeDb();

  try {
    // A verdade vem da API, nunca do corpo do aviso.
    const cobranca = await cielo.consultar(paymentId);

    // O pagamento pode ser de um pedido da loja ou de uma venda do painel.
    const pedidoDaLoja = store ? await store.storeOrder.findFirst({ where: { paymentId } }) : null;

    if (pedidoDaLoja) {
      if (cobranca.status === "paid") {
        const confirmado = await confirmPayment(pedidoDaLoja);
        if (confirmado.ok) await issueInvoice(confirmado.order);
        return;
      }

      if (cobranca.status === "cancelled" || cobranca.status === "failed") {
        await store.storeOrder.update({
          where: { id: pedidoDaLoja.id },
          data: { paymentStatus: "refunded", status: "cancelled" },
        });
      }

      return;
    }

    const venda = await prisma.order.findFirst({ where: { paymentId } });
    if (!venda) {
      console.warn(`[webhook cielo] pagamento ${paymentId} sem pedido correspondente.`);
      return;
    }

    if (cobranca.status === "paid") {
      await prisma.order.update({
        where: { id: venda.id },
        data: { paymentStatus: "paid", status: venda.status === "pending" ? "paid" : venda.status },
      });
      return;
    }

    if (cobranca.status === "cancelled" || cobranca.status === "failed") {
      await prisma.order.update({ where: { id: venda.id }, data: { paymentStatus: "cancelled" } });
    }
  } catch (erro) {
    console.error("[webhook cielo] falha ao processar o aviso:", erro.message);
  }
});

module.exports = router;
