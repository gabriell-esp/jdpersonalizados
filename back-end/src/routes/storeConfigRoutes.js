const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const { publishStoreStatus } = require("../lib/publishCatalog");
const { MENSAGEM_PADRAO } = require("../lib/recuperacaoDeVenda");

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
    personalizationDays: config.personalizationDays,
    personalizationFreeAbove: Number(config.personalizationFreeAbove || 0),
    cartRecoveryEnabled: config.cartRecoveryEnabled,
    cartRecoveryMinutes: config.cartRecoveryMinutes,
    cartRecoveryMessage: config.cartRecoveryMessage || MENSAGEM_PADRAO,
    pickupEnabled: config.pickupEnabled,
    pickupLabel: config.pickupLabel,
    pickupAddress: config.pickupAddress,
    pickupHours: config.pickupHours,
    pickupNote: config.pickupNote,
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

    // Teto de 120 dias: nao e regra de negocio, e defesa contra o dedo
    // escorregando no teclado e a loja anunciar entrega para o ano que vem.
    if (req.body?.personalizationDays !== undefined) {
      const dias = Number(req.body.personalizationDays);
      if (!Number.isFinite(dias) || dias < 0 || dias > 120) {
        return res.status(400).json({ message: "O prazo de personalizacao deve ser de 0 a 120 dias." });
      }

      dados.personalizationDays = Math.round(dias);
    }

    // A partir de quanto na sacola a gravacao sai de graca. Zero desliga.
    if (req.body?.personalizationFreeAbove !== undefined) {
      const limite = Number(String(req.body.personalizationFreeAbove).replace(",", "."));

      if (!Number.isFinite(limite) || limite < 0) {
        return res.status(400).json({ message: "O valor da isencao de personalizacao deve ser zero ou mais." });
      }

      dados.personalizationFreeAbove = Number(limite.toFixed(2));
    }

    if (req.body?.cartRecoveryEnabled !== undefined) {
      dados.cartRecoveryEnabled = Boolean(req.body.cartRecoveryEnabled);
    }

    if (req.body?.cartRecoveryMinutes !== undefined) {
      const minutos = Number(req.body.cartRecoveryMinutes);

      // Menos de cinco minutos incomoda quem ainda esta decidindo; mais
      // de uma semana fala com quem ja comprou em outro lugar.
      if (!Number.isFinite(minutos) || minutos < 5 || minutos > 10080) {
        return res.status(400).json({ message: "O lembrete deve esperar de 5 minutos a 7 dias." });
      }

      dados.cartRecoveryMinutes = Math.round(minutos);
    }

    if (req.body?.cartRecoveryMessage !== undefined) {
      dados.cartRecoveryMessage = String(req.body.cartRecoveryMessage).trim().slice(0, 600);
    }

    if (req.body?.pickupLabel !== undefined) {
      dados.pickupLabel = String(req.body.pickupLabel).trim().slice(0, 60) || "Retirar no balcao";
    }

    if (req.body?.pickupAddress !== undefined) {
      dados.pickupAddress = String(req.body.pickupAddress).trim().slice(0, 300);
    }

    if (req.body?.pickupHours !== undefined) {
      dados.pickupHours = String(req.body.pickupHours).trim().slice(0, 200);
    }

    if (req.body?.pickupNote !== undefined) {
      dados.pickupNote = String(req.body.pickupNote).trim().slice(0, 300);
    }

    // Ligar a retirada sem dizer ONDE retirar deixaria o cliente
    // escolhendo uma opcao que nao explica nada. O endereco e o minimo.
    if (req.body?.pickupEnabled !== undefined) {
      const ligando = Boolean(req.body.pickupEnabled);
      const endereco = dados.pickupAddress ?? atual.pickupAddress;

      if (ligando && !String(endereco || "").trim()) {
        return res.status(400).json({ message: "Informe o endereco de retirada antes de ligar a opcao." });
      }

      dados.pickupEnabled = ligando;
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
