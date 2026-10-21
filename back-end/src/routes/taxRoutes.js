const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const supportMiddleware = require("../middlewares/supportMiddleware");

const router = express.Router();

const SCOPES = ["all", "category", "ncm", "origin"];
const REGIMES = ["simples", "presumido", "real"];

function mapTaxRule(rule) {
  return { ...rule, rate: Number(rule.rate) };
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// Normaliza o corpo vindo da tela e devolve { data } ou { error }
function parseTaxRule(body) {
  const name = String(body?.name || "").trim();
  if (name.length < 2) return { error: "Informe o nome do imposto." };

  const rate = Number(body?.rate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    return { error: "A aliquota deve ser um numero entre 0 e 100." };
  }

  const scope = SCOPES.includes(body?.scope) ? body.scope : "all";
  let scopeValue = String(body?.scopeValue || "").trim();

  if (scope === "all") {
    scopeValue = "";
  } else if (!scopeValue) {
    const quais = { category: "a categoria", ncm: "o NCM", origin: "a origem" };
    return { error: `Informe ${quais[scope]} que recebe este imposto.` };
  }

  if (scope === "ncm") {
    scopeValue = scopeValue.replace(/\D/g, "").slice(0, 8);
    if (!scopeValue) return { error: "O NCM da abrangencia deve conter numeros." };
  }

  const validFrom = parseDate(body?.validFrom);
  const validUntil = parseDate(body?.validUntil);

  if (validFrom && validUntil && validUntil < validFrom) {
    return { error: "A data final da vigencia nao pode ser anterior a inicial." };
  }

  return {
    data: {
      name,
      acronym: String(body?.acronym || "").trim().toUpperCase().slice(0, 12),
      rate,
      scope,
      scopeValue,
      isActive: body?.isActive === undefined ? true : Boolean(body.isActive),
      validFrom,
      validUntil,
      notes: String(body?.notes || "").trim(),
      position: Number.isFinite(Number(body?.position)) ? Math.trunc(Number(body.position)) : 0,
    },
  };
}

router.use(authMiddleware, supportMiddleware);

router.get("/rules", async (req, res) => {
  const rules = await prisma.taxRule.findMany({
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });

  return res.json(rules.map(mapTaxRule));
});

router.post("/rules", async (req, res) => {
  try {
    const { data, error } = parseTaxRule(req.body);
    if (error) return res.status(400).json({ message: error });

    const rule = await prisma.taxRule.create({ data });
    return res.status(201).json(mapTaxRule(rule));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao criar o imposto." });
  }
});

router.put("/rules/:id", async (req, res) => {
  try {
    const existing = await prisma.taxRule.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Imposto nao encontrado." });

    const { data, error } = parseTaxRule(req.body);
    if (error) return res.status(400).json({ message: error });

    const rule = await prisma.taxRule.update({ where: { id: req.params.id }, data });
    return res.json(mapTaxRule(rule));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao atualizar o imposto." });
  }
});

router.delete("/rules/:id", async (req, res) => {
  try {
    const existing = await prisma.taxRule.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ message: "Imposto nao encontrado." });

    await prisma.taxRule.delete({ where: { id: req.params.id } });
    return res.json({ message: "Imposto removido.", id: req.params.id });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao remover o imposto." });
  }
});

// Parametros gerais: um unico registro, criado na primeira leitura
router.get("/settings", async (req, res) => {
  let settings = await prisma.taxSettings.findFirst({ orderBy: { createdAt: "asc" } });
  if (!settings) settings = await prisma.taxSettings.create({ data: {} });

  return res.json(settings);
});

router.put("/settings", async (req, res) => {
  try {
    const regime = REGIMES.includes(req.body?.regime) ? req.body.regime : "simples";
    const data = {
      regime,
      defaultCst: String(req.body?.defaultCst || "").replace(/\D/g, "").slice(0, 3),
      defaultCsosn: String(req.body?.defaultCsosn || "").replace(/\D/g, "").slice(0, 4),
      notes: String(req.body?.notes || "").trim(),
    };

    const existing = await prisma.taxSettings.findFirst({ orderBy: { createdAt: "asc" } });
    const settings = existing
      ? await prisma.taxSettings.update({ where: { id: existing.id }, data })
      : await prisma.taxSettings.create({ data });

    return res.json(settings);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao salvar os parametros fiscais." });
  }
});

module.exports = router;
