// WhatsApp do painel: conectar o aparelho e mandar mensagem.
//
// Area do administrador, nao do suporte. Parear o celular da loja e coisa de
// quem toca a loja: o aparelho e dele, o numero e dele, e refazer a leitura
// do QR code acontece toda vez que o WhatsApp Web cai. Obrigar a chamar o
// suporte para isso deixaria o recurso parado.
//
// Nada do que vem na requisicao vira comando aqui: o unico texto que atravessa
// e a mensagem de teste, e ela vai para o numero que o proprio administrador
// digitou.

const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const whatsapp = require("../lib/whatsapp");

const router = express.Router();

router.use(authMiddleware, roleMiddleware(["admin"]));

/** Traduz a falha da ponte em resposta de tela, sem vazar pilha. */
function responderFalha(res, falha) {
  if (falha.naoConfigurado) {
    return res.json({
      configurado: false,
      situacao: "nao_configurado",
      qr: "",
      numero: "",
      erro: falha.message,
    });
  }

  if (falha.foraDoAr) {
    return res.json({
      configurado: true,
      situacao: "fora_do_ar",
      qr: "",
      numero: "",
      erro: falha.message,
    });
  }

  return res.status(400).json({ message: falha.message });
}

router.get("/status", async (req, res) => {
  try {
    const estado = await whatsapp.status();
    return res.json({ configurado: true, ...estado });
  } catch (falha) {
    return responderFalha(res, falha);
  }
});

/**
 * Pede a conexao. Responde na hora, antes do QR code existir.
 *
 * Subir o navegador leva dezenas de segundos; a tela pergunta o status de
 * dois em dois segundos ate o codigo aparecer.
 */
router.post("/conectar", async (req, res) => {
  try {
    const estado = await whatsapp.conectar();
    return res.json({ configurado: true, ...estado });
  } catch (falha) {
    return responderFalha(res, falha);
  }
});

router.post("/desconectar", async (req, res) => {
  try {
    const estado = await whatsapp.desconectar();
    return res.json({ configurado: true, ...estado });
  } catch (falha) {
    return responderFalha(res, falha);
  }
});

/** Mensagem de teste: a unica forma honesta de dizer que a conexao funciona. */
router.post("/teste", async (req, res) => {
  const telefone = String(req.body?.telefone || "").trim();
  const texto =
    String(req.body?.texto || "").trim() ||
    "Teste de conexao do sistema da JD Personalizacoes. Se voce recebeu esta mensagem, esta tudo certo.";

  if (!telefone) return res.status(400).json({ message: "Informe o numero de destino." });

  try {
    const resultado = await whatsapp.enviar(telefone, texto);
    return res.json({ message: "Mensagem enviada.", ...resultado });
  } catch (falha) {
    return responderFalha(res, falha);
  }
});

module.exports = router;
