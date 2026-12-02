// Cobranca de uma venda do painel (PDV e vendedor externo).
//
// A loja ja cobrava sozinha os pedidos do site. A venda da rua nao: o
// vendedor fechava no boleto e o boleto nao existia em lugar nenhum - alguem
// tinha que gerar a mao e mandar por fora. Aqui a venda aprovada vira
// cobranca de verdade e chega ao comprador pelos canais que a loja tem.
//
// Gerar e entregar sao dois passos separados de proposito. Boleto gerado e
// nao entregue ainda e um boleto que existe e pode ser reenviado; se os dois
// fossem a mesma coisa, uma falha no WhatsApp faria o sistema gerar outra
// cobranca para o mesmo pedido - duas dividas para o mesmo cliente.

const prisma = require("../lib/prisma");
const { gerarCobranca: cobrarNoProvedor } = require("../lib/cobranca");
const { sendEmail, cobrancaDaVenda } = require("../lib/mailer");
const whatsapp = require("../lib/whatsapp");

/** Referencia curta e estavel, do jeito que o comprovante ja mostra. */
const referenciaDaVenda = (order) => order.id.slice(0, 8).toUpperCase();

const moeda = (valor) =>
  Number(valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * O pagamento combinado foi boleto?
 *
 * Decide o tipo de cobranca: quem combinou boleto recebe o documento com
 * codigo de barras, nao uma pagina pedindo para escolher de novo entre PIX,
 * boleto e cartao.
 */
function ehBoleto(order) {
  return String(order.paymentMethod || "").toLowerCase().includes("boleto");
}

/**
 * Gera a cobranca, se ainda nao existir.
 *
 * Nunca gera duas para o mesmo pedido: ter dois boletos abertos da mesma
 * venda e o tipo de erro que so aparece quando o cliente paga o errado.
 */
async function gerarCobranca(order, { diasParaVencer = 5 } = {}) {
  if (order.paymentUrl) return { ok: true, order, jaExistia: true };

  const ficha = await fichaDoComprador(order);

  try {
    // Quem cobra e o provedor ativo em Integracoes (Cielo ou Asaas). Esta
    // funcao nao escolhe nem sabe qual e: a escolha mora em lib/cobranca.
    const cobranca = await cobrarNoProvedor(
      {
        reference: referenciaDaVenda(order),
        customerName: order.customerName,
        document: order.customerDocument,
        customerEmail: ficha.email || "",
        phone: order.phone,
        total: order.total,
        // Em partes porque e assim que a Cielo pede. Vindo vazio, quem
        // recusa e ela, com o motivo - nao inventamos um endereco.
        postalCode: ficha.cep || "",
        street: ficha.address || "",
        number: ficha.number || "",
        complement: ficha.complement || "",
        district: ficha.district || "",
        city: ficha.city || "",
        uf: ficha.uf || "",
      },
      { forma: ehBoleto(order) ? "boleto" : "", diasParaVencer },
    );

    // PIX nao tem pagina: o que o cliente usa e o copia-e-cola. Sem isto,
    // a venda ficaria com cobranca gerada e nada para mandar ao comprador.
    const paraOComprador = cobranca.paymentUrl || cobranca.copiaECola || "";

    const atualizado = await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentId: cobranca.paymentId,
        paymentUrl: paraOComprador,
        paymentStatus: "pending",
      },
    });

    return { ok: true, order: atualizado, vencimento: cobranca.vencimento };
  } catch (erro) {
    console.error(`[cobranca ${referenciaDaVenda(order)}] nao foi gerada:`, erro.message);

    return {
      ok: false,
      order,
      motivo: erro.notConfigured
        ? "A conta de pagamentos nao esta configurada em Integracoes."
        : /address is required/i.test(erro.message)
          ? "O banco exige o endereco do comprador no boleto. Complete o endereco na ficha do cliente."
          : erro.message,
    };
  }
}

/**
 * Email e endereco ficam na ficha do cliente, nao no pedido.
 *
 * O endereco nao e capricho: a Cielo RECUSA boleto sem endereco do
 * comprador ("Customer Address is required"). Numa venda de balcao o
 * vendedor nem sempre pergunta, entao o endereco vem de onde existe - do
 * cadastro do cliente.
 */
async function fichaDoComprador(order) {
  if (!order.customerDocument) return {};

  const cliente = await prisma.customer
    .findUnique({
      where: { document: order.customerDocument },
      select: {
        email: true,
        cep: true,
        address: true,
        number: true,
        complement: true,
        district: true,
        city: true,
        uf: true,
      },
    })
    .catch(() => null);

  return cliente || {};
}

const emailDoComprador = async (order) => (await fichaDoComprador(order)).email || "";

function textoDaCobranca(order, link) {
  const nome = String(order.customerName || "").trim().split(/\s+/)[0] || "tudo bem";
  const comoPagar = ehBoleto(order) ? "o boleto" : "o link de pagamento";

  return (
    `Oi, ${nome}! Aqui e da JD Personalizacoes.\n\n` +
    `Segue ${comoPagar} do seu pedido ${referenciaDaVenda(order)}, no valor de ${moeda(order.total)}:\n` +
    `${link}\n\n` +
    "Qualquer duvida e so responder esta mensagem."
  );
}

/**
 * Entrega a cobranca ao comprador: WhatsApp e email, o que estiver disponivel.
 *
 * Os dois sao tentados, e nenhum e obrigatorio. Quem vende na rua nem sempre
 * tem o email do cliente, e nem toda loja tem o WhatsApp conectado - dizer
 * "nao deu" porque um dos dois faltou seria esconder que o outro funcionou.
 */
async function entregarCobranca(order) {
  if (!order.paymentUrl) return { enviados: [], falhas: ["Nao ha cobranca gerada para este pedido."] };

  const enviados = [];
  const falhas = [];

  if (order.phone) {
    const resultado = await whatsapp.enviarSemReclamar(order.phone, textoDaCobranca(order, order.paymentUrl));

    if (resultado?.enviado === false) falhas.push(`WhatsApp: ${resultado.message}`);
    else enviados.push("WhatsApp");
  }

  const email = await emailDoComprador(order);

  if (email) {
    const envio = await sendEmail({
      to: email,
      subject: `Pagamento do pedido ${referenciaDaVenda(order)}`,
      html: cobrancaDaVenda({
        customerName: order.customerName,
        reference: referenciaDaVenda(order),
        total: Number(order.total),
        items: order.items,
        link: order.paymentUrl,
        boleto: ehBoleto(order),
      }),
    });

    if (envio.sent) enviados.push("email");
    else falhas.push(`Email: ${envio.reason}`);
  }

  if (enviados.length === 0 && falhas.length === 0) {
    falhas.push("O pedido nao tem telefone nem email do comprador.");
  }

  if (enviados.length > 0) {
    await prisma.order.update({
      where: { id: order.id },
      data: { paymentSentAt: new Date(), paymentSentTo: enviados.join(", ") },
    });
  }

  return { enviados, falhas };
}

/** Gera (se preciso) e entrega. E o que o botao do painel faz. */
async function cobrarEEntregar(order, opcoes = {}) {
  const geracao = await gerarCobranca(order, opcoes);

  if (!geracao.ok) {
    return { cobranca: false, motivo: geracao.motivo, enviados: [], falhas: [geracao.motivo] };
  }

  const entrega = await entregarCobranca(geracao.order);

  return {
    cobranca: true,
    jaExistia: Boolean(geracao.jaExistia),
    paymentUrl: geracao.order.paymentUrl,
    order: geracao.order,
    ...entrega,
  };
}

module.exports = { cobrarEEntregar, entregarCobranca, gerarCobranca, referenciaDaVenda };
