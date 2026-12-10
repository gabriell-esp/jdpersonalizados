const express = require("express");
const rateLimit = require("express-rate-limit");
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
//
// Teto de tentativas: estas tres sao as unicas rotas de senha abertas na
// internet. Sem ele, "esqueci minha senha" vira uma metralhadora de e-mail na
// caixa de quem trabalha aqui, e a tela do token aceita chute atras de chute
// ate acertar um link valido.
const limiteDeSenha = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.SENHA_LIMITE_POR_QUARTO_DE_HORA || 10),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Muitas tentativas. Espere alguns minutos e tente de novo." },
});

router.post("/password/forgot", limiteDeSenha, requestReset);
router.get("/password/reset/:token", limiteDeSenha, checkReset);
router.post("/password/reset/:token", limiteDeSenha, applyReset);
router.post("/password/change", authMiddleware, changePassword);

module.exports = router;
