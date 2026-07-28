// Atualiza a tabela oficial de NCM usada pela busca do cadastro de produtos.
//
// Uso:  node scripts/update-ncm-table.js
//
// Baixa a nomenclatura vigente do Portal Unico Siscomex e regenera
// src/data/ncmTable.json (apenas codigos completos de 8 digitos, com o
// contexto hierarquico usado na busca por texto). Rode quando houver
// atualizacao da tabela NCM (normalmente 1x por ano).
const fs = require("fs");
const path = require("path");

const SOURCE_URL = "https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json";
const OUTPUT_PATH = path.join(__dirname, "..", "src", "data", "ncmTable.json");

function digits(code) {
  return String(code || "").replace(/\D/g, "");
}

function cleanDescription(text) {
  return String(text || "")
    .replace(/^[-\s]+/, "")
    .replace(/\s+/g, " ")
    .replace(/[.:]\s*$/, "")
    .trim();
}

async function main() {
  console.log("Baixando tabela NCM de", SOURCE_URL);
  const response = await fetch(SOURCE_URL, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Falha ao baixar tabela NCM (HTTP ${response.status}).`);

  const raw = await response.json();
  const items = raw.Nomenclaturas;

  const byDigits = new Map();
  for (const item of items) {
    const d = digits(item.Codigo);
    if (!byDigits.has(d)) byDigits.set(d, []);
    byDigits.get(d).push(cleanDescription(item.Descricao));
  }

  const leaves = items.filter((item) => digits(item.Codigo).length === 8 && item.Codigo.includes("."));

  const seen = new Set();
  const output = [];
  for (const item of leaves) {
    const d = digits(item.Codigo);
    if (seen.has(d)) continue;
    seen.add(d);

    const own = cleanDescription(item.Descricao);
    const contextParts = [];
    for (let len = 2; len < 8; len++) {
      const found = byDigits.get(d.slice(0, len));
      if (found) {
        for (const desc of found) {
          if (desc && desc !== own && !contextParts.includes(desc)) contextParts.push(desc);
        }
      }
    }

    output.push({ c: d, d: own, x: contextParts.join(" > ") });
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(
    OUTPUT_PATH,
    JSON.stringify({ atualizadoEm: raw.Data_Ultima_Atualizacao_NCM, ato: raw.Ato, itens: output })
  );

  console.log(`Gerado ${OUTPUT_PATH} com ${output.length} codigos (${raw.Data_Ultima_Atualizacao_NCM}).`);
  console.log("Reinicie o back-end para carregar a nova tabela.");
}

main().catch((error) => {
  console.error("Erro ao atualizar tabela NCM:", error.message);
  process.exit(1);
});
