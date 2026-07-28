const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const { fetchCosmosCestByNcm } = require("../lib/cosmos");
const { fetchIbptProductTax } = require("../lib/ibpt");
const { slugify } = require("../lib/slug");

const router = express.Router();

function decimalToNumber(value) {
  return value === null || value === undefined ? null : Number(value);
}

function mapProduct(product) {
  const gallery = product.images || [];
  const imageUrls = [
    product.mainImageUrl,
    ...gallery.filter((image) => !image.isMain).sort((a, b) => a.position - b.position).map((image) => image.url),
  ].filter(Boolean);

  const categoryName = product.category?.name || "Sem categoria";

  return {
    ...product,
    category: categoryName,
    categoryName,
    images: imageUrls,
    imageGallery: gallery,
    personalizationArts: product.personalizationArts || [],
    predefinedPersonalizationArts: product.personalizationArts || [],
    price: Number(product.salePrice),
    salePrice: Number(product.salePrice),
    costPrice: decimalToNumber(product.costPrice),
    promotionalPrice: decimalToNumber(product.promotionalPrice),
    retailPrice: decimalToNumber(product.retailPrice),
    retailMinQuantity: product.retailMinQuantity ?? 0,
    grossWeight: Number(product.weight),
    weight: Number(product.weight),
    length: decimalToNumber(product.length),
    width: decimalToNumber(product.width),
    height: decimalToNumber(product.height),
    ibptNationalTax: decimalToNumber(product.ibptNationalTax),
    ibptImportedTax: decimalToNumber(product.ibptImportedTax),
    ibptStateTax: decimalToNumber(product.ibptStateTax),
    ibptMunicipalTax: decimalToNumber(product.ibptMunicipalTax),
    stock: product.stockQuantity,
    description: product.longDescription || product.shortDescription,
  };
}

async function ensureCategory(categoryName) {
  const name = String(categoryName || "Sem categoria").trim() || "Sem categoria";
  const baseSlug = slugify(name) || "sem-categoria";
  let slug = baseSlug;
  let counter = 1;

  while (true) {
    const existing = await prisma.category.findUnique({ where: { slug } });
    if (!existing) {
      return prisma.category.create({ data: { name, slug } });
    }

    if (existing.name.toLowerCase() === name.toLowerCase()) return existing;

    slug = `${baseSlug}-${counter}`;
    counter += 1;
  }
}

async function resolveCategory(body) {
  const categoryId = String(body.categoryId || "").trim();

  if (categoryId) {
    const category = await prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) {
      const error = new Error("Categoria nao encontrada.");
      error.statusCode = 400;
      throw error;
    }

    return category;
  }

  if (body.categoryName || body.category) {
    return ensureCategory(body.categoryName || body.category);
  }

  const error = new Error("Selecione uma categoria para o produto.");
  error.statusCode = 400;
  throw error;
}

async function uniqueSlug(baseValue, currentProductId = null) {
  const baseSlug = slugify(baseValue) || `produto-${Date.now()}`;
  let slug = baseSlug;
  let counter = 1;

  while (true) {
    const existing = await prisma.product.findUnique({ where: { slug } });
    if (!existing || existing.id === currentProductId) return slug;

    slug = `${baseSlug}-${counter}`;
    counter += 1;
  }
}

const productInclude = {
  category: true,
  images: { orderBy: { position: "asc" } },
  personalizationArts: { orderBy: { position: "asc" } },
};

function parseProductBody(body) {
  const sku = String(body.sku).trim().toUpperCase();
  const ncm = String(body.ncm).replace(/\D/g, "");
  const providedCest = body.cest ? String(body.cest).replace(/\D/g, "").slice(0, 7) : null;
  const salePrice = Number(body.salePrice ?? body.price);
  const costPrice = body.costPrice !== "" && body.costPrice !== undefined ? Number(body.costPrice) : null;
  const promotionalPrice = body.promotionalPrice !== "" && body.promotionalPrice !== undefined ? Number(body.promotionalPrice) : null;
  const retailPrice = body.retailPrice !== "" && body.retailPrice !== undefined && body.retailPrice !== null ? Number(body.retailPrice) : null;
  const retailMinQuantity = body.retailMinQuantity !== "" && body.retailMinQuantity !== undefined && body.retailMinQuantity !== null
    ? Math.trunc(Number(body.retailMinQuantity))
    : 0;
  const weight = Number(body.weight ?? body.grossWeight);
  const stockQuantity = Number(body.stockQuantity ?? body.stock ?? 0);
  const minimumStock = Number(body.minimumStock ?? 0);
  const length = body.length !== "" && body.length !== undefined ? Number(body.length) : null;
  const width = body.width !== "" && body.width !== undefined ? Number(body.width) : null;
  const height = body.height !== "" && body.height !== undefined ? Number(body.height) : null;
  const tags = Array.isArray(body.tags)
    ? body.tags
    : String(body.tags || "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean);
  const mainImageUrl = String(body.mainImageUrl || "").trim() || null;
  const galleryUrls = Array.isArray(body.images)
    ? body.images.map((url) => String(url).trim()).filter(Boolean)
    : String(body.galleryImages || "")
        .split(/\r?\n|,/)
        .map((url) => url.trim())
        .filter(Boolean);
  const uniqueImages = Array.from(new Set([mainImageUrl, ...galleryUrls].filter(Boolean)));
  const personalizationArts = Array.isArray(body.personalizationArts)
    ? body.personalizationArts
        .map((art, index) => ({
          name: String(art.name || art.originalName || `Arte ${index + 1}`).trim(),
          url: String(art.url || "").trim(),
          position: index,
        }))
        .filter((art) => art.url)
    : [];

  return {
    sku,
    ncm,
    providedCest,
    salePrice,
    costPrice,
    promotionalPrice,
    retailPrice,
    retailMinQuantity,
    weight,
    stockQuantity,
    minimumStock,
    length,
    width,
    height,
    tags,
    mainImageUrl,
    uniqueImages,
    personalizationArts,
  };
}

function validateParsedProduct(parsed) {
  if (!parsed.sku) return "SKU e obrigatorio.";
  if (!Number.isFinite(parsed.salePrice) || parsed.salePrice < 0 || !Number.isFinite(parsed.weight) || parsed.weight < 0) {
    return "Preco de venda e peso devem ser numeros validos.";
  }
  if (parsed.costPrice !== null && (!Number.isFinite(parsed.costPrice) || parsed.costPrice < 0)) return "Preco de custo invalido.";
  if (parsed.promotionalPrice !== null && (!Number.isFinite(parsed.promotionalPrice) || parsed.promotionalPrice < 0)) return "Preco promocional invalido.";
  if (parsed.retailPrice !== null && (!Number.isFinite(parsed.retailPrice) || parsed.retailPrice < 0)) return "Preco de varejo invalido.";
  if (!Number.isFinite(parsed.retailMinQuantity) || parsed.retailMinQuantity < 0) return "Quantidade minima para varejo invalida.";
  // Preco de varejo so faz sentido a partir de 2 unidades
  if (parsed.retailPrice !== null && parsed.retailMinQuantity < 2) {
    return "Informe a partir de quantas unidades o preco de varejo vale (minimo 2).";
  }
  if (parsed.retailPrice === null && parsed.retailMinQuantity > 0) {
    return "Informe o preco de varejo ou deixe a quantidade minima em branco.";
  }
  if (parsed.ncm.length !== 8) return "NCM deve conter 8 digitos.";
  return null;
}

function normalizeProductStatus(stockQuantity, requestedStatus) {
  const stock = Number.isFinite(stockQuantity) ? stockQuantity : 0;
  if (stock < 1) return "inactive";
  return requestedStatus === "active" ? "active" : "inactive";
}

// A API do IBPT pode levar mais de 10s para responder; a consulta roda em
// segundo plano para o cadastro nao travar. O produto e salvo na hora e os
// impostos sao gravados assim que a resposta chegar.
function scheduleIbptEnrichment(productId, productData) {
  setImmediate(async () => {
    try {
      const result = await fetchIbptProductTax(productData);
      if (result.skipped || !result.data) return;

      await prisma.product.update({
        where: { id: productId },
        data: result.data,
      });
    } catch (error) {
      console.error(`Consulta IBPT em segundo plano falhou para o produto ${productId}.`, error.message);
    }
  });
}

async function tryFetchCosmosCestByNcm(ncm) {
  try {
    return await fetchCosmosCestByNcm(ncm);
  } catch (error) {
    console.error("Nao foi possivel consultar Cosmos ao salvar produto.", error);
    return {
      data: null,
      skipped: true,
      reason: "Produto salvo, mas a consulta Cosmos/CEST ficou pendente por indisponibilidade da integracao.",
    };
  }
}

router.get("/", async (req, res) => {
  const products = await prisma.product.findMany({
    orderBy: { createdAt: "desc" },
    include: productInclude,
  });

  return res.json(products.map(mapProduct));
});

router.post("/sync-ibpt", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const products = await prisma.product.findMany({
      include: productInclude,
    });

    const result = {
      total: products.length,
      updated: 0,
      skipped: 0,
      failed: 0,
      errors: [],
    };

    for (const product of products) {
      try {
        const ibptResult = await fetchIbptProductTax({
          ncm: product.ncm,
          description: product.shortDescription || product.longDescription || product.name,
          unit: product.unit,
          salePrice: product.salePrice,
          gtin: product.gtin,
        });

        if (ibptResult.skipped) {
          result.skipped += 1;
          continue;
        }

        await prisma.product.update({
          where: { id: product.id },
          data: ibptResult.data,
        });

        result.updated += 1;
      } catch (error) {
        result.failed += 1;
        result.errors.push({ sku: product.sku, message: error.message });
      }
    }

    return res.json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao sincronizar IBPT." });
  }
});

router.post("/", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const body = req.body;
    const requiredFields = ["sku", "name", "salePrice", "weight", "ncm", "origin"];
    const missingFields = requiredFields.filter((field) => body[field] === undefined || body[field] === "");

    if (missingFields.length > 0) {
      return res.status(400).json({ message: "Campos obrigatorios ausentes.", fields: missingFields });
    }

    const parsed = parseProductBody(body);
    const validationError = validateParsedProduct(parsed);
    if (validationError) return res.status(400).json({ message: validationError });

    const category = await resolveCategory(body);
    const cosmosResult = parsed.providedCest ? { data: { cest: parsed.providedCest } } : await tryFetchCosmosCestByNcm(parsed.ncm);

    const product = await prisma.product.create({
      data: {
        sku: parsed.sku,
        name: String(body.name).trim(),
        slug: await uniqueSlug(body.name),
        shortDescription: body.shortDescription ? String(body.shortDescription).trim() : "",
        longDescription: body.longDescription || body.description ? String(body.longDescription || body.description).trim() : "",
        salePrice: parsed.salePrice,
        costPrice: parsed.costPrice,
        promotionalPrice: parsed.promotionalPrice,
        retailPrice: parsed.retailPrice,
        retailMinQuantity: parsed.retailMinQuantity,
        stockQuantity: Number.isFinite(parsed.stockQuantity) ? parsed.stockQuantity : 0,
        minimumStock: Number.isFinite(parsed.minimumStock) ? parsed.minimumStock : 0,
        status: normalizeProductStatus(parsed.stockQuantity, body.status),
        weight: parsed.weight,
        length: parsed.length,
        width: parsed.width,
        height: parsed.height,
        unit: body.unit ? String(body.unit).toUpperCase() : "UN",
        ncm: parsed.ncm,
        gtin: body.gtin ? String(body.gtin).replace(/\D/g, "") : null,
        cest: cosmosResult.data?.cest || parsed.providedCest,
        origin: String(body.origin),
        metaTitle: body.metaTitle ? String(body.metaTitle).trim() : "",
        metaDescription: body.metaDescription ? String(body.metaDescription).trim() : "",
        tags: parsed.tags,
        mainImageUrl: parsed.mainImageUrl,
        isPersonalizable: Boolean(body.isPersonalizable),
        variations: body.variations || undefined,
        categoryId: category.id,
        images: {
          create: parsed.uniqueImages.map((url, index) => ({
            url,
            alt: String(body.name).trim(),
            position: index,
            isMain: url === parsed.mainImageUrl,
          })),
        },
        personalizationArts: {
          create: Boolean(body.isPersonalizable) ? parsed.personalizationArts : [],
        },
      },
      include: productInclude,
    });

    scheduleIbptEnrichment(product.id, {
      ncm: parsed.ncm,
      description: body.shortDescription || body.longDescription || body.description || body.name,
      unit: body.unit || "UN",
      salePrice: parsed.salePrice,
      gtin: body.gtin,
    });

    return res.status(201).json({
      ...mapProduct(product),
      ibptStatus: "pending",
      ibptMessage: "Impostos IBPT sendo consultados em segundo plano.",
      cosmosStatus: cosmosResult.skipped ? "skipped" : "updated",
      cosmosMessage: cosmosResult.reason,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }

    if (error.code === "P2002") {
      return res.status(409).json({ message: "SKU ou slug ja cadastrado." });
    }

    console.error(error);
    return res.status(500).json({ message: "Erro interno ao salvar produto." });
  }
});

router.put("/:id", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const body = req.body;
    const requiredFields = ["sku", "name", "salePrice", "weight", "ncm", "origin"];
    const missingFields = requiredFields.filter((field) => body[field] === undefined || body[field] === "");

    if (missingFields.length > 0) {
      return res.status(400).json({ message: "Campos obrigatorios ausentes.", fields: missingFields });
    }

    const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Produto nao encontrado." });

    const parsed = parseProductBody(body);
    const validationError = validateParsedProduct(parsed);
    if (validationError) return res.status(400).json({ message: validationError });

    const category = await resolveCategory(body);
    const cosmosResult = parsed.providedCest ? { data: { cest: parsed.providedCest } } : await tryFetchCosmosCestByNcm(parsed.ncm);

    const product = await prisma.product.update({
      where: { id: req.params.id },
      data: {
        sku: parsed.sku,
        name: String(body.name).trim(),
        slug: await uniqueSlug(body.name, req.params.id),
        shortDescription: body.shortDescription ? String(body.shortDescription).trim() : "",
        longDescription: body.longDescription || body.description ? String(body.longDescription || body.description).trim() : "",
        salePrice: parsed.salePrice,
        costPrice: parsed.costPrice,
        promotionalPrice: parsed.promotionalPrice,
        retailPrice: parsed.retailPrice,
        retailMinQuantity: parsed.retailMinQuantity,
        stockQuantity: Number.isFinite(parsed.stockQuantity) ? parsed.stockQuantity : 0,
        minimumStock: Number.isFinite(parsed.minimumStock) ? parsed.minimumStock : 0,
        status: normalizeProductStatus(parsed.stockQuantity, body.status),
        weight: parsed.weight,
        length: parsed.length,
        width: parsed.width,
        height: parsed.height,
        unit: body.unit ? String(body.unit).toUpperCase() : "UN",
        ncm: parsed.ncm,
        gtin: body.gtin ? String(body.gtin).replace(/\D/g, "") : null,
        cest: cosmosResult.data?.cest || parsed.providedCest,
        origin: String(body.origin),
        metaTitle: body.metaTitle ? String(body.metaTitle).trim() : "",
        metaDescription: body.metaDescription ? String(body.metaDescription).trim() : "",
        tags: parsed.tags,
        mainImageUrl: parsed.mainImageUrl,
        isPersonalizable: Boolean(body.isPersonalizable),
        variations: body.variations || undefined,
        categoryId: category.id,
        images: {
          deleteMany: {},
          create: parsed.uniqueImages.map((url, index) => ({
            url,
            alt: String(body.name).trim(),
            position: index,
            isMain: url === parsed.mainImageUrl,
          })),
        },
        personalizationArts: {
          deleteMany: {},
          create: Boolean(body.isPersonalizable) ? parsed.personalizationArts : [],
        },
      },
      include: productInclude,
    });

    scheduleIbptEnrichment(product.id, {
      ncm: parsed.ncm,
      description: body.shortDescription || body.longDescription || body.description || body.name,
      unit: body.unit || "UN",
      salePrice: parsed.salePrice,
      gtin: body.gtin,
    });

    return res.json({
      ...mapProduct(product),
      ibptStatus: "pending",
      ibptMessage: "Impostos IBPT sendo consultados em segundo plano.",
      cosmosStatus: cosmosResult.skipped ? "skipped" : "updated",
      cosmosMessage: cosmosResult.reason,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }

    if (error.code === "P2002") {
      return res.status(409).json({ message: "SKU ou slug ja cadastrado." });
    }

    console.error(error);
    return res.status(500).json({ message: "Erro interno ao atualizar produto." });
  }
});

router.delete("/:id", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Produto nao encontrado." });

    await prisma.product.delete({ where: { id: req.params.id } });
    return res.json({ message: "Produto excluido com sucesso.", id: req.params.id });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao excluir produto." });
  }
});

module.exports = router;
