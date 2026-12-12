/**
 * Quanto se cobra para gravar uma peca, e quando isso sai de graca.
 *
 * A mesma conta e feita em tres lugares que nao podem discordar: o catalogo
 * publicado (que a loja mostra), o fechamento do pedido na loja e o PDV do
 * painel. Preco anunciado diferente do cobrado deixa de ser so questao de
 * confianca.
 *
 * Este arquivo existe IGUAL no back-end e na store-api, como o documents.js
 * ao lado. Nao e descuido: a loja publica nao importa nada do sistema
 * interno, de proposito - sao servicos separados, com bancos separados, e a
 * copia e o preco dessa separacao. Mexeu num, mexa no outro.
 */

/** Numero ou nulo. Decimal do Prisma, string do formulario, tudo entra. */
function numeroOuNulo(valor) {
  if (valor === null || valor === undefined || valor === "") return null;

  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= 0 ? numero : null;
}

/**
 * A taxa que vale para este produto, por unidade.
 *
 * Nulo no produto quer dizer "usa o da categoria"; zero quer dizer "aqui a
 * gravacao e de graca", e por isso zero NAO cai para a categoria. Sem essa
 * diferenca nao haveria como isentar um produto dentro de uma categoria que
 * cobra.
 */
function taxaDoProduto(produto, categoria = null) {
  const doProduto = numeroOuNulo(produto?.personalizationFee);
  if (doProduto !== null) return doProduto;

  const daCategoria = numeroOuNulo(categoria?.personalizationFee ?? produto?.category?.personalizationFee);
  return daCategoria !== null ? daCategoria : 0;
}

/**
 * A sacola chegou no valor que isenta a gravacao?
 *
 * Olha o subtotal dos PRODUTOS, sem o frete e sem as proprias taxas. Somar
 * as taxas seria circular: elas empurrariam o pedido por cima do limite, a
 * isencao as tiraria, e o pedido voltaria para baixo dele - o total ficaria
 * piscando entre dois valores conforme a ordem da conta.
 *
 * Zero (ou nada) desliga: loja que nunca configurou isto nao passa a dar
 * gravacao de graca sozinha.
 */
function gravacaoIsenta(subtotalDosProdutos, limite) {
  const teto = numeroOuNulo(limite);
  if (teto === null || teto <= 0) return false;

  return Number(subtotalDosProdutos) >= teto;
}

module.exports = { taxaDoProduto, gravacaoIsenta, numeroOuNulo };
