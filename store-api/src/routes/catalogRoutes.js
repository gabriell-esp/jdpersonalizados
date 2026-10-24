const express = require("express");
const prisma = require("../lib/prisma");

const router = express.Router();

function mapProduct(product) {
  return {
    ...product,
    price: Number(product.price),
    promotionalPrice: product.promotionalPrice === null ? null : Number(product.promotionalPrice),
    weight: Number(product.weight),
  };
}

// Vitrine: apenas o que foi publicado pelo sistema interno
router.get("/products", async (req, res) => {
  const where = {};
  const categorySlug = String(req.query.category || "").trim();
  if (categorySlug) where.categorySlug = categorySlug;

  const products = await prisma.publishedProduct.findMany({
    where,
    orderBy: { publishedAt: "desc" },
  });

  return res.json(products.map(mapProduct));
});

router.get("/products/:slug", async (req, res) => {
  const product = await prisma.publishedProduct.findUnique({ where: { slug: req.params.slug } });
  if (!product) return res.status(404).json({ message: "Produto nao encontrado." });

  return res.json(mapProduct(product));
});

router.get("/categories", async (req, res) => {
  const products = await prisma.publishedProduct.findMany({
    select: { categoryName: true, categorySlug: true, parentCategory: true },
  });

  const categories = new Map();
  for (const product of products) {
    if (product.categorySlug) {
      categories.set(product.categorySlug, {
        name: product.categoryName,
        slug: product.categorySlug,
        parent: product.parentCategory,
      });
    }
  }

  return res.json(Array.from(categories.values()));
});

// Configuracoes publicas publicadas pelo sistema interno (ex.: pixel)
router.get("/settings/:key", async (req, res) => {
  const setting = await prisma.storeSetting.findUnique({ where: { key: req.params.key } });
  return res.json(setting?.value || {});
});

module.exports = router;
