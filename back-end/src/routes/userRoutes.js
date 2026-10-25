const crypto = require("crypto");
const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const { normalizePercent } = require("./roleRoutes");

const router = express.Router();
const INTERNAL_ROLES = ["admin", "seller"];

function dashboardBaseUrl() {
  return String(process.env.DASHBOARD_URL || "http://localhost:3001").replace(/\/+$/, "");
}

function selectUser() {
  return {
    id: true,
    name: true,
    username: true,
    email: true,
    role: true,
    isActive: true,
    createdAt: true,
    acceptedAt: true,
    roleId: true,
    commissionPercent: true,
    cargo: { select: { id: true, name: true, commissionPercent: true } },
  };
}

/** Comissao que vale para a pessoa: a dela, ou a do cargo quando nao tem. */
function mapUser(user) {
  if (!user) return user;

  const propria = user.commissionPercent;
  const doCargo = user.cargo ? Number(user.cargo.commissionPercent) : 0;

  return {
    ...user,
    commissionPercent: propria === null || propria === undefined ? null : Number(propria),
    effectiveCommission: propria === null || propria === undefined ? doCargo : Number(propria),
    cargo: user.cargo ? { ...user.cargo, commissionPercent: doCargo } : null,
  };
}

async function countActiveAdmins(exceptUserId = null) {
  return prisma.user.count({
    where: {
      role: "admin",
      isActive: true,
      ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
    },
  });
}

router.post("/invites", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const role = String(req.body.role || "");

    if (!INTERNAL_ROLES.includes(role)) {
      return res.status(400).json({ message: "Cargo invalido para convite." });
    }

    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7);
    const invite = await prisma.userInvite.create({
      data: {
        token,
        role,
        createdById: req.user.id,
        expiresAt,
      },
    });

    return res.status(201).json({
      message: "Convite criado com sucesso.",
      inviteLink: `${dashboardBaseUrl()}/invite?token=${invite.token}`,
      invite: {
        id: invite.id,
        role: invite.role,
        expiresAt: invite.expiresAt,
        createdAt: invite.createdAt,
      },
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao criar convite." });
  }
});

router.get("/", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  const users = await prisma.user.findMany({
    where: { role: { in: INTERNAL_ROLES } },
    orderBy: { createdAt: "desc" },
    select: selectUser(),
  });

  return res.json(users.map(mapUser));
});

/**
 * Cargo e comissao da pessoa.
 *
 * Deixar a comissao em branco faz valer a do cargo, para o lojista ajustar
 * a equipe inteira de uma vez e so abrir excecao para quem precisa.
 */
router.patch("/:id/cargo", authMiddleware, permissionMiddleware("users.manage"), async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing || !INTERNAL_ROLES.includes(existing.role)) {
      return res.status(404).json({ message: "Usuario nao encontrado." });
    }

    const dados = {};

    if (req.body?.roleId !== undefined) {
      const roleId = req.body.roleId ? String(req.body.roleId) : null;

      if (roleId) {
        const cargo = await prisma.role.findUnique({ where: { id: roleId } });
        if (!cargo) return res.status(400).json({ message: "Cargo nao encontrado." });

        // O `role` antigo acompanha o cargo: middlewares e telas que ainda
        // olham para admin/seller continuam funcionando
        dados.roleId = cargo.id;
        dados.role = cargo.baseRole === "admin" ? "admin" : "seller";
      } else {
        dados.roleId = null;
      }

      // Tirar o ultimo administrador deixaria a loja sem quem a configure
      if (existing.role === "admin" && dados.role && dados.role !== "admin") {
        const restantes = await countActiveAdmins(id);
        if (restantes === 0) {
          return res.status(400).json({ message: "Nao e possivel remover o ultimo administrador ativo." });
        }
      }
    }

    if (req.body?.commissionPercent !== undefined) {
      const bruto = req.body.commissionPercent;
      const vazio = bruto === null || bruto === "" || bruto === undefined;
      dados.commissionPercent = vazio ? null : normalizePercent(bruto);
    }

    const user = await prisma.user.update({ where: { id }, data: dados, select: selectUser() });

    return res.json({ message: "Cargo e comissao atualizados.", user: mapUser(user) });
  } catch (error) {
    console.error("Falha ao atualizar cargo do usuario:", error.message);
    return res.status(500).json({ message: "Erro interno ao atualizar o usuario." });
  }
});

router.patch("/:id/role", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const { id } = req.params;
    const role = String(req.body.role || "");

    if (!INTERNAL_ROLES.includes(role)) {
      return res.status(400).json({ message: "Cargo invalido." });
    }

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing || !INTERNAL_ROLES.includes(existing.role)) {
      return res.status(404).json({ message: "Usuario nao encontrado." });
    }

    if (existing.role === "admin" && role !== "admin") {
      const remainingAdmins = await countActiveAdmins(id);
      if (remainingAdmins === 0) {
        return res.status(400).json({ message: "Nao e possivel remover o ultimo administrador ativo." });
      }
    }

    const user = await prisma.user.update({
      where: { id },
      data: { role },
      select: selectUser(),
    });

    return res.json({
      message: "Cargo atualizado com sucesso.",
      user: mapUser(user),
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao atualizar usuario." });
  }
});

router.delete("/:id", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const { id } = req.params;

    if (id === req.user.id) {
      return res.status(400).json({ message: "Voce nao pode excluir seu proprio usuario logado." });
    }

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing || !INTERNAL_ROLES.includes(existing.role)) {
      return res.status(404).json({ message: "Usuario nao encontrado." });
    }

    if (existing.role === "admin") {
      const remainingAdmins = await countActiveAdmins(id);
      if (remainingAdmins === 0) {
        return res.status(400).json({ message: "Nao e possivel excluir o ultimo administrador ativo." });
      }
    }

    await prisma.user.delete({ where: { id } });

    return res.json({
      message: "Usuario excluido com sucesso.",
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao excluir usuario." });
  }
});

module.exports = router;
