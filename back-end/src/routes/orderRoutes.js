const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const vendasAbertasMiddleware = require("../middlewares/vendasAbertasMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const { normalizeCustomerDocument } = require("../lib/documents");
const { resolveUnitPrice } = require("../lib/pricing");
const { storeDb } = require("../lib/storeDb");

const router = express.Router();

const { cobrarEEntregar, entregarCobranca, referenciaDaVenda } = require("../services/cobrancaDaVenda");

const ORDER_STATUSES = ["em_analise", "pending", "paid", "shipped", "delivered", "cancelled"];

/**
 * Venda que precisa do aval de um administrador antes de seguir.
 *
 * Boleto vendido na rua e promessa de pagamento: o vendedor externo entrega a
 * mercadoria e o dinheiro so aparece dias depois, se aparecer. Quem assume
 * esse risco e a loja, entao quem decide e a loja - nao quem vendeu.
 *
 * So vale para o vendedor externo. Venda de balcao feita por administrador ja
 * e a propria loja decidindo.
 */
const PAGAMENTOS_QUE_EXIGEM_AVAL = ["boleto"];

function precisaDeAval(usuario, paymentMethod) {
  const ehVendedorExterno = (usuario?.permissions || []).includes("seller.module");
  if (!ehVendedorExterno) return false;

  const forma = String(paymentMethod || "")
    .trim()
    .toLowerCase();

  return PAGAMENTOS_QUE_EXIGEM_AVAL.some((termo) => forma.includes(termo));
}
// Status a partir dos quais o estoque ja foi baixado e precisa voltar se cancelar
const STOCK_COMMITTED_STATUSES = ["pending", "paid", "shipped", "delivered"];

function mapOrder(order) {
  return {
    ...order,
    total: Number(order.total),
    discount: Number(order.discount || 0),
    commissionPercent: Number(order.commissionPercent || 0),
    commissionValue: Number(order.commissionValue || 0),
    // A arte vem da loja como "/artes/<arquivo>". O painel nao fala com a
    // API da loja, entao o caminho e reescrito para a rota daqui.
    items: (Array.isArray(order.items) ? order.items : []).map((item) => {
      const arquivo = String(item?.artworkUrl || "").replace("/artes/", "");
      if (!NOME_DE_ARTE.test(arquivo)) return item;
      return { ...item, isPersonalized: true, artworkUrl: `/api/orders/arte/${arquivo}` };
    }),
  };
}

/**
 * O que dizer ao operador depois de aprovar.
 *
 * Tres resultados diferentes - cobranca nao gerada, gerada e entregue,
 * gerada e nao entregue - precisam de tres frases diferentes. Um "pronto!"
 * generico faria o lojista achar que o cliente recebeu quando nao recebeu.
 */
function montarRecado(resultado) {
  if (!resultado.cobranca) {
    return `Venda liberada, mas a cobranca nao foi gerada. ${resultado.motivo}`;
  }

  const inicio = resultado.jaExistia ? "Cobranca reenviada" : "Venda liberada e cobranca gerada";

  if (resultado.enviados.length === 0) {
    return `${inicio}, mas nao chegou ao comprador. ${resultado.falhas.join(" ")}`.trim();
  }

  const entregue = `${inicio}. Enviada por ${resultado.enviados.join(" e ")}.`;

  return resultado.falhas.length > 0 ? `${entregue} ${resultado.falhas.join(" ")}` : entregue;
}

function parseMoney(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function describeVariant(variant) {
  return [variant.color, variant.size].filter(Boolean).join(" / ") || "variacao";
}

// Movimenta o estoque de um item do pedido. `delta` negativo baixa (venda) e
// positivo devolve (cancelamento). Quando o item tem variacao, o estoque dela
// tambem e ajustado; o produto sem estoque sai do ar automaticamente.
async function moveStock(tx, item, delta) {
  const quantity = Number(item.quantity) || 0;
  if (quantity === 0 || delta === 0) return;

  if (item.variantId) {
    // A variacao pode ter sido removida do cadastro depois da venda
    const variant = await tx.productVariant.findUnique({ where: { id: item.variantId } });

    if (variant) {
      await tx.productVariant.update({
        where: { id: item.variantId },
        data: { stockQuantity: Math.max(0, variant.stockQuantity + delta) },
      });
    }
  }

  const updated = await tx.product.update({
    where: { id: item.productId },
    data: delta < 0 ? { stockQuantity: { decrement: -delta } } : { stockQuantity: { increment: delta } },
  });

  if (updated.stockQuantity < 1 && updated.status === "active") {
    await tx.product.update({ where: { id: updated.id }, data: { status: "inactive" } });
  }
}

// Normaliza os itens enviados pelo PDV e confere preco/estoque contra o banco,
// para o total nao depender do que o navegador mandou.
async function buildOrderItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    const error = new Error("Adicione ao menos um produto a venda.");
    error.statusCode = 400;
    throw error;
  }

  const productIds = rawItems.map((item) => String(item.productId || item.id || "")).filter(Boolean);
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
    include: {
      priceTiers: { orderBy: { minQuantity: "asc" } },
      variants: { orderBy: { position: "asc" } },
    },
  });
  const productsById = new Map(products.map((product) => [product.id, product]));

  const items = [];
  // Quantidade acumulada por variacao: duas linhas da mesma variacao nao podem
  // passar do estoque dela somadas.
  const requestedByVariant = new Map();
  let subtotal = 0;

  for (const rawItem of rawItems) {
    const productId = String(rawItem.productId || rawItem.id || "");
    const product = productsById.get(productId);

    if (!product) {
      const error = new Error(`Produto nao encontrado no catalogo (${rawItem.name || productId}).`);
      error.statusCode = 400;
      throw error;
    }

    const quantity = Math.trunc(Number(rawItem.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) {
      const error = new Error(`Quantidade invalida para ${product.name}.`);
      error.statusCode = 400;
      throw error;
    }

    // Produto com grade exige a escolha da variacao, e o estoque conferido e o dela
    let variant = null;

    if (product.variants.length > 0) {
      const variantId = String(rawItem.variantId || "");

      if (!variantId) {
        const error = new Error(`Escolha a variacao (cor/tamanho) de ${product.name}.`);
        error.statusCode = 400;
        throw error;
      }

      variant = product.variants.find((option) => option.id === variantId) || null;

      if (!variant) {
        const error = new Error(`Variacao nao encontrada para ${product.name}.`);
        error.statusCode = 400;
        throw error;
      }

      const alreadyRequested = requestedByVariant.get(variant.id) || 0;
      const totalRequested = alreadyRequested + quantity;

      if (totalRequested > variant.stockQuantity) {
        const error = new Error(
          `Estoque insuficiente para ${product.name} (${describeVariant(variant)}). Disponivel: ${variant.stockQuantity}.`
        );
        error.statusCode = 400;
        throw error;
      }

      requestedByVariant.set(variant.id, totalRequested);
    } else if (quantity > product.stockQuantity) {
      const error = new Error(`Estoque insuficiente para ${product.name}. Disponivel: ${product.stockQuantity}.`);
      error.statusCode = 400;
      throw error;
    }

    // Preco sempre vem do cadastro: ao atingir uma faixa de atacado vale o preco
    // dela; fora isso vale o promocional e, por fim, o normal. A variacao pode
    // ter acrescimo proprio.
    const { unitPrice: baseUnitPrice, isWholesale } = resolveUnitPrice(product, quantity, product.priceTiers);
    const priceDelta = variant ? Number(variant.priceDelta) || 0 : 0;
    const unitPrice = Number((baseUnitPrice + priceDelta).toFixed(2));
    const lineTotal = Number((unitPrice * quantity).toFixed(2));
    let lineTotalComTaxa = lineTotal;
    subtotal += lineTotal;

    // Personalizacao definida na venda: o vendedor escolhe item a item, mesmo
    // que o produto esteja cadastrado como personalizavel.
    const isPersonalized = Boolean(rawItem.isPersonalized);
    const personalization = isPersonalized && rawItem.personalization
      ? String(rawItem.personalization).trim().slice(0, 500)
      : "";

    // Taxa de personalizacao, por unidade. Entra no total da linha, para a
    // comissao e a nota considerarem o servico junto com o produto.
    const personalizationFee = isPersonalized ? parseMoney(rawItem.personalizationFee, 0) : 0;
    if (personalizationFee > 0) {
      const taxaDaLinha = Number((personalizationFee * quantity).toFixed(2));
      subtotal += taxaDaLinha;
      lineTotalComTaxa = Number((lineTotal + taxaDaLinha).toFixed(2));
    }

    // Arte enviada pelo vendedor, se houver
    const artworkUrl = isPersonalized && rawItem.artworkUrl
      ? String(rawItem.artworkUrl).trim().slice(0, 300)
      : "";

    items.push({
      productId: product.id,
      sku: variant?.sku || product.sku,
      name: product.name,
      unit: product.unit,
      quantity,
      unitPrice,
      lineTotal: lineTotalComTaxa,
      productTotal: lineTotal,
      personalizationFee,
      personalizationTotal: Number((personalizationFee * quantity).toFixed(2)),
      artworkUrl,
      priceType: isWholesale ? "retail" : "normal",
      variantId: variant?.id || null,
      variantColor: variant?.color || "",
      variantSize: variant?.size || "",
      variantLabel: variant ? describeVariant(variant) : "",
      isPersonalized,
      personalization,
      imageUrl: variant?.imageUrl || product.mainImageUrl || null,
    });
  }

  return { items, subtotal: Number(subtotal.toFixed(2)) };
}

// Converte um pedido da loja no mesmo formato dos pedidos internos, para o
// painel listar tudo junto sem precisar saber de onde veio.
// A API da loja roda ao lado, so no localhost. Daqui saem apenas leituras.
const STORE_API_URL = process.env.STORE_API_URL || "http://127.0.0.1:3334";

// Nome sorteado pela rota /artes da loja. Serve de validacao antes de montar
// qualquer caminho de arquivo com o que veio de fora.
const NOME_DE_ARTE = /^[0-9a-f]{24}\.(png|jpe?g|webp|gif|pdf)$/;

function mapStoreOrder(order) {
  return {
    id: `store:${order.id}`,
    createdAt: order.createdAt,
    customerName: order.customerName,
    address: order.address,
    phone: order.phone,
    items: Array.isArray(order.items) ? order.items : [],
    total: Number(order.total),
    discount: 0,
    status: order.status,
    channel: "site",
    paymentMethod: "",
    sellerName: "",
    notes: order.notes,
    customerType: order.documentType === "cnpj" ? "cnpj" : "cpf",
    customerDocument: order.document,
    reference: order.reference,
    customerEmail: order.customerEmail,
    // LGPD: marketing so para quem autorizou, e com prova de quando aceitou
    marketingOptIn: Boolean(order.marketingOptIn),
    termsAcceptedAt: order.termsAcceptedAt,
    sellerId: null,
    commissionPercent: 0,
    commissionValue: 0,
    // Quem prepara o pacote precisa saber se ele sai pela transportadora ou
    // fica esperando o cliente buscar.
    deliveryMethod: order.deliveryMethod === "pickup" ? "pickup" : "shipping",
    // Entrega escolhida no checkout. Quem prepara o pacote precisa saber por
    // qual transportadora ele sai e em quanto tempo foi prometido.
    frete: order.shippingServiceId
      ? {
          empresa: order.shippingCompany || "",
          servico: order.shippingService || "",
          preco: Number(order.shippingPrice) || 0,
          prazoEmDias: order.shippingDeadline ?? null,
        }
      : null,
  };
}

/**
 * Entrega a arte que o cliente enviou pela loja.
 *
 * O arquivo mora na API da loja; aqui ele passa por quem tem permissao de ver
 * pedidos. Assim a arte do cliente nao depende de alguem guardar o link.
 */
router.get("/arte/:arquivo", authMiddleware, permissionMiddleware("orders.view"), async (req, res) => {
  const { arquivo } = req.params;

  if (!NOME_DE_ARTE.test(arquivo)) {
    return res.status(404).json({ message: "Arte nao encontrada." });
  }

  try {
    const resposta = await fetch(`${STORE_API_URL}/artes/${arquivo}`);

    if (!resposta.ok) {
      return res.status(404).json({ message: "Arte nao encontrada." });
    }

    const conteudo = Buffer.from(await resposta.arrayBuffer());
    const tipo = resposta.headers.get("content-type") || "application/octet-stream";

    res.setHeader("content-type", tipo);
    res.setHeader("content-disposition", `attachment; filename="${arquivo}"`);
    return res.send(conteudo);
  } catch (error) {
    console.error("Nao foi possivel buscar a arte na loja:", error.message);
    return res.status(502).json({ message: "A loja nao respondeu. Tente de novo." });
  }
});

router.get("/", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  const orders = await prisma.order.findMany({
    orderBy: { createdAt: "desc" },
  });

  // Leitura do banco da loja: so de ida, e uma falha la nao derruba o painel
  let storeOrders = [];
  const store = storeDb();

  if (store) {
    try {
      const rows = await store.storeOrder.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
      storeOrders = rows.map(mapStoreOrder);
    } catch (error) {
      console.error("Nao foi possivel ler os pedidos da loja.", error.message);
    }
  }

  const todos = [...orders.map(mapOrder), ...storeOrders].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );

  return res.json(todos);
});

// Venda direta registrada pelo vendedor no painel (PDV)
router.post("/sales", authMiddleware, permissionMiddleware("sales.create"), vendasAbertasMiddleware, async (req, res) => {
  try {
    const body = req.body || {};
    const customerName = String(body.customerName || "").trim();
    const phone = String(body.phone || "").trim();

    const customerType = String(body.customerType || "cpf").toLowerCase() === "cnpj" ? "cnpj" : "cpf";

    if (!customerName) {
      return res.status(400).json({
        message: customerType === "cnpj" ? "Informe a razao social do cliente." : "Informe o nome do cliente.",
      });
    }
    if (!phone) return res.status(400).json({ message: "Informe o telefone do cliente." });

    const documentResult = normalizeCustomerDocument(customerType, body.customerDocument);
    if (!documentResult.ok) return res.status(400).json({ message: documentResult.message });

    const { items, subtotal } = await buildOrderItems(body.items);

    // O desconto chega em reais (painel) ou em porcentagem (modulo do
    // vendedor). Quem converte e o servidor: assim o valor gravado nunca
    // depende da conta feita no celular.
    let discount = parseMoney(body.discount, 0);

    if (body.discountPercent !== undefined && body.discountPercent !== null && body.discountPercent !== "") {
      const percentual = parseMoney(body.discountPercent, 0);

      if (percentual < 0 || percentual > 100) {
        return res.status(400).json({ message: "O desconto deve ficar entre 0% e 100%." });
      }

      discount = Number(((subtotal * percentual) / 100).toFixed(2));
    }

    if (discount > subtotal) {
      return res.status(400).json({ message: "O desconto nao pode ser maior que o subtotal." });
    }

    const total = Number((subtotal - discount).toFixed(2));
    const paymentMethod = String(body.paymentMethod || "").trim();

    // O aval ganha de qualquer status pedido no formulario: quem vende no
    // boleto nao escolhe se a propria venda precisa de aprovacao.
    const status = precisaDeAval(req.user, paymentMethod)
      ? "em_analise"
      : ORDER_STATUSES.includes(body.status)
        ? body.status
        : "pending";

    // Quem vendeu sai do token, nunca do formulario: senao qualquer um poderia
    // lancar venda no nome de outro vendedor e levar a comissao dele.
    // A porcentagem fica gravada no pedido, entao mudar a comissao do vendedor
    // depois nao reescreve o historico.
    const sellerId = req.user.supportMaster ? null : req.user.id;
    const sellerName = req.user.supportMaster
      ? String(body.sellerName || "Suporte").trim()
      : req.user.name || "";
    const commissionPercent = sellerId ? Number(req.user.commissionPercent || 0) : 0;
    const commissionValue = Number(((total * commissionPercent) / 100).toFixed(2));

    // Pedido e baixa de estoque na mesma transacao
    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          customerName,
          address: String(body.address || "").trim(),
          phone,
          items,
          total,
          discount,
          status,
          channel: "direct",
          paymentMethod,
          sellerId,
          sellerName,
          commissionPercent,
          commissionValue,
          notes: String(body.notes || "").trim(),
          customerType: documentResult.type,
          customerDocument: documentResult.document,
        },
      });

      for (const item of items) {
        await moveStock(tx, item, -item.quantity);
      }

      return created;
    });

    return res.status(201).json(mapOrder(order));
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });

    console.error(error);
    return res.status(500).json({ message: "Erro interno ao registrar a venda." });
  }
});

router.patch("/:id/status", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const status = String(req.body?.status || "");
    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ message: "Status invalido." });
    }

    // Pedido da loja: o status mora no banco da loja
    if (req.params.id.startsWith("store:")) {
      const store = storeDb();
      if (!store) return res.status(400).json({ message: "Loja nao configurada." });

      const storeId = req.params.id.slice("store:".length);
      const pedido = await store.storeOrder.findUnique({ where: { id: storeId } });
      if (!pedido) return res.status(404).json({ message: "Pedido nao encontrado." });

      const atualizado = await store.storeOrder.update({ where: { id: storeId }, data: { status } });
      return res.json(mapStoreOrder(atualizado));
    }

    const existing = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Pedido nao encontrado." });

    // Quem vendeu no boleto nao aprova a propria venda. A analise existe para
    // alguem da loja olhar antes de o pedido seguir, e esse alguem nao pode
    // ser quem tem interesse na comissao.
    if (existing.status === "em_analise" && req.user.role !== "admin") {
      return res.status(403).json({
        message: "Venda em analise: apenas um administrador pode liberar ou recusar.",
      });
    }

    if (existing.status === status) return res.json(mapOrder(existing));

    const items = Array.isArray(existing.items) ? existing.items : [];
    const wasCommitted = STOCK_COMMITTED_STATUSES.includes(existing.status);
    const willBeCommitted = STOCK_COMMITTED_STATUSES.includes(status);

    const order = await prisma.$transaction(async (tx) => {
      // Cancelou: devolve o estoque. Reabriu um cancelado: baixa de novo.
      if (wasCommitted !== willBeCommitted) {
        const delta = wasCommitted ? 1 : -1;

        for (const item of items) {
          if (item.productId) {
            await moveStock(tx, item, delta * (Number(item.quantity) || 0));
          }
        }
      }

      return tx.order.update({ where: { id: req.params.id }, data: { status } });
    });

    return res.json(mapOrder(order));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao atualizar o pedido." });
  }
});

/**
 * Libera a venda que estava em analise E manda a cobranca ao comprador.
 *
 * Antes isto eram duas coisas que ninguem ligava: o administrador mudava o
 * status e o boleto... nao existia. Alguem precisava gerar a mao e mandar
 * por fora, e o pedido ficava "liberado" sem nada para o cliente pagar.
 *
 * Aprovar e cobrar sao passos separados por dentro de proposito. A
 * liberacao e uma decisao de quem administra e nao pode depender de um
 * servico de terceiro estar no ar: se a cobranca falhar, a venda segue
 * aprovada e a resposta diz o que faltou, para o painel oferecer o reenvio.
 */
router.post("/:id/aprovar", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const existente = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!existente) return res.status(404).json({ message: "Pedido nao encontrado." });

    if (existente.status !== "em_analise") {
      return res.status(400).json({ message: "Esta venda nao esta em analise." });
    }

    // Fica registrado quem liberou: a analise existe justamente para
    // haver um responsavel, e responsavel sem nome nao e responsavel.
    const aprovado = await prisma.order.update({
      where: { id: existente.id },
      data: { status: "pending", approvedAt: new Date(), approvedById: req.user.id || null },
    });

    const resultado = await cobrarEEntregar(aprovado);
    const atual = resultado.order || aprovado;

    return res.json({
      ...mapOrder(atual),
      aprovacao: {
        cobranca: resultado.cobranca,
        paymentUrl: resultado.paymentUrl || "",
        enviados: resultado.enviados,
        falhas: resultado.falhas,
        message: montarRecado(resultado),
      },
    });
  } catch (erro) {
    console.error("Falha ao aprovar a venda:", erro.message);
    return res.status(500).json({ message: "Erro interno ao aprovar a venda." });
  }
});

/**
 * Manda (ou remanda) a cobranca de uma venda ja liberada.
 *
 * Serve para quando o WhatsApp estava fora do ar na hora da aprovacao, ou
 * quando o cliente simplesmente perdeu a mensagem. Nunca gera uma segunda
 * cobranca: dois boletos abertos da mesma venda e o tipo de erro que so
 * aparece quando o cliente paga o errado.
 */
router.post("/:id/cobranca", authMiddleware, permissionMiddleware("orders.manage"), async (req, res) => {
  try {
    const existente = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!existente) return res.status(404).json({ message: "Pedido nao encontrado." });

    if (existente.status === "em_analise") {
      return res.status(400).json({ message: "Libere a venda antes de cobrar." });
    }

    if (existente.status === "cancelled") {
      return res.status(400).json({ message: "Esta venda foi cancelada." });
    }

    // Ja tem cobranca: so reenvia. Senao, gera e manda.
    const resultado = existente.paymentUrl
      ? { cobranca: true, jaExistia: true, paymentUrl: existente.paymentUrl, order: existente, ...(await entregarCobranca(existente)) }
      : await cobrarEEntregar(existente);

    if (!resultado.cobranca) return res.status(400).json({ message: resultado.motivo });

    const atual = await prisma.order.findUnique({ where: { id: existente.id } });

    return res.json({
      ...mapOrder(atual),
      aprovacao: {
        cobranca: true,
        paymentUrl: resultado.paymentUrl || "",
        enviados: resultado.enviados,
        falhas: resultado.falhas,
        message: montarRecado(resultado),
      },
    });
  } catch (erro) {
    console.error("Falha ao enviar a cobranca:", erro.message);
    return res.status(500).json({ message: "Erro interno ao enviar a cobranca." });
  }
});

// O checkout publico saiu daqui: ele vive no store-api, que confere preco e
// estoque no catalogo publicado. Esta API interna nao aceita mais pedido
// anonimo - antes ela confiava no total enviado pelo navegador.

module.exports = router;
