const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const { cancelInvoice, consultInvoice, emitInvoice } = require("../lib/focusNfe");

const router = express.Router();
const SUPPORTED_TYPES = ["nfe", "nfce", "nfse"];

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function decimalToNumber(value) {
  return value === null || value === undefined ? null : Number(value);
}

function normalizeType(value) {
  const type = String(value || "nfe").trim().toLowerCase();
  return SUPPORTED_TYPES.includes(type) ? type : null;
}

function pickFocusValue(data, keys) {
  for (const key of keys) {
    if (data?.[key] !== undefined && data?.[key] !== null && data?.[key] !== "") return data[key];
  }

  return null;
}

function invoiceDataFromFocus(type, reference, data, existing = {}) {
  const status = pickFocusValue(data, ["status"]) || existing.status || "processing";
  const total = pickFocusValue(data, ["valor_total", "valor_total_nota", "total"]);
  const issuedAt = parseDate(pickFocusValue(data, ["data_emissao", "dataEmissao"])) || existing.issuedAt || null;
  const authorizedAt = status === "autorizado" ? new Date() : existing.authorizedAt || null;
  const cancelledAt = status === "cancelado" ? new Date() : existing.cancelledAt || null;

  return {
    reference,
    type,
    status,
    number: String(pickFocusValue(data, ["numero", "numero_nfe", "numero_nfse"]) || existing.number || "") || null,
    series: String(pickFocusValue(data, ["serie", "serie_nfe", "serie_rps"]) || existing.series || "") || null,
    accessKey: pickFocusValue(data, ["chave_nfe", "chave_nfce", "chave"]) || existing.accessKey || null,
    issuerCnpj: pickFocusValue(data, ["cnpj_emitente", "cnpj_prestador"]) || existing.issuerCnpj || null,
    recipientName: pickFocusValue(data, ["nome_destinatario", "razao_social_tomador"]) || existing.recipientName || null,
    recipientDocument: pickFocusValue(data, ["cnpj_destinatario", "cpf_destinatario", "cnpj_tomador", "cpf_tomador"]) || existing.recipientDocument || null,
    total: total !== null && Number.isFinite(Number(total)) ? Number(total) : existing.total || null,
    issuedAt,
    authorizedAt,
    cancelledAt,
    danfeUrl: pickFocusValue(data, ["caminho_danfe", "caminho_danfce", "url_danfe"]) || existing.danfeUrl || null,
    xmlUrl: pickFocusValue(data, ["caminho_xml_nota_fiscal", "caminho_xml", "url_xml"]) || existing.xmlUrl || null,
    focusResponse: data,
  };
}

function mapInvoice(invoice) {
  return {
    ...invoice,
    total: decimalToNumber(invoice.total),
  };
}

async function upsertInvoiceFromFocus(type, reference, data, extra = {}) {
  const existing = await prisma.invoice.findUnique({ where: { reference } });
  const normalizedData = invoiceDataFromFocus(type, reference, data, existing || {});

  return prisma.invoice.upsert({
    where: { reference },
    update: {
      ...normalizedData,
      ...extra,
    },
    create: {
      ...normalizedData,
      ...extra,
    },
  });
}

router.get("/", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  const invoices = await prisma.invoice.findMany({
    orderBy: { createdAt: "desc" },
  });

  return res.json(invoices.map(mapInvoice));
});

router.post("/:type", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const type = normalizeType(req.params.type);
    const reference = String(req.query.ref || req.body.reference || req.body.ref || "").trim();
    const payload = req.body.payload || req.body.data || req.body;

    if (!type) return res.status(400).json({ message: "Tipo de nota fiscal invalido." });
    if (!reference) return res.status(400).json({ message: "Informe uma referencia unica para a nota fiscal." });

    const focusResponse = await emitInvoice(type, reference, payload, {
      completa: req.query.completa === "1" || req.body.completa === true,
      forma_emissao: req.query.forma_emissao || req.body.forma_emissao,
    });
    const invoice = await upsertInvoiceFromFocus(type, reference, focusResponse, {
      createdById: req.user.supportMaster ? null : req.user.id,
      orderId: req.body.orderId || null,
    });

    return res.status(201).json(mapInvoice(invoice));
  } catch (error) {
    console.error(error);
    return res.status(error.statusCode || 500).json({
      message: error.message || "Erro interno ao emitir nota fiscal.",
      details: error.data,
    });
  }
});

router.post("/sync/:type/:reference", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const type = normalizeType(req.params.type);
    const reference = String(req.params.reference || "").trim();

    if (!type) return res.status(400).json({ message: "Tipo de nota fiscal invalido." });
    if (!reference) return res.status(400).json({ message: "Informe a referencia da nota fiscal." });

    const focusResponse = await consultInvoice(type, reference, { completa: req.query.completa === "1" });
    const invoice = await upsertInvoiceFromFocus(type, reference, focusResponse);

    return res.json(mapInvoice(invoice));
  } catch (error) {
    console.error(error);
    return res.status(error.statusCode || 500).json({
      message: error.message || "Erro interno ao consultar nota fiscal.",
      details: error.data,
    });
  }
});

router.post("/:id/refresh", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  try {
    const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
    if (!invoice) return res.status(404).json({ message: "Nota fiscal nao encontrada." });

    const focusResponse = await consultInvoice(invoice.type, invoice.reference, { completa: req.query.completa === "1" });
    const updated = await upsertInvoiceFromFocus(invoice.type, invoice.reference, focusResponse);

    return res.json(mapInvoice(updated));
  } catch (error) {
    console.error(error);
    return res.status(error.statusCode || 500).json({
      message: error.message || "Erro interno ao atualizar nota fiscal.",
      details: error.data,
    });
  }
});

router.delete("/:id", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  try {
    const justificativa = String(req.body.justificativa || "").trim();
    if (justificativa.length < 15 || justificativa.length > 255) {
      return res.status(400).json({ message: "A justificativa deve conter de 15 a 255 caracteres." });
    }

    const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
    if (!invoice) return res.status(404).json({ message: "Nota fiscal nao encontrada." });

    const focusResponse = await cancelInvoice(invoice.type, invoice.reference, justificativa);
    const updated = await upsertInvoiceFromFocus(invoice.type, invoice.reference, focusResponse, {
      status: "cancelado",
      cancelledAt: new Date(),
    });

    return res.json(mapInvoice(updated));
  } catch (error) {
    console.error(error);
    return res.status(error.statusCode || 500).json({
      message: error.message || "Erro interno ao cancelar nota fiscal.",
      details: error.data,
    });
  }
});

module.exports = router;
