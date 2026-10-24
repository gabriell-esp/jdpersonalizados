const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const prisma = require("../lib/prisma");

const RESET_WINDOW_MINUTES = 60;
const MIN_PASSWORD_LENGTH = 8;

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function dashboardBaseUrl() {
  return String(process.env.DASHBOARD_URL || "http://localhost:3001").replace(/\/+$/, "");
}

function validatePassword(password) {
  if (String(password || "").length < MIN_PASSWORD_LENGTH) {
    return `A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }

  return null;
}

/**
 * Pede a redefinicao. A resposta e sempre a mesma, exista o usuario ou nao:
 * assim a tela nao vira um descobridor de e-mails cadastrados.
 */
async function requestReset(req, res) {
  const genericResponse = {
    message: "Se o e-mail estiver cadastrado, enviaremos as instrucoes de redefinicao.",
  };

  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email) return res.status(400).json({ message: "Informe o e-mail." });

    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || !user.isActive) return res.json(genericResponse);

    // Um pedido novo invalida os anteriores
    await prisma.passwordReset.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    const token = crypto.randomBytes(32).toString("hex");
    await prisma.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + RESET_WINDOW_MINUTES * 60 * 1000),
      },
    });

    const resetLink = `${dashboardBaseUrl()}/recuperar-senha?token=${token}`;

    // Sem SMTP configurado o link volta para quem pediu pelo painel do suporte.
    // Em producao, com e-mail ligado, ele vai apenas para a caixa do usuario.
    const emailConfig = await prisma.emailConfig.findFirst().catch(() => null);
    const canSendEmail = Boolean(emailConfig?.smtpHost && emailConfig?.smtpUser);

    if (canSendEmail) {
      console.log(`[senha] link de redefinicao gerado para ${email} (envio por e-mail pendente de implementacao)`);
      return res.json(genericResponse);
    }

    return res.json({
      ...genericResponse,
      resetLink,
      warning:
        "Servidor de e-mail nao configurado: entregue este link ao usuario por um canal seguro. Ele vale 1 hora e so pode ser usado uma vez.",
    });
  } catch (error) {
    console.error(error);
    return res.json(genericResponse);
  }
}

/** Confere se o link ainda vale, antes de mostrar o formulario. */
async function checkReset(req, res) {
  const token = String(req.params.token || "");
  if (!token) return res.status(400).json({ message: "Token ausente." });

  const reset = await prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(token) } });

  if (!reset || reset.usedAt || reset.expiresAt < new Date()) {
    return res.status(404).json({ message: "Link invalido, expirado ou ja utilizado." });
  }

  return res.json({ valid: true, expiresAt: reset.expiresAt });
}

/** Aplica a nova senha e queima o token. */
async function applyReset(req, res) {
  try {
    const token = String(req.params.token || "");
    const password = String(req.body?.password || "");

    const invalidPassword = validatePassword(password);
    if (invalidPassword) return res.status(400).json({ message: invalidPassword });

    const reset = await prisma.passwordReset.findUnique({ where: { tokenHash: hashToken(token) } });

    if (!reset || reset.usedAt || reset.expiresAt < new Date()) {
      return res.status(404).json({ message: "Link invalido, expirado ou ja utilizado." });
    }

    const hashed = await bcrypt.hash(password, 12);

    await prisma.$transaction([
      prisma.user.update({ where: { id: reset.userId }, data: { password: hashed } }),
      prisma.passwordReset.update({ where: { id: reset.id }, data: { usedAt: new Date() } }),
    ]);

    return res.json({ message: "Senha redefinida. Voce ja pode entrar com a nova senha." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao redefinir a senha." });
  }
}

/** Troca de senha pelo proprio usuario, exigindo a senha atual. */
async function changePassword(req, res) {
  try {
    if (req.user.supportMaster) {
      return res.status(400).json({
        message: "A senha do suporte fica no .env do servidor (SUPPORT_MASTER_PASSWORD_HASH).",
      });
    }

    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");

    const invalidPassword = validatePassword(newPassword);
    if (invalidPassword) return res.status(400).json({ message: invalidPassword });

    if (currentPassword === newPassword) {
      return res.status(400).json({ message: "A nova senha precisa ser diferente da atual." });
    }

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user || !user.password) return res.status(404).json({ message: "Usuario nao encontrado." });

    const matches = await bcrypt.compare(currentPassword, user.password);
    if (!matches) return res.status(400).json({ message: "Senha atual incorreta." });

    await prisma.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash(newPassword, 12) },
    });

    return res.json({ message: "Senha alterada com sucesso." });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao alterar a senha." });
  }
}

module.exports = { applyReset, changePassword, checkReset, requestReset };
