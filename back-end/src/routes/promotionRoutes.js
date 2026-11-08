// Promocoes da loja: criar, editar, ligar e desligar.
//
// Quem mexe aqui mexe no preco que o cliente paga, entao e area de quem
// administra a loja - a mesma permissao das formas de pagamento e do estado
// das vendas, nao a do suporte.
//
// Toda gravacao republica o catalogo: a loja cobra pelo preco publicado, e
// uma promocao salva que nao chegou la seria uma promocao que o cliente ve no
// painel e nao existe na vitrine.

const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const { publishAll } = require("../lib/publishCatalog");
const { ALCANCES, TIPOS, alcanca, estaNoAr, precoSob } = require("../lib/promocoes");

const router = express.Router();

router.use(authMiddleware, permissionMiddleware("settings.manage"));

function mapPromocao(promocao, quantos = null) {
  return {
    id: promocao.id,
    name: promocao.name,
    discountType: promocao.discountType,
    discountValue: Number(promocao.discountValue),
    scope: promocao.scope,
    categoryId: promocao.categoryId,
    categoryName: promocao.category?.name || "",
    tag: promocao.tag,
    productIds: (promocao.products || []).map((escolha) => escolha.productId),
    startsAt: promocao.startsAt,
    endsAt: promocao.endsAt,
    whileStock: promocao.whileStock,
    isActive: promocao.isActive,
    /** Esta valendo neste instante, somando ligado e calendario. */
    noAr: estaNoAr(promocao),
    /** Quantos produtos ela alcanca hoje. Null quando nao foi contado. */
    alcanceAtual: quantos,
    createdAt: promocao.createdAt,
  };
}

const incluir = {
  category: { select: { name: true } },
  products: { select: { productId: true } },
};

/** Campos limpos e conferidos. Devolve { erro } quando algo nao serve. */
function lerCorpo(corpo) {
  const name = String(corpo?.name || "").trim().slice(0, 120);
  if (name.length < 2) return { erro: "De um nome a promocao." };

  const discountType = TIPOS.includes(corpo?.discountType) ? corpo.discountType : "percentual";
  const discountValue = Number(corpo?.discountValue);

  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return { erro: "Informe o valor do desconto." };
  }

  if (discountType === "percentual" && discountValue > 90) {
    // Mais de 90% quase sempre e virgula no lugar errado. Barrar aqui custa
    // um aviso; deixar passar custa a loja vendendo a 1% do preco.
    return { erro: "Desconto acima de 90% precisa ser feito pelo preco final, nao por porcentagem." };
  }

  const scope = ALCANCES.includes(corpo?.scope) ? corpo.scope : "produtos";

  const startsAt = corpo?.startsAt ? new Date(corpo.startsAt) : null;
  const endsAt = corpo?.endsAt ? new Date(corpo.endsAt) : null;

  if (startsAt && Number.isNaN(startsAt.getTime())) return { erro: "Data de inicio invalida." };
  if (endsAt && Number.isNaN(endsAt.getTime())) return { erro: "Data de fim invalida." };
  if (startsAt && endsAt && endsAt <= startsAt) return { erro: "A data de fim precisa ser depois do inicio." };

  if (scope === "categoria" && !corpo?.categoryId) return { erro: "Escolha a categoria." };
  if (scope === "tag" && !String(corpo?.tag || "").trim()) return { erro: "Informe a caracteristica (tag)." };

  const productIds = Array.isArray(corpo?.productIds)
    ? [...new Set(corpo.productIds.map((id) => String(id)).filter(Boolean))]
    : [];

  if (scope === "produtos" && productIds.length === 0) return { erro: "Escolha ao menos um produto." };

  return {
    dados: {
      name,
      discountType,
      discountValue,
      scope,
      categoryId: scope === "categoria" ? String(corpo.categoryId) : null,
      tag: scope === "tag" ? String(corpo.tag).trim().slice(0, 60) : "",
      startsAt,
      endsAt,
      whileStock: Boolean(corpo?.whileStock),
      isActive: corpo?.isActive === undefined ? true : Boolean(corpo.isActive),
    },
    productIds,
  };
}

/** Produtos a venda, para contar alcance e montar a previa. */
function produtosParaContar() {
  return prisma.product.findMany({
    where: { status: "active" },
    select: {
      id: true,
      name: true,
      sku: true,
      slug: true,
      salePrice: true,
      promotionalPrice: true,
      stockQuantity: true,
      categoryId: true,
      tags: true,
      mainImageUrl: true,
    },
  });
}

router.get("/", async (req, res) => {
  try {
    const [promocoes, produtos] = await Promise.all([
      prisma.promotion.findMany({ include: incluir, orderBy: { createdAt: "desc" } }),
      produtosParaContar(),
    ]);

    return res.json(
      promocoes.map((promocao) =>
        mapPromocao(
          promocao,
          produtos.filter((produto) => alcanca(promocao, produto)).length,
        ),
      ),
    );
  } catch (erro) {
    console.error("Falha ao listar promocoes:", erro.message);
    return res.status(500).json({ message: "Nao foi possivel carregar as promocoes." });
  }
});

/**
 * Previa: quais produtos esta regra pega e por quanto cada um ficaria.
 *
 * Existe para o lote nao ser as cegas. Aplicar desconto em "tudo" sem ver
 * antes que isso inclui o item mais caro da loja e o tipo de engano que so
 * aparece depois da primeira venda.
 */
router.post("/previa", async (req, res) => {
  try {
    const { erro, dados, productIds } = lerCorpo(req.body);
    if (erro) return res.status(400).json({ message: erro });

    const regra = { ...dados, products: productIds.map((id) => ({ productId: id })) };
    const produtos = await produtosParaContar();

    const atingidos = produtos
      .filter((produto) => alcanca(regra, produto))
      .map((produto) => {
        const precoCheio = Number(produto.salePrice);
        const comPromocao = precoSob(regra, precoCheio);

        return {
          id: produto.id,
          name: produto.name,
          sku: produto.sku,
          mainImageUrl: produto.mainImageUrl,
          precoCheio,
          // Nulo = o desconto nao produz preco valido para este produto.
          precoComPromocao: comPromocao,
          // O que ja estava anunciado. Se for menor, e ele que continua
          // valendo: o cliente nunca paga mais que o menor preco anunciado.
          precoJaAnunciado:
            produto.promotionalPrice === null ? null : Number(produto.promotionalPrice),
          semEstoque: Number(produto.stockQuantity || 0) <= 0,
        };
      });

    return res.json({ total: atingidos.length, produtos: atingidos.slice(0, 200) });
  } catch (erro) {
    console.error("Falha na previa da promocao:", erro.message);
    return res.status(500).json({ message: "Nao foi possivel montar a previa." });
  }
});

/** Republica o catalogo em segundo plano: a tela nao espera por isso. */
function republicar() {
  publishAll().catch((erro) => console.error("[promocoes] falha ao republicar:", erro.message));
}

router.post("/", async (req, res) => {
  try {
    const { erro, dados, productIds } = lerCorpo(req.body);
    if (erro) return res.status(400).json({ message: erro });

    const promocao = await prisma.promotion.create({
      data: {
        ...dados,
        products: { create: productIds.map((productId) => ({ productId })) },
      },
      include: incluir,
    });

    republicar();

    return res.status(201).json(mapPromocao(promocao));
  } catch (erro) {
    console.error("Falha ao criar promocao:", erro.message);
    return res.status(500).json({ message: "Nao foi possivel criar a promocao." });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const existente = await prisma.promotion.findUnique({ where: { id: req.params.id } });
    if (!existente) return res.status(404).json({ message: "Promocao nao encontrada." });

    const { erro, dados, productIds } = lerCorpo(req.body);
    if (erro) return res.status(400).json({ message: erro });

    const promocao = await prisma.promotion.update({
      where: { id: existente.id },
      data: {
        ...dados,
        products: { deleteMany: {}, create: productIds.map((productId) => ({ productId })) },
      },
      include: incluir,
    });

    republicar();

    return res.json(mapPromocao(promocao));
  } catch (erro) {
    console.error("Falha ao salvar promocao:", erro.message);
    return res.status(500).json({ message: "Nao foi possivel salvar a promocao." });
  }
});

/** Liga e desliga sem abrir o formulario: e o botao que mais se usa. */
router.patch("/:id/ativa", async (req, res) => {
  try {
    const existente = await prisma.promotion.findUnique({ where: { id: req.params.id } });
    if (!existente) return res.status(404).json({ message: "Promocao nao encontrada." });

    const promocao = await prisma.promotion.update({
      where: { id: existente.id },
      data: { isActive: !existente.isActive },
      include: incluir,
    });

    republicar();

    return res.json(mapPromocao(promocao));
  } catch (erro) {
    console.error("Falha ao ligar/desligar promocao:", erro.message);
    return res.status(500).json({ message: "Nao foi possivel mudar a promocao." });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const existente = await prisma.promotion.findUnique({ where: { id: req.params.id } });
    if (!existente) return res.status(404).json({ message: "Promocao nao encontrada." });

    await prisma.promotion.delete({ where: { id: existente.id } });

    republicar();

    return res.status(204).send();
  } catch (erro) {
    console.error("Falha ao remover promocao:", erro.message);
    return res.status(500).json({ message: "Nao foi possivel remover a promocao." });
  }
});

module.exports = router;
