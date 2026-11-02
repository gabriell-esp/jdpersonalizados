// Controle dos arquivos a caminho do servidor de arquivos.
//
// Area do suporte, e so dele: quem opera a loja nao tem por que saber que
// existe uma fila de envio, e menos ainda mexer nela. O lojista ve imagens
// funcionando; se alguma ainda esta no disco da VPS, isso e problema de quem
// cuida do servidor.

const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const supportMiddleware = require("../middlewares/supportMiddleware");
const { estado } = require("../lib/storage");
const { adotarOQueJaEstaNaVps, listar, processarFila, resumo } = require("../lib/uploadQueue");

const router = express.Router();

router.use(authMiddleware, supportMiddleware);

router.get("/files", async (req, res) => {
  try {
    const { config, aviso } = await estado();

    const [contagem, arquivos] = await Promise.all([
      resumo(),
      listar({ status: req.query.status, limite: req.query.limite }),
    ]);

    return res.json({
      // Endereco publico, nao credencial: e o que o navegador do cliente ja
      // enxerga em cada imagem. Endereco interno, usuario e chave nao saem daqui.
      ligado: Boolean(config),
      publicBaseUrl: config?.publicBaseUrl || "",
      // Ligado e ainda assim sem enviar: diz o que falta, em vez de deixar a
      // tela afirmar que esta desligado em Integracoes.
      aviso,
      ...contagem,
      arquivos,
    });
  } catch (error) {
    console.error("Falha ao listar os arquivos do servidor:", error.message);
    return res.status(500).json({ message: "Nao foi possivel listar os arquivos." });
  }
});

/** Tenta a fila agora. Quem acabou de arrumar o SFTP nao espera a rodada. */
router.post("/files/retry", async (req, res) => {
  try {
    // Varre o disco antes: quem clica aqui depois de arrumar o servidor quer
    // que tudo suba, inclusive o que chegou na VPS por outro caminho.
    const { adotados } = await adotarOQueJaEstaNaVps();
    const resultado = await processarFila({ agora: true });

    if (resultado.parada) {
      const { aviso } = await estado();

      return res.status(400).json({
        message: aviso || "O servidor de arquivos (CDN) esta desligado em Integracoes.",
      });
    }

    const encontrados = adotados ? `${adotados} arquivo(s) da VPS entraram na fila. ` : "";

    const mensagem = resultado.erro
      ? `Servidor de arquivos inacessivel: ${resultado.erro}`
      : `${encontrados}${resultado.enviados} enviado(s), ${resultado.falhas} com falha. ` +
        `${resultado.restantes} ainda na fila.`;

    return res.json({ ...resultado, message: mensagem });
  } catch (error) {
    console.error("Falha ao processar a fila de arquivos:", error.message);
    return res.status(500).json({ message: "Nao foi possivel processar a fila." });
  }
});

module.exports = router;
