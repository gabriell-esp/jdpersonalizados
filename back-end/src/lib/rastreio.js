// Rastreio dos pedidos da loja.
//
// Duas coisas diferentes com o mesmo nome:
//
//   - o LINK de rastreio, que o cliente abre. E so o codigo numa pagina
//     publica do Melhor Rastreio (melhorrastreio.com.br), que reconhece a
//     transportadora sozinho. Nao precisa de token nem de conta, entao a loja
//     monta o endereco na hora, sem perguntar nada a ninguem;
//
//   - a SITUACAO do envio, que vem da API do Melhor Envio
//     (POST /me/shipment/tracking) e precisa do token da loja. Essa consulta
//     acontece deste lado, de tempos em tempos, e o resultado e gravado no
//     pedido - o navegador do cliente nunca fala com o Melhor Envio.

const { request } = require("./melhorEnvio");
const { storeDb } = require("./storeDb");

/** Pagina publica de rastreio. Reconhece a transportadora pelo codigo. */
function linkDeRastreio(codigo) {
  const limpo = String(codigo || "").trim();
  if (!limpo) return "";

  return `https://www.melhorrastreio.com.br/rastreio/${encodeURIComponent(limpo)}`;
}

/**
 * O que o Melhor Envio chama de status, traduzido para o que a loja usa.
 *
 * A lista deles mistura o ciclo da etiqueta (pendente, paga, gerada) com o
 * ciclo da entrega (postado, entregue). Para quem comprou, so o segundo
 * importa: ate a encomenda sair, "preparando" diz tudo.
 */
function situacaoDoEnvio(doMelhorEnvio) {
  switch (String(doMelhorEnvio || "").toLowerCase()) {
    case "delivered":
      return "entregue";
    case "posted":
    case "in_transit":
      return "enviado";
    case "canceled":
    case "expired":
      return "cancelado";
    default:
      return "";
  }
}

/**
 * Pergunta ao Melhor Envio o que houve com as etiquetas e grava no pedido.
 *
 * So pergunta pelo que ainda pode mudar: pedido entregue ou cancelado nao
 * volta atras, e consultar de novo e so gastar chamada numa API de terceiro.
 *
 * Falha aqui nunca sobe: rastreio desatualizado e um aborrecimento, derrubar
 * a fila por causa dele seria pior. O pedido continua com o que ja tinha.
 */
async function atualizarRastreios({ limite = 50 } = {}) {
  const loja = storeDb();
  if (!loja) return { skipped: true };

  try {
    const pedidos = await loja.storeOrder.findMany({
      where: {
        shipmentId: { not: null },
        status: { notIn: ["delivered", "cancelled"] },
      },
      select: { id: true, shipmentId: true, status: true, trackingCode: true },
      orderBy: { createdAt: "desc" },
      take: limite,
    });

    if (pedidos.length === 0) return { consultados: 0, atualizados: 0 };

    const etiquetas = pedidos.map((pedido) => pedido.shipmentId).filter(Boolean);
    const resposta = await request("/me/shipment/tracking", {
      method: "POST",
      body: JSON.stringify({ orders: etiquetas }),
    });

    let atualizados = 0;

    for (const pedido of pedidos) {
      const dados = resposta?.[pedido.shipmentId];
      if (!dados) continue;

      const mudanca = {};

      // O codigo da transportadora e o que o cliente usa para rastrear. O
      // `melhorenvio_tracking` so vale quando a transportadora ainda nao
      // devolveu o dela.
      const codigo = dados.tracking || dados.melhorenvio_tracking || "";
      if (codigo && codigo !== pedido.trackingCode) mudanca.trackingCode = codigo;

      const situacao = situacaoDoEnvio(dados.status);
      if (situacao === "entregue" && pedido.status !== "delivered") mudanca.status = "delivered";
      if (situacao === "enviado" && ["pending", "paid"].includes(pedido.status)) mudanca.status = "shipped";

      if (Object.keys(mudanca).length === 0) continue;

      await loja.storeOrder.update({ where: { id: pedido.id }, data: mudanca });
      atualizados += 1;
    }

    return { consultados: pedidos.length, atualizados };
  } catch (erro) {
    console.error("[rastreio] nao foi possivel atualizar:", erro.message);
    return { consultados: 0, atualizados: 0, erro: erro.message };
  }
}

module.exports = { atualizarRastreios, linkDeRastreio, situacaoDoEnvio };
