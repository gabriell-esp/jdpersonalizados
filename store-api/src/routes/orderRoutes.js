const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");
const prisma = require("../lib/prisma");
const { gravacaoIsenta } = require("../lib/taxaDePersonalizacao");
const { normalizeCustomerDocument } = require("../lib/documents");
const { exigirVendasAbertas, storeStatus } = require("../lib/storeStatus");
const { marcarRecuperado } = require("./cartRoutes");

const router = express.Router();

// Caminho de arte como a rota /artes devolve: nome sorteado de 24 digitos
// hexadecimais mais a extensao. O cliente nao escolhe o nome, entao qualquer
// valor fora deste formato foi inventado e nao vale.
const CAMINHO_DE_ARTE = /^\/artes\/[0-9a-f]{24}\.(png|jpe?g|webp|gif|pdf)$/;

// Checkout e mais sensivel que a vitrine: limite proprio, mais apertado
const checkoutLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Muitas tentativas de pedido. Aguarde alguns minutos." },
});

function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

/**
 * Frete escolhido no checkout, no formato em que e gravado.
 *
 * O que vem do navegador diz QUAL opcao foi escolhida; o preco vai junto so
 * para o registro do que foi mostrado ao cliente. Quem confirma quanto custa
 * e o sistema interno, que cota de novo antes de cobrar - esta API nao fala
 * com a transportadora e nao teria como conferir.
 *
 * Por isso o preco e limitado: sem teto, um pedido forjado com frete de um
 * milhao viraria um total de um milhao no registro.
 */
/**
 * O navegador em que a compra aconteceu, para o aviso a Meta.
 *
 * A Conversions API exige client_user_agent e event_source_url em evento de
 * site; sem eles o Purchase e recusado e a venda some do relatorio sem
 * nenhum erro aparecer aqui. Quem confirma o pagamento depois e um webhook,
 * que nao tem navegador do outro lado - por isso isto e guardado agora.
 *
 * _fbp e _fbc sao os cookies do proprio pixel, e so existem se o visitante
 * aceitou os cookies de marketing: quem recusou chega aqui sem eles, e e
 * assim que tem de ser.
 *
 * marketingConsent e o que decide se a venda pode ser avisada a Meta pelo
 * servidor. Ele tem de ser gravado aqui porque quem confirma o pagamento
 * depois e um webhook, que nao sabe nada do navegador - e sem isso gravado
 * o envio aconteceria para quem recusou os cookies. Nao confundir com
 * marketingOptIn, que e outra coisa: aquele e o "quero receber novidades",
 * sobre e-mail e WhatsApp, e nao sobre rastreamento.
 */
function contextoDoNavegador(req, body) {
  const texto = (valor, limite) => String(valor || "").trim().slice(0, limite);

  const consentiu = body.marketingConsent === true;

  const contexto = {
    // So estritamente true conta como sim: ausente, nulo ou qualquer outra
    // coisa e nao. Consentimento nao se presume.
    marketingConsent: consentiu,
    userAgent: texto(req.headers["user-agent"], 500),
    sourceUrl: texto(body.sourceUrl || req.headers.referer, 500),
    fbp: texto(body.fbp, 200),
    fbc: texto(body.fbc, 200),
  };

  // Sem consentimento nada disto serve para o que foi coletado, entao nao
  // fica gravado: guardar o user agent de quem recusou rastreamento seria
  // justamente o que ele recusou.
  if (!consentiu) return { marketingConsent: false };

  return contexto;
}

const TETO_DO_FRETE = 9999;

function freteEscolhido(bruto, retirada = false) {
  const vazio = {
    shippingServiceId: null,
    shippingCompany: "",
    shippingService: "",
    shippingPrice: 0,
    shippingDeadline: null,
  };

  // Retirada no balcao nao tem frete, e nao adianta o navegador dizer que
  // tem: quem busca a pe nao paga transportadora. O servidor decide isso,
  // nao o formulario.
  if (retirada) return vazio;

  if (!bruto || typeof bruto !== "object") return vazio;

  const preco = Number(bruto.price);
  const servico = Number(bruto.serviceId);

  if (!Number.isFinite(preco) || preco < 0 || preco > TETO_DO_FRETE) return vazio;

  return {
    shippingServiceId: Number.isFinite(servico) ? Math.trunc(servico) : null,
    shippingCompany: String(bruto.company || "").trim().slice(0, 60),
    shippingService: String(bruto.service || "").trim().slice(0, 60),
    shippingPrice: Number(preco.toFixed(2)),
    shippingDeadline: Number.isFinite(Number(bruto.deadline)) ? Math.trunc(Number(bruto.deadline)) : null,
  };
}

/**
 * Grava o pedido com um codigo que ninguem mais tem.
 *
 * O codigo junta o instante com um sorteio curto, e o campo e unico no banco.
 * Dois pedidos no mesmo milissegundo com o mesmo sorteio sao raros, mas numa
 * promocao acontecem - e o cliente veria "nao foi possivel registrar o
 * pedido" depois de ter preenchido tudo. Nessa hora e so sortear de novo.
 */
async function criarComReferenciaUnica(data, tentativas = 4) {
  for (let tentativa = 1; ; tentativa += 1) {
    const reference = `LOJA-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;

    try {
      return await prisma.storeOrder.create({ data: { ...data, reference } });
    } catch (error) {
      // P2002 e "ja existe alguem com esse valor unico".
      if (error.code !== "P2002" || tentativa >= tentativas) throw error;
    }
  }
}

/** Preco por quantidade, igual a regra do sistema interno. */
function resolveUnitPrice(product, quantity) {
  const base = product.promotionalPrice !== null ? Number(product.promotionalPrice) : Number(product.price);
  const tiers = Array.isArray(product.priceTiers) ? product.priceTiers : [];

  const tier = tiers
    .map((item) => ({ minQuantity: Number(item.minQuantity), unitPrice: Number(item.unitPrice) }))
    .filter((item) => Number.isFinite(item.minQuantity) && Number.isFinite(item.unitPrice))
    .sort((a, b) => a.minQuantity - b.minQuantity)
    .reduce((match, item) => (quantity >= item.minQuantity ? item : match), null);

  return tier && tier.unitPrice < base ? tier.unitPrice : base;
}

// Monta os itens a partir do catalogo publicado. O navegador informa apenas
// produto, variacao e quantidade: preco e disponibilidade vem do banco.
async function buildItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    const error = new Error("Carrinho vazio.");
    error.statusCode = 400;
    throw error;
  }

  if (rawItems.length > 50) {
    const error = new Error("Pedido com itens demais.");
    error.statusCode = 400;
    throw error;
  }

  const ids = rawItems.map((item) => String(item.productId || "")).filter(Boolean);
  const products = await prisma.publishedProduct.findMany({ where: { id: { in: ids } } });
  const byId = new Map(products.map((product) => [product.id, product]));

  const items = [];
  const requestedByVariant = new Map();
  let subtotal = 0;

  for (const raw of rawItems) {
    const product = byId.get(String(raw.productId || ""));
    if (!product) {
      const error = new Error("Produto indisponivel no catalogo.");
      error.statusCode = 400;
      throw error;
    }

    const quantity = Math.trunc(Number(raw.quantity));
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 999) {
      const error = new Error(`Quantidade invalida para ${product.name}.`);
      error.statusCode = 400;
      throw error;
    }

    const variants = Array.isArray(product.variants) ? product.variants : [];
    let variant = null;

    if (variants.length > 0) {
      const variantId = String(raw.variantId || "");
      variant = variants.find((option) => String(option.id) === variantId) || null;

      if (!variant) {
        const error = new Error(`Escolha a variacao de ${product.name}.`);
        error.statusCode = 400;
        throw error;
      }

      const already = requestedByVariant.get(variantId) || 0;
      if (already + quantity > Number(variant.stockQuantity || 0)) {
        const error = new Error(`Estoque insuficiente para ${product.name}.`);
        error.statusCode = 400;
        throw error;
      }

      requestedByVariant.set(variantId, already + quantity);
    } else if (quantity > product.available) {
      const error = new Error(`Estoque insuficiente para ${product.name}.`);
      error.statusCode = 400;
      throw error;
    }

    const unitPrice = Number(
      (resolveUnitPrice(product, quantity) + Number(variant?.priceDelta || 0)).toFixed(2)
    );
    const lineTotal = Number((unitPrice * quantity).toFixed(2));
    subtotal += lineTotal;

    // Peca gravada e peca unica: uma personalizacao para cada uma.
    //
    // Com quantidade maior que um numa linha gravada, o pedido diz "duas
    // facas" e guarda um nome so. Quem produz nao tem como saber se sao duas
    // iguais ou se o segundo nome se perdeu no caminho - e isso so aparece
    // depois da peca gravada, quando nao tem mais volta. A loja ja manda uma
    // linha por peca; isto aqui e para valer mesmo que nao mande.
    const gravado = Boolean(
      (raw.personalization && String(raw.personalization).trim()) ||
        (raw.artworkUrl && String(raw.artworkUrl).trim())
    );

    if (gravado && quantity > 1) {
      const erro = new Error(
        `${product.name}: peca personalizada vai uma por linha, para cada uma ter a sua gravacao.`
      );
      erro.statusCode = 400;
      throw erro;
    }

    items.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      quantity,
      unitPrice,
      lineTotal,
      variantId: variant?.id || null,
      variantLabel: variant ? [variant.color, variant.size].filter(Boolean).join(" / ") : "",
      personalization: raw.personalization ? String(raw.personalization).trim().slice(0, 500) : "",
      // Quanto custa gravar esta peca. Vem do catalogo publicado, nunca do
      // navegador: o preco quem decide e o servidor. Fica guardado por
      // item porque e assim que a nota e a conferencia o leem depois.
      personalizationFee: gravado ? Number(Number(product.personalizationFee || 0).toFixed(2)) : 0,
      // Caminho devolvido pelo upload em /artes. So esse formato e aceito:
      // qualquer outra coisa que o cliente mande vira string vazia.
      artworkUrl: CAMINHO_DE_ARTE.test(String(raw.artworkUrl || "")) ? String(raw.artworkUrl) : "",
    });
  }

  const subtotalDosProdutos = Number(subtotal.toFixed(2));

  // A isencao e decidida agora, depois de somar os produtos: o limite olha
  // o subtotal SEM as taxas. Contar as taxas seria circular - elas
  // empurrariam o pedido por cima do limite, a isencao as tiraria, e o
  // pedido voltaria para baixo dele.
  const limite = await limiteDeIsencao();
  const isento = gravacaoIsenta(subtotalDosProdutos, limite);

  let totalDasTaxas = 0;

  for (const item of items) {
    if (isento) item.personalizationFee = 0;

    // Uma peca por linha ja e exigido acima, mas a conta nao se apoia
    // nisso: se um dia a regra mudar, o valor continua certo.
    item.personalizationTotal = Number((item.personalizationFee * item.quantity).toFixed(2));
    item.lineTotal = Number((item.lineTotal + item.personalizationTotal).toFixed(2));
    totalDasTaxas += item.personalizationTotal;
  }

  return {
    items,
    subtotal: Number((subtotalDosProdutos + totalDasTaxas).toFixed(2)),
    subtotalDosProdutos,
    totalDasTaxas: Number(totalDasTaxas.toFixed(2)),
    gravacaoIsenta: isento,
  };
}

/** O limite vem do mesmo ajuste publicado que a loja mostra na tela. */
async function limiteDeIsencao() {
  const ajuste = await prisma.storeSetting.findUnique({ where: { key: "status" } });
  return Number(ajuste?.value?.personalizationFreeAbove || 0);
}

router.post("/", checkoutLimiter, exigirVendasAbertas, async (req, res) => {
  try {
    const body = req.body || {};
    const customerName = String(body.customerName || "").trim();
    const phone = String(body.phone || "").trim();

    if (customerName.length < 3) return res.status(400).json({ message: "Informe o nome completo." });
    if (onlyDigits(phone).length < 10) return res.status(400).json({ message: "Informe um telefone valido." });

    // O e-mail e obrigatorio na loja: e por ele que seguem a cobranca, a
    // confirmacao e a nota fiscal
    const customerEmail = String(body.customerEmail || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return res.status(400).json({ message: "Informe um e-mail valido." });
    }

    // CPF/CNPJ: a nota fiscal exige o documento do destinatario
    const documentType = String(body.documentType || "cpf").toLowerCase() === "cnpj" ? "cnpj" : "cpf";
    const documento = normalizeCustomerDocument(documentType, body.document);
    if (!documento.ok) return res.status(400).json({ message: documento.message });
    if (!documento.document) {
      return res.status(400).json({ message: "Informe o CPF ou CNPJ para a emissao da nota fiscal." });
    }

    // LGPD art. 8: o aceite precisa ser registrado para poder ser comprovado
    if (body.acceptedTerms !== true) {
      return res.status(400).json({
        message: "E necessario aceitar os Termos de Servico e a Politica de Privacidade.",
      });
    }

    const { items, subtotal } = await buildItems(body.items);
    // A retirada so vale se a loja realmente oferece: a opcao vem do
    // navegador, mas quem diz que ela existe e a configuracao publicada.
    const pediuRetirada = String(body.deliveryMethod || "").toLowerCase() === "pickup";
    const retirada = pediuRetirada && Boolean((await storeStatus()).pickup);

    if (pediuRetirada && !retirada) {
      return res.status(400).json({ message: "A retirada no balcao nao esta disponivel no momento." });
    }

    const frete = freteEscolhido(body.shipping, retirada);

    const order = await criarComReferenciaUnica({
      customerName,
      customerEmail,
      phone,
      document: onlyDigits(documento.document).slice(0, 14),
      documentType,
      address: String(body.address || "").trim().slice(0, 300),
      // O CEP em campo proprio: e com ele que o sistema interno reconfere o
      // frete antes de cobrar. O endereco acima continua existindo inteiro.
      postalCode: onlyDigits(body.postalCode).slice(0, 8),
      city: String(body.city || "").trim().slice(0, 80),
      termsAcceptedAt: new Date(),
      marketingOptIn: body.marketingOptIn === true,
      items,
      subtotal,
      // Arredondado aqui: somar dinheiro em ponto flutuante da centavos
      // fantasma, e contar com a coluna para limpar deixa o certo dependendo
      // de um detalhe de outra camada.
      total: Number((subtotal + frete.shippingPrice).toFixed(2)),
      notes: String(body.notes || "").trim().slice(0, 500),
      trackingContext: contextoDoNavegador(req, body),
      deliveryMethod: retirada ? "pickup" : "shipping",
      ...frete,
    });

    // Fechou: o carrinho desta pessoa deixa de estar abandonado, e o
    // lembrete nao sai. Solto de proposito - o pedido ja esta gravado e
    // nao pode esperar por isto, nem falhar por causa disto.
    marcarRecuperado(order.phone);

    // Devolve o minimo: o cliente so precisa da referencia e do total
    return res.status(201).json({
      reference: order.reference,
      total: Number(order.total),
      status: order.status,
      createdAt: order.createdAt,
    });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });

    console.error("[store-api] pedido:", error.message);
    return res.status(500).json({ message: "Nao foi possivel registrar o pedido." });
  }
});

// Acompanhamento pelo cliente: exige referencia + telefone, para nao expor
// pedido de terceiros so com o codigo
router.post("/track", async (req, res) => {
  const reference = String(req.body?.reference || "").trim().toUpperCase();
  const phone = onlyDigits(req.body?.phone);

  if (!reference || !phone) {
    return res.status(400).json({ message: "Informe a referencia e o telefone do pedido." });
  }

  const order = await prisma.storeOrder.findUnique({ where: { reference } });

  if (!order || onlyDigits(order.phone) !== phone) {
    return res.status(404).json({ message: "Pedido nao encontrado." });
  }

  return res.json({
    reference: order.reference,
    status: order.status,
    total: Number(order.total),
    items: order.items,
    createdAt: order.createdAt,
  });
});

module.exports = router;
