const express = require("express");
const prisma = require("../lib/prisma");
const { storeDb } = require("../lib/storeDb");
const { decryptSecret } = require("../lib/integrations");
const { confirmPayment, issueInvoice } = require("../services/orderFlow");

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

module.exports = router;
