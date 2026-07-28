const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const { slugify } = require("../lib/slug");

const router = express.Router();

function mapCategory(category) {
  return {
    ...category,
    productCount: category._count?.products ?? 0,
  };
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
    include: {
      _count: { select: { products: true } },
    },
  });

  return res.json(categories.map(mapCategory));
});

router.post("/", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();

    if (name.length < 2) {
      return res.status(400).json({ message: "Informe um nome de categoria com pelo menos 2 caracteres." });
    }

    const existing = await prisma.category.findFirst({
      where: { name: { equals: name, mode: "insensitive" } },
      include: { _count: { select: { products: true } } },
    });

    if (existing) {
      return res.status(409).json({ message: "Ja existe uma categoria com esse nome." });
    }

    const category = await prisma.category.create({
      data: {
        name,
        description,
        slug: await uniqueCategorySlug(name),
      },
      include: {
        _count: { select: { products: true } },
      },
    });

    return res.status(201).json(mapCategory(category));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao criar categoria." });
  }
});

router.put("/:id", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();

    if (name.length < 2) {
      return res.status(400).json({ message: "Informe um nome de categoria com pelo menos 2 caracteres." });
    }

    const current = await prisma.category.findUnique({ where: { id: req.params.id } });
    if (!current) return res.status(404).json({ message: "Categoria nao encontrada." });

    const existing = await prisma.category.findFirst({
      where: {
        id: { not: req.params.id },
        name: { equals: name, mode: "insensitive" },
      },
    });

    if (existing) {
      return res.status(409).json({ message: "Ja existe uma categoria com esse nome." });
    }

    const category = await prisma.category.update({
      where: { id: req.params.id },
      data: {
        name,
        description,
        slug: await uniqueCategorySlug(name, req.params.id),
      },
      include: {
        _count: { select: { products: true } },
      },
    });

    return res.json(mapCategory(category));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao atualizar categoria." });
  }
});

router.delete("/:id", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const category = await prisma.category.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { products: true } } },
    });

    if (!category) return res.status(404).json({ message: "Categoria nao encontrada." });

    if (category._count.products > 0) {
      return res.status(409).json({ message: "Nao e possivel excluir uma categoria vinculada a produtos." });
    }

    await prisma.category.delete({ where: { id: req.params.id } });
    return res.json({ message: "Categoria excluida com sucesso." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao excluir categoria." });
  }
});

module.exports = router;
