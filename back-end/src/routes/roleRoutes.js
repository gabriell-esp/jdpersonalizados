const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const {
  ADMIN_PERMISSIONS,
  PERMISSIONS,
  SELLER_PERMISSIONS,
  baseRoleFor,
  sanitizePermissions,
  slugify,
} = require("../lib/permissions");

const router = express.Router();

function mapRole(cargo, totalUsuarios = 0) {
  return {
    id: cargo.id,
    name: cargo.name,
    slug: cargo.slug,
    description: cargo.description,
    permissions: sanitizePermissions(cargo.permissions),
    baseRole: cargo.baseRole,
    isSystem: cargo.isSystem,
    commissionPercent: Number(cargo.commissionPercent),
    userCount: totalUsuarios,
  };
}

/**
 * Os dois cargos que a loja sempre tem. Criados na primeira abertura da tela,
 * para o lojista achar a tela ja funcionando em vez de uma lista vazia.
 */
async function ensureSystemRoles() {
  const padroes = [
    {
      name: "Administrador",
      slug: "administrador",
      description: "Acesso a tudo que a loja oferece, menos a area exclusiva do suporte.",
      permissions: ADMIN_PERMISSIONS,
      baseRole: "admin",
      commissionPercent: 0,
    },
    {
      name: "Vendedor externo",
      slug: "vendedor-externo",
      description: "Catalogo para mostrar ao cliente, PDV no celular e acompanhamento da propria comissao.",
      permissions: SELLER_PERMISSIONS,
      baseRole: "seller",
      commissionPercent: 5,
    },
  ];

  for (const padrao of padroes) {
    await prisma.role.upsert({
      where: { slug: padrao.slug },
      // Se ja existe, respeitamos o que o lojista ajustou: nao sobrescrevemos
      update: {},
      create: { ...padrao, isSystem: true },
    });
  }
}

router.get("/permissions", authMiddleware, permissionMiddleware("roles.manage"), (req, res) => {
  return res.json(PERMISSIONS);
});

router.get("/", authMiddleware, permissionMiddleware("roles.manage"), async (req, res) => {
  try {
    await ensureSystemRoles();

    const cargos = await prisma.role.findMany({
      orderBy: [{ isSystem: "desc" }, { name: "asc" }],
      include: { _count: { select: { users: true } } },
    });

    return res.json(cargos.map((cargo) => mapRole(cargo, cargo._count.users)));
  } catch (error) {
    console.error("Falha ao listar cargos:", error.message);
    return res.status(500).json({ message: "Nao foi possivel carregar os cargos." });
  }
});

router.post("/", authMiddleware, permissionMiddleware("roles.manage"), async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    if (name.length < 3) return res.status(400).json({ message: "Informe um nome para o cargo." });

    const slug = slugify(name);
    if (!slug) return res.status(400).json({ message: "Escolha um nome com letras ou numeros." });

    const jaExiste = await prisma.role.findFirst({ where: { OR: [{ name }, { slug }] } });
    if (jaExiste) return res.status(409).json({ message: "Ja existe um cargo com esse nome." });

    const permissions = sanitizePermissions(req.body?.permissions);

    const cargo = await prisma.role.create({
      data: {
        name,
        slug,
        description: String(req.body?.description || "").trim().slice(0, 300),
        permissions,
        baseRole: baseRoleFor(permissions),
        commissionPercent: normalizePercent(req.body?.commissionPercent),
        isSystem: false,
      },
    });

    return res.status(201).json(mapRole(cargo));
  } catch (error) {
    console.error("Falha ao criar cargo:", error.message);
    return res.status(500).json({ message: "Nao foi possivel criar o cargo." });
  }
});

router.put("/:id", authMiddleware, permissionMiddleware("roles.manage"), async (req, res) => {
  try {
    const cargo = await prisma.role.findUnique({ where: { id: req.params.id } });
    if (!cargo) return res.status(404).json({ message: "Cargo nao encontrado." });

    const dados = {};

    if (req.body?.name !== undefined && !cargo.isSystem) {
      const name = String(req.body.name).trim();
      if (name.length < 3) return res.status(400).json({ message: "Informe um nome para o cargo." });

      const slug = slugify(name);
      const conflito = await prisma.role.findFirst({
        where: { OR: [{ name }, { slug }], NOT: { id: cargo.id } },
      });
      if (conflito) return res.status(409).json({ message: "Ja existe um cargo com esse nome." });

      dados.name = name;
      dados.slug = slug;
    }

    if (req.body?.description !== undefined) {
      dados.description = String(req.body.description).trim().slice(0, 300);
    }

    if (req.body?.permissions !== undefined) {
      const permissions = sanitizePermissions(req.body.permissions);

      // Travar o proprio cargo de administrador deixaria a loja sem ninguem
      // capaz de reabrir esta tela
      if (cargo.slug === "administrador" && !permissions.includes("roles.manage")) {
        return res.status(400).json({
          message: "O cargo de administrador precisa continuar podendo gerenciar cargos.",
        });
      }

      dados.permissions = permissions;
      // O nivel acompanha as permissoes, para o cargo nunca prometer algo que
      // as rotas antigas recusariam
      dados.baseRole = baseRoleFor(permissions);
    }

    if (req.body?.commissionPercent !== undefined) {
      dados.commissionPercent = normalizePercent(req.body.commissionPercent);
    }

    const atualizado = await prisma.role.update({ where: { id: cargo.id }, data: dados });
    return res.json(mapRole(atualizado));
  } catch (error) {
    console.error("Falha ao atualizar cargo:", error.message);
    return res.status(500).json({ message: "Nao foi possivel salvar o cargo." });
  }
});

router.delete("/:id", authMiddleware, permissionMiddleware("roles.manage"), async (req, res) => {
  try {
    const cargo = await prisma.role.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { users: true } } },
    });

    if (!cargo) return res.status(404).json({ message: "Cargo nao encontrado." });
    if (cargo.isSystem) {
      return res.status(400).json({ message: "Os cargos padrao nao podem ser removidos." });
    }
    if (cargo._count.users > 0) {
      return res.status(400).json({
        message: `Este cargo esta em uso por ${cargo._count.users} pessoa(s). Mude o cargo delas antes.`,
      });
    }

    await prisma.role.delete({ where: { id: cargo.id } });
    return res.status(204).send();
  } catch (error) {
    console.error("Falha ao remover cargo:", error.message);
    return res.status(500).json({ message: "Nao foi possivel remover o cargo." });
  }
});

/** Porcentagem entre 0 e 100, com duas casas. */
function normalizePercent(valor) {
  const numero = Number(String(valor ?? 0).replace(",", "."));
  if (!Number.isFinite(numero) || numero < 0) return 0;
  return Number(Math.min(numero, 100).toFixed(2));
}

module.exports = router;
module.exports.ensureSystemRoles = ensureSystemRoles;
module.exports.normalizePercent = normalizePercent;
