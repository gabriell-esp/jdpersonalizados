// Promocoes da loja.
//
// O preco promocional digitado no cadastro de um produto continua existindo e
// continua valendo. Isto aqui e uma camada por cima: regras que alcancam
// varios produtos de uma vez (uma categoria inteira, tudo com a mesma tag)
// sem o lojista abrir produto por produto.
//
// Quando os dois se cruzam, vale o MENOR. O cliente nunca paga mais do que o
// menor preco que a loja anunciou, e isso tambem evita a pergunta "qual das
// duas promocoes vale?" - vale a melhor para quem compra.
//
// O preco final e calculado aqui, deste lado, e vai pronto para o banco da
// loja. A store-api cobra pelo promotionalPrice que recebeu: assim a vitrine
// nunca anuncia um valor e a cobranca sai outro (CDC art. 30).

const prisma = require("./prisma");

const TIPOS = ["percentual", "valor", "preco"];
const ALCANCES = ["tudo", "categoria", "tag", "produtos"];

/**
 * A promocao esta valendo agora?
 *
 * "Enquanto durarem os estoques" nao e conferido aqui: ele depende do produto,
 * nao da promocao, e entra no alcanca().
 */
function estaNoAr(promocao, agora = new Date()) {
  if (!promocao.isActive) return false;
  if (promocao.startsAt && new Date(promocao.startsAt) > agora) return false;
  if (promocao.endsAt && new Date(promocao.endsAt) < agora) return false;

  return true;
}

/** Esta promocao alcanca este produto? */
function alcanca(promocao, produto) {
  // Enquanto durarem os estoques: zerou, saiu da promocao sozinho. E a
  // unica regra que olha o produto e nao o calendario.
  if (promocao.whileStock && Number(produto.stockQuantity || 0) <= 0) return false;

  switch (promocao.scope) {
    case "tudo":
      return true;

    case "categoria":
      return Boolean(promocao.categoryId) && produto.categoryId === promocao.categoryId;

    case "tag": {
      const alvo = String(promocao.tag || "").trim().toLowerCase();
      if (!alvo) return false;

      return (produto.tags || []).some((tag) => String(tag).trim().toLowerCase() === alvo);
    }

    case "produtos":
      return (promocao.products || []).some((escolha) => escolha.productId === produto.id);

    default:
      return false;
  }
}

/** Quanto este produto custa sob esta promocao. Nunca abaixo de zero. */
function precoSob(promocao, precoCheio) {
  const valor = Number(promocao.discountValue || 0);
  if (!Number.isFinite(valor) || valor <= 0) return null;

  let preco;
  if (promocao.discountType === "percentual") preco = precoCheio * (1 - Math.min(valor, 100) / 100);
  else if (promocao.discountType === "valor") preco = precoCheio - valor;
  else preco = valor;

  if (!Number.isFinite(preco) || preco < 0) return null;

  return Number(preco.toFixed(2));
}

/**
 * O preco promocional que vale para um produto, ja considerando tudo.
 *
 * Devolve `null` quando nao ha promocao nenhuma - e isso significa "sem preco
 * promocional", nao "preco zero".
 */
function promocaoDoProduto(produto, promocoes, agora = new Date()) {
  const precoCheio = Number(produto.salePrice || 0);
  if (!(precoCheio > 0)) return null;

  // O preco digitado no cadastro entra na disputa como mais um candidato.
  const manual = produto.promotionalPrice === null || produto.promotionalPrice === undefined
    ? null
    : Number(produto.promotionalPrice);

  let melhor = manual !== null && manual > 0 && manual < precoCheio ? { preco: manual, promocao: null } : null;

  for (const promocao of promocoes) {
    if (!estaNoAr(promocao, agora) || !alcanca(promocao, produto)) continue;

    const preco = precoSob(promocao, precoCheio);
    if (preco === null || preco >= precoCheio) continue;

    if (!melhor || preco < melhor.preco) melhor = { preco, promocao };
  }

  if (!melhor) return null;

  return {
    preco: melhor.preco,
    // Sem nome quando o desconto veio do preco digitado no cadastro: nao ha
    // oferta com nome para a loja anunciar, e so um preco menor.
    nome: melhor.promocao?.name || "",
    terminaEm: melhor.promocao?.endsAt || null,
    enquantoDurarEstoque: Boolean(melhor.promocao?.whileStock),
  };
}

/** Promocoes que podem valer agora, com os produtos escolhidos nome a nome. */
async function promocoesNoAr() {
  return prisma.promotion.findMany({
    where: { isActive: true },
    include: { products: { select: { productId: true } } },
  });
}

/**
 * Quando a proxima promocao comeca ou acaba.
 *
 * Serve para o verificador saber se vale a pena republicar: se nada muda nos
 * proximos minutos, nao ha por que reescrever o catalogo.
 */
function proximaVirada(promocoes, agora = new Date()) {
  const marcos = [];

  for (const promocao of promocoes) {
    if (promocao.startsAt && new Date(promocao.startsAt) > agora) marcos.push(new Date(promocao.startsAt));
    if (promocao.endsAt && new Date(promocao.endsAt) > agora) marcos.push(new Date(promocao.endsAt));
  }

  return marcos.sort((a, b) => a - b)[0] || null;
}

/**
 * Quais promocoes estao no ar agora, como uma marca comparavel.
 *
 * O vigia abaixo guarda isto entre uma rodada e outra. Mudou a marca,
 * mudou o preco de alguem - e so entao vale reescrever o catalogo.
 */
function marcaDoMomento(promocoes, agora = new Date()) {
  return promocoes
    .filter((promocao) => estaNoAr(promocao, agora))
    .map((promocao) => promocao.id)
    .sort()
    .join(",");
}

/**
 * Promocao que comeca a meia-noite precisa chegar a loja a meia-noite.
 *
 * Salvar a promocao republica o catalogo na hora, mas o calendario vira
 * sozinho depois: sem este vigia, a oferta ficaria marcada no painel e o
 * site continuaria com o preco velho ate alguem salvar alguma coisa.
 *
 * A marca mora na memoria do processo. Reiniciar republica uma vez a
 * mais, que nao custa nada perto de perder a virada.
 */
let ultimaMarca = null;

async function vigiarCalendario(republicar) {
  try {
    const marca = marcaDoMomento(await promocoesNoAr());

    if (marca === ultimaMarca) return { mudou: false };

    const primeiraRodada = ultimaMarca === null;
    ultimaMarca = marca;

    // Na primeira rodada so anotamos o estado: o catalogo acabou de ser
    // publicado pela partida do servidor, ou nao mudou nada desde entao.
    if (primeiraRodada) return { mudou: false };

    await republicar();
    return { mudou: true };
  } catch (erro) {
    console.error("[promocoes] vigia do calendario falhou:", erro.message);
    return { mudou: false, erro: erro.message };
  }
}

module.exports = {
  ALCANCES,
  TIPOS,
  alcanca,
  estaNoAr,
  precoSob,
  promocaoDoProduto,
  promocoesNoAr,
  proximaVirada,
  marcaDoMomento,
  vigiarCalendario,
};
