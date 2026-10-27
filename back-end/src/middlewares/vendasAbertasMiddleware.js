const prisma = require("../lib/prisma");

/**
 * Barra a venda do vendedor externo enquanto as vendas estiverem suspensas.
 *
 * Quem administra a loja continua vendendo pelo painel: foi essa pessoa que
 * apertou o botao e ela enxerga o que esta acontecendo com o catalogo. O
 * vendedor externo esta na rua, sem essa visao, e e justamente quem nao pode
 * fechar pedido com preco ou estoque em reorganizacao.
 *
 * A checagem e pelo cargo, no servidor: nenhum ajuste no celular contorna.
 */
async function vendasAbertasMiddleware(req, res, next) {
  const ehVendedorExterno = (req.user?.permissions || []).includes("seller.module");
  if (!ehVendedorExterno) return next();

  try {
    const config = await prisma.storeConfig.findFirst({ orderBy: { createdAt: "asc" } });

    if (config && !config.salesEnabled) {
      // A mensagem configurada e escrita para o visitante do site ("fale
      // conosco pelo WhatsApp"), e nao serve para quem trabalha na loja.
      return res.status(503).json({
        message: "As vendas estao suspensas pela loja. Fale com a empresa antes de fechar o pedido.",
        salesEnabled: false,
      });
    }

    return next();
  } catch (error) {
    // Sem conseguir ler a configuracao, a venda passa: travar o vendedor por
    // uma falha de leitura seria pior do que o contrario
    console.error("Falha ao conferir o estado das vendas:", error.message);
    return next();
  }
}

module.exports = vendasAbertasMiddleware;
