// Respostas guardadas por alguns segundos.
//
// A vitrine e igual para todo mundo: o catalogo so muda quando o painel
// publica. Sem isto, mil visitantes na mesma pagina viram mil vezes a mesma
// pergunta ao banco, sendo que a resposta ja estava pronta desde a primeira.
//
// O que fica guardado e a *promessa*, nao o resultado. E a diferenca que
// importa sob carga: quem chega enquanto a busca ainda esta em andamento
// espera aquela busca em vez de comecar outra. Com a memoria vazia e mil
// pedidos no mesmo instante, o banco recebe um.
//
// Nao ha invalidacao: o painel publica noutro processo e nao tem como avisar
// daqui. A validade curta resolve sozinha - o pior caso e um preco alguns
// segundos atrasado, e em troca o banco para de responder a mesma pergunta
// mil vezes.

/** Teto de chaves guardadas. Slug de produto vem da URL: a lista nao pode crescer sem fim. */
const MAXIMO = 1000;

const guardados = new Map();

/** Tira o que venceu; se ainda estiver cheio, comeca do zero. */
function fazerEspaco() {
  const agora = Date.now();

  for (const [chave, item] of guardados) {
    if (agora >= item.ate) guardados.delete(chave);
  }

  if (guardados.size >= MAXIMO) guardados.clear();
}

/**
 * Devolve o valor guardado para a chave ou, se nao houver, o que `carregar`
 * produzir - guardando por `validadeMs`.
 */
function lembrar(chave, validadeMs, carregar) {
  const agora = Date.now();
  const guardado = guardados.get(chave);

  if (guardado && agora < guardado.ate) return guardado.promessa;

  const promessa = Promise.resolve()
    .then(carregar)
    .catch((erro) => {
      // Falha nao fica guardada: o pedido seguinte tenta de novo em vez de
      // repetir o erro ate a validade acabar.
      guardados.delete(chave);
      throw erro;
    });

  if (guardados.size >= MAXIMO) fazerEspaco();
  guardados.set(chave, { promessa, ate: agora + validadeMs });

  return promessa;
}

/** So para os testes: comeca de novo, sem nada guardado. */
const esquecerTudo = () => guardados.clear();

module.exports = { esquecerTudo, lembrar };
