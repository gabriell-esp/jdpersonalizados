// Conversions API da Meta: a compra avisada pelo nosso servidor.
//
// O pixel do navegador perde venda o tempo todo - bloqueador de anuncio, aba
// fechada antes da tela de obrigado, iOS cortando script de terceiro. O que
// sai daqui nao depende do navegador do cliente: sai depois que o dinheiro
// entrou, direto para a Meta.
//
// Os dois convivem. Quando o mesmo evento chega pelos dois caminhos com o
// mesmo `event_id`, a Meta junta e conta uma venda so - e por isso que o id
// do evento e sempre a referencia do pedido.
//
// Nada aqui derruba um pedido: falha de envio vira linha de log. Perder uma
// estatistica e barato; perder uma venda nao.

const crypto = require("crypto");
const prisma = require("./prisma");
const { decryptSecret } = require("./integrations");

// A Meta tira cada versao do ar depois de uns 28 meses. A v21.0 que estava
// aqui sai em 21 de janeiro de 2027: a compra passaria a ser recusada sem
// nada mudar no nosso lado, e so se descobriria pelo relatorio vazio. Ao
// trocar, confira a data da versao nova no changelog da Graph API.
const VERSAO_DA_API = "v26.0";

/** A Meta exige os dados pessoais em SHA-256, nunca em texto claro. */
function cifrado(valor) {
  const limpo = String(valor || "").trim().toLowerCase();
  if (!limpo) return null;

  return crypto.createHash("sha256").update(limpo).digest("hex");
}

/** Telefone vai so com digitos e com o codigo do pais na frente. */
function telefoneCifrado(valor) {
  const digitos = String(valor || "").replace(/\D/g, "");
  if (digitos.length < 10) return null;

  // So conta como "ja tem o 55" o numero com 12 digitos ou mais: celular com
  // DDD 55 (Santa Maria, RS) tem 11 digitos e comeca com 55 sem ter pais.
  return cifrado(digitos.length >= 12 && digitos.startsWith("55") ? digitos : `55${digitos}`);
}

/**
 * Configuracao viva, ou null quando o lojista nao ligou.
 *
 * Exige as duas pecas: o id do pixel diz para qual conta, o token diz com
 * que autoridade. Faltando uma, nao ha o que enviar.
 */
async function configuracao() {
  const row = await prisma.marketingConfig
    .findFirst({ orderBy: { createdAt: "desc" } })
    .catch(() => null);

  if (!row?.pixelEnabled || !row.facebookPixelId || !row.conversionsToken) return null;

  // decryptSecret ja engole o erro e devolve vazio, que e o que queremos:
  // token ilegivel nao pode derrubar o fechamento de um pedido pago.
  const token = decryptSecret(row.conversionsToken);
  if (!token) return null;

  return { pixelId: row.facebookPixelId, token, testEventCode: row.testEventCode || "" };
}

/**
 * Avisa a Meta que o pedido foi pago.
 *
 * `event_id` e a referencia do pedido: e o que deixa a Meta reconhecer este
 * evento como o mesmo que o navegador mandou e nao contar a venda duas vezes.
 */
async function enviarCompra(pedido) {
  // O mesmo consentimento que liga o pixel no navegador decide aqui.
  //
  // Sem este portao a Conversions API seria uma volta por fora do banner de
  // cookies: o visitante clica em "recusar", o pixel nao carrega, ele ve que
  // nao esta sendo rastreado - e o servidor manda o e-mail e o telefone dele
  // para a Meta assim que o pagamento entra. Hash nao resolve isso: o
  // proposito do hash e justamente a Meta reconhecer a pessoa.
  //
  // Vale so o true gravado no checkout. Pedido sem o campo (os de antes
  // desta mudanca) nao conta como sim: consentimento nao se presume, e sem
  // contexto a Meta recusaria o evento de qualquer forma.
  const contexto = pedido.trackingContext || {};

  if (contexto.marketingConsent !== true) {
    return { enviado: false, motivo: "Cliente nao aceitou cookies de marketing." };
  }

  // Depois do portao, de proposito: sem consentimento nem o banco e
  // consultado, e a regra fica testavel sem subir nada.
  const config = await configuracao();
  if (!config) return { enviado: false, motivo: "Conversions API nao configurada." };

  const usuario = {};
  const email = cifrado(pedido.customerEmail);
  const telefone = telefoneCifrado(pedido.phone);

  if (email) usuario.em = [email];
  if (telefone) usuario.ph = [telefone];

  // Nada do contexto vai cifrado, e isso e exigencia da Meta: user agent,
  // fbp e fbc entram em claro. Sao os unicos campos assim.
  if (contexto.userAgent) usuario.client_user_agent = contexto.userAgent;
  if (contexto.fbp) usuario.fbp = contexto.fbp;
  if (contexto.fbc) usuario.fbc = contexto.fbc;

  // Sem nenhum identificador a Meta recusa o evento inteiro.
  if (!email && !telefone) return { enviado: false, motivo: "Pedido sem e-mail nem telefone." };

  const itens = Array.isArray(pedido.items) ? pedido.items : [];

  const corpo = {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(new Date(pedido.paidAt || Date.now()).getTime() / 1000),
        event_id: pedido.reference,
        action_source: "website",
        // Obrigatorios junto com action_source "website". Sem o user agent
        // a Meta recusa o evento - e a recusa so aparece no log daqui.
        ...(contexto.sourceUrl ? { event_source_url: contexto.sourceUrl } : {}),
        user_data: usuario,
        custom_data: {
          currency: "BRL",
          value: Number(pedido.total) || 0,
          order_id: pedido.reference,
          contents: itens.map((item) => ({
            id: String(item.productId || item.id || ""),
            quantity: Number(item.quantity) || 1,
            item_price: Number(item.unitPrice || item.price) || 0,
          })),
        },
      },
    ],
  };

  if (config.testEventCode) corpo.test_event_code = config.testEventCode;

  try {
    // O token vai no corpo e nao na URL: endereco acaba em log de proxy e em
    // mensagem de erro, corpo nao.
    const resposta = await fetch(`https://graph.facebook.com/${VERSAO_DA_API}/${config.pixelId}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...corpo, access_token: config.token }),
      signal: AbortSignal.timeout(10000),
    });

    const dados = await resposta.json().catch(() => ({}));

    if (!resposta.ok) {
      const recado = dados?.error?.message || `HTTP ${resposta.status}`;
      console.error(`[meta] compra ${pedido.reference} recusada: ${recado}`);
      return { enviado: false, motivo: recado };
    }

    return { enviado: true, recebidos: dados.events_received ?? 0 };
  } catch (erro) {
    console.error(`[meta] compra ${pedido.reference} nao saiu: ${erro.message}`);
    return { enviado: false, motivo: erro.message };
  }
}

module.exports = { enviarCompra, configuracao };
