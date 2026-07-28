// Busca de NCM sobre a tabela oficial completa do Siscomex (Mercosul).
// A tabela em ../data/ncmTable.json e gerada a partir de
// https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json
// e contem todos os codigos de 8 digitos vigentes, com o contexto hierarquico
// (capitulo > posicao > subposicao) para enriquecer a busca por texto.
const path = require("path");

let table = null;

function loadTable() {
  if (table) return table;

  const raw = require(path.join(__dirname, "..", "data", "ncmTable.json"));
  table = raw.itens.map((item) => ({
    codigo: item.c,
    descricao: item.d,
    contexto: item.x,
    wordsDescricao: toWordSet(item.d),
    wordsContexto: toWordSet(item.x),
  }));

  return table;
}

function toWordSet(text) {
  return new Set(normalize(text).split(/[^a-z0-9]+/).filter(Boolean));
}

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

const STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "para", "com", "sem", "em", "e", "ou",
  "a", "o", "as", "os", "um", "uma", "uns", "umas", "no", "na", "nos", "nas", "por",
]);

// Sinonimos e nomes comerciais que nao aparecem na tabela oficial
const SYNONYMS = {
  stanley: "garrafas termicas",
  thermo: "garrafas termicas",
  termolar: "garrafas termicas",
  tumbler: "copos",
  caneca: "louca artigos uso domestico xicaras",
  xicara: "louca artigos uso domestico",
  cuia: "louca artigos uso domestico ceramica",
  chimarrao: "louca ceramica",
  bombilha: "artefatos uso domestico inoxidavel",
  chaveiro: "outras obras ferro aluminio",
  avental: "vestuario acessorios",
  necessaire: "bolsa toucador",
  mousepad: "borracha vulcanizada",
  squeeze: "garrafoes garrafas plasticos",
  ecobag: "sacos bolsas",
  moletom: "sueteres puloveres",
  bone: "bones chapeus",
  kit: "sortidos conjuntos",
  churrasco: "facas acougue cozinha talheres",
  churrasqueira: "aparelhos nao eletricos cozinhar",
  abridor: "ferramentas uso domestico",
  espeto: "talheres cozinha inoxidavel",
  pelucia: "brinquedos bonecos",
  caderno: "cadernos",
  agenda: "agendas cadernetas",
};

// Classificacoes consagradas para produtos comuns de personalizacao: quando a
// busca contem a frase, o codigo indicado vem em primeiro na lista.
const PHRASE_OVERRIDES = [
  { phrase: "copo termico", codigo: "96170010" },
  { phrase: "garrafa termica", codigo: "96170010" },
  { phrase: "chaveiro", codigo: "73269090" },
  { phrase: "cuia", codigo: "69120000" },
  { phrase: "bombilha", codigo: "73239300" },
  { phrase: "bomba de chimarrao", codigo: "73239300" },
  { phrase: "camiseta polo", codigo: "61051000" },
  { phrase: "camisa polo", codigo: "61051000" },
  { phrase: "mousepad", codigo: "40169990" },
  { phrase: "mouse pad", codigo: "40169990" },
];

function tokenizeQuery(query) {
  const normalized = normalize(query).replace(/[^a-z0-9\s-]/g, " ");
  const rawTokens = normalized.split(/\s+/).filter(Boolean);
  const expanded = [];

  for (const token of rawTokens) {
    if (STOPWORDS.has(token) || token.length < 3) continue;
    if (!expanded.includes(token)) expanded.push(token);

    const synonym = SYNONYMS[token];
    if (synonym) {
      for (const extra of synonym.split(/\s+/)) {
        if (!STOPWORDS.has(extra) && !expanded.includes(extra)) expanded.push(extra);
      }
    }
  }

  return expanded;
}

// Variantes singular/plural de um token (portugues simplificado)
function tokenVariants(token) {
  const variants = new Set([token, `${token}s`, `${token}es`]);
  if (token.endsWith("s") && token.length > 3) variants.add(token.slice(0, -1));
  if (token.endsWith("ao")) variants.add(`${token.slice(0, -2)}oes`);
  if (token.endsWith("oes")) variants.add(`${token.slice(0, -3)}ao`);
  if (token.endsWith("l") && token.length > 3) variants.add(`${token.slice(0, -1)}is`);
  if (token.endsWith("is") && token.length > 4) variants.add(`${token.slice(0, -2)}l`);
  return Array.from(variants);
}

// Um token "casa" com o texto se alguma variante for palavra inteira dele
// (evita ruido como "copo" dentro de "copolimeros").
function tokenMatches(token, wordSet) {
  return tokenVariants(token).some((variant) => wordSet.has(variant));
}

function suggestNcmByDescription(query, limit = 10) {
  const entries = loadTable();
  const tokens = tokenizeQuery(query);

  if (tokens.length === 0) return [];

  // Frequencia de cada token na tabela: tokens raros valem mais (ex.: "tabua"
  // pesa mais que "carne" na busca "tabua de carne").
  const weights = new Map();
  for (const token of tokens) {
    let count = 0;
    for (const entry of entries) {
      if (tokenMatches(token, entry.wordsDescricao) || tokenMatches(token, entry.wordsContexto)) count += 1;
    }
    weights.set(token, Math.log(entries.length / (count + 1)) + 1);
  }

  const scored = [];
  for (const entry of entries) {
    let score = 0;
    let matched = 0;

    for (const token of tokens) {
      const weight = weights.get(token);
      if (tokenMatches(token, entry.wordsDescricao)) {
        score += weight * 3;
        matched += 1;
      } else if (tokenMatches(token, entry.wordsContexto)) {
        score += weight;
        matched += 1;
      }
    }

    if (matched === 0) continue;

    // Cobertura da busca importa: quem casa todos os termos vem antes
    score *= matched / tokens.length;
    scored.push({ entry, score });
  }

  const isGeneric = (entry) => /^(outros?|outras?)$/i.test(entry.descricao.trim());
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      Number(isGeneric(a.entry)) - Number(isGeneric(b.entry)) ||
      a.entry.descricao.length - b.entry.descricao.length
  );

  // Frases consagradas vem na frente do ranking
  const normalizedQuery = normalize(query);
  const overrides = [];
  for (const { phrase, codigo } of PHRASE_OVERRIDES) {
    if (normalizedQuery.includes(phrase)) {
      const found = findNcmByCode(codigo);
      if (found && !overrides.some((item) => item.codigo === codigo)) {
        overrides.push({ ...found, confidence: "curated" });
      }
    }
  }

  const ranked = scored.map(({ entry }) => toSuggestion(entry)).filter((item) => !overrides.some((o) => o.codigo === item.codigo));

  return [...overrides, ...ranked].slice(0, limit);
}

function findNcmByCode(code) {
  const digits = String(code || "").replace(/\D/g, "");
  if (digits.length !== 8) return null;

  const entry = loadTable().find((item) => item.codigo === digits);
  return entry ? toSuggestion(entry, "validated") : null;
}

function searchNcmByCodePrefix(prefix, limit = 10) {
  const digits = String(prefix || "").replace(/\D/g, "");
  if (digits.length < 2) return [];

  const results = [];
  for (const entry of loadTable()) {
    if (entry.codigo.startsWith(digits)) {
      results.push(toSuggestion(entry));
      if (results.length >= limit) break;
    }
  }

  return results;
}

function toSuggestion(entry, confidence = "official") {
  return {
    codigo: entry.codigo,
    ncm: entry.codigo,
    code: entry.codigo,
    descricao: entry.descricao,
    description: entry.descricao,
    contexto: entry.contexto,
    confidence,
  };
}

module.exports = {
  suggestNcmByDescription,
  findNcmByCode,
  searchNcmByCodePrefix,
};
