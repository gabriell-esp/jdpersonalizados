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
      },
    })
    .then((user) => {
      if (!user || !user.isActive) {
        return res.status(401).json({ message: "Usuario nao encontrado ou inativo." });
      }

      return res.json({
        message: "Rota protegida acessada com sucesso.",
        user,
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
