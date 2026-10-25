const jwt = require("jsonwebtoken");
const prisma = require("../lib/prisma");
const { effectivePermissions } = require("../lib/permissions");

async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({ message: "Token não informado." });
  }

  const [scheme, token] = authHeader.split(" ");

  if (!/^Bearer$/i.test(scheme) || !token) {
    return res.status(401).json({ message: "Token mal formatado." });
  }

  let decoded;

  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: "Token inválido ou expirado." });
  }

  // O master de suporte vive no .env: nao tem registro no banco
  if (decoded.supportMaster) {
    req.user = {
      id: decoded.userId,
      role: "admin",
      supportMaster: true,
      permissions: effectivePermissions({ supportMaster: true }),
    };

    return next();
  }

  // O cargo e lido a cada requisicao: quando o lojista muda as permissoes de
  // um cargo, vale na hora, sem a pessoa precisar sair e entrar de novo.
  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        name: true,
        role: true,
        isActive: true,
        commissionPercent: true,
        cargo: { select: { id: true, name: true, permissions: true, commissionPercent: true } },
      },
    });

    if (!user || !user.isActive) {
      return res.status(401).json({ message: "Usuário não encontrado ou inativo." });
    }

    req.user = {
      id: user.id,
      name: user.name,
      role: user.role,
      supportMaster: false,
      cargo: user.cargo || null,
      commissionPercent:
        user.commissionPercent !== null && user.commissionPercent !== undefined
          ? Number(user.commissionPercent)
          : Number(user.cargo?.commissionPercent ?? 0),
      permissions: effectivePermissions(user),
    };

    return next();
  } catch (error) {
    console.error("Falha ao carregar o usuario do token:", error.message);
    return res.status(500).json({ message: "Erro interno ao validar o usuário." });
  }
}

module.exports = authMiddleware;
