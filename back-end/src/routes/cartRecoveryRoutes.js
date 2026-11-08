// Carrinhos deixados para tras, para quem administra a loja acompanhar.
//
// A tela existe para medir se a recuperacao esta funcionando - quantos
// carrinhos ficaram, quantos receberam lembrete, quantos viraram venda. Nao
// para virar lista de contatos: o telefone sai mascarado, e nao ha rota aqui
// que mande mensagem para um numero escolhido a mao.

const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const { enviarLembretes, resumo } = require("../lib/recuperacaoDeVenda");

const router = express.Router();

router.use(authMiddleware, permissionMiddleware("settings.manage"));

router.get("/", async (req, res) => {
  try {
    return res.json(await resumo({ limite: Math.min(Number(req.query.limite) || 50, 200) }));
  } catch (erro) {
    console.error("Falha ao listar carrinhos abandonados:", erro.message);
    return res.status(500).json({ message: "Nao foi possivel carregar os carrinhos." });
  }
});

/**
 * Roda a fila agora, sem esperar o relogio.
 *
 * Serve para conferir a configuracao depois de mexer nela. Continua sujeito a
 * todas as regras: so sai lembrete de carrinho que ja passou da espera, que
 * tem consentimento e que ainda nao virou pedido.
 */
router.post("/enviar-agora", async (req, res) => {
  try {
    const resultado = await enviarLembretes();

    if (resultado.desligado) {
      return res.status(400).json({ message: "A recuperacao de venda esta desligada." });
    }

    if (resultado.semWhatsApp) {
      return res.status(400).json({ message: "O WhatsApp nao esta configurado neste servidor." });
    }

    return res.json({
      message: resultado.enviados
        ? `${resultado.enviados} lembrete(s) enviado(s).`
        : "Nenhum carrinho na hora de receber lembrete.",
      ...resultado,
    });
  } catch (erro) {
    console.error("Falha ao enviar lembretes:", erro.message);
    return res.status(500).json({ message: "Nao foi possivel enviar os lembretes." });
  }
});

module.exports = router;
