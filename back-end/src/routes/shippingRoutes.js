// Frete e etiquetas (Melhor Envio).
//
// Quase tudo aqui e area do suporte. A excecao e o callback do OAuth: ele
// chega como redirecionamento do navegador do lojista, sem cabecalho de
// autenticacao, e por isso e protegido pelo `state` assinado que saiu daqui.

const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const supportMiddleware = require("../middlewares/supportMiddleware");
const melhorEnvio = require("../lib/melhorEnvio");

const router = express.Router();

/** Para onde o navegador volta depois de autorizar. */
function telaDeIntegracoes(resultado, detalhe) {
  const base = String(process.env.DASHBOARD_URL || "http://localhost:3001").replace(/\/+$/, "");
  // Vai o id do provedor como a tela o conhece ("melhor_envio"), nao o trecho
  // da rota: assim o painel compara direto, sem traduzir nome.
  const params = new URLSearchParams({ integracao: melhorEnvio.PROVEDOR, resultado });
  if (detalhe) params.set("detalhe", detalhe.slice(0, 200));
  return `${base}/?${params.toString()}`;
}

/** Situacao da conexao, para a tela. Nunca devolve token. */
router.get("/melhor-envio/status", authMiddleware, supportMiddleware, async (req, res) => {
  try {
    return res.json(await melhorEnvio.situacao());
  } catch (error) {
    console.error("[frete] status:", error.message);
    return res.status(500).json({ message: "Nao foi possivel ler a situacao da integracao." });
  }
});

/**
 * Comeca o fluxo de autorizacao.
 *
 * Devolve a URL em vez de redirecionar: quem chama e a tela, por fetch, e um
 * redirecionamento numa chamada dessas nao leva o lojista a lugar nenhum.
 */
router.get("/melhor-envio/authorize", authMiddleware, supportMiddleware, async (req, res) => {
  try {
    return res.json({ url: await melhorEnvio.urlDeAutorizacao() });
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
});

/** Volta do Melhor Envio com o code. Publica por natureza, protegida pelo state. */
router.get("/melhor-envio/callback", async (req, res) => {
  const { code, state, error, error_description: descricao } = req.query;

  // O lojista pode simplesmente ter clicado em negar.
  if (error) {
    return res.redirect(telaDeIntegracoes("negado", String(descricao || error)));
  }

  if (!melhorEnvio.conferirEstado(state)) {
    // Sem state valido nao da para saber se o pedido saiu daqui. Pode ser um
    // link antigo (o state vence em 10 minutos) ou alguem tentando trocar a
    // conta conectada por outra.
    return res.redirect(telaDeIntegracoes("estado-invalido", "Refaca a conexao pelo painel."));
  }

  if (!code) {
    return res.redirect(telaDeIntegracoes("sem-codigo", "O Melhor Envio nao enviou o codigo."));
  }

  try {
    await melhorEnvio.trocarCodigo(code);
    return res.redirect(telaDeIntegracoes("ok"));
  } catch (erro) {
    console.error("[frete] callback:", erro.message);
    return res.redirect(telaDeIntegracoes("falhou", erro.message));
  }
});

/** Esquece a autorizacao guardada aqui. */
router.post("/melhor-envio/disconnect", authMiddleware, supportMiddleware, async (req, res) => {
  try {
    await melhorEnvio.desconectar();
    return res.json({ message: "Conta desconectada. A autorizacao continua valida no Melhor Envio." });
  } catch (error) {
    console.error("[frete] desconectar:", error.message);
    return res.status(500).json({ message: "Nao foi possivel desconectar." });
  }
});

module.exports = router;
