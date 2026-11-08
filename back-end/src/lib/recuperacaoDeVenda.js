// Recuperacao de venda: um lembrete no WhatsApp para quem deixou o carrinho.
//
// A pessoa digitou o telefone no checkout, viu o frete, e nao fechou. Esse e
// o momento em que a loja ainda sabe com quem falar e ainda nao vendeu - e o
// unico momento em que um lembrete e util para os dois lados.
//
// Tres cuidados que a implementacao ingenua esquece:
//
//   - UM lembrete por carrinho, nunca dois. Mensagem repetida e o caminho
//     mais rapido para o cliente bloquear o numero da loja;
//   - quem ja comprou nao recebe nada. O pedido fechado marca o carrinho como
//     recuperado na hora, e aqui ainda se confere de novo antes de enviar;
//   - so recebe quem disse que queria receber. Sem o aceite no checkout o
//     carrinho nem chega a ser guardado.

const prisma = require("./prisma");
const { storeDb } = require("./storeDb");
const whatsapp = require("./whatsapp");

const MENSAGEM_PADRAO =
  "Oi, {nome}! Vi que voce deixou {itens} no carrinho da JD Personalizacoes. " +
  "Guardei para voce: {link}\n\nQualquer duvida e so responder esta mensagem.";

/** Primeiro nome, para a mensagem nao soar como mala direta. */
function primeiroNome(nome) {
  const limpo = String(nome || "").trim();
  if (!limpo) return "tudo bem";

  return limpo.split(/\s+/)[0];
}

/** "a Cuia de Porungo" / "2 itens", conforme o caso. */
function descreverItens(itens) {
  const lista = Array.isArray(itens) ? itens : [];
  if (lista.length === 0) return "alguns itens";
  if (lista.length === 1) return `o(a) ${lista[0].name}`;

  return `${lista.length} itens`;
}

function montarMensagem(modelo, carrinho, enderecoDaLoja) {
  const texto = String(modelo || "").trim() || MENSAGEM_PADRAO;

  return texto
    .replaceAll("{nome}", primeiroNome(carrinho.name))
    .replaceAll("{itens}", descreverItens(carrinho.items))
    .replaceAll("{total}", Number(carrinho.total).toFixed(2).replace(".", ","))
    .replaceAll("{link}", enderecoDaLoja);
}

function enderecoDaLoja() {
  const configurado = String(process.env.LOJA_URL || "").trim();
  if (configurado) return configurado.replace(/\/$/, "");

  const painel = String(process.env.DASHBOARD_URL || "").trim();
  const permitidas = String(process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  return (permitidas.find((origem) => origem !== painel) || "http://localhost:3000").replace(/\/$/, "");
}

/**
 * Manda os lembretes que estao na hora.
 *
 * Roda de tempos em tempos. Falha de envio nao derruba a rodada nem marca o
 * carrinho como avisado - a proxima rodada tenta de novo.
 */
async function enviarLembretes({ limite = 20 } = {}) {
  const loja = storeDb();
  if (!loja) return { skipped: true };

  const config = await prisma.storeConfig.findFirst({ orderBy: { createdAt: "asc" } });
  if (!config?.cartRecoveryEnabled) return { desligado: true };

  if (!whatsapp.configurado()) return { semWhatsApp: true };

  const minutos = Math.max(5, Number(config.cartRecoveryMinutes || 60));
  const corte = new Date(Date.now() - minutos * 60 * 1000);

  const carrinhos = await loja.abandonedCart.findMany({
    where: {
      reminderConsent: true,
      notifiedAt: null,
      recoveredAt: null,
      updatedAt: { lt: corte },
    },
    orderBy: { updatedAt: "asc" },
    take: limite,
  });

  if (carrinhos.length === 0) return { enviados: 0 };

  const loja_url = enderecoDaLoja();
  let enviados = 0;

  for (const carrinho of carrinhos) {
    // Ultima conferencia antes de falar com a pessoa: um pedido pode ter
    // entrado entre a consulta acima e este instante.
    const jaComprou = await loja.storeOrder.findFirst({
      where: { phone: { contains: carrinho.phone.slice(-8) }, createdAt: { gte: carrinho.createdAt } },
      select: { id: true },
    });

    if (jaComprou) {
      await loja.abandonedCart.update({
        where: { id: carrinho.id },
        data: { recoveredAt: new Date() },
      });
      continue;
    }

    const resultado = await whatsapp.enviarSemReclamar(
      carrinho.phone,
      montarMensagem(config.cartRecoveryMessage, carrinho, loja_url),
    );

    // So marca quando saiu de verdade. Marcar mesmo na falha perderia o
    // lembrete para sempre; nao marcar na falha faz a proxima rodada tentar.
    if (resultado?.enviado === false) continue;

    await loja.abandonedCart.update({ where: { id: carrinho.id }, data: { notifiedAt: new Date() } });
    enviados += 1;
  }

  return { enviados, considerados: carrinhos.length };
}

/** Carrinhos e numeros para a tela do painel. */
async function resumo({ limite = 50 } = {}) {
  const loja = storeDb();
  if (!loja) return { configurada: false, carrinhos: [], total: 0, avisados: 0, recuperados: 0 };

  const [carrinhos, total, avisados, recuperados] = await Promise.all([
    loja.abandonedCart.findMany({ orderBy: { updatedAt: "desc" }, take: limite }),
    loja.abandonedCart.count(),
    loja.abandonedCart.count({ where: { notifiedAt: { not: null } } }),
    loja.abandonedCart.count({ where: { recoveredAt: { not: null } } }),
  ]);

  return {
    configurada: true,
    total,
    avisados,
    recuperados,
    carrinhos: carrinhos.map((carrinho) => ({
      id: carrinho.id,
      // O telefone aparece mascarado: a tela serve para acompanhar a
      // recuperacao, nao para virar lista de contatos.
      phone: carrinho.phone.replace(/^(\d{2})(\d+)(\d{4})$/, "$1 ****$3"),
      name: carrinho.name,
      itens: Array.isArray(carrinho.items) ? carrinho.items : [],
      total: Number(carrinho.total),
      notifiedAt: carrinho.notifiedAt,
      recoveredAt: carrinho.recoveredAt,
      updatedAt: carrinho.updatedAt,
    })),
  };
}

module.exports = { MENSAGEM_PADRAO, enviarLembretes, montarMensagem, resumo };
