// Carrinho deixado para tras no checkout.
//
// A loja so guarda o que a propria pessoa digitou e so quando ela disse que
// quer o lembrete. Nada aqui manda mensagem: quem faz isso e o sistema
// interno, que le este banco - o lado exposto na internet nunca alcanca o
// WhatsApp da loja.

const express = require("express");
const rateLimit = require("express-rate-limit");
const prisma = require("../lib/prisma");

const router = express.Router();

// Mais apertado que o catalogo: isto escreve no banco, e o que chega e um
// telefone digitado por qualquer um na internet.
const limite = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: Number(process.env.CARRINHO_LIMITE_POR_DEZ_MINUTOS || 20),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Muitas tentativas. Tente de novo em alguns minutos." },
});

const soDigitos = (valor) => String(valor || "").replace(/\D/g, "");

/** Resumo curto do carrinho: o bastante para a mensagem citar o que ficou. */
function resumirItens(itens) {
  if (!Array.isArray(itens)) return [];

  return itens.slice(0, 10).map((item) => ({
    name: String(item?.name || "").slice(0, 120),
    quantity: Math.max(1, Math.min(999, Number(item?.quantity) || 1)),
  }));
}

/**
 * Guarda (ou atualiza) o carrinho de quem ainda nao fechou.
 *
 * Um por telefone: quem volta e tenta de novo atualiza o que ja existia, em
 * vez de gerar uma fila de carrinhos da mesma pessoa - e, com ela, uma fila
 * de mensagens.
 *
 * Sem consentimento o registro nem e criado. Guardar telefone de quem nao
 * autorizou contato so geraria uma base que a loja nao pode usar.
 */
router.post("/abandonado", limite, async (req, res) => {
  try {
    const corpo = req.body || {};
    const telefone = soDigitos(corpo.phone).slice(0, 15);

    if (telefone.length < 10) return res.status(400).json({ message: "Telefone incompleto." });
    if (!corpo.reminderConsent) return res.json({ guardado: false, motivo: "sem consentimento" });

    const itens = resumirItens(corpo.items);
    if (itens.length === 0) return res.status(400).json({ message: "Carrinho vazio." });

    const total = Number(corpo.total);
    if (!Number.isFinite(total) || total <= 0) return res.status(400).json({ message: "Total invalido." });

    const dados = {
      name: String(corpo.name || "").trim().slice(0, 120),
      email: String(corpo.email || "").trim().toLowerCase().slice(0, 160),
      items: itens,
      total,
      reminderConsent: true,
      // Mexeu no carrinho de novo: volta para a fila. O lembrete e sobre o
      // carrinho de agora, nao sobre o de uma semana atras.
      notifiedAt: null,
      recoveredAt: null,
    };

    await prisma.abandonedCart.upsert({
      where: { phone: telefone },
      update: dados,
      create: { ...dados, phone: telefone },
    });

    return res.json({ guardado: true });
  } catch (erro) {
    console.error("Falha ao guardar carrinho abandonado:", erro.message);
    // Falhar aqui nao pode atrapalhar quem esta comprando: a loja responde
    // que nao guardou e o checkout segue normalmente.
    return res.json({ guardado: false });
  }
});

/** Fechou o pedido: o carrinho deixa de estar abandonado. */
async function marcarRecuperado(telefone) {
  const limpo = soDigitos(telefone);
  if (limpo.length < 10) return;

  await prisma.abandonedCart
    .updateMany({ where: { phone: limpo, recoveredAt: null }, data: { recoveredAt: new Date() } })
    .catch((erro) => console.error("Falha ao marcar carrinho recuperado:", erro.message));
}

module.exports = router;
module.exports.marcarRecuperado = marcarRecuperado;
