const express = require("express");
const { SUPPORT_MASTER_USER, acceptInvite, getInvite, login } = require("../controllers/authController");
const {
  applyReset,
  changePassword,
  checkReset,
  requestReset,
} = require("../controllers/passwordController");
const authMiddleware = require("../middlewares/authMiddleware");
const prisma = require("../lib/prisma");

const router = express.Router();

router.post("/login", login);

router.get("/me", authMiddleware, (req, res) => {
  if (req.user.supportMaster) {
    return res.json({
      message: "Rota protegida acessada com sucesso.",
      user: {
        ...SUPPORT_MASTER_USER,
        username: process.env.SUPPORT_MASTER_USERNAME || SUPPORT_MASTER_USER.username,
        permissions: req.user.permissions,
        cargo: null,
        commissionPercent: 0,
      },
    });
  }

  prisma.user
    .findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        acceptedAt: true,
        commissionPercent: true,
        cargo: { select: { id: true, name: true, commissionPercent: true } },
      },
    })
    .then((user) => {
      if (!user || !user.isActive) {
        return res.status(401).json({ message: "Usuario nao encontrado ou inativo." });
      }

      // As permissoes vem do middleware, que ja leu o cargo: assim a tela
      // reflete uma mudanca de cargo sem a pessoa precisar entrar de novo
      return res.json({
        message: "Rota protegida acessada com sucesso.",
        user: {
          ...user,
          permissions: req.user.permissions,
          commissionPercent: req.user.commissionPercent,
          cargo: user.cargo
            ? { ...user.cargo, commissionPercent: Number(user.cargo.commissionPercent) }
            : null,
        },
      });
    })
    .catch((error) => {
      console.error(error);
      return res.status(500).json({ message: "Erro interno ao validar usuario." });
    });
});

router.get("/invite/:token", getInvite);
router.post("/invite/:token/accept", acceptInvite);

// Recuperacao de senha
router.post("/password/forgot", requestReset);
router.get("/password/reset/:token", checkReset);
router.post("/password/reset/:token", applyReset);
router.post("/password/change", authMiddleware, changePassword);

module.exports = router;
