const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const { slugify } = require("../lib/permissions");
const { publishPaymentMethods } = require("../lib/publishCatalog");

const router = express.Router();

/**
 * Formas de pagamento que a loja ja usava, criadas na primeira abertura da
 * tela. Antes eram uma lista fixa dentro do codigo do painel: agora o lojista
 * decide quais existem e onde cada uma aparece.
 */
const PADRAO = [
  "Dinheiro",
  "PIX",
  "Cartao de debito",
  "Cartao de credito",
  "Cartao de credito 2x",
  "Cartao de credito 3x",
  "Boleto",
  "Transferencia",
  "A combinar",
];

// No site quem cobra e o gateway: dinheiro e "a combinar" nao fazem sentido la
const FORA_DO_SITE = ["dinheiro", "a-combinar", "transferencia"];

async function ensureDefaultMethods() {
  const total = await prisma.paymentMethod.count();
  if (total > 0) return;

  await prisma.paymentMethod.createMany({
    data: PADRAO.map((name, posicao) => ({
      name,
      slug: slugify(name),
      position: posicao,
      showOnSite: !FORA_DO_SITE.includes(slugify(name)),
      showOnPdv: true,
      showOnSeller: true,
    })),
  });
}

function mapMethod(metodo) {
  return {
    id: metodo.id,
    name: metodo.name,
    slug: metodo.slug,
    position: metodo.position,
    showOnSite: metodo.showOnSite,
    showOnPdv: metodo.showOnPdv,
    showOnSeller: metodo.showOnSeller,
  };
}

/**
 * Lista para quem vai vender.
 *
 * `?canal=pdv` ou `?canal=seller` devolve so o que esta liberado naquele
 * lugar. Sem canal, devolve tudo - e o que a tela de configuracoes usa.
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    await ensureDefaultMethods();

    const canal = String(req.query.canal || "").toLowerCase();
    const where =
      canal === "pdv" ? { showOnPdv: true } : canal === "seller" ? { showOnSeller: true } : {};

    const metodos = await prisma.paymentMethod.findMany({
      where,
      orderBy: [{ position: "asc" }, { name: "asc" }],
    });

    return res.json(metodos.map(mapMethod));
  } catch (error) {
    console.error("Falha ao listar formas de pagamento:", error.message);
    return res.status(500).json({ message: "Nao foi possivel carregar as formas de pagamento." });
  }
});

router.post("/", authMiddleware, permissionMiddleware("settings.manage"), async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    if (name.length < 2) return res.status(400).json({ message: "Informe o nome da forma de pagamento." });

    const slug = slugify(name);
    if (!slug) return res.status(400).json({ message: "Escolha um nome com letras ou numeros." });

    const existe = await prisma.paymentMethod.findFirst({ where: { OR: [{ name }, { slug }] } });
    if (existe) return res.status(409).json({ message: "Ja existe uma forma de pagamento com esse nome." });

    const ultima = await prisma.paymentMethod.findFirst({ orderBy: { position: "desc" } });

    const metodo = await prisma.paymentMethod.create({
      data: {
        name,
        slug,
        position: (ultima?.position ?? -1) + 1,
        showOnSite: req.body?.showOnSite !== false,
        showOnPdv: req.body?.showOnPdv !== false,
        showOnSeller: req.body?.showOnSeller !== false,
      },
    });

    await publishPaymentMethods();
    return res.status(201).json(mapMethod(metodo));
  } catch (error) {
    console.error("Falha ao criar forma de pagamento:", error.message);
    return res.status(500).json({ message: "Nao foi possivel criar a forma de pagamento." });
  }
});

router.put("/:id", authMiddleware, permissionMiddleware("settings.manage"), async (req, res) => {
  try {
    const metodo = await prisma.paymentMethod.findUnique({ where: { id: req.params.id } });
    if (!metodo) return res.status(404).json({ message: "Forma de pagamento nao encontrada." });

    const dados = {};

    if (req.body?.name !== undefined) {
      const name = String(req.body.name).trim();
      if (name.length < 2) return res.status(400).json({ message: "Informe o nome da forma de pagamento." });

      const slug = slugify(name);
      const conflito = await prisma.paymentMethod.findFirst({
        where: { OR: [{ name }, { slug }], NOT: { id: metodo.id } },
      });
      if (conflito) return res.status(409).json({ message: "Ja existe uma forma de pagamento com esse nome." });

      dados.name = name;
      dados.slug = slug;
    }

    for (const campo of ["showOnSite", "showOnPdv", "showOnSeller"]) {
      if (req.body?.[campo] !== undefined) dados[campo] = Boolean(req.body[campo]);
    }

    if (req.body?.position !== undefined) {
      const posicao = Number(req.body.position);
      if (Number.isFinite(posicao)) dados.position = Math.trunc(posicao);
    }

    const atualizado = await prisma.paymentMethod.update({ where: { id: metodo.id }, data: dados });

    await publishPaymentMethods();
    return res.json(mapMethod(atualizado));
  } catch (error) {
    console.error("Falha ao atualizar forma de pagamento:", error.message);
    return res.status(500).json({ message: "Nao foi possivel salvar a forma de pagamento." });
  }
});

router.delete("/:id", authMiddleware, permissionMiddleware("settings.manage"), async (req, res) => {
  try {
    const metodo = await prisma.paymentMethod.findUnique({ where: { id: req.params.id } });
    if (!metodo) return res.status(404).json({ message: "Forma de pagamento nao encontrada." });

    const total = await prisma.paymentMethod.count();
    if (total <= 1) {
      return res.status(400).json({ message: "Deixe ao menos uma forma de pagamento cadastrada." });
    }

    // Vendas antigas guardam o nome que estava valendo, entao remover daqui
    // nao mexe no historico
    await prisma.paymentMethod.delete({ where: { id: metodo.id } });

    await publishPaymentMethods();
    return res.status(204).send();
  } catch (error) {
    console.error("Falha ao remover forma de pagamento:", error.message);
    return res.status(500).json({ message: "Nao foi possivel remover a forma de pagamento." });
  }
});

module.exports = router;
module.exports.ensureDefaultMethods = ensureDefaultMethods;
