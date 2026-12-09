const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const supportMiddleware = require("../middlewares/supportMiddleware");
const {
  PROVIDERS,
  PROVIDER_IDS,
  decryptSecret,
  encryptSecret,
  mapIntegration,
} = require("../lib/integrations");
const { publishStorage } = require("../lib/publishCatalog");
const { PROVEDOR: PROVEDOR_DE_ARQUIVOS } = require("../lib/storage");
const { adotarOQueJaEstaNaVps } = require("../lib/uploadQueue");

/**
 * Avisa a loja quando o servidor de arquivos muda, e comeca a migracao.
 *
 * A loja libera imagem apenas do proprio dominio e do endereco publicado
 * aqui; sem este aviso, ligar o CDN faria as fotos novas serem bloqueadas no
 * navegador do cliente.
 *
 * Ligar o CDN tambem poe na fila o que ja estava no disco da VPS - que e
 * justamente o que ocupa espaco. A varredura roda solta: quem salvou a
 * integracao nao precisa esperar a tela responder por causa dela.
 */
async function avisarALoja(provider) {
  if (provider !== PROVEDOR_DE_ARQUIVOS) return;

  await publishStorage().catch((error) =>
    console.error("Falha ao publicar o endereco do servidor de arquivos.", error.message),
  );

  adotarOQueJaEstaNaVps().catch((error) =>
    console.error("Falha ao varrer o disco da VPS.", error.message),
  );
}

const router = express.Router();

const ENVIRONMENTS = ["sandbox", "production"];

// Credenciais de servico externo: so o suporte configura.
router.use(authMiddleware, supportMiddleware);

async function loadRows() {
  const rows = await prisma.integration.findMany();
  return new Map(rows.map((row) => [row.provider, row]));
}

// A nota fiscal pode usar a chave da conta de pagamentos, para nao duplicar
async function resolveSecret(provider, rowsByProvider) {
  const own = decryptSecret(rowsByProvider.get(provider)?.secret);
  if (own) return own;

  const inherits = PROVIDERS[provider].inheritsFrom;
  if (!inherits) return "";

  return decryptSecret(rowsByProvider.get(inherits)?.secret);
}

router.get("/", async (req, res) => {
  const rows = await loadRows();
  return res.json(PROVIDER_IDS.map((provider) => mapIntegration(provider, rows.get(provider))));
});

router.put("/:provider", async (req, res) => {
  try {
    const { provider } = req.params;
    if (!PROVIDER_IDS.includes(provider)) {
      return res.status(404).json({ message: "Integracao nao encontrada." });
    }

    const body = req.body || {};
    const environment = ENVIRONMENTS.includes(body.environment) ? body.environment : "sandbox";
    const existing = await prisma.integration.findUnique({ where: { provider } });

    // Guarda apenas os campos que o provedor declara
    const allowed = PROVIDERS[provider].fields.map((field) => field.key);
    const settings = {};
    for (const key of allowed) {
      const value = body.settings?.[key];
      if (value !== undefined && value !== null) settings[key] = String(value).trim();
    }

    // Provedor que se conecta por configuracao do servidor nao tem credencial
    // para guardar. O vazio aqui tambem limpa uma senha salva antes desta
    // mudanca, para nao ficar sobrando no banco algo que ninguem mais usa.
    const semCredencial = Boolean(PROVIDERS[provider].conexaoNoServidor);

    // Campo de credencial em branco significa "manter a que ja esta salva"
    const informedSecret = String(body.secret || "").trim();
    const secret = semCredencial ? "" : informedSecret ? encryptSecret(informedSecret) : existing?.secret || "";

    if (body.isActive && semCredencial && !allowed.some((key) => settings[key])) {
      return res.status(400).json({ message: "Preencha a configuracao antes de ativar a integracao." });
    }

    if (body.isActive && !secret && !semCredencial && !PROVIDERS[provider].inheritsFrom) {
      return res.status(400).json({ message: "Informe a credencial antes de ativar a integracao." });
    }

    // Segunda credencial, quando o provedor declara uma. Mesma regra do
    // secret: em branco mantem a que ja esta salva, e ela nunca volta para a
    // tela - so a mascara, pelo /integracoes.
    const informedExtra = String(body.extraSecret || "").trim();
    const extraSecret = PROVIDERS[provider].extraSecretLabel
      ? informedExtra
        ? encryptSecret(informedExtra)
        : existing?.extraSecret || ""
      : "";

    const data = {
      isActive: Boolean(body.isActive),
      environment,
      secret,
      extraSecret,
      settings,
      notes: String(body.notes || "").trim(),
    };

    const row = existing
      ? await prisma.integration.update({ where: { provider }, data })
      : await prisma.integration.create({ data: { provider, ...data } });

    await avisarALoja(provider);

    const rows = await loadRows();
    rows.set(provider, row);
    return res.json(mapIntegration(provider, row));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: error.message || "Erro interno ao salvar a integracao." });
  }
});

// Remove a credencial sem apagar os demais ajustes
router.delete("/:provider/secret", async (req, res) => {
  try {
    const { provider } = req.params;
    if (!PROVIDER_IDS.includes(provider)) {
      return res.status(404).json({ message: "Integracao nao encontrada." });
    }

    const existing = await prisma.integration.findUnique({ where: { provider } });
    if (!existing) return res.status(404).json({ message: "Integracao ainda nao configurada." });

    const row = await prisma.integration.update({
      where: { provider },
      data: { secret: "", isActive: false, lastCheckStatus: "", lastCheckMessage: "" },
    });

    await avisarALoja(provider);

    return res.json(mapIntegration(provider, row));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao remover a credencial." });
  }
});

// Conversa de verdade com o provedor para confirmar que a credencial funciona
router.post("/:provider/test", async (req, res) => {
  const { provider } = req.params;
  if (!PROVIDER_IDS.includes(provider)) {
    return res.status(404).json({ message: "Integracao nao encontrada." });
  }

  const definition = PROVIDERS[provider];
  const rows = await loadRows();
  const row = rows.get(provider);
  const secret = await resolveSecret(provider, rows);

  if (!secret && !definition.conexaoNoServidor) {
    return res.status(400).json({ message: "Salve a credencial antes de testar a conexao." });
  }

  const environment = row?.environment || "sandbox";
  let status = "ok";
  let message = "";

  try {
    message = await definition.check({
      secret,
      baseUrl: definition.baseUrl(environment),
      settings: row?.settings || {},
      // Alguns provedores tem endereco de leitura separado do de escrita (a
      // Cielo tem), entao o teste precisa saber em qual ambiente esta.
      environment,
    });
  } catch (error) {
    status = "error";
    message = error.name === "TimeoutError" ? "O provedor nao respondeu a tempo." : error.message;
  }

  const updated = await prisma.integration.upsert({
    where: { provider },
    update: { lastCheckedAt: new Date(), lastCheckStatus: status, lastCheckMessage: message },
    create: {
      provider,
      environment,
      lastCheckedAt: new Date(),
      lastCheckStatus: status,
      lastCheckMessage: message,
    },
  });

  return res.status(status === "ok" ? 200 : 502).json({
    status,
    message,
    integration: mapIntegration(provider, updated),
  });
});

module.exports = router;
