const DEFAULT_BASE_URL = "https://apidoni.ibpt.org.br";
// Hosts antigos da API IBPT que sairam do ar; configuracoes salvas com eles
// sao redirecionadas automaticamente para o host atual.
const LEGACY_HOSTS = ["iws.ibpt.org.br"];
const prisma = require("./prisma");

function normalizeBaseUrl(value) {
  const raw = String(value || "").trim().replace(/\/+$/, "");
  if (!raw) return DEFAULT_BASE_URL;
  if (LEGACY_HOSTS.some((host) => raw.includes(host))) return DEFAULT_BASE_URL;
  return raw;
}

function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

function parseNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const normalized = typeof value === "string" ? value.replace(",", ".") : value;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

function parseDate(value) {
  if (!value) return null;

  const text = String(value).trim();
  const brDate = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

  if (brDate) {
    const [, day, month, year] = brDate;
    return new Date(`${year}-${month}-${day}T00:00:00.000Z`);
  }

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function normalizeIbptProduct(data) {
  return {
    ibptNationalTax: parseNumber(data.Nacional ?? data.nacional),
    ibptImportedTax: parseNumber(data.Importado ?? data.importado),
    ibptStateTax: parseNumber(data.Estadual ?? data.estadual),
    ibptMunicipalTax: parseNumber(data.Municipal ?? data.municipal),
    ibptSource: data.Fonte ?? data.fonte ?? "IBPT",
    ibptVersion: data.Versao ?? data.versao ?? null,
    ibptValidFrom: parseDate(data.VigenciaInicio ?? data.vigenciaInicio),
    ibptValidUntil: parseDate(data.VigenciaFim ?? data.vigenciaFim),
    ibptFetchedAt: new Date(),
    ibptRaw: data,
  };
}

async function fetchIbptProductTax({ ncm, description, unit, salePrice, gtin }) {
  const companyConfig = await prisma.companyConfig.findFirst({
    orderBy: { createdAt: "desc" },
  });
  const token = companyConfig?.ibptToken || process.env.IBPT_API_TOKEN;
  const cnpj = onlyDigits(companyConfig?.cnpj || process.env.IBPT_COMPANY_CNPJ);
  const uf = String(companyConfig?.uf || process.env.IBPT_COMPANY_UF || "").trim().toUpperCase();

  if (!token || !cnpj || !uf) {
    return {
      data: null,
      skipped: true,
      reason: "IBPT_API_TOKEN, IBPT_COMPANY_CNPJ e IBPT_COMPANY_UF devem estar configurados.",
    };
  }

  const baseUrl = normalizeBaseUrl(companyConfig?.ibptApiBaseUrl || process.env.IBPT_API_BASE_URL);
  const params = new URLSearchParams({
    token,
    cnpj,
    codigo: onlyDigits(ncm),
    uf,
    ex: "0",
    descricao: description || "Produto",
    unidadeMedida: unit || "UN",
    valor: Number(salePrice || 0).toFixed(2),
    gtin: onlyDigits(gtin) || "SEM GTIN",
  });

  const response = await fetch(`${baseUrl}/api/v1/produtos?${params.toString()}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(30000),
  });

  const responseText = await response.text();
  let parsed = null;
  try {
    parsed = responseText ? JSON.parse(responseText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const message = parsed?.Message || parsed?.message || `Nao foi possivel consultar a API De Olho no Imposto (HTTP ${response.status}).`;
    throw new Error(message);
  }

  const data = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!data) {
    throw new Error("A API De Olho no Imposto nao retornou dados para este NCM.");
  }

  return {
    data: normalizeIbptProduct(data),
    skipped: false,
  };
}

module.exports = {
  fetchIbptProductTax,
  normalizeIbptProduct,
};
