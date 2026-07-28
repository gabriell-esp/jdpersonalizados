const prisma = require("./prisma");

function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

function normalizeBaseUrl(value) {
  return String(value || "https://api.cosmos.bluesoft.com.br").replace(/\/+$/, "");
}

async function getCosmosConfig() {
  const companyConfig = await prisma.companyConfig.findFirst({
    orderBy: { createdAt: "desc" },
  });

  return {
    token: companyConfig?.cosmosToken || process.env.COSMOS_API_TOKEN || "",
    baseUrl: normalizeBaseUrl(companyConfig?.cosmosApiBaseUrl || process.env.COSMOS_API_BASE_URL),
    userAgent: process.env.COSMOS_USER_AGENT || "JDPersonalizacoes",
  };
}

function extractCest(products) {
  if (!Array.isArray(products)) return null;

  for (const product of products) {
    const rawCode = product?.cest?.code || product?.cest?.codigo || product?.cest_code || product?.cest;
    const code = onlyDigits(rawCode).slice(0, 7);

    if (code.length === 7) {
      return {
        code,
        description: product?.cest?.description || product?.cest?.descricao || "",
        productDescription: product?.description || product?.descricao || "",
        raw: product?.cest || null,
      };
    }
  }

  return null;
}

async function fetchCosmosCestByNcm(ncm) {
  const normalizedNcm = onlyDigits(ncm);

  if (normalizedNcm.length !== 8) {
    return { skipped: true, reason: "NCM invalido para consulta Cosmos." };
  }

  const config = await getCosmosConfig();

  if (!config.token) {
    return { skipped: true, reason: "Token da Cosmos nao configurado." };
  }

  const url = `${config.baseUrl}/ncms/${normalizedNcm}/products.json`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      "X-Cosmos-Token": config.token,
      "User-Agent": config.userAgent,
      "Content-Type": "application/json",
    },
    // A consulta CEST roda durante o salvamento; limite curto para nao travar o cadastro.
    signal: AbortSignal.timeout(5000),
  });

  const parsed = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(parsed?.message || parsed?.error || `Erro Cosmos ${response.status}`);
  }

  const cest = extractCest(parsed?.products || parsed);

  if (!cest) {
    return { skipped: true, reason: "Nenhum CEST encontrado na Cosmos para este NCM." };
  }

  return {
    skipped: false,
    data: {
      ncm: normalizedNcm,
      cest: cest.code,
      cestDescription: cest.description,
      productDescription: cest.productDescription,
      source: "Bluesoft Cosmos",
    },
  };
}

module.exports = {
  fetchCosmosCestByNcm,
};
