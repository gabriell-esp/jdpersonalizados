// Cotacao de frete para a loja.
//
// Esta e a unica rota publica do sistema interno alem do callback do OAuth, e
// por um motivo: o token do Melhor Envio mora aqui dentro e nao pode sair. A
// loja manda o CEP e o que esta no carrinho; quem conversa com o Melhor Envio
// e este lado, com a credencial que nunca atravessa para o lado exposto.
//
// O navegador informa apenas PRODUTO e QUANTIDADE. Medida, peso e preco sao
// lidos daqui, do cadastro: aceitar isso do navegador seria deixar qualquer um
// pedir frete de geladeira pagando preco de caneta.

const express = require("express");
const rateLimit = require("express-rate-limit");
const prisma = require("../lib/prisma");
const melhorEnvio = require("../lib/melhorEnvio");

const router = express.Router();

/** Quantos produtos diferentes uma cotacao aceita. */
const MAXIMO_DE_ITENS = 50;

// Cada cotacao e uma chamada a uma API de terceiro, que cobra e tem limite
// proprio. Mais apertado que o teto geral da API, de proposito.
const limite = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.FRETE_LIMITE_POR_MINUTO || 30),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Muitas cotacoes seguidas. Tente novamente em instantes." },
});

router.post("/cotar", limite, async (req, res) => {
  try {
    const cep = String(req.body?.cep || "").replace(/\D/g, "");

    if (cep.length !== 8) {
      return res.status(400).json({ message: "Informe um CEP valido." });
    }

    const pedidos = Array.isArray(req.body?.itens) ? req.body.itens.slice(0, MAXIMO_DE_ITENS) : [];

    // Junta as repeticoes: o mesmo produto em duas variacoes e uma linha so
    // para o transportador, que carrega caixa e nao variacao.
    const quantidadePorProduto = new Map();

    for (const item of pedidos) {
      const id = String(item?.produtoId || "").trim();
      const quantidade = Math.floor(Number(item?.quantidade) || 0);

      if (!id || quantidade < 1) continue;
      quantidadePorProduto.set(id, (quantidadePorProduto.get(id) || 0) + Math.min(quantidade, 999));
    }

    if (quantidadePorProduto.size === 0) {
      return res.status(400).json({ message: "Carrinho vazio." });
    }

    const produtos = await prisma.product.findMany({
      where: { id: { in: [...quantidadePorProduto.keys()] } },
      select: {
        id: true,
        name: true,
        length: true,
        width: true,
        height: true,
        weight: true,
        salePrice: true,
        freightQuoteAbove: true,
      },
    });

    if (produtos.length === 0) {
      return res.status(400).json({ message: "Nenhum produto do carrinho foi encontrado." });
    }

    // Acima do limite do cadastro, a cotacao automatica para de servir: ela
    // nao enxerga carga fechada nem negociacao com a transportadora, e no
    // atacado costuma sair mais cara do que a loja consegue por telefone.
    // Melhor dizer "a gente cota" do que anunciar um frete ruim.
    //
    // Basta um produto passar do limite: o pedido vai num envio so.
    const acimaDoLimite = produtos.filter((produto) => {
      const limite = Number(produto.freightQuoteAbove || 0);
      return limite > 0 && quantidadePorProduto.get(produto.id) > limite;
    });

    if (acimaDoLimite.length > 0) {
      return res.json({
        opcoes: [],
        sobConsulta: true,
        produtos: acimaDoLimite.map((produto) => produto.name),
        message:
          "Nesta quantidade o frete e cotado direto com a transportadora para sair mais barato. " +
          "Finalize o pedido e combinamos o valor da entrega com voce.",
      });
    }

    const opcoes = await melhorEnvio.cotar({
      cepDestino: cep,
      itens: produtos.map((produto) => ({ produto, quantidade: quantidadePorProduto.get(produto.id) })),
    });

    if (opcoes.length === 0) {
      return res.status(200).json({ opcoes: [], message: "Nenhuma transportadora atende este CEP." });
    }

    return res.json({ opcoes });
  } catch (error) {
    // Pedido malformado e culpa de quem pediu; o resto e nosso.
    if (error.pedidoRuim) return res.status(400).json({ message: error.message });

    // Falta de medida no cadastro nao e erro do cliente que esta comprando:
    // a loja e que esta incompleta. O recado inteiro fica no log, para o
    // lojista achar o produto; para quem compra vai o essencial.
    if (error.semMedidas) {
      console.error("[frete] sem medidas:", error.message);
      return res.status(503).json({ message: "Nao foi possivel calcular o frete para estes produtos." });
    }

    console.error("[frete] cotacao:", error.message);
    return res.status(502).json({ message: "Nao foi possivel calcular o frete agora." });
  }
});

module.exports = router;
