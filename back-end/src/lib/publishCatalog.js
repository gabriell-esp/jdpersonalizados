const prisma = require("./prisma");
const { storeDb, isStoreConfigured } = require("./storeDb");
const { configuracaoAtiva } = require("./storage");
const { promocaoDoProduto, promocoesNoAr } = require("./promocoes");
const { taxaDoProduto } = require("./taxaDePersonalizacao");

// Campos que PODEM ir para a vitrine. Tudo o que nao esta aqui fica so no
// sistema interno: preco de custo, estoque minimo, NCM, CEST, origem, dados do
// IBPT e qualquer anotacao interna.
/**
 * Produto pronto para o banco da loja.
 *
 * `promocoes` e a lista de promocoes ativas: o preco promocional que vai
 * publicado ja e o resultado delas somado ao preco digitado no cadastro,
 * valendo o menor. A loja cobra o que recebe daqui, entao esta conta nao
 * pode acontecer la - vitrine anunciando um valor e cobranca saindo outro
 * e exatamente o que o CDC art. 30 proibe.
 */
function toPublished(product, promocoes = []) {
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

  const oferta = promocaoDoProduto(product, promocoes);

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
    promotionalPrice: oferta ? oferta.preco : null,
    // Nome e validade, so para a vitrine explicar o preco riscado. Sem
    // nome (desconto digitado no cadastro) nao ha oferta a anunciar.
    promotion:
      oferta && oferta.nome
        ? {
            nome: oferta.nome,
            terminaEm: oferta.terminaEm,
            enquantoDurarEstoque: oferta.enquantoDurarEstoque,
          }
        : null,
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
    // Ja resolvida aqui - produto, senao categoria, senao nada. A loja
    // mostra este numero e a store-api refaz a mesma conta na hora de
    // cobrar: o que a vitrine anuncia e o que vem na fatura.
    personalizationFee: taxaDoProduto(product),
    weight: product.weight,
    freightQuoteAbove: product.freightQuoteAbove || 0,
    // Indicado que saiu de cartaz (inativo ou sem estoque) nao vai junto: a
    // faixa levaria o cliente a uma pagina que a loja nao mostra mais.
    related: (product.relacionados || [])
      .map((ligacao) => ligacao.related)
      .filter((indicado) => indicado && shouldBeVisible(indicado))
      .map((indicado) => ({
        name: indicado.name,
        slug: indicado.slug,
        price: Number(indicado.salePrice),
        promotionalPrice: indicado.promotionalPrice === null ? null : Number(indicado.promotionalPrice),
        image: indicado.mainImageUrl || "",
      })),
    publishedAt: new Date(),
  };
}

const publishInclude = {
  category: { include: { parent: { select: { name: true } } } },
  images: { orderBy: { position: "asc" } },
  personalizationArts: { orderBy: { position: "asc" } },
  priceTiers: { orderBy: { minQuantity: "asc" } },
  variants: { orderBy: { position: "asc" } },
  // So o que a faixa de indicacoes mostra. Preco de custo, NCM e estoque
  // minimo do produto indicado nao tem por que atravessar para a loja.
  relacionados: {
    orderBy: { position: "asc" },
    include: {
      related: {
        select: {
          name: true,
          slug: true,
          salePrice: true,
          promotionalPrice: true,
          mainImageUrl: true,
          status: true,
          stockQuantity: true,
        },
      },
    },
  },
};

/** Produto ativo e com estoque aparece na loja; os demais saem dela. */
function shouldBeVisible(product) {
  return product.status === "active" && product.stockQuantity > 0;
}

/**
 * Espelha um produto na loja. Chamado ao salvar e ao excluir no painel.
 * Falha de publicacao nunca derruba a operacao interna: so registra o erro.
 */
/**
 * Espelha um produto na loja.
 *
 * `comMenu: false` para quem vai republicar varios de uma vez e cuida do menu
 * no fim - senao uma renomeacao de categoria com cem produtos remontaria o
 * menu cem vezes.
 */
async function publishProduct(productId, { comMenu = true } = {}) {
  const store = storeDb();
  if (!store) return { skipped: true, reason: "Loja nao configurada." };

  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: publishInclude,
    });

    if (!product || !shouldBeVisible(product)) {
      await store.publishedProduct.deleteMany({ where: { id: productId } });
      if (comMenu) await publishCategories();

      return { published: false, removed: true };
    }

    const data = toPublished(product, await promocoesNoAr());
    await store.publishedProduct.upsert({ where: { id: product.id }, update: data, create: data });

    // O menu da loja so mostra categoria que leva a produto: salvar o ultimo
    // produto de uma categoria, ou esgotar o estoque dele, muda o menu.
    if (comMenu) await publishCategories();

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
    await publishCategories();

    return { removed: true };
  } catch (error) {
    console.error(`Falha ao remover o produto ${productId} da loja.`, error.message);
    return { removed: false, error: error.message };
  }
}

/**
 * Publica o menu de categorias da loja.
 *
 * A loja montava o menu a partir dos produtos publicados e, por isso, so
 * enxergava a categoria final de cada um: as subcategorias ocupavam o lugar
 * das categorias, todas no mesmo nivel. A arvore de verdade esta aqui, no
 * sistema interno, com pai e filho.
 *
 * So entram as categorias que levam a algum produto a venda, direto ou por
 * uma subcategoria: um caminho que nao leva a nada e pior do que um menu
 * curto. O menu tem dois niveis, entao uma neta e pendurada na categoria de
 * cima - e melhor aparecer um nivel acima do que sumir.
 */
async function publishCategories() {
  const store = storeDb();
  if (!store) return { skipped: true };

  try {
    const [categorias, contagem] = await Promise.all([
      prisma.category.findMany({
        select: { id: true, name: true, slug: true, parentId: true },
        orderBy: { name: "asc" },
      }),
      prisma.product.groupBy({
        by: ["categoryId"],
        where: { status: "active", stockQuantity: { gt: 0 } },
        _count: { _all: true },
      }),
    ]);

    const porId = new Map(categorias.map((categoria) => [categoria.id, categoria]));
    const produtosEm = new Map(contagem.map((linha) => [linha.categoryId, linha._count._all]));

    /** Sobe pelos pais ate a categoria de cima. O visto evita ciclo. */
    const raizDe = (categoria) => {
      let atual = categoria;
      const vistos = new Set();

      while (atual.parentId && porId.has(atual.parentId) && !vistos.has(atual.id)) {
        vistos.add(atual.id);
        atual = porId.get(atual.parentId);
      }

      return atual;
    };

    const raizes = new Map();

    for (const categoria of categorias) {
      const raiz = raizDe(categoria);
      if (!raiz.slug) continue;

      if (!raizes.has(raiz.id)) {
        raizes.set(raiz.id, {
          name: raiz.name,
          slug: raiz.slug,
          proprios: produtosEm.get(raiz.id) || 0,
          children: [],
        });
      }

      if (categoria.id === raiz.id || !categoria.slug) continue;

      const produtos = produtosEm.get(categoria.id) || 0;
      if (produtos > 0) {
        raizes.get(raiz.id).children.push({ name: categoria.name, slug: categoria.slug, produtos });
      }
    }

    const categories = Array.from(raizes.values())
      .filter((raiz) => raiz.proprios + raiz.children.reduce((soma, filho) => soma + filho.produtos, 0) > 0)
      .map((raiz) => ({
        name: raiz.name,
        slug: raiz.slug,
        children: raiz.children.map((filho) => ({ name: filho.name, slug: filho.slug })),
      }));

    await store.storeSetting.upsert({
      where: { key: "categories" },
      update: { value: { categories } },
      create: { key: "categories", value: { categories } },
    });

    return { published: true, total: categories.length };
  } catch (error) {
    console.error("Falha ao publicar as categorias da loja.", error.message);
    return { published: false };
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

    await publishCompany();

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
      // Aviso de promocao na abertura. Null quando esta desligado: a loja
      // nem precisa saber que o recurso existe.
      popup: config?.popupEnabled
        ? {
            titulo: config.popupTitle || "",
            mensagem: config.popupMessage || "",
            imagem: config.popupImageUrl || "",
            botao: config.popupButtonLabel || "",
            destino: config.popupTarget || "",
            dias: config.popupDays ?? 1,
            // Muda quando o aviso muda. A loja usa isto para mostrar o aviso
            // NOVO a quem ja tinha fechado o antigo - sem isso, uma campanha
            // nova so apareceria para quem nunca viu a anterior.
            versao: String(config.updatedAt?.getTime?.() || config.updatedAt || ""),
          }
        : null,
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
 * Publica os dados legais da empresa no banco da loja.
 *
 * Razao social, CNPJ e endereco sao de exibicao obrigatoria no comercio
 * eletronico (Decreto 7.962/2013, art. 2o, I) e os gateways de pagamento
 * cobram o CNPJ visivel na propria loja. Nada aqui e sigiloso: tudo ja
 * precisa aparecer no rodape do site. Os tokens de IBPT e Cosmos ficam de
 * fora de proposito - sao credenciais e o site nao tem o que fazer com elas.
 */
async function publishCompany() {
  const store = storeDb();
  if (!store) return { skipped: true };

  try {
    const empresa = await prisma.companyConfig.findFirst({ orderBy: { createdAt: "desc" } });
    if (!empresa) return { skipped: true, reason: "Empresa ainda nao cadastrada." };

    const value = {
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
      update: { value },
      create: { key: "company", value },
    });

    return { published: true, cnpj: value.cnpj || "" };
  } catch (error) {
    console.error("Falha ao publicar os dados da empresa.", error.message);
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

  // Uma consulta de promocoes para o lote inteiro: perguntar por produto
  // transformaria uma republicacao do catalogo em centenas de idas ao banco.
  const promocoes = await promocoesNoAr();

  for (const product of visible) {
    const data = toPublished(product, promocoes);
    await store.publishedProduct.upsert({ where: { id: product.id }, update: data, create: data });
  }

  const removed = await store.publishedProduct.deleteMany({
    where: { id: { notIn: visible.map((product) => product.id) } },
  });

  await publishSettings();
  await publishAppearance();
  await publishStorage();
  await publishCategories();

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
      // A loja mostra este prazo em destaque na pagina de produto
      // personalizavel e no carrinho. Vai junto com o estado porque e o
      // mesmo aviso: o que a loja promete a quem esta comprando agora.
      personalizationDays: config?.personalizationDays ?? 7,
      // A partir de quanto na sacola a gravacao sai de graca. Zero desliga,
      // e a loja nao mostra promessa nenhuma.
      personalizationFreeAbove: Number(config?.personalizationFreeAbove || 0),
      // A loja precisa saber que existe retirada, e onde, para oferecer a
      // opcao no checkout. Endereco e horario de uma loja fisica sao
      // publicos - ja estao no rodape do site.
      pickup: config?.pickupEnabled
        ? {
            rotulo: config.pickupLabel || "Retirar no balcao",
            endereco: config.pickupAddress || "",
            horarios: config.pickupHours || "",
            observacao: config.pickupNote || "",
          }
        : null,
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
  publishCategories,
  publishCompany,
  publishPaymentMethods,
  publishProduct,
  publishSettings,
  publishStoreStatus,
  unpublishProduct,
  publishAppearance,
  publishStorage,
};
