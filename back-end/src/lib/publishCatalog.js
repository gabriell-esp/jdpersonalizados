const prisma = require("./prisma");
const { storeDb, isStoreConfigured } = require("./storeDb");
const { configuracaoAtiva } = require("./storage");

// Campos que PODEM ir para a vitrine. Tudo o que nao esta aqui fica so no
// sistema interno: preco de custo, estoque minimo, NCM, CEST, origem, dados do
// IBPT e qualquer anotacao interna.
function toPublished(product) {
  const variants = (product.variants || []).map((variant) => ({
    id: variant.id,
    color: variant.color,
    size: variant.size,
    stockQuantity: variant.stockQuantity,
    priceDelta: Number(variant.priceDelta),
    imageUrl: variant.imageUrl,
    // A loja precisa saber, por variacao, se aceita personalizacao e de que
    // tipo: uma caneca pode gravar so na versao fosca.
    isPersonalizable: variant.isPersonalizable,
    personalizationMode: variant.personalizationMode || "",
  }));

  const priceTiers = (product.priceTiers || []).map((tier) => ({
    minQuantity: tier.minQuantity,
    unitPrice: Number(tier.unitPrice),
  }));

  const images = [
    product.mainImageUrl,
    ...(product.images || [])
      .filter((image) => !image.isMain)
      .sort((a, b) => a.position - b.position)
      .map((image) => image.url),
  ].filter(Boolean);

  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    slug: product.slug,
    shortDescription: product.shortDescription || "",
    longDescription: product.longDescription || "",
    price: product.salePrice,
    promotionalPrice: product.promotionalPrice,
    available: product.stockQuantity,
    unit: product.unit,
    categoryName: product.category?.name || "",
    categorySlug: product.category?.slug || "",
    parentCategory: product.category?.parent?.name || "",
    images,
    priceTiers,
    variants,
    personalization: (product.personalizationArts || []).map((art) => ({
      name: art.name,
      url: art.url,
    })),
    isPersonalizable: product.isPersonalizable,
    personalizationMode: product.personalizationMode || "ambos",
    weight: product.weight,
    publishedAt: new Date(),
  };
}

const publishInclude = {
  category: { include: { parent: { select: { name: true } } } },
  images: { orderBy: { position: "asc" } },
  personalizationArts: { orderBy: { position: "asc" } },
  priceTiers: { orderBy: { minQuantity: "asc" } },
  variants: { orderBy: { position: "asc" } },
};

/** Produto ativo e com estoque aparece na loja; os demais saem dela. */
function shouldBeVisible(product) {
  return product.status === "active" && product.stockQuantity > 0;
}

/**
 * Espelha um produto na loja. Chamado ao salvar e ao excluir no painel.
 * Falha de publicacao nunca derruba a operacao interna: so registra o erro.
 */
async function publishProduct(productId) {
  const store = storeDb();
  if (!store) return { skipped: true, reason: "Loja nao configurada." };

  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: publishInclude,
    });

    if (!product || !shouldBeVisible(product)) {
      await store.publishedProduct.deleteMany({ where: { id: productId } });
      return { published: false, removed: true };
    }

    const data = toPublished(product);
    await store.publishedProduct.upsert({ where: { id: product.id }, update: data, create: data });

    return { published: true };
  } catch (error) {
    console.error(`Falha ao publicar o produto ${productId} na loja.`, error.message);
    return { published: false, error: error.message };
  }
}

async function unpublishProduct(productId) {
  const store = storeDb();
  if (!store) return { skipped: true };

  try {
    await store.publishedProduct.deleteMany({ where: { id: productId } });
    return { removed: true };
  } catch (error) {
    console.error(`Falha ao remover o produto ${productId} da loja.`, error.message);
    return { removed: false, error: error.message };
  }
}

/** Publica na loja as configuracoes que a vitrine precisa (ex.: pixel). */
async function publishSettings() {
  const store = storeDb();
  if (!store) return { skipped: true };

  try {
    const marketing = await prisma.marketingConfig.findFirst({ orderBy: { createdAt: "desc" } });
    const value = {
      facebookPixelId: marketing?.pixelEnabled ? marketing.facebookPixelId : "",
      pixelEnabled: Boolean(marketing?.pixelEnabled && marketing.facebookPixelId),
    };

    await store.storeSetting.upsert({
      where: { key: "marketing" },
      update: { value },
      create: { key: "marketing", value },
    });

    // Dados legais da empresa: o e-commerce e obrigado a exibi-los (razao
    // social, CNPJ e endereco). Nada aqui e sigiloso - tudo ja precisa estar
    // visivel no site.
    const empresa = await prisma.companyConfig.findFirst({ orderBy: { createdAt: "desc" } });

    if (empresa) {
      const legal = {
        legalName: empresa.legalName,
        tradeName: empresa.tradeName,
        cnpj: empresa.cnpj,
        stateRegistration: empresa.stateRegistration,
        email: empresa.email,
        phone: empresa.phone,
        cep: empresa.cep,
        address: empresa.address,
        number: empresa.number,
        complement: empresa.complement,
        district: empresa.district,
        city: empresa.city,
        uf: empresa.uf,
      };

      await store.storeSetting.upsert({
        where: { key: "company" },
        update: { value: legal },
        create: { key: "company", value: legal },
      });
    }

    return { published: true };
  } catch (error) {
    console.error("Falha ao publicar as configuracoes da loja.", error.message);
    return { published: false };
  }
}

/**
 * Publica a aparencia da vitrine (tamanho do produto e blocos do lojista).
 *
 * O conteudo ja chega conferido pela rota; aqui so atravessa para o banco da
 * loja, que e o unico que o site enxerga.
 */
async function publishAppearance() {
  const store = storeDb();
  if (!store) return { skipped: true };

  try {
    const config = await prisma.storeAppearance.findFirst({ orderBy: { createdAt: "asc" } });

    const value = {
      productCardSize: config?.productCardSize || "medio",
      heroVideoUrl: config?.heroVideoUrl || "",
      heroMobileUrl: config?.heroMobileUrl || "",
      blocks: Array.isArray(config?.blocks) ? config.blocks : [],
    };

    await store.storeSetting.upsert({
      where: { key: "appearance" },
      update: { value },
      create: { key: "appearance", value },
    });

    return { published: true, blocks: value.blocks.length };
  } catch (error) {
    console.error("Falha ao publicar a aparencia da loja.", error.message);
    return { published: false };
  }
}

/**
 * Publica o endereco publico do servidor de arquivos.
 *
 * Isto nao e credencial: e o dominio que o navegador do cliente ja ve em cada
 * imagem. O site precisa dele por um motivo so - a politica de seguranca de
 * conteudo da loja libera imagem apenas do proprio dominio, e uma foto vinda
 * do servidor de arquivos seria bloqueada se ele nao estivesse na lista.
 * Host, usuario e senha do SFTP continuam so no sistema interno.
 */
async function publishStorage() {
  const store = storeDb();
  if (!store) return { skipped: true };

  try {
    const config = await configuracaoAtiva();
    const value = { assetsBaseUrl: config?.publicBaseUrl || "" };

    await store.storeSetting.upsert({
      where: { key: "storage" },
      update: { value },
      create: { key: "storage", value },
    });

    return { published: true, assetsBaseUrl: value.assetsBaseUrl };
  } catch (error) {
    console.error("Falha ao publicar o endereco do servidor de arquivos.", error.message);
    return { published: false };
  }
}

/** Republica o catalogo inteiro e limpa o que nao deve mais aparecer. */
async function publishAll() {
  const store = storeDb();
  if (!store) return { skipped: true, reason: "Loja nao configurada." };

  const products = await prisma.product.findMany({ include: publishInclude });
  const visible = products.filter(shouldBeVisible);

  for (const product of visible) {
    const data = toPublished(product);
    await store.publishedProduct.upsert({ where: { id: product.id }, update: data, create: data });
  }

  const removed = await store.publishedProduct.deleteMany({
    where: { id: { notIn: visible.map((product) => product.id) } },
  });

  await publishSettings();
  await publishAppearance();
  await publishStorage();

  return { published: visible.length, removed: removed.count, total: products.length };
}

/**
 * Publica as formas de pagamento liberadas para o site.
 *
 * So vao as que o lojista marcou para o site - as de balcao (dinheiro, "a
 * combinar") nao tem o que fazer num checkout que cobra pelo gateway.
 */
async function publishPaymentMethods() {
  const store = storeDb();
  if (!store) return { skipped: true };

  try {
    const metodos = await prisma.paymentMethod.findMany({
      where: { showOnSite: true },
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { name: true, slug: true },
    });

    const value = { methods: metodos };

    await store.storeSetting.upsert({
      where: { key: "payments" },
      update: { value },
      create: { key: "payments", value },
    });

    return { published: true, total: metodos.length };
  } catch (error) {
    console.error("Falha ao publicar as formas de pagamento.", error.message);
    return { published: false };
  }
}

/**
 * Publica se a loja esta vendendo.
 *
 * Nada e apagado quando as vendas param: a store-api le este aviso e deixa de
 * entregar catalogo e de aceitar pedido. Religar volta tudo na hora.
 */
async function publishStoreStatus() {
  const store = storeDb();
  if (!store) return { skipped: true };

  try {
    const config = await prisma.storeConfig.findFirst({ orderBy: { createdAt: "asc" } });

    const value = {
      salesEnabled: config ? config.salesEnabled : true,
      closedTitle: config?.closedTitle || "",
      closedMessage: config?.closedMessage || "",
    };

    await store.storeSetting.upsert({
      where: { key: "status" },
      update: { value },
      create: { key: "status", value },
    });

    return { published: true, salesEnabled: value.salesEnabled };
  } catch (error) {
    console.error("Falha ao publicar o estado da loja.", error.message);
    return { published: false };
  }
}

module.exports = {
  isStoreConfigured,
  publishAll,
  publishPaymentMethods,
  publishProduct,
  publishSettings,
  publishStoreStatus,
  unpublishProduct,
  publishAppearance,
  publishStorage,
};
