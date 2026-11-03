// Melhor Envio - autenticacao e chamadas.
//
// A API usa OAuth 2.0: o aplicativo e cadastrado uma vez na Area Dev do Melhor
// Envio, e o lojista autoriza o sistema a agir em nome dele. O que fica
// guardado aqui sao os tokens dessa autorizacao, nao uma chave fixa.
//
// Os tokens vencem: o de acesso em dias, o de renovacao um pouco depois. Por
// isso toda chamada passa por `request`, que renova sozinho quando leva 401 e
// repete a tentativa - sem isso a loja pararia de cotar frete sem aviso, e a
// falha apareceria no pior momento, com o cliente no checkout.

const jwt = require("jsonwebtoken");
const prisma = require("./prisma");
const { decryptSecret, encryptSecret } = require("./integrations");

const PROVEDOR = "melhor_envio";
const TEMPO_LIMITE_MS = 20_000;

// Permissoes pedidas ao lojista. Sao as minimas para cotar, comprar e imprimir
// etiqueta: nada de financeiro alem do necessario para pagar o frete.
const ESCOPOS = [
  "shipping-calculate",
  "shipping-cancel",
  "shipping-checkout",
  "shipping-companies",
  "shipping-generate",
  "shipping-preview",
  "shipping-print",
  "shipping-tracking",
  "cart-read",
  "cart-write",
  "orders-read",
  "users-read",
].join(" ");

/** Endereco do Melhor Envio conforme o ambiente escolhido na tela. */
function enderecoBase(ambiente) {
  return ambiente === "production" ? "https://melhorenvio.com.br" : "https://sandbox.melhorenvio.com.br";
}

/** Linha da integracao, com o segredo ja decifrado. Null quando nao configurada. */
async function configuracao() {
  const row = await prisma.integration.findUnique({ where: { provider: PROVEDOR } });
  if (!row) return null;

  const s = row.settings || {};
  const clientSecret = decryptSecret(row.secret);

  return {
    row,
    ambiente: row.environment || "sandbox",
    base: enderecoBase(row.environment),
    clientId: String(s.clientId || ""),
    clientSecret,
    redirectUri: String(s.redirectUri || ""),
    fromPostalCode: String(s.fromPostalCode || "").replace(/\D/g, ""),
    userAgent: String(s.userAgent || "JDPersonalizacoes (contato@jdpersonalizados.com)"),
    accessToken: decryptSecret(row.accessToken),
    refreshToken: decryptSecret(row.refreshToken),
    tokenExpiresAt: row.tokenExpiresAt,
    accountLabel: row.accountLabel || "",
  };
}

/**
 * Estado do fluxo de autorizacao.
 *
 * O callback chega como redirecionamento do navegador, sem cabecalho de
 * autenticacao. Entao o proprio `state` carrega a prova de que o pedido saiu
 * daqui: um token curto, assinado, que so o suporte consegue gerar. Sem isso
 * qualquer um poderia disparar o callback com um `code` proprio e trocar a
 * conta conectada.
 */
function gerarEstado() {
  return jwt.sign({ fluxo: "melhor-envio", supportMaster: true }, process.env.JWT_SECRET, { expiresIn: "10m" });
}

function conferirEstado(state) {
  try {
    const dados = jwt.verify(String(state || ""), process.env.JWT_SECRET);
    return dados.fluxo === "melhor-envio" && dados.supportMaster === true;
  } catch {
    return false;
  }
}

/** URL para onde o lojista e enviado para autorizar. */
async function urlDeAutorizacao() {
  const config = await configuracao();

  if (!config?.clientId) throw new Error("Cadastre o Client ID do aplicativo antes de conectar.");
  if (!config.redirectUri) throw new Error("Cadastre a URL de redirecionamento antes de conectar.");

  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    state: gerarEstado(),
    scope: ESCOPOS,
  });

  return `${config.base}/oauth/authorize?${params.toString()}`;
}

/** Guarda o par de tokens, sempre cifrado. */
async function guardarTokens(resposta, accountLabel) {
  const expiraEm = Number(resposta.expires_in);

  const data = {
    accessToken: encryptSecret(resposta.access_token),
    // O Melhor Envio devolve um refresh novo a cada renovacao. Guardar o
    // antigo faria a proxima renovacao falhar.
    refreshToken: encryptSecret(resposta.refresh_token),
    tokenExpiresAt: Number.isFinite(expiraEm) ? new Date(Date.now() + expiraEm * 1000) : null,
    isActive: true,
    lastCheckedAt: new Date(),
    lastCheckStatus: "ok",
    lastCheckMessage: "Conectado.",
  };

  if (accountLabel) data.accountLabel = accountLabel;

  await prisma.integration.update({ where: { provider: PROVEDOR }, data });
}

async function pedirTokens(corpo) {
  const config = await configuracao();
  if (!config) throw new Error("Integracao do Melhor Envio nao configurada.");

  const resposta = await fetch(`${config.base}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      ...corpo,
    }),
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });

  const dados = await resposta.json().catch(() => ({}));

  if (!resposta.ok || !dados.access_token) {
    throw new Error(dados.error_description || dados.message || `Melhor Envio devolveu HTTP ${resposta.status}.`);
  }

  return dados;
}

/** Passo final da autorizacao: troca o code pelos tokens. */
async function trocarCodigo(code) {
  const config = await configuracao();
  const dados = await pedirTokens({
    grant_type: "authorization_code",
    redirect_uri: config.redirectUri,
    code: String(code),
  });

  await guardarTokens(dados);

  // Descobre de quem e a conta, so para a tela dizer com quem esta conectado.
  try {
    const eu = await request("/me");
    await prisma.integration.update({
      where: { provider: PROVEDOR },
      data: { accountLabel: eu?.email || eu?.firstname || "" },
    });
  } catch {
    // Conectar funcionou; sem o nome a tela apenas mostra menos.
  }

  return true;
}

/** Renova com o refresh token. */
async function renovar() {
  const config = await configuracao();

  if (!config?.refreshToken) {
    throw new Error("Sem autorizacao do Melhor Envio. Conecte a conta novamente.");
  }

  const dados = await pedirTokens({
    grant_type: "refresh_token",
    refresh_token: config.refreshToken,
  });

  await guardarTokens(dados);
  return dados.access_token;
}

/**
 * Chamada autenticada a API.
 *
 * Renova e repete uma vez diante de 401. Uma vez so: se a renovacao tambem nao
 * resolver, insistir vira laco.
 */
async function request(caminho, opcoes = {}, jaRenovou = false) {
  const config = await configuracao();

  if (!config) throw new Error("Integracao do Melhor Envio nao configurada.");
  if (!config.accessToken) throw new Error("Conecte a conta do Melhor Envio antes de usar o frete.");

  const resposta = await fetch(`${config.base}/api/v2${caminho}`, {
    ...opcoes,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      // O Melhor Envio exige identificacao com contato; sem ela recusa.
      "User-Agent": config.userAgent,
      Authorization: `Bearer ${config.accessToken}`,
      ...(opcoes.headers || {}),
    },
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
  });

  if (resposta.status === 401 && !jaRenovou) {
    await renovar();
    return request(caminho, opcoes, true);
  }

  const texto = await resposta.text();
  const dados = texto ? JSON.parse(texto) : null;

  if (!resposta.ok) {
    const detalhe = dados?.message || dados?.error || `HTTP ${resposta.status}`;
    const erro = new Error(detalhe);
    erro.status = resposta.status;
    erro.corpo = dados;
    throw erro;
  }

  return dados;
}

// --- Cotacao ---------------------------------------------------------------

const soDigitos = (valor) => String(valor || "").replace(/\D/g, "");

/**
 * Peca do carrinho no formato que o Melhor Envio espera.
 *
 * As medidas vem do cadastro do produto, daqui de dentro - nunca do
 * navegador. Quem compra escolhe o que e quanto; o tamanho e o peso da caixa
 * sao fato do produto, e deixar o navegador informa-los seria deixar qualquer
 * um pedir frete de geladeira pagando preco de caneta.
 */
function pecaParaCotacao(produto, quantidade) {
  return {
    id: produto.id,
    // O Melhor Envio quer centimetros inteiros e recusa zero.
    width: Math.max(1, Math.round(Number(produto.width) || 0)),
    height: Math.max(1, Math.round(Number(produto.height) || 0)),
    length: Math.max(1, Math.round(Number(produto.length) || 0)),
    // Peso em quilos, com o minimo que a transportadora aceita.
    weight: Math.max(0.01, Number(produto.weight) || 0),
    insurance_value: Number(produto.salePrice) || 0,
    quantity: quantidade,
  };
}

/**
 * Logo da transportadora, so se vier de onde deve vir.
 *
 * O endereco vem de fora, e vai parar num <img> na loja. A politica de
 * seguranca de conteudo do site libera imagem de poucos lugares; deixar
 * passar um endereco qualquer daria logo quebrada no checkout, ou - pior -
 * um pedido a um servidor que ninguem escolheu. Vazio quando nao serve: a
 * tela mostra o nome da transportadora, que e o que importa.
 */
function logoDaTransportadora(endereco) {
  const texto = String(endereco || "").trim();
  if (!texto) return "";

  try {
    const url = new URL(texto);
    const daCasa = url.hostname === "melhorenvio.com.br" || url.hostname.endsWith(".melhorenvio.com.br");

    return url.protocol === "https:" && daCasa ? url.toString() : "";
  } catch {
    return "";
  }
}

/** Faltou medida no cadastro? Sem isso nao ha cotacao honesta. */
function medidasQueFaltam(produto) {
  return [
    ["length", "comprimento"],
    ["width", "largura"],
    ["height", "altura"],
    ["weight", "peso"],
  ]
    .filter(([campo]) => !(Number(produto[campo]) > 0))
    .map(([, nome]) => nome);
}

/**
 * Cota o frete para um CEP de destino.
 *
 * Devolve so o que da para vender: opcao sem preco ou com erro da
 * transportadora e descartada. Mostrar uma opcao que o Melhor Envio ja disse
 * que nao atende seria empurrar o problema para o fim do checkout.
 */
async function cotar({ cepDestino, itens }) {
  const config = await configuracao();

  if (!config) throw new Error("Integracao do Melhor Envio nao configurada.");
  if (!config.accessToken) throw new Error("Conecte a conta do Melhor Envio antes de cotar frete.");
  if (!config.fromPostalCode) throw new Error("Cadastre o CEP de origem em Integracoes.");

  const destino = soDigitos(cepDestino);
  if (destino.length !== 8) throw Object.assign(new Error("CEP de destino invalido."), { pedidoRuim: true });

  const lista = (itens || []).filter((item) => item?.produto && item.quantidade > 0);
  if (lista.length === 0) throw Object.assign(new Error("Carrinho vazio."), { pedidoRuim: true });

  // Produto sem medida nao da para cotar, e o recado precisa dizer qual e o
  // que falta - quem vai arrumar e o lojista, no cadastro.
  const incompletos = lista
    .map(({ produto }) => ({ nome: produto.name, falta: medidasQueFaltam(produto) }))
    .filter((item) => item.falta.length > 0);

  if (incompletos.length > 0) {
    const detalhe = incompletos
      .map((item) => `${item.nome} (sem ${item.falta.join(", ")})`)
      .join("; ");

    throw Object.assign(new Error(`Falta medida no cadastro: ${detalhe}.`), { semMedidas: true });
  }

  const resposta = await request("/me/shipment/calculate", {
    method: "POST",
    body: JSON.stringify({
      from: { postal_code: config.fromPostalCode },
      to: { postal_code: destino },
      products: lista.map(({ produto, quantidade }) => pecaParaCotacao(produto, quantidade)),
    }),
  });

  const opcoes = Array.isArray(resposta) ? resposta : [];

  return opcoes
    .filter((opcao) => !opcao?.error)
    .map((opcao) => {
      // custom_price e custom_delivery_time ja trazem o acordo da conta do
      // lojista; o preco de tabela so vale quando nao ha acordo.
      const preco = Number(opcao.custom_price ?? opcao.price);
      const prazo = Number(opcao.custom_delivery_time ?? opcao.delivery_time);

      return {
        id: Number(opcao.id),
        nome: String(opcao.name || ""),
        empresa: String(opcao.company?.name || ""),
        logo: logoDaTransportadora(opcao.company?.picture),
        preco: Number.isFinite(preco) ? Number(preco.toFixed(2)) : null,
        prazoEmDias: Number.isFinite(prazo) ? prazo : null,
      };
    })
    .filter((opcao) => opcao.preco !== null && opcao.preco > 0)
    .sort((a, b) => a.preco - b.preco);
}

/** Desfaz a autorizacao guardada aqui. Nao revoga do lado do Melhor Envio. */
async function desconectar() {
  await prisma.integration.update({
    where: { provider: PROVEDOR },
    data: {
      accessToken: "",
      refreshToken: "",
      tokenExpiresAt: null,
      accountLabel: "",
      isActive: false,
      lastCheckStatus: "",
      lastCheckMessage: "",
    },
  });
}

/** Situacao da conexao, para a tela. Nunca devolve token. */
async function situacao() {
  const config = await configuracao();

  if (!config) return { configurado: false, conectado: false };

  return {
    configurado: Boolean(config.clientId && config.clientSecret && config.redirectUri),
    conectado: Boolean(config.accessToken && config.refreshToken),
    ambiente: config.ambiente,
    conta: config.accountLabel,
    expiraEm: config.tokenExpiresAt,
    cepDeOrigem: config.fromPostalCode,
  };
}

module.exports = {
  ESCOPOS,
  PROVEDOR,
  conferirEstado,
  configuracao,
  cotar,
  desconectar,
  medidasQueFaltam,
  renovar,
  request,
  situacao,
  trocarCodigo,
  urlDeAutorizacao,
};
