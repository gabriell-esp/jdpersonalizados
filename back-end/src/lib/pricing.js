// Regra unica de preco por quantidade, usada no cadastro e na venda.
//
// Vale a faixa de atacado de maior quantidade minima ja atingida. Se o preco
// promocional estiver mais barato que a faixa, o cliente paga o menor: comprar
// mais nunca pode sair mais caro.

function toNumber(value) {
  return value === null || value === undefined ? null : Number(value);
}

/** Preco unitario do produto fora das faixas de atacado. */
function resolveBasePrice(product) {
  const promotional = toNumber(product.promotionalPrice);
  const sale = Number(product.salePrice ?? product.price ?? 0);

  return promotional !== null && Number.isFinite(promotional) && promotional > 0 ? promotional : sale;
}

/** Faixa aplicavel a uma quantidade, ou null quando nenhuma foi atingida. */
function resolvePriceTier(priceTiers, quantity) {
  const tiers = Array.isArray(priceTiers) ? priceTiers : [];

  return tiers
    .map((tier) => ({ minQuantity: Number(tier.minQuantity), unitPrice: Number(tier.unitPrice) }))
    .filter((tier) => Number.isFinite(tier.minQuantity) && Number.isFinite(tier.unitPrice))
    .sort((a, b) => a.minQuantity - b.minQuantity)
    .reduce((match, tier) => (quantity >= tier.minQuantity ? tier : match), null);
}

/**
 * Preco unitario final de uma linha de venda.
 * `priceTiers` pode vir junto do produto (relacao carregada) ou separado.
 */
function resolveUnitPrice(product, quantity, priceTiers = product.priceTiers) {
  const basePrice = resolveBasePrice(product);
  const tier = resolvePriceTier(priceTiers, quantity);

  if (tier && tier.unitPrice < basePrice) {
    return { unitPrice: tier.unitPrice, isWholesale: true, tier };
  }

  return { unitPrice: basePrice, isWholesale: false, tier: null };
}

module.exports = { resolveBasePrice, resolvePriceTier, resolveUnitPrice };
