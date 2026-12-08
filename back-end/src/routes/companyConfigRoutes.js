const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const { publishCompany } = require("../lib/publishCatalog");

const router = express.Router();

function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

function sanitize(config) {
  return {
    legalName: config?.legalName || "",
    tradeName: config?.tradeName || "",
    cnpj: config?.cnpj || "",
    stateRegistration: config?.stateRegistration || "",
    municipalRegistration: config?.municipalRegistration || "",
    email: config?.email || "",
    phone: config?.phone || "",
    cep: config?.cep || "",
    address: config?.address || "",
    number: config?.number || "",
    complement: config?.complement || "",
    district: config?.district || "",
    city: config?.city || "",
    uf: config?.uf || process.env.IBPT_COMPANY_UF || "",
    ibptToken: config?.ibptToken || process.env.IBPT_API_TOKEN || "",
    ibptApiBaseUrl: config?.ibptApiBaseUrl || process.env.IBPT_API_BASE_URL || "http://iws.ibpt.org.br",
    cosmosToken: config?.cosmosToken || process.env.COSMOS_API_TOKEN || "",
    cosmosApiBaseUrl: config?.cosmosApiBaseUrl || process.env.COSMOS_API_BASE_URL || "https://api.cosmos.bluesoft.com.br",
  };
}

/**
 * Identificacao da empresa, para quem precisa emitir comprovante.
 *
 * Separada da rota completa de proposito: aquela devolve tambem os tokens do
 * IBPT e do Cosmos, que sao credenciais e so o administrador ve. Aqui saem
 * apenas razao social, CNPJ e endereco - dados que a lei obriga a loja a
 * exibir no rodape do site, entao ja sao publicos.
 *
 * O vendedor externo precisa deles para o comprovante da venda na rua.
 */
router.get("/identificacao", authMiddleware, async (req, res) => {
  const config = await prisma.companyConfig.findFirst({ orderBy: { createdAt: "desc" } });

  return res.json({
    legalName: config?.legalName || "",
    tradeName: config?.tradeName || "",
    cnpj: config?.cnpj || "",
    stateRegistration: config?.stateRegistration || "",
    email: config?.email || "",
    phone: config?.phone || "",
    cep: config?.cep || "",
    address: config?.address || "",
    number: config?.number || "",
    complement: config?.complement || "",
    district: config?.district || "",
    city: config?.city || "",
    uf: config?.uf || "",
  });
});

router.get("/", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  const config = await prisma.companyConfig.findFirst({
    orderBy: { createdAt: "desc" },
  });

  return res.json(sanitize(config));
});

router.put("/", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const body = req.body;
    const cnpj = onlyDigits(body.cnpj);
    const cep = onlyDigits(body.cep);
    const uf = String(body.uf || "").trim().toUpperCase().slice(0, 2);
    const email = String(body.email || "").trim().toLowerCase();

    if (cnpj && cnpj.length !== 14) {
      return res.status(400).json({ message: "CNPJ deve conter 14 digitos." });
    }

    if (uf && uf.length !== 2) {
      return res.status(400).json({ message: "UF deve conter 2 letras." });
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: "Informe um email valido." });
    }

    const current = await prisma.companyConfig.findFirst({
      orderBy: { createdAt: "desc" },
    });

    const data = {
      legalName: String(body.legalName || "").trim(),
      tradeName: String(body.tradeName || "").trim(),
      cnpj,
      stateRegistration: String(body.stateRegistration || "").trim(),
      municipalRegistration: String(body.municipalRegistration || "").trim(),
      email,
      phone: onlyDigits(body.phone),
      cep,
      address: String(body.address || "").trim(),
      number: String(body.number || "").trim(),
      complement: String(body.complement || "").trim(),
      district: String(body.district || "").trim(),
      city: String(body.city || "").trim(),
      uf,
      ibptToken: String(body.ibptToken || "").trim(),
      ibptApiBaseUrl: String(body.ibptApiBaseUrl || "http://iws.ibpt.org.br").trim(),
      cosmosToken: String(body.cosmosToken || "").trim(),
      cosmosApiBaseUrl: String(body.cosmosApiBaseUrl || "https://api.cosmos.bluesoft.com.br").trim(),
    };

    const config = current
      ? await prisma.companyConfig.update({ where: { id: current.id }, data })
      : await prisma.companyConfig.create({ data });

    // Leva razao social, CNPJ e endereco para o banco da loja na hora. Sem
    // isto o rodape do site so mudaria na proxima republicacao do catalogo, e
    // os gateways de pagamento exigem o CNPJ visivel na loja.
    const publicado = await publishCompany();

    return res.json({
      message: publicado?.published
        ? "Informacoes da empresa salvas e publicadas no site."
        : "Informacoes da empresa salvas com sucesso.",
      config: sanitize(config),
      publicado: Boolean(publicado?.published),
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao salvar empresa." });
  }
});

module.exports = router;
