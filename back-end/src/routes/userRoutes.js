const crypto = require("crypto");
const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");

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

  return res.json(users);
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
      user,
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
