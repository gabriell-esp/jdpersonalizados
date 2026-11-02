const express = require("express");
const prisma = require("../lib/prisma");
const { storeStatus } = require("../lib/storeStatus");

const router = express.Router();

function mapProduct(product) {
  return {
    ...product,
    price: Number(product.price),
    promotionalPrice: product.promotionalPrice === null ? null : Number(product.promotionalPrice),
    weight: Number(product.weight),
  };
}

// Vitrine: apenas o que foi publicado pelo sistema interno.
// Com as vendas suspensas a vitrine fica vazia - o catalogo continua gravado,
// so deixa de ser entregue.
router.get("/products", async (req, res) => {
  const status = await storeStatus();
  if (!status.salesEnabled) return res.json([]);

  const where = {};
  const categorySlug = String(req.query.category || "").trim();

  if (categorySlug) {
    // Pedir uma categoria traz tambem o que esta nas subcategorias dela.
    // Uma categoria de cima quase nunca tem produto direto: filtrar so pelo
    // slug dela devolveria uma vitrine vazia.
    const ramo = await ramoDaCategoria(categorySlug);
    where.categorySlug = ramo.length > 1 ? { in: ramo } : categorySlug;
  }

  const products = await prisma.publishedProduct.findMany({
    where,
    orderBy: { publishedAt: "desc" },
  });

  return res.json(products.map(mapProduct));
});

router.get("/products/:slug", async (req, res) => {
  const status = await storeStatus();
  if (!status.salesEnabled) return res.status(404).json({ message: "Produto nao encontrado." });

  const product = await prisma.publishedProduct.findUnique({ where: { slug: req.params.slug } });
  if (!product) return res.status(404).json({ message: "Produto nao encontrado." });

  return res.json(mapProduct(product));
});

/**
 * Menu de categorias publicado pelo sistema interno, em dois niveis.
 *
 * Quando ainda nao foi publicado - sistema antigo, primeira subida -, cai no
 * jeito velho: a lista achatada tirada dos produtos. Menu sem hierarquia e
 * pior, mas e melhor do que loja sem menu nenhum.
 */
async function arvoreDeCategorias() {
  const publicado = await prisma.storeSetting.findUnique({ where: { key: "categories" } });
  const lista = publicado?.value?.categories;

  if (Array.isArray(lista)) return lista;

  const products = await prisma.publishedProduct.findMany({
    select: { categoryName: true, categorySlug: true },
  });

  const categories = new Map();
  for (const product of products) {
    if (product.categorySlug) {
      categories.set(product.categorySlug, {
        name: product.categoryName,
        slug: product.categorySlug,
        children: [],
      });
    }
  }

  return Array.from(categories.values());
}

/** A categoria pedida mais as subcategorias dela. */
async function ramoDaCategoria(slug) {
  const arvore = await arvoreDeCategorias();
  const raiz = arvore.find((categoria) => categoria.slug === slug);

  if (!raiz) return [slug];

  return [slug, ...(raiz.children || []).map((filho) => filho.slug)];
}

router.get("/categories", async (req, res) => {
  const status = await storeStatus();
  if (!status.salesEnabled) return res.json([]);

  return res.json(await arvoreDeCategorias());
});

// Configuracoes publicas publicadas pelo sistema interno (ex.: pixel)
router.get("/settings/:key", async (req, res) => {
  const setting = await prisma.storeSetting.findUnique({ where: { key: req.params.key } });
  return res.json(setting?.value || {});
});

module.exports = router;
