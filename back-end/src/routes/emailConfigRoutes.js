const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const supportMiddleware = require("../middlewares/supportMiddleware");
const { encryptSecret } = require("../lib/integrations");
const { verificarSmtp } = require("../lib/mailer");

const router = express.Router();

/**
 * O que volta para a tela.
 *
 * A senha nunca sai daqui - nem mascarada. Diferente das chaves de API, onde
 * mostrar os ultimos digitos ajuda a conferir qual esta salva, numa senha
 * esses digitos sao um pedaco do segredo. A tela so precisa saber se existe
 * uma salva.
 */
function sanitize(config) {
  if (!config) return null;

  return {
    ...config,
    smtpPassword: "",
    imapPassword: "",
    hasSmtpPassword: Boolean(config.smtpPassword),
    hasImapPassword: Boolean(config.imapPassword),
  };
}

router.get("/", authMiddleware, supportMiddleware, async (req, res) => {
  const config = await prisma.emailConfig.findFirst({
    orderBy: { createdAt: "desc" },
  });

  return res.json(sanitize(config) || {});
});

router.put("/", authMiddleware, supportMiddleware, async (req, res) => {
  try {
    const body = req.body;
    const senderEmail = String(body.senderEmail || body.fromEmail || "").trim().toLowerCase();
    const smtpPort = Number(body.smtpPort || 587);
    const imapPort = body.imapPort ? Number(body.imapPort) : null;

    if (senderEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
      return res.status(400).json({ message: "Informe um email principal valido." });
    }

    if (!Number.isInteger(smtpPort) || smtpPort <= 0 || (imapPort !== null && (!Number.isInteger(imapPort) || imapPort <= 0))) {
      return res.status(400).json({ message: "Informe portas validas para os servidores configurados." });
    }

    const current = await prisma.emailConfig.findFirst({
      orderBy: { createdAt: "desc" },
    });

    const data = {
      senderName: String(body.senderName || body.fromName || "").trim(),
      senderEmail,
      smtpHost: String(body.smtpHost || "").trim(),
      smtpPort,
      smtpUser: String(body.smtpUser || "").trim(),
      // Cifrada no banco, como as credenciais das outras integracoes. Campo
      // vazio significa "mantem a que esta", e nao "apaga".
      smtpPassword: body.smtpPassword ? encryptSecret(String(body.smtpPassword)) : current?.smtpPassword || "",
      smtpSecure: Boolean(body.smtpSecure),
      imapHost: body.imapHost ? String(body.imapHost).trim() : null,
      imapPort,
      imapUser: body.imapUser ? String(body.imapUser).trim() : null,
      imapPassword: body.imapPassword ? encryptSecret(String(body.imapPassword)) : current?.imapPassword || null,
      imapSecure: Boolean(body.imapSecure),
    };

    const config = current
      ? await prisma.emailConfig.update({ where: { id: current.id }, data })
      : await prisma.emailConfig.create({ data });

    return res.json({
      message: "Configuracoes de email salvas com sucesso.",
      config: sanitize(config),
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao salvar configuracoes de email." });
  }
});

/** Testa o SMTP salvo, do mesmo jeito que as outras integracoes testam. */
router.post("/test", authMiddleware, supportMiddleware, async (req, res) => {
  try {
    const mensagem = await verificarSmtp();
    return res.json({ ok: true, message: mensagem });
  } catch (error) {
    // O detalhe vai para o log, nao para a tela: a mensagem do Prisma e a do
    // nodemailer trazem caminho de arquivo e endereco de banco.
    console.error("[email] teste de SMTP:", error.message);

    const doServidor = /auth|credential|login|senha|certificate|ECONN|ETIMEDOUT|ENOTFOUND|getaddrinfo/i.test(
      error.message || ""
    );

    return res.status(400).json({
      ok: false,
      message: doServidor
        ? "Nao foi possivel conectar: confira servidor, porta, usuario e senha."
        : error.message || "Nao foi possivel conectar.",
    });
  }
});

module.exports = router;
