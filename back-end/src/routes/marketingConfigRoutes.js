const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const { encryptSecret, maskSecret } = require("../lib/integrations");
const { publishSettings } = require("../lib/publishCatalog");

const router = express.Router();

/**
 * O que pode sair daqui.
 *
 * O token da Conversions API nunca vai junto. Sai so a mascara e o "ja
 * existe", e so para quem esta logado (o GET exige login): o token NAO e
 * publico, com ele qualquer um manda evento falso para a conta de anuncio do
 * lojista, e o fim dele ja e pista demais para quem nao deveria ver.
 */
function sanitize(config) {
  // maskSecret ja decifra por dentro: recebe o valor gravado, nao o aberto.
  const mascara = config?.conversionsToken ? maskSecret(config.conversionsToken) : "";

  return {
    facebookPixelId: config?.facebookPixelId || "",
    pixelEnabled: Boolean(config?.pixelEnabled && config?.facebookPixelId),
    temToken: Boolean(mascara),
    tokenMascarado: mascara,
    testEventCode: config?.testEventCode || "",
  };
}

// Com login: a resposta traz o fim do token e o codigo de teste, e a loja
// publica nao usa esta rota (le o pixel pelo catalogo publicado).
router.get("/", authMiddleware, async (req, res) => {
  const config = await prisma.marketingConfig.findFirst({
    orderBy: { createdAt: "desc" },
  });

  return res.json(sanitize(config));
});

router.put("/", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const facebookPixelId = String(req.body.facebookPixelId || "").replace(/\D/g, "");
    const pixelEnabled = Boolean(req.body.pixelEnabled);
    const testEventCode = String(req.body.testEventCode || "").trim().slice(0, 40);

    const current = await prisma.marketingConfig.findFirst({
      orderBy: { createdAt: "desc" },
    });

    // Campo em branco mantem o token salvo.
    //
    // A tela nunca recebe o token de volta, so a mascara. Sem esta regra,
    // salvar qualquer outro ajuste da pagina apagaria o token sem o lojista
    // perceber - e as conversoes parariam de chegar em silencio. Para tirar
    // de verdade existe o `removerToken`.
    const enviado = String(req.body.conversionsToken || "").trim();

    let conversionsToken = current?.conversionsToken || "";
    if (req.body.removerToken === true) conversionsToken = "";
    else if (enviado) conversionsToken = encryptSecret(enviado);

    const dados = { facebookPixelId, pixelEnabled, conversionsToken, testEventCode };

    const config = current
      ? await prisma.marketingConfig.update({ where: { id: current.id }, data: dados })
      : await prisma.marketingConfig.create({ data: dados });

    // Leva o pixel para o banco da loja na hora.
    //
    // Era so isto que faltava para o pixel nunca aparecer no site. O painel
    // salvava aqui, dizia "salvo com sucesso", e a vitrine continuava lendo
    // o valor antigo do banco DELA - que e o unico que o site enxerga. O
    // pixel so chegava na loja quando alguem republicava o catalogo inteiro,
    // por outro motivo qualquer. Quem so queria ligar o pixel esperava para
    // sempre, sem nenhum aviso de que faltava um passo.
    //
    // Todas as outras telas de ajuste ja publicavam ao salvar (empresa,
    // aparencia, pagamentos, status). Marketing era a unica fora do padrao.
    const publicado = await publishSettings();

    return res.json({
      message: publicado?.published
        ? "Configuracoes de marketing salvas e publicadas no site."
        : "Configuracoes de marketing salvas, mas o site ainda nao foi atualizado.",
      config: sanitize(config),
      publicado: Boolean(publicado?.published),
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao salvar marketing." });
  }
});

module.exports = router;
