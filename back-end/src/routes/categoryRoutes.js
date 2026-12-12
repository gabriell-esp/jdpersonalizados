const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const { slugify } = require("../lib/slug");
const { publishCategories, publishProduct } = require("../lib/publishCatalog");

/** Vazio vira nulo: "nao cobra" e diferente de "cobra zero". */
function taxaDoCorpo(bruto) {
  if (bruto === undefined || bruto === null || String(bruto).trim() === "") return null;

  const valor = Number(String(bruto).replace(",", "."));
  return Number.isFinite(valor) && valor >= 0 ? Number(valor.toFixed(2)) : null;
}

const router = express.Router();

const categoryInclude = {
  _count: { select: { products: true, children: true } },
  parent: { select: { id: true, name: true } },
};

function mapCategory(category) {
  return {
    ...category,
    productCount: category._count?.products ?? 0,
    subcategoryCount: category._count?.children ?? 0,
    parentName: category.parent?.name || null,
  };
}

// Resolve a categoria pai informada. Regras: nao pode ser ela mesma, nao pode
// ser uma subcategoria (a hierarquia tem no maximo dois niveis) e uma categoria
// que ja tem subcategorias nao pode virar subcategoria de outra.
async function resolveParentId(rawParentId, currentCategoryId = null) {
  const parentId = String(rawParentId || "").trim();
  if (!parentId) return null;

  if (currentCategoryId && parentId === currentCategoryId) {
    const error = new Error("Uma categoria nao pode ser subcategoria dela mesma.");
    error.statusCode = 400;
    throw error;
  }

  const parent = await prisma.category.findUnique({
    where: { id: parentId },
    include: { _count: { select: { children: true } } },
  });

  if (!parent) {
    const error = new Error("Categoria pai nao encontrada.");
    error.statusCode = 400;
    throw error;
  }

  if (parent.parentId) {
    const error = new Error("So e possivel criar subcategoria dentro de uma categoria principal.");
    error.statusCode = 400;
    throw error;
  }

  if (currentCategoryId) {
    const current = await prisma.category.findUnique({
      where: { id: currentCategoryId },
      include: { _count: { select: { children: true } } },
    });

    if (current?._count.children > 0) {
      const error = new Error("Esta categoria ja possui subcategorias e nao pode virar subcategoria.");
      error.statusCode = 400;
      throw error;
    }
  }

  return parent.id;
}

async function uniqueCategorySlug(name, currentCategoryId = null) {
  const baseSlug = slugify(name) || `categoria-${Date.now()}`;
  let slug = baseSlug;
  let counter = 1;

  while (true) {
    const existing = await prisma.category.findUnique({ where: { slug } });
    if (!existing || existing.id === currentCategoryId) return slug;

    slug = `${baseSlug}-${counter}`;
    counter += 1;
  }
}

router.get("/", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  const categories = await prisma.category.findMany({
    orderBy: { name: "asc" },
    include: categoryInclude,
  });

  // Cada categoria principal seguida das suas subcategorias
  const mapped = categories.map(mapCategory);
  const roots = mapped.filter((category) => !category.parentId);
  const ordered = [];

  for (const root of roots) {
    ordered.push(root);
    ordered.push(...mapped.filter((category) => category.parentId === root.id));
  }

  // Subcategorias orfas (pai removido) entram no fim para nao sumirem da tela
  ordered.push(...mapped.filter((category) => !ordered.includes(category)));

  return res.json(ordered);
});

router.post("/", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();
    // Padrao de gravacao da categoria. Vazio e NULO: "esta categoria nao
    // cobra", que nao e a mesma coisa que cobrar zero num produto.
    const taxaDeGravacao = taxaDoCorpo(req.body.personalizationFee);

    if (name.length < 2) {
      return res.status(400).json({ message: "Informe um nome de categoria com pelo menos 2 caracteres." });
    }

    const parentId = await resolveParentId(req.body.parentId);

    // O nome so precisa ser unico dentro do mesmo nivel: duas categorias
    // diferentes podem ter uma subcategoria "Masculino", por exemplo.
    const existing = await prisma.category.findFirst({
      where: { name: { equals: name, mode: "insensitive" }, parentId },
    });

    if (existing) {
      return res.status(409).json({
        message: parentId
          ? "Ja existe uma subcategoria com esse nome nesta categoria."
          : "Ja existe uma categoria com esse nome.",
      });
    }

    const category = await prisma.category.create({
      data: {
        name,
        description,
        personalizationFee: taxaDeGravacao,
        parentId,
        slug: await uniqueCategorySlug(name),
      },
      include: categoryInclude,
    });

    return res.status(201).json(mapCategory(category));
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });

    console.error(error);
    return res.status(500).json({ message: "Erro interno ao criar categoria." });
  }
});

router.put("/:id", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();
    // Padrao de gravacao da categoria. Vazio e NULO: "esta categoria nao
    // cobra", que nao e a mesma coisa que cobrar zero num produto.
    const taxaDeGravacao = taxaDoCorpo(req.body.personalizationFee);

    if (name.length < 2) {
      return res.status(400).json({ message: "Informe um nome de categoria com pelo menos 2 caracteres." });
    }

    const current = await prisma.category.findUnique({ where: { id: req.params.id } });
    if (!current) return res.status(404).json({ message: "Categoria nao encontrada." });

    const parentId = req.body.parentId === undefined
      ? current.parentId
      : await resolveParentId(req.body.parentId, req.params.id);

    const existing = await prisma.category.findFirst({
      where: {
        id: { not: req.params.id },
        name: { equals: name, mode: "insensitive" },
        parentId,
      },
    });

    if (existing) {
      return res.status(409).json({
        message: parentId
          ? "Ja existe uma subcategoria com esse nome nesta categoria."
          : "Ja existe uma categoria com esse nome.",
      });
    }

    const category = await prisma.category.update({
      where: { id: req.params.id },
      data: {
        name,
        description,
        personalizationFee: taxaDeGravacao,
        parentId,
        slug: await uniqueCategorySlug(name, req.params.id),
      },
      include: categoryInclude,
    });

    // Renomear troca o slug, e o slug e o que a loja usa para filtrar: sem
    // republicar, os produtos ficariam apontando para uma categoria que nao
    // existe mais no menu. Trocar de pai muda a arvore, mas nao os produtos.
    //
    // Republica so quem mudou: os produtos desta categoria (trocaram de slug)
    // e os das subcategorias dela (trocaram o nome da categoria de cima).
    // Republicar o catalogo inteiro aqui faria o painel ficar parado esperando
    // por causa de uma renomeacao.
    if (category.name !== current.name || category.slug !== current.slug) {
      const filhas = await prisma.category.findMany({
        where: { parentId: category.id },
        select: { id: true },
      });

      const afetados = await prisma.product.findMany({
        where: { categoryId: { in: [category.id, ...filhas.map((filha) => filha.id)] } },
        select: { id: true },
      });

      for (const produto of afetados) await publishProduct(produto.id, { comMenu: false });
    }

    await publishCategories();

    return res.json(mapCategory(category));
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });

    console.error(error);
    return res.status(500).json({ message: "Erro interno ao atualizar categoria." });
  }
});

router.delete("/:id", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const category = await prisma.category.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { products: true, children: true } } },
    });

    if (!category) return res.status(404).json({ message: "Categoria nao encontrada." });

    if (category._count.products > 0) {
      return res.status(409).json({ message: "Nao e possivel excluir uma categoria vinculada a produtos." });
    }

    if (category._count.children > 0) {
      return res.status(409).json({ message: "Exclua ou mova as subcategorias antes de excluir esta categoria." });
    }

    await prisma.category.delete({ where: { id: req.params.id } });
    return res.json({ message: "Categoria excluida com sucesso." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao excluir categoria." });
  }
});

module.exports = router;
