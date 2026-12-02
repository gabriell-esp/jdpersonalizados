// Estado da loja publica.
//
// O sistema interno grava aqui se as vendas estao liberadas. Quando estao
// suspensas, a loja continua no ar - o que some e o catalogo, e o checkout
// passa a recusar. Nada e apagado, entao religar e imediato.
//
// O valor fica em memoria por alguns segundos: a vitrine consulta isto em toda
// visita, e nao vale ir ao banco a cada uma.

const prisma = require("./prisma");

const VALIDADE_MS = 10_000;
let cache = { quando: 0, valor: null };

const PADRAO = {
  salesEnabled: true,
  closedTitle: "",
  closedMessage: "",
  // Null = a loja nao oferece retirada no balcao. A rota de pedido confere
  // isto antes de aceitar "pickup" vindo do navegador.
  pickup: null,
};

async function storeStatus() {
  const agora = Date.now();
  if (cache.valor && agora - cache.quando < VALIDADE_MS) return cache.valor;

  try {
    const setting = await prisma.storeSetting.findUnique({ where: { key: "status" } });
    const valor = { ...PADRAO, ...(setting?.value || {}) };

    cache = { quando: agora, valor };
    return valor;
  } catch (error) {
    // Sem conseguir ler, a loja segue aberta: derrubar as vendas por uma
    // falha de leitura seria pior do que o contrario
    console.error("[store-api] estado da loja:", error.message);
    return PADRAO;
  }
}

/** Barra o checkout enquanto as vendas estiverem suspensas. */
async function exigirVendasAbertas(req, res, next) {
  const status = await storeStatus();

  if (!status.salesEnabled) {
    return res.status(503).json({
      message: status.closedMessage || "A loja esta temporariamente sem vendas no site.",
      salesEnabled: false,
    });
  }

  return next();
}

module.exports = { exigirVendasAbertas, storeStatus };
