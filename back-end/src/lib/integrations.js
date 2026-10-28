const crypto = require("crypto");

// Credenciais de servico externo movimentam dinheiro e emitem documento fiscal.
// Por isso ficam cifradas no banco (AES-256-GCM) e so sao decifradas na hora de
// falar com o provedor. A chave vem de INTEGRATIONS_SECRET; sem ela caimos no
// JWT_SECRET para nao travar o ambiente local.
function encryptionKey() {
  const source = process.env.INTEGRATIONS_SECRET || process.env.JWT_SECRET || "";

  if (!source) {
    throw new Error("Configure INTEGRATIONS_SECRET (ou JWT_SECRET) para guardar credenciais.");
  }

  return crypto.createHash("sha256").update(source).digest();
}

function encryptSecret(value) {
  const plain = String(value || "");
  if (!plain) return "";

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

function decryptSecret(stored) {
  const value = String(stored || "");
  if (!value) return "";

  // Valor gravado antes da cifragem continua legivel
  if (!value.startsWith("v1:")) return value;

  try {
    const [, iv, tag, payload] = value.split(":");
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));

    return Buffer.concat([decipher.update(Buffer.from(payload, "base64")), decipher.final()]).toString("utf8");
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

  asaas_invoices: {
    label: "Asaas - Notas Fiscais",
    description: "Emissao de nota fiscal de servico pela mesma conta Asaas.",
    secretLabel: "Chave de API (deixe vazio para usar a de Pagamentos)",
    docsUrl: "https://docs.asaas.com",
    inheritsFrom: "asaas_payments",
    fields: [
      { key: "municipalServiceCode", label: "Codigo do servico municipal", type: "text" },
      { key: "municipalServiceName", label: "Descricao do servico", type: "text" },
    ],
    baseUrl: (environment) =>
      environment === "production" ? "https://api.asaas.com/v3" : "https://api-sandbox.asaas.com/v3",
    check: async ({ secret, baseUrl }) => {
      const response = await fetch(`${baseUrl}/invoices?limit=1`, {
        headers: { access_token: secret, accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });

      const body = await response.json().catch(() => ({}));

      if (!response.ok) {
        const detail = body?.errors?.[0]?.description || `HTTP ${response.status}`;
        throw new Error(detail);
      }

      return "Conectado ao servico de notas fiscais.";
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
    label: "Servidor de arquivos (SFTP)",
    description:
      "Guarda as fotos dos produtos e as artes dos clientes fora da VPS, liberando o disco do servidor.",
    secretLabel: "Senha do usuario SFTP",
    docsUrl: "",
    fields: [
      { key: "host", label: "Endereco do servidor", type: "text" },
      { key: "port", label: "Porta (vazio = 22)", type: "text" },
      { key: "username", label: "Usuario", type: "text" },
      { key: "remoteDir", label: "Pasta no servidor (ex.: /arquivos/jd)", type: "text" },
      {
        key: "publicBaseUrl",
        label: "Endereco publico da pasta (https://arquivos.seudominio.com/jd)",
        type: "text",
      },
    ],
    // Nao e uma API HTTP, mas a tela chama baseUrl para todo provedor.
    baseUrl: () => "",
    check: async ({ secret, settings }) => {
      const s = settings || {};

      if (!s.host || !s.username) throw new Error("Informe o endereco do servidor e o usuario.");
      if (!secret) throw new Error("Informe a senha do usuario SFTP.");
      if (!s.publicBaseUrl) throw new Error("Informe o endereco publico da pasta.");

      // Carregado so aqui para o modulo nao exigir a biblioteca enquanto
      // ninguem usar o SFTP.
      const SftpClient = require("ssh2-sftp-client");
      const sftp = new SftpClient();
      const pasta = String(s.remoteDir || "/").replace(/\/+$/, "") || "/";

      try {
        await sftp.connect({
          host: String(s.host),
          port: Number(s.port) || 22,
          username: String(s.username),
          password: secret,
          readyTimeout: 20_000,
        });

        // Escrever e o que importa: conseguir entrar e nao poder gravar daria
        // um "conectado" enganoso, e a falha so apareceria no primeiro upload.
        if (!(await sftp.exists(pasta))) await sftp.mkdir(pasta, true);

        const teste = `${pasta}/.teste-jd-${Date.now()}`;
        await sftp.put(Buffer.from("ok"), teste);
        await sftp.delete(teste);

        return `Conectado e com permissao de escrita em ${pasta}.`;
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
    oauth: definition.oauth || null,
    fields: definition.fields,
    isActive: row?.isActive ?? false,
    environment: row?.environment || "sandbox",
    hasSecret: Boolean(row?.secret),
    secretHint: maskSecret(row?.secret),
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
  decryptSecret,
  encryptSecret,
  mapIntegration,
  maskSecret,
};
