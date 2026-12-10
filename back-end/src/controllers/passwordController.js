const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const prisma = require("../lib/prisma");
const { sendEmail, recuperacaoDeSenhaDoPainel } = require("../lib/mailer");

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
 * Cria o pedido de redefinicao e devolve o link. Nao responde nada sozinha:
 * quem chama decide o que fazer com o link, e e ai que mora a diferenca entre
 * mandar por e-mail e mostrar na tela.
 */
async function gerarLink(user) {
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

  return `${dashboardBaseUrl()}/recuperar-senha?token=${token}`;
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

    const resetLink = await gerarLink(user);

    // O link sai daqui so pela caixa de e-mail do dono da conta.
    //
    // Esta rota e publica: qualquer um na internet digita um e-mail alheio
    // nela. Devolver o link na resposta - como se fazia aqui ate agora quando
    // nao havia SMTP - entregava o painel inteiro a quem soubesse o e-mail do
    // administrador. Quem precisa do link na mao e o suporte, e para ele existe
    // a rota autenticada (gerarLinkParaUsuario).
    const envio = await sendEmail({
      to: user.email,
      subject: "Redefinicao de senha do painel",
      html: recuperacaoDeSenhaDoPainel(user.name || user.email, resetLink, RESET_WINDOW_MINUTES),
    });

    // Falha de envio tambem nao muda a resposta: dizer "nao consegui enviar"
    // ja confirmaria que o e-mail existe. Fica no log do servidor, que e onde
    // alguem com acesso a maquina pode agir.
    if (!envio.sent) {
      console.error(`[senha] recuperacao de ${email} nao saiu: ${envio.reason}`);
    }

    return res.json(genericResponse);
  } catch (error) {
    console.error(error);
    return res.json(genericResponse);
  }
}

/**
 * Link de redefinicao gerado pelo suporte, para entregar a pessoa por um canal
 * de confianca.
 *
 * E a porta de saida para quando o e-mail nao resolve: SMTP fora do ar, caixa
 * errada no cadastro, ou alguem que perdeu o acesso ao proprio e-mail. Aqui
 * devolver o link e seguro porque quem pede ja entrou no painel e tem a
 * permissao de mexer em usuarios - exatamente o que faltava na rota publica.
 */
async function gerarLinkParaUsuario(req, res) {
  try {
    const id = String(req.params.id || "").trim();
    if (!id) return res.status(400).json({ message: "Usuario invalido." });

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) return res.status(404).json({ message: "Usuario nao encontrado." });

    if (!user.isActive) {
      return res.status(400).json({
        message: "Usuario desativado. Reative a conta antes de redefinir a senha.",
      });
    }

    const resetLink = await gerarLink(user);

    console.log(
      `[senha] ${req.user.email || req.user.username || "suporte"} gerou link de redefinicao para ${user.email}`,
    );

    return res.json({
      message: `Link gerado para ${user.name || user.email}.`,
      resetLink,
      expiraEmMinutos: RESET_WINDOW_MINUTES,
      aviso:
        "Entregue este link a pessoa por um canal seguro. Ele vale " +
        `${RESET_WINDOW_MINUTES} minutos e so pode ser usado uma vez.`,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao gerar o link." });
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

module.exports = { applyReset, changePassword, checkReset, gerarLinkParaUsuario, requestReset };
