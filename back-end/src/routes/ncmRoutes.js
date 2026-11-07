const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const { fetchCosmosCestByNcm } = require("../lib/cosmos");
const { fetchIbptProductTax } = require("../lib/ibpt");
const { suggestNcmByDescription, findNcmByCode, searchNcmByCodePrefix } = require("../lib/ncmSuggestions");

const router = express.Router();

router.get("/search", (req, res) => {
  const query = String(req.query.q || "").trim();

  if (query.length < 2) {
    return res.json([]);
  }

  // Busca inteiramente local, sobre a tabela oficial do Siscomex.
  const numericQuery = query.replace(/\D/g, "");
  const isNumericQuery = numericQuery.length >= 2 && /^[\d\s.,-]+$/.test(query);

  if (isNumericQuery) {
    if (numericQuery.length === 8) {
      const exact = findNcmByCode(numericQuery);
      return res.json(exact ? [exact] : []);
    }

    return res.json(searchNcmByCodePrefix(numericQuery));
  }

  return res.json(suggestNcmByDescription(query));
});

// Exigem login: cada chamada destas e uma consulta PAGA ao IBPT e a Cosmos,
// feita com o token da loja. Abertas, qualquer um na internet queimava a cota
// da empresa so repetindo o pedido. A busca de NCM acima continua aberta - e
// tabela local do Siscomex, nao custa nada e nao revela nada da loja.
router.get("/product-tax", authMiddleware, async (req, res) => {
  try {
    const result = await fetchIbptProductTax({
      ncm: req.query.ncm,
      description: req.query.description,
      unit: req.query.unit,
      salePrice: req.query.value,
      gtin: req.query.gtin,
    });

    if (result.skipped) {
      return res.status(400).json({ message: result.reason });
    }

    return res.json(result.data);
  } catch (error) {
    console.error("Erro ao consultar produto IBPT.", error);
    return res.status(502).json({ message: error.message || "Erro ao consultar API IBPT." });
  }
});

router.get("/cest", authMiddleware, async (req, res) => {
  try {
    const result = await fetchCosmosCestByNcm(req.query.ncm);

    if (result.skipped) {
      return res.status(404).json({ message: result.reason });
    }

    return res.json(result.data);
  } catch (error) {
    console.error("Erro ao consultar CEST na Cosmos.", error);
    return res.status(502).json({ message: error.message || "Erro ao consultar API Cosmos." });
  }
});

module.exports = router;
