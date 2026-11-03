// Nota fiscal dos pedidos da loja, pela Spedy.
//
// Antes isto era do Asaas, que na conta da JD nao tem emissao de nota: a
// integracao existia na tela e nunca poderia funcionar. A Spedy e uma API
// fiscal de verdade - emite NF-e (produto, modelo 55), NFC-e e NFS-e - e a
// chave e o ambiente ficam em SUPORTE > Integracoes, como as demais.
//
// A emissao na Spedy e assincrona: uma resposta 2xx quer dizer que o pedido
// de emissao foi aceito, nao que a SEFAZ autorizou. Quem confirma depois e o
// webhook, ou uma consulta pelo id devolvido.

const prisma = require("./prisma");
const { PROVIDERS, decryptSecret } = require("./integrations");

const PROVEDOR = "spedy_invoices";

/** Chave, endereco e ajustes da Spedy, ou o motivo de nao dar para emitir. */
async function configuracao() {
  const row = await prisma.integration.findUnique({ where: { provider: PROVEDOR } });
  const definicao = PROVIDERS[PROVEDOR];

  if (!row?.isActive) return { pronta: false, motivo: "A emissao de nota fiscal (Spedy) esta desligada em Integracoes." };

  const secret = decryptSecret(row.secret);
  if (!secret) return { pronta: false, motivo: "A Spedy esta ligada, mas sem chave de API." };

  return {
    pronta: true,
    secret,
    baseUrl: definicao.baseUrl(row.environment || "sandbox"),
    settings: row.settings || {},
  };
}

/**
 * Campos do destinatario que a NF-e exige e o pedido precisa trazer.
 *
 * Uma nota fiscal e documento legal: sai certa ou nao sai. Emitir com o
 * endereco pela metade seria pedir rejeicao na SEFAZ - ou, pior, uma nota
 * autorizada errada, que depois tem de ser cancelada.
 */
function faltaNoPedido(order) {
  const obrigatorios = [
    ["document", "CPF ou CNPJ do cliente"],
    ["postalCode", "CEP"],
    ["street", "logradouro"],
    ["number", "numero"],
    ["district", "bairro"],
    ["city", "cidade"],
    ["uf", "UF"],
  ];

  return obrigatorios
    .filter(([campo]) => !String(order?.[campo] || "").trim())
    .map(([, nome]) => nome);
}

/**
 * Emite a nota do pedido.
 *
 * Levanta erro com `notConfigured` quando falta configuracao ou dado: o fluxo
 * do pedido trata isso como pendente, nao como falha - o pedido segue vivo e
 * a nota sai quando o que falta chegar.
 */
async function emitirNota(order) {
  const config = await configuracao();
  if (!config.pronta) throw Object.assign(new Error(config.motivo), { notConfigured: true });

  const faltando = faltaNoPedido(order);

  if (faltando.length > 0) {
    throw Object.assign(
      new Error(`O pedido nao tem ${faltando.join(", ")} - a nota nao pode ser emitida sem isso.`),
      { notConfigured: true },
    );
  }

  throw Object.assign(
    new Error(
      "A Spedy esta configurada, mas a emissao ainda nao foi ligada neste sistema. " +
        "Falta mapear os produtos do pedido para o formato fiscal da Spedy.",
    ),
    { notConfigured: true },
  );
}

module.exports = { PROVEDOR, configuracao, emitirNota, faltaNoPedido };
