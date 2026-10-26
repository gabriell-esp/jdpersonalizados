const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma");

const INTERNAL_ROLES = ["admin", "seller"];
const SUPPORT_MASTER_USER = {
  id: "support-master",
  name: "Suporte Master",
  username: "suporte.master",
  email: null,
  role: "admin",
  isActive: true,
  isSupportMaster: true,
};

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function generateUsername(value) {
  return String(value || "usuario")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s._-]/g, "")
    .trim()
    .replace(/[\s_-]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 40) || "usuario";
}

async function uniqueUsername(baseValue) {
  const baseUsername = generateUsername(baseValue);
  let username = baseUsername;
  let counter = 1;

  while (await prisma.user.findUnique({ where: { username } })) {
    username = `${baseUsername}${counter}`;
    counter += 1;
  }

  return username;
}

async function trySupportMasterLogin(identifier, password) {
  const supportUsername = String(process.env.SUPPORT_MASTER_USERNAME || "").trim().toLowerCase();
  const supportPasswordHash = String(process.env.SUPPORT_MASTER_PASSWORD_HASH || "").trim();

  if (!supportUsername || !supportPasswordHash) return null;
  if (identifier.toLowerCase() !== supportUsername) return null;

  const passwordMatch = await bcrypt.compare(String(password || ""), supportPasswordHash);
  if (!passwordMatch) return false;

  return {
    ...SUPPORT_MASTER_USER,
    username: supportUsername,
  };
}

function signAdminToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      role: user.role,
      supportMaster: Boolean(user.isSupportMaster),
    },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN,
    }
  );
}

async function login(req, res) {
  try {
    const { email, password } = req.body;
    const identifier = String(email || "").trim();

    if (!identifier || !password) {
      return res.status(400).json({ message: "Usuario ou email e senha sao obrigatorios." });
    }

    const supportMaster = await trySupportMasterLogin(identifier, password);

    if (supportMaster === false) {
      return res.status(400).json({ message: "Usuario ou senha invalidos." });
    }

    if (supportMaster) {
      return res.json({
        message: "Login realizado com sucesso.",
        token: signAdminToken(supportMaster),
        user: supportMaster,
      });
    }

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: identifier.toLowerCase() },
          { username: identifier.toLowerCase() },
          { name: { equals: identifier, mode: "insensitive" } },
        ],
      },
    });

    if (!user || !INTERNAL_ROLES.includes(user.role)) {
      return res.status(400).json({ message: "Usuario ou senha invalidos." });
    }

    if (!user.isActive || !user.password) {
      return res.status(403).json({ message: "Conta ainda nao ativada." });
    }

    const passwordMatch = await bcrypt.compare(password, user.password);

    if (!passwordMatch) {
      return res.status(400).json({ message: "Usuario ou senha invalidos." });
    }

    const token = signAdminToken(user);

    return res.json({
      message: "Login realizado com sucesso.",
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno no login." });
  }
}

async function getInvite(req, res) {
  try {
    const invite = await prisma.userInvite.findUnique({
      where: { token: String(req.params.token || "") },
    });

    if (!invite || invite.usedAt || invite.expiresAt < new Date()) {
      return res.status(404).json({ message: "Convite invalido, expirado ou ja utilizado." });
    }

    // O nome do cargo aparece na tela de aceite, para a pessoa saber com o que
    // esta entrando
    const cargo = invite.roleId
      ? await prisma.role.findUnique({ where: { id: invite.roleId }, select: { name: true } })
      : null;

    return res.json({
      role: invite.role,
      roleName: cargo?.name || null,
      expiresAt: invite.expiresAt,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao validar convite." });
  }
}

async function acceptInvite(req, res) {
  try {
    const token = String(req.params.token || "");
    const name = String(req.body.name || "").trim();
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");

    if (!name || !email || !password) {
      return res.status(400).json({ message: "Nome, email e senha sao obrigatorios." });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: "Informe um email valido." });
    }

    if (password.length < 8) {
      return res.status(400).json({ message: "A senha deve ter pelo menos 8 caracteres." });
    }

    const invite = await prisma.userInvite.findUnique({ where: { token } });

    if (!invite || invite.usedAt || invite.expiresAt < new Date()) {
      return res.status(404).json({ message: "Convite invalido, expirado ou ja utilizado." });
    }

    if (!INTERNAL_ROLES.includes(invite.role)) {
      return res.status(400).json({ message: "Convite com permissao invalida." });
    }

    const emailAlreadyExists = await prisma.user.findUnique({ where: { email } });
    if (emailAlreadyExists) {
      return res.status(409).json({ message: "Este email ja esta cadastrado." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const username = await uniqueUsername(email.split("@")[0] || name);

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email,
          username,
          password: hashedPassword,
          role: invite.role,
          roleId: invite.roleId || null,
          isActive: true,
          acceptedAt: new Date(),
        },
        select: {
          id: true,
          name: true,
          username: true,
          email: true,
          role: true,
          isActive: true,
          createdAt: true,
          acceptedAt: true,
        },
      });

      await tx.userInvite.update({
        where: { id: invite.id },
        data: {
          usedAt: new Date(),
          acceptedUserId: user.id,
        },
      });

      return user;
    });

    return res.status(201).json({
      message: "Cadastro concluido com sucesso. Voce ja pode entrar no sistema.",
      user: result,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao aceitar convite." });
  }
}

module.exports = {
  acceptInvite,
  getInvite,
  login,
  SUPPORT_MASTER_USER,
};
