// Ligacao do sistema interno com o banco da LOJA.
//
// O trafego e de mao unica por decisao de seguranca: o sistema interno (mais
// confiavel) publica o catalogo e le os pedidos da loja. A loja nunca recebe
// credencial do banco interno - se o site for comprometido, o atacante alcanca
// apenas o catalogo publico e os pedidos dela.
const { PrismaClient } = require("../../node_modules/.prisma/store-client");

let client = null;

/** Cliente do banco da loja, ou null quando a loja nao esta configurada. */
function storeDb() {
  if (!process.env.STORE_DATABASE_URL) return null;
  if (!client) client = new PrismaClient();

  return client;
}

function isStoreConfigured() {
  return Boolean(process.env.STORE_DATABASE_URL);
}

module.exports = { storeDb, isStoreConfigured };
