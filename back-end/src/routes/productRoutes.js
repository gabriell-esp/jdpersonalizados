const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const { fetchCosmosCestByNcm } = require("../lib/cosmos");
const { fetchIbptProductTax } = require("../lib/ibpt");
const { slugify } = require("../lib/slug");
const { publishAll, publishProduct, unpublishProduct } = require("../lib/publishCatalog");
const { taxaDoProduto } = require("../lib/taxaDePersonalizacao");

const router = express.Router();

function decimalToNumber(value) {
  return value === null || value === undefined ? null : Number(value);
}

function uniqueStrings(values) {
  return Array.from(new Set(values.map((value) => String(value || "").trim()).filter(Boolean)));
}

// Faixas de atacado: normaliza, descarta linhas vazias e ordena por quantidade.
// Uma quantidade minima repetida e mantida uma unica vez (a ultima informada).
function parsePriceTiers(rawTiers) {
  if (!Array.isArray(rawTiers)) return [];

  const byQuantity = new Map();

  for (const tier of rawTiers) {
    const minQuantity = Math.trunc(Number(tier?.minQuantity));
    const unitPrice = Number(tier?.unitPrice);

    // Linha em branco na tela nao vira faixa
    if (!Number.isFinite(minQuantity) && !Number.isFinite(unitPrice)) continue;
    if (tier?.minQuantity === "" && tier?.unitPrice === "") continue;

    byQuantity.set(minQuantity, { minQuantity, unitPrice });
  }

  return Array.from(byQuantity.values())
    .sort((a, b) => a.minQuantity - b.minQuantity)
    .map((tier, index) => ({ ...tier, position: index }));
}

function validatePriceTiers(tiers, salePrice) {
  for (const tier of tiers) {
    if (!Number.isFinite(tier.minQuantity) || tier.minQuantity < 2) {
      return "Cada faixa de atacado precisa de uma quantidade minima de 2 unidades ou mais.";
    }
    if (!Number.isFinite(tier.unitPrice) || tier.unitPrice < 0) {
      return "Informe um preco valido para cada faixa de atacado.";
    }
    if (Number.isFinite(salePrice) && tier.unitPrice > salePrice) {
      return `A faixa de ${tier.minQuantity} unidades esta mais cara que o preco de venda.`;
    }
  }

  // Faixas maiores precisam ser mais baratas, senao o cliente e punido por comprar mais
  for (let index = 1; index < tiers.length; index += 1) {
    if (tiers[index].unitPrice > tiers[index - 1].unitPrice) {
      return `A faixa de ${tiers[index].minQuantity} unidades precisa custar no maximo o mesmo que a faixa de ${tiers[index - 1].minQuantity} unidades.`;
    }
  }

  return null;
}

// Grade de variacoes: cada linha e uma combinacao cor/tamanho com estoque proprio
// O que o cliente pode personalizar. Qualquer outro valor vira "ambos" na
// gravacao, para o site nunca receber um modo que nao sabe desenhar.
const MODOS_DE_PERSONALIZACAO = ["nome", "logo", "ambos"];

const modoDePersonalizacao = (valor, padrao = "ambos") =>
  MODOS_DE_PERSONALIZACAO.includes(valor) ? valor : padrao;

// A variacao so estreita o que o produto aceita. Pedir "ambos" numa peca que
// so grava nome nao concede o logo: vale o modo do produto.
const modoDaVariacao = (modoDoProduto, valor) => {
  const escolhido = modoDePersonalizacao(valor, modoDoProduto);
  if (modoDoProduto === "ambos") return escolhido;
  return escolhido === modoDoProduto ? escolhido : modoDoProduto;
};

function parseVariants(rawVariants, modoDoProduto = "ambos") {
  if (!Array.isArray(rawVariants)) return [];

  return rawVariants
    .map((variant) => ({
      color: String(variant?.color || "").trim(),
      size: String(variant?.size || "").trim(),
      sku: String(variant?.sku || "").trim().toUpperCase() || null,
      stockQuantity: Math.trunc(Number(variant?.stockQuantity ?? 0)),
      priceDelta: Number(variant?.priceDelta ?? 0),
      imageUrl: String(variant?.imageUrl || "").trim() || null,
      // Nasce desligada: quem cadastra liga variacao a variacao.
      isPersonalizable: Boolean(variant?.isPersonalizable),
      personalizationMode: modoDaVariacao(modoDoProduto, variant?.personalizationMode),
    }))
    .filter((variant) => variant.color || variant.size)
    .map((variant, index) => ({ ...variant, position: index }));
}

function validateVariants(variants) {
  const seen = new Set();

  for (const variant of variants) {
    const key = `${variant.color.toLowerCase()}|${variant.size.toLowerCase()}`;
    if (seen.has(key)) {
      return `A variacao ${[variant.color, variant.size].filter(Boolean).join(" / ")} esta repetida.`;
    }
    seen.add(key);

    if (!Number.isFinite(variant.stockQuantity) || variant.stockQuantity < 0) {
      return "O estoque de cada variacao precisa ser um numero igual ou maior que zero.";
    }
    if (!Number.isFinite(variant.priceDelta)) {
      return "O acrescimo de preco de cada variacao precisa ser um numero.";
    }
  }

  return null;
}

function mapProduct(product) {
  const gallery = product.images || [];
  const imageUrls = [
    product.mainImageUrl,
    ...gallery.filter((image) => !image.isMain).sort((a, b) => a.position - b.position).map((image) => image.url),
  ].filter(Boolean);

  const categoryName = product.category?.name || "Sem categoria";
  const variants = (product.variants || []).map((variant) => ({
    ...variant,
    priceDelta: Number(variant.priceDelta),
  }));
  const priceTiers = (product.priceTiers || [])
    .map((tier) => ({ ...tier, unitPrice: Number(tier.unitPrice) }))
    .sort((a, b) => a.minQuantity - b.minQuantity);

  return {
    ...product,
    category: categoryName,
    categoryName,
    // A taxa que de fato vale, ja com a heranca resolvida. O
    // personalizationFee cru continua indo junto (vem do ...product), e e
    // ele que o formulario edita: la vazio PRECISA continuar vazio, senao
    // salvar de novo gravaria a taxa da categoria no produto e a heranca
    // se perderia em silencio. Esta aqui e para quem so quer cobrar - o
    // PDV -, e nao para quem edita.
    personalizationFeeEfetiva: taxaDoProduto(product),
    images: imageUrls,
    imageGallery: gallery,
    personalizationArts: product.personalizationArts || [],
    predefinedPersonalizationArts: product.personalizationArts || [],
    priceTiers,
    variants,
    // Formato antigo mantido para a vitrine, que lista apenas os nomes
    variations: {
      colors: uniqueStrings(variants.map((variant) => variant.color)),
      types: uniqueStrings(variants.map((variant) => variant.size)),
    },
    price: Number(product.salePrice),
    salePrice: Number(product.salePrice),
    costPrice: decimalToNumber(product.costPrice),
    promotionalPrice: decimalToNumber(product.promotionalPrice),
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
    relacionados: (product.relacionados || []).map((ligacao) => ({
      id: ligacao.related.id,
      name: ligacao.related.name,
      slug: ligacao.related.slug,
      sku: ligacao.related.sku,
      mainImageUrl: ligacao.related.mainImageUrl,
      salePrice: Number(ligacao.related.salePrice),
    })),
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
  priceTiers: { orderBy: { minQuantity: "asc" } },
  variants: { orderBy: { position: "asc" } },
  // So o necessario para a tela listar o que foi indicado. O produto
  // indicado inteiro traria junto preco de custo e imposto de outro produto,
  // sem motivo nenhum.
  relacionados: {
    orderBy: { position: "asc" },
    include: { related: { select: { id: true, name: true, slug: true, sku: true, mainImageUrl: true, salePrice: true } } },
  },
};

/**
 * Produtos indicados que vieram do formulario.
 *
 * O proprio produto nunca entra na lista - uma pagina que se indica a si
 * mesma e so um cartao repetido. Repetidos tambem saem, e a ordem em que
 * chegaram e a ordem em que aparecem na loja.
 */
function parseRelacionados(valor, idDoProprio) {
  if (!Array.isArray(valor)) return null;

  const vistos = new Set();

  return valor
    .map((item) => String(item?.id || item || "").trim())
    .filter((id) => {
      if (!id || id === idDoProprio || vistos.has(id)) return false;
      vistos.add(id);
      return true;
    })
    .slice(0, 12)
    .map((relatedId, position) => ({ relatedId, position }));
}

function parseProductBody(body) {
  const sku = String(body.sku).trim().toUpperCase();
  const ncm = String(body.ncm).replace(/\D/g, "");
  const providedCest = body.cest ? String(body.cest).replace(/\D/g, "").slice(0, 7) : null;
  const salePrice = Number(body.salePrice ?? body.price);
  const costPrice = body.costPrice !== "" && body.costPrice !== undefined ? Number(body.costPrice) : null;
  const promotionalPrice = body.promotionalPrice !== "" && body.promotionalPrice !== undefined ? Number(body.promotionalPrice) : null;
  const priceTiers = parsePriceTiers(body.priceTiers);
  const limiteDoFrete = Math.max(0, Math.floor(Number(body.freightQuoteAbove) || 0));

  // Taxa de gravacao. Campo vazio vira NULO e nao zero: nulo quer dizer
  // "usa o da categoria", zero quer dizer "aqui a gravacao e de graca".
  // Tratar os dois como a mesma coisa tiraria do lojista a unica forma de
  // isentar um produto dentro de uma categoria que cobra.
  const taxaDeGravacao = (() => {
    const bruto = body.personalizationFee;
    if (bruto === undefined || bruto === null || String(bruto).trim() === "") return null;

    const valor = Number(String(bruto).replace(",", "."));
    return Number.isFinite(valor) && valor >= 0 ? Number(valor.toFixed(2)) : null;
  })();
  const variants = parseVariants(body.variants, modoDePersonalizacao(body.personalizationMode));
  const weight = Number(body.weight ?? body.grossWeight);
  // Com grade cadastrada o estoque do produto e a soma das variacoes
  const stockQuantity = variants.length > 0
    ? variants.reduce((total, variant) => total + (Number.isFinite(variant.stockQuantity) ? variant.stockQuantity : 0), 0)
    : Number(body.stockQuantity ?? body.stock ?? 0);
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
    priceTiers,
    variants,
    weight,
    stockQuantity,
    minimumStock,
    length,
    width,
    height,
    tags,
    freightQuoteAbove: limiteDoFrete,
    personalizationFee: taxaDeGravacao,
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

  const tierError = validatePriceTiers(parsed.priceTiers, parsed.salePrice);
  if (tierError) return tierError;

  const variantError = validateVariants(parsed.variants);
  if (variantError) return variantError;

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

/**
 * Lista completa de produtos, do jeito que o painel precisa dela.
 *
 * Exige login. Isto aqui nao e o catalogo da loja - e o cadastro interno, com
 * preco de CUSTO, estoque, NCM e margem. Estava aberto, e como o painel fica
 * num endereco publico, bastava pedir /api/products para ler quanto a loja
 * paga em cada produto. Quem monta a vitrine e a store-api, que publica so o
 * que o cliente pode ver.
 */
router.get("/", authMiddleware, async (req, res) => {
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
        stockQuantity: Number.isFinite(parsed.stockQuantity) ? parsed.stockQuantity : 0,
        minimumStock: Number.isFinite(parsed.minimumStock) ? parsed.minimumStock : 0,
        status: normalizeProductStatus(parsed.stockQuantity, body.status),
        weight: parsed.weight,
        length: parsed.length,
        width: parsed.width,
        height: parsed.height,
        unit: body.unit ? String(body.unit).toUpperCase() : "UN",
        ncm: parsed.ncm,
        // O CEST digitado no cadastro sempre vence a sugestao da integracao
        cest: parsed.providedCest || cosmosResult.data?.cest || null,
        origin: String(body.origin),
        metaTitle: body.metaTitle ? String(body.metaTitle).trim() : "",
        metaDescription: body.metaDescription ? String(body.metaDescription).trim() : "",
        tags: parsed.tags,
        // Zero = sempre pela transportadora. Acima disso a loja avisa que
        // cota ela mesma: no atacado a cotacao automatica sai mais cara.
        freightQuoteAbove: parsed.freightQuoteAbove,
        mainImageUrl: parsed.mainImageUrl,
        isPersonalizable: Boolean(body.isPersonalizable),
        personalizationMode: modoDePersonalizacao(body.personalizationMode),
        // So faz sentido em produto gravavel: deixar a taxa num produto que
        // nao grava seria um valor que nunca entra em conta nenhuma,
        // esperando para confundir quem ligar a gravacao depois.
        personalizationFee: Boolean(body.isPersonalizable) ? parsed.personalizationFee : null,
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
        priceTiers: { create: parsed.priceTiers },
        variants: { create: parsed.variants },
        relacionados: { create: parseRelacionados(body.relacionados, "") || [] },
      },
      include: productInclude,
    });

    // Espelha na loja o que o cliente acabou de salvar
    publishProduct(product.id);

    scheduleIbptEnrichment(product.id, {
      ncm: parsed.ncm,
      description: body.shortDescription || body.longDescription || body.description || body.name,
      unit: body.unit || "UN",
      salePrice: parsed.salePrice,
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

    const relacionados = parseRelacionados(body.relacionados, existing.id);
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
        stockQuantity: Number.isFinite(parsed.stockQuantity) ? parsed.stockQuantity : 0,
        minimumStock: Number.isFinite(parsed.minimumStock) ? parsed.minimumStock : 0,
        status: normalizeProductStatus(parsed.stockQuantity, body.status),
        weight: parsed.weight,
        length: parsed.length,
        width: parsed.width,
        height: parsed.height,
        unit: body.unit ? String(body.unit).toUpperCase() : "UN",
        ncm: parsed.ncm,
        // O CEST digitado no cadastro sempre vence a sugestao da integracao
        cest: parsed.providedCest || cosmosResult.data?.cest || null,
        origin: String(body.origin),
        metaTitle: body.metaTitle ? String(body.metaTitle).trim() : "",
        metaDescription: body.metaDescription ? String(body.metaDescription).trim() : "",
        tags: parsed.tags,
        // Zero = sempre pela transportadora. Acima disso a loja avisa que
        // cota ela mesma: no atacado a cotacao automatica sai mais cara.
        freightQuoteAbove: parsed.freightQuoteAbove,
        mainImageUrl: parsed.mainImageUrl,
        isPersonalizable: Boolean(body.isPersonalizable),
        personalizationMode: modoDePersonalizacao(body.personalizationMode),
        // So faz sentido em produto gravavel: deixar a taxa num produto que
        // nao grava seria um valor que nunca entra em conta nenhuma,
        // esperando para confundir quem ligar a gravacao depois.
        personalizationFee: Boolean(body.isPersonalizable) ? parsed.personalizationFee : null,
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
        priceTiers: { deleteMany: {}, create: parsed.priceTiers },
        variants: { deleteMany: {}, create: parsed.variants },
        // Undefined = o formulario nao mexeu nisso; deixa como esta. Lista
        // vazia = a pessoa tirou todas as indicacoes, e isso tem que valer.
        ...(relacionados ? { relacionados: { deleteMany: {}, create: relacionados } } : {}),
      },
      include: productInclude,
    });

    // Espelha na loja o que o cliente acabou de salvar
    publishProduct(product.id);

    scheduleIbptEnrichment(product.id, {
      ncm: parsed.ncm,
      description: body.shortDescription || body.longDescription || body.description || body.name,
      unit: body.unit || "UN",
      salePrice: parsed.salePrice,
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

// Republica todo o catalogo na loja (util apos configurar a loja ou corrigir dados)
router.post("/publish", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const result = await publishAll();
    if (result.skipped) return res.status(400).json({ message: result.reason });

    return res.json({ message: `Catalogo publicado: ${result.published} produto(s) na loja.`, ...result });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao publicar o catalogo." });
  }
});

router.delete("/:id", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Produto nao encontrado." });

    await prisma.product.delete({ where: { id: req.params.id } });
    await unpublishProduct(req.params.id);

    return res.json({ message: "Produto excluido com sucesso.", id: req.params.id });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao excluir produto." });
  }
});

module.exports = router;
