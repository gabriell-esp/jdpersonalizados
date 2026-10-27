const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const { publishStoreStatus } = require("../lib/publishCatalog");

const router = express.Router();

/** Sempre existe uma configuracao: na primeira vez ela nasce com a loja aberta. */
async function loadConfig() {
  const existente = await prisma.storeConfig.findFirst({ orderBy: { createdAt: "asc" } });
  if (existente) return existente;

  return prisma.storeConfig.create({ data: {} });
}

function mapConfig(config) {
  return {
    id: config.id,
    salesEnabled: config.salesEnabled,
    closedTitle: config.closedTitle,
    closedMessage: config.closedMessage,
    updatedAt: config.updatedAt,
  };
}

router.get("/", authMiddleware, async (req, res) => {
  try {
    return res.json(mapConfig(await loadConfig()));
  } catch (error) {
    console.error("Falha ao carregar o estado da loja:", error.message);
    return res.status(500).json({ message: "Nao foi possivel carregar o estado da loja." });
  }
});

/**
 * Liga e desliga as vendas do site.
 *
 * Desligar nao apaga nada: o catalogo publicado continua no banco da loja e a
 * store-api e quem para de entregar produto e de aceitar pedido. Religar e
 * instantaneo, sem republicar o catalogo inteiro.
 */
router.put("/", authMiddleware, permissionMiddleware("settings.manage"), async (req, res) => {
  try {
    const atual = await loadConfig();
    const dados = {};

    if (req.body?.salesEnabled !== undefined) dados.salesEnabled = Boolean(req.body.salesEnabled);

    if (req.body?.closedTitle !== undefined) {
      dados.closedTitle = String(req.body.closedTitle).trim().slice(0, 120);
    }

    if (req.body?.closedMessage !== undefined) {
      dados.closedMessage = String(req.body.closedMessage).trim().slice(0, 500);
    }

    const config = await prisma.storeConfig.update({ where: { id: atual.id }, data: dados });

    const publicado = await publishStoreStatus();

    return res.json({
      ...mapConfig(config),
      publicado: Boolean(publicado?.published),
      message: config.salesEnabled
        ? "Vendas liberadas no site e para o vendedor externo."
        : "Vendas suspensas. O site segue no ar sem catalogo, e o vendedor externo nao fecha pedido.",
    });
  } catch (error) {
    console.error("Falha ao salvar o estado da loja:", error.message);
    return res.status(500).json({ message: "Nao foi possivel salvar o estado da loja." });
  }
});

module.exports = router;
module.exports.loadConfig = loadConfig;
