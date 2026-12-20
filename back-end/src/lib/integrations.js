const crypto = require("crypto");

// Credenciais de servico externo movimentam dinheiro e emitem documento fiscal.
// Por isso ficam cifradas no banco (AES-256-GCM) e so sao decifradas na hora de
// falar com o provedor. A chave vem de INTEGRATIONS_SECRET; sem ela caimos no
// JWT_SECRET para nao travar o ambiente local.
/** Chave de cifragem a partir de um texto qualquer. */
function chaveDe(origem) {
  if (!origem) {
    throw new Error("Configure INTEGRATIONS_SECRET (ou JWT_SECRET) para guardar credenciais.");
  }

  return crypto.createHash("sha256").update(origem).digest();
}

function encryptionKey() {
  return chaveDe(process.env.INTEGRATIONS_SECRET || process.env.JWT_SECRET || "");
}

/**
 * Cifra e decifra com uma chave informada.
 *
 * Existem separadas para a troca de chave poder usar duas ao mesmo tempo: a
 * antiga para ler o que esta gravado, a nova para gravar de volta. Sem isso,
 * trocar a chave obrigaria a recadastrar todas as credenciais - e seria o
 * mesmo codigo escrito duas vezes, que e como as duas versoes divergem.
 */
function encryptWith(chave, value) {
  const plain = String(value || "");
  if (!plain) return "";

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", chave, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/** Levanta erro quando a chave nao serve. Quem quiser tolerar, que capture. */
function decryptWith(chave, stored) {
  const value = String(stored || "");
  if (!value) return "";

  // Valor gravado antes da cifragem continua legivel
  if (!value.startsWith("v1:")) return value;

  const [, iv, tag, payload] = value.split(":");
  const decipher = crypto.createDecipheriv("aes-256-gcm", chave, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));

  return Buffer.concat([decipher.update(Buffer.from(payload, "base64")), decipher.final()]).toString("utf8");
}

function encryptSecret(value) {
  return encryptWith(encryptionKey(), value);
}

function decryptSecret(stored) {
  try {
    return decryptWith(encryptionKey(), stored);
  } catch (error) {
    console.error("Nao foi possivel decifrar a credencial da integracao.", error.message);
    return "";
  }
}

/** Mostra apenas o fim da credencial, o suficiente para conferir qual esta salva. */
function maskSecret(stored) {
  const plain = decryptSecret(stored);
  if (!plain) return "";

  const tail = plain.slice(-4);
  return `${"•".repeat(Math.min(Math.max(plain.length - 4, 4), 20))}${tail}`;
}

// Cada provedor declara os campos proprios e como testar a conexao.
const PROVIDERS = {
  asaas_payments: {
    label: "Asaas - Pagamentos",
    description: "Cobranca por PIX, boleto e cartao.",
    secretLabel: "Chave de API (access_token)",
    docsUrl: "https://docs.asaas.com",
    fields: [
      { key: "walletId", label: "Wallet ID (opcional)", type: "text" },
      { key: "webhookToken", label: "Token do webhook", type: "text" },
    ],
    baseUrl: (environment) =>
      environment === "production" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3",
    check: async ({ secret, baseUrl }) => {
      const response = await fetch(`${baseUrl}/myAccount`, {
        headers: { access_token: secret, accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });

      const body = await response.json().catch(() => ({}));

      if (!response.ok) {
        const detail = body?.errors?.[0]?.description || `HTTP ${response.status}`;
        throw new Error(detail);
      }

      return `Conectado${body?.name ? ` a conta ${body.name}` : ""}.`;
    },
  },

  // A nota fiscal do Asaas saiu daqui: a conta nao tem esse recurso, e uma
  // integracao que nunca poderia funcionar so atrapalha quem configura. Quem
  // emite agora e a Spedy, logo abaixo.

  /**
   * Cielo e-Commerce (API 3.0).
   *
   * Duas credenciais: o MerchantId identifica a loja e o MerchantKey
   * autentica. So o segundo e segredo - o primeiro vai em `settings`, como
   * a public key do Mercado Pago, porque sozinho ele nao abre nada.
   *
   * A Cielo usa DOIS enderecos: um para criar/capturar/cancelar e outro,
   * so de leitura, para consultar. Dai o `queryUrl` ao lado do `baseUrl`.
   */
  cielo_payments: {
    label: "Cielo - Pagamentos",
    description: "Cobranca por boleto, PIX e cartao de credito pela API e-Commerce 3.0.",
    secretLabel: "MerchantKey (40 caracteres)",
    // Segunda credencial, so para o cartao. E outro par de chaves, gerado no
    // Site Cielo em E-commerce > Gestao API > Microsservicos > Silent Order
    // Post. Sem ele o PIX e o boleto funcionam igual e o cartao fica
    // desligado na loja.
    extraSecretLabel: "ClientSecret do Silent Order Post (so para cartao)",
    docsUrl: "https://docs.cielo.com.br/ecommerce-cielo/reference/sobre-a-api",
    fields: [
      { key: "merchantId", label: "MerchantId (GUID de 36 caracteres)", type: "text" },
      { key: "softDescriptor", label: "Nome na fatura (ate 13 letras, opcional)", type: "text" },
      { key: "boletoProvider", label: "Banco do boleto (Bradesco2 ou BancoDoBrasil3)", type: "text" },
      { key: "assignor", label: "Cedente do boleto (nome da empresa)", type: "text" },
      { key: "sopClientId", label: "ClientId do Silent Order Post (so para cartao)", type: "text" },
      { key: "webhookToken", label: "Token do webhook (cabecalho x-jd-token, opcional)", type: "text" },
    ],
    baseUrl: (environment) =>
      environment === "production"
        ? "https://api.cieloecommerce.cielo.com.br"
        : "https://apisandbox.cieloecommerce.cielo.com.br",
    queryUrl: (environment) =>
      environment === "production"
        ? "https://apiquery.cieloecommerce.cielo.com.br"
        : "https://apiquerysandbox.cieloecommerce.cielo.com.br",
    check: async ({ secret, settings, environment }) => {
      const merchantId = String(settings?.merchantId || "").trim();
      if (!merchantId) throw new Error("Informe o MerchantId.");

      // A Cielo nao tem rota de "quem sou eu". O jeito de conferir a
      // credencial sem criar nada e consultar uma transacao que não existe:
      // credencial boa responde "nao encontrei", credencial ruim responde
      // "nao autorizado". Nenhuma cobranca e gerada.
      const base =
        environment === "production"
          ? "https://apiquery.cieloecommerce.cielo.com.br"
          : "https://apiquerysandbox.cieloecommerce.cielo.com.br";

      const inexistente = "00000000-0000-0000-0000-000000000000";

      const response = await fetch(`${base}/1/sales/${inexistente}`, {
        headers: {
          MerchantId: merchantId,
          MerchantKey: secret,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15000),
      });

      if (response.status === 401 || response.status === 403) {
        throw new Error("MerchantId ou MerchantKey recusados pela Cielo.");
      }

      if (response.status === 404) {
        return `Credenciais aceitas (${environment === "production" ? "producao" : "sandbox"}).`;
      }

      const corpo = await response.json().catch(() => ({}));
      const primeiro = Array.isArray(corpo) ? corpo[0] : corpo;
      const codigo = String(primeiro?.Code || "");

      // 120 = o IP deste servidor nao esta na lista de confianca da conta.
      // E o erro mais comum na primeira configuracao e nao tem nada a ver
      // com a credencial, entao merece recado proprio.
      if (codigo === "120") {
        throw new Error("A Cielo recusou o IP deste servidor. Libere o IP da VPS no painel da Cielo.");
      }

      if (!response.ok) {
        throw new Error(primeiro?.Message || `Cielo respondeu HTTP ${response.status}`);
      }

      return "Credenciais aceitas.";
    },
  },

  mercado_pago: {
    label: "Mercado Pago - Pagamentos",
    description: "Cobranca por PIX, boleto e cartao pelo Checkout Pro.",
    secretLabel: "Access Token (comeca com APP_USR- ou TEST-)",
    docsUrl: "https://www.mercadopago.com.br/developers/pt/reference",
    fields: [
      {
        key: "publicKey",
        label: "Public Key (usada no navegador do cliente)",
        type: "text",
      },
      {
        key: "notificationUrl",
        label: "URL de notificacao (webhook)",
        type: "text",
      },
    ],
    // A mesma base nos dois ambientes: o que separa producao de teste no
    // Mercado Pago e o token, nao o endereco.
    baseUrl: () => "https://api.mercadopago.com",
    check: async ({ secret, baseUrl }) => {
      // Consulta de leitura, sem efeito nenhum na conta: so serve para saber
      // se o token e aceito. Criar uma preferencia para testar deixaria lixo
      // na conta do lojista a cada clique em "Testar conexao".
      const response = await fetch(`${baseUrl}/v1/payment_methods`, {
        headers: { authorization: `Bearer ${secret}`, accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });

      const body = await response.json().catch(() => ({}));

      // Token errado no Mercado Pago volta como 400 com "invalid_token", e
      // nao como 401: sem tratar isso, a tela mostraria "invalid_token" seco
      // e quem esta configurando nao saberia se o problema e a chave ou a
      // conta.
      const recusou =
        response.status === 401 ||
        response.status === 403 ||
        /invalid[ _-]?token|unauthorized/i.test(String(body?.message || body?.error || ""));

      if (recusou) {
        throw new Error("O Mercado Pago recusou o Access Token. Confira se e o da aplicacao, e nao a Public Key.");
      }

      if (!response.ok) {
        throw new Error(body?.message || `HTTP ${response.status}`);
      }

      const quantos = Array.isArray(body) ? body.length : 0;
      const teste = String(secret).startsWith("TEST-");

      return `Conectado${teste ? " em modo de teste" : ""}. ${quantos} meio(s) de pagamento liberado(s) na conta.`;
    },
  },

  infinitepay: {
    label: "InfinitePay - Pagamentos",
    description: "Cobranca por link de checkout, com PIX, boleto e cartao.",
    secretLabel: "Chave de API (comeca com inchk_)",
    docsUrl: "https://www.infinitepay.io/checkout-documentacao",
    fields: [
      {
        key: "handle",
        label: "InfiniteTag da conta, sem o cifrao (ex.: minhaloja)",
        type: "text",
      },
      { key: "webhookUrl", label: "URL de notificacao (webhook)", type: "text" },
    ],
    baseUrl: () => "https://api.checkout.infinitepay.io",
    check: async ({ secret, baseUrl, settings }) => {
      const handle = String(settings?.handle || "").trim().replace(/^\$/, "");
      if (!handle) throw new Error("Informe a InfiniteTag da conta.");

      // Consulta de um pagamento que nao existe. E a unica chamada de leitura
      // que a API oferece, e serve bem: ela confere a chave E se a InfiniteTag
      // pertence a essa chave. Criar um link para testar deixaria uma cobranca
      // de verdade para tras.
      const response = await fetch(`${baseUrl}/payment_check`, {
        method: "POST",
        headers: {
          "x-api-key": secret,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          handle,
          order_nsu: `teste-jd-${Date.now()}`,
          transaction_nsu: "",
          slug: "",
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (response.status === 401) throw new Error("A InfinitePay recusou a chave de API.");
      if (response.status === 403) {
        throw new Error(`A InfiniteTag "${handle}" nao pertence a conta desta chave de API.`);
      }

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(body.slice(0, 200) || `HTTP ${response.status}`);
      }

      // Responder que o pagamento inventado nao existe e o resultado certo:
      // prova que a chave e a InfiniteTag conversam.
      return `Conectado a conta ${handle}.`;
    },
  },

  spedy_invoices: {
    label: "Spedy - Notas Fiscais",
    description: "Emissao de NF-e, NFC-e e NFS-e.",
    secretLabel: "Chave de API da empresa (X-Api-Key)",
    docsUrl: "https://docs.spedy.com.br/reference/introducao",
    fields: [
      {
        key: "companyId",
        label: "ID da empresa emitente na Spedy (vazio usa a primeira da conta)",
        type: "text",
      },
      // Codigos fiscais da NF-e. Sem padrao de proposito: dependem do regime
      // tributario e quem informa e o contador. Sem eles a nota nao sai.
      { key: "operationNature", label: "Natureza da operacao (ex.: Venda de mercadoria)", type: "text" },
      { key: "cfopInterno", label: "CFOP para cliente no mesmo estado (ex.: 5102)", type: "text" },
      { key: "cfopInterestadual", label: "CFOP para cliente de outro estado (ex.: 6102)", type: "text" },
      { key: "icmsCsosn", label: "CSOSN do ICMS - Simples Nacional (ex.: 102)", type: "text" },
      { key: "pisCst", label: "CST do PIS (ex.: 49)", type: "text" },
      { key: "cofinsCst", label: "CST da COFINS (ex.: 49)", type: "text" },
    ],
    baseUrl: (environment) =>
      environment === "production" ? "https://api.spedy.com.br" : "https://sandbox-api.spedy.com.br",
    check: async ({ baseUrl, secret, settings }) => {
      // Cada ambiente tem a propria chave na Spedy: a de homologacao nao
      // funciona em producao e vice-versa. Listar as empresas e leitura pura
      // e confirma de uma vez a chave e o ambiente.
      const response = await fetch(`${baseUrl}/v1/companies`, {
        headers: { "x-api-key": secret, accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });

      if (response.status === 401 || response.status === 403) {
        throw new Error("A Spedy recusou a chave de API. Confira se ela e a do ambiente selecionado.");
      }

      const body = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(body?.message || body?.title || `HTTP ${response.status}`);
      }

      const empresas = Array.isArray(body?.items) ? body.items : [];
      if (empresas.length === 0) {
        throw new Error("A chave funciona, mas nao ha empresa cadastrada na Spedy para emitir.");
      }

      const escolhida = String(settings?.companyId || "").trim();

      if (escolhida && !empresas.some((empresa) => empresa.id === escolhida)) {
        throw new Error(`A conta nao tem a empresa ${escolhida}. Deixe o campo vazio para usar a primeira.`);
      }

      const emitente = empresas.find((empresa) => empresa.id === escolhida) || empresas[0];
      const nome = emitente?.legalName || emitente?.name || emitente?.id || "";

      return `Conectado${nome ? ` a empresa ${nome}` : ""}. ${empresas.length} empresa(s) na conta.`;
    },
  },

  melhor_envio: {
    label: "Melhor Envio - Fretes",
    description:
      "Cotacao de frete no checkout e compra de etiquetas. Usa OAuth: o lojista autoriza uma vez e o sistema passa a agir em nome dele.",
    secretLabel: "Client Secret do aplicativo",
    docsUrl: "https://docs.melhorenvio.com.br/docs/criando-um-novo-aplicativo",
    // Quem fala OAuth nao se configura so preenchendo campos: precisa de uma
    // ida ao provedor. O endereco das rotas desse fluxo vem daqui para a tela
    // nao ter provedor nenhum chumbado dentro dela.
    oauth: { base: "/api/shipping/melhor-envio" },
    fields: [
      { key: "clientId", label: "Client ID do aplicativo", type: "text" },
      {
        key: "redirectUri",
        label: "URL de redirecionamento (a mesma cadastrada na Area Dev)",
        type: "text",
      },
      { key: "fromPostalCode", label: "CEP de origem (de onde sai a encomenda)", type: "text" },
      { key: "userAgent", label: "Identificacao do app (nome e e-mail de contato)", type: "text" },
    ],
    // O OAuth e o conteudo da API ficam em enderecos diferentes do mesmo host;
    // quem monta cada um e a lib do Melhor Envio.
    baseUrl: (environment) =>
      environment === "production" ? "https://melhorenvio.com.br" : "https://sandbox.melhorenvio.com.br",
    check: async () => {
      // Carregado aqui dentro: melhorEnvio.js depende deste arquivo, e um
      // require no topo fecharia o ciclo.
      const { request, situacao } = require("./melhorEnvio");
      const estado = await situacao();

      if (!estado.configurado) {
        throw new Error("Preencha o Client ID, o Client Secret e a URL de redirecionamento.");
      }

      if (!estado.conectado) {
        throw new Error("Credenciais salvas. Falta clicar em 'Conectar com o Melhor Envio' e autorizar.");
      }

      // Uma chamada de verdade: so ela prova que o token vale e que os
      // escopos pedidos foram concedidos.
      const eu = await request("/me");
      return `Conectado${eu?.email ? ` a conta ${eu.email}` : ""}.`;
    },
  },

  sftp_storage: {
    label: "Servidor de arquivos (CDN)",
    description:
      "Guarda as fotos dos produtos e as artes dos clientes fora da VPS, liberando o disco do servidor.",
    secretLabel: "",
    docsUrl: "",
    // O acesso ao servidor de arquivos e uma chave SSH no disco da VPS, posta
    // la por quem instalou o servidor. Aqui fica so o endereco publico de
    // leitura - e por isso esta integracao nao pede credencial nenhuma.
    conexaoNoServidor: true,
    fields: [
      {
        key: "publicBaseUrl",
        label: "Endereco publico do CDN (https://cdn.seudominio.com)",
        type: "text",
      },
    ],
    // Nao e uma API HTTP, mas a tela chama baseUrl para todo provedor.
    baseUrl: () => "",
    check: async ({ settings }) => {
      const publico = String(settings?.publicBaseUrl || "").trim();

      if (!publico) throw new Error("Salve o endereco publico do CDN antes de testar.");
      if (!/^https?:\/\//i.test(publico)) {
        throw new Error("O endereco publico precisa comecar com https://.");
      }

      // Carregado so aqui: este modulo e a lista de provedores, e nao deve
      // arrastar o banco para quem so quer ler essa lista.
      const { conectar, conexaoDoServidor } = require("./storage");

      const conexao = await conexaoDoServidor();
      if (conexao.erro) throw new Error(conexao.erro);

      const sftp = await conectar(conexao);
      const pasta = conexao.remoteDir;

      try {
        // Escrever e o que importa: conseguir entrar e nao poder gravar daria
        // um "conectado" enganoso, e a falha so apareceria no primeiro upload.
        if (!(await sftp.exists(pasta))) {
          try {
            await sftp.mkdir(pasta, true);
          } catch (erro) {
            // Entrou mas nao pode criar a pasta. As duas causas de sempre:
            // a pasta nao existe e o usuario nao manda na raiz, ou ele esta
            // preso em outra pasta e nunca vera este caminho. "Permission
            // denied" sozinho nao separa as duas - e sem separar nao da para
            // saber se o conserto e no storage ou no .env.
            let onde = "";

            try {
              onde = await sftp.cwd();
            } catch {
              /* nem isso o servidor respondeu */
            }

            throw new Error(
              `Conectou como ${conexao.username}@${conexao.host}, mas nao pode criar ${pasta}` +
                (onde ? ` (o usuario entra em "${onde}")` : "") +
                ". Crie a pasta no servidor de arquivos e de a posse ao usuario, ou aponte em " +
                "STORAGE_SFTP_DIR um caminho onde ele ja possa gravar.",
            );
          }
        }

        const teste = `${pasta}/.teste-jd-${Date.now()}`;

        try {
          await sftp.put(Buffer.from("ok"), teste);
          await sftp.delete(teste);
        } catch (erro) {
          throw new Error(
            `A pasta ${pasta} existe, mas ${conexao.username} nao consegue gravar nela: ${erro.message}`,
          );
        }

        return `Conectado como ${conexao.username}@${conexao.host} e gravando em ${pasta}.`;
      } finally {
        await sftp.end().catch(() => undefined);
      }
    },
  },
};

const PROVIDER_IDS = Object.keys(PROVIDERS);

/** Formato devolvido para a tela: sem a credencial, so o indicio dela. */
function mapIntegration(provider, row) {
  const definition = PROVIDERS[provider];

  return {
    provider,
    label: definition.label,
    description: definition.description,
    secretLabel: definition.secretLabel,
    docsUrl: definition.docsUrl,
    inheritsFrom: definition.inheritsFrom || null,
    conexaoNoServidor: Boolean(definition.conexaoNoServidor),
    oauth: definition.oauth || null,
    fields: definition.fields,
    isActive: row?.isActive ?? false,
    environment: row?.environment || "sandbox",
    hasSecret: Boolean(row?.secret),
    secretHint: maskSecret(row?.secret),
    // A segunda credencial segue a mesma regra: a tela ve se existe e o
    // final dela, nunca o valor.
    extraSecretLabel: definition.extraSecretLabel || null,
    hasExtraSecret: Boolean(row?.extraSecret),
    extraSecretHint: maskSecret(row?.extraSecret),
    settings: row?.settings || {},
    notes: row?.notes || "",
    lastCheckedAt: row?.lastCheckedAt || null,
    lastCheckStatus: row?.lastCheckStatus || "",
    lastCheckMessage: row?.lastCheckMessage || "",
  };
}

module.exports = {
  PROVIDERS,
  PROVIDER_IDS,
  chaveDe,
  decryptSecret,
  decryptWith,
  encryptSecret,
  encryptWith,
  mapIntegration,
  maskSecret,
};
