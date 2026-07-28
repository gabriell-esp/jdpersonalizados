const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");

const router = express.Router();

function sanitize(config) {
  return {
    facebookPixelId: config?.facebookPixelId || "",
    pixelEnabled: Boolean(config?.pixelEnabled && config?.facebookPixelId),
  };
}

router.get("/", async (req, res) => {
  const config = await prisma.marketingConfig.findFirst({
    orderBy: { createdAt: "desc" },
  });

  return res.json(sanitize(config));
});

router.put("/", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const facebookPixelId = String(req.body.facebookPixelId || "").replace(/\D/g, "");
    const pixelEnabled = Boolean(req.body.pixelEnabled);

    const current = await prisma.marketingConfig.findFirst({
      orderBy: { createdAt: "desc" },
    });

    const config = current
      ? await prisma.marketingConfig.update({ where: { id: current.id }, data: { facebookPixelId, pixelEnabled } })
      : await prisma.marketingConfig.create({ data: { facebookPixelId, pixelEnabled } });

    return res.json({
      message: "Configuracoes de marketing salvas com sucesso.",
      config: sanitize(config),
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao salvar marketing." });
  }
});

module.exports = router;
