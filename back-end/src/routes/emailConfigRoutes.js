const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");

const router = express.Router();

function sanitize(config) {
  if (!config) return null;

  return {
    ...config,
    smtpPassword: "",
    imapPassword: "",
  };
}

router.get("/", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  const config = await prisma.emailConfig.findFirst({
    orderBy: { createdAt: "desc" },
  });

  return res.json(sanitize(config) || {});
});

router.put("/", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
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
      smtpPassword: body.smtpPassword ? String(body.smtpPassword) : current?.smtpPassword || "",
      smtpSecure: Boolean(body.smtpSecure),
      imapHost: body.imapHost ? String(body.imapHost).trim() : null,
      imapPort,
      imapUser: body.imapUser ? String(body.imapUser).trim() : null,
      imapPassword: body.imapPassword ? String(body.imapPassword) : current?.imapPassword || null,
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

module.exports = router;
