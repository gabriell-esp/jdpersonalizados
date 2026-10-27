// Consulta publica de CNPJ.
//
// Os dados vem da BrasilAPI, que serve a base aberta da Receita Federal. A
// consulta sai do servidor, e nao do navegador, por dois motivos: evita o
// bloqueio de origem cruzada e mantem um unico lugar para trocar de provedor
// se este sair do ar.

const { onlyDigits, isValidCnpj, formatCnpj } = require("./documents");

const BASE = process.env.CNPJ_API_URL || "https://brasilapi.com.br/api/cnpj/v1";
const TEMPO_LIMITE = Number(process.env.CNPJ_API_TIMEOUT_MS || 8000);

/** Primeiro telefone utilizavel que a Receita tem no cadastro. */
function primeiroTelefone(dados) {
  const lista = [dados?.ddd_telefone_1, dados?.ddd_telefone_2]
    .map((valor) => onlyDigits(valor))
    .filter((valor) => valor.length >= 10);

  return lista[0] || "";
}

/** Nome que o cliente usa no dia a dia, com a razao social como reserva. */
function nomeUsual(dados) {
  const fantasia = String(dados?.nome_fantasia || "").trim();
  const razao = String(dados?.razao_social || "").trim();
  return fantasia || razao;
}

async function consultarCnpj(valorBruto) {
  const digitos = onlyDigits(valorBruto);

  if (!isValidCnpj(digitos)) {
    return { ok: false, status: 400, message: "CNPJ invalido. Confira os numeros digitados." };
  }

  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), TEMPO_LIMITE);

  try {
    // O User-Agent e obrigatorio: sem ele a BrasilAPI devolve 403
    const resposta = await fetch(`${BASE}/${digitos}`, {
      signal: controle.signal,
      headers: {
        accept: "application/json",
        "user-agent": "JDPersonalizacoes/1.0 (+consulta de cadastro para emissao de nota)",
      },
    });

    if (resposta.status === 404) {
      return { ok: false, status: 404, message: "CNPJ nao encontrado na base da Receita." };
    }

    if (!resposta.ok) {
      return {
        ok: false,
        status: 502,
        message: "A consulta de CNPJ nao respondeu. Preencha os dados a mao e tente de novo depois.",
      };
    }

    const dados = await resposta.json();

    return {
      ok: true,
      cliente: {
        type: "cnpj",
        document: formatCnpj(digitos),
        name: nomeUsual(dados),
        legalName: String(dados?.razao_social || "").trim(),
        email: String(dados?.email || "").trim().toLowerCase(),
        phone: primeiroTelefone(dados),
        cep: onlyDigits(dados?.cep),
        address: String(dados?.logradouro || "").trim(),
        number: String(dados?.numero || "").trim(),
        complement: String(dados?.complemento || "").trim(),
        district: String(dados?.bairro || "").trim(),
        city: String(dados?.municipio || "").trim(),
        uf: String(dados?.uf || "").trim().toUpperCase(),
        source: "cnpj",
      },
      // O lojista precisa saber se a empresa esta ativa antes de faturar
      situacao: String(dados?.descricao_situacao_cadastral || "").trim(),
      atividade: String(dados?.cnae_fiscal_descricao || "").trim(),
    };
  } catch (error) {
    if (error.name === "AbortError") {
      return { ok: false, status: 504, message: "A consulta de CNPJ demorou demais. Tente de novo." };
    }

    console.error("Falha na consulta de CNPJ:", error.message);
    return { ok: false, status: 502, message: "Nao foi possivel consultar o CNPJ agora." };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { consultarCnpj };
