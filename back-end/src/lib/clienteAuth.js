// Identidade do cliente da loja.
//
// Separada da do painel de ponta a ponta. O operador e o cliente entram pelo
// mesmo servidor, e o que impede um token de cliente de virar acesso de
// operador nao e uma conferencia no meio do caminho - e a assinatura: as duas
// usam chaves diferentes, entao um token do cliente simplesmente nao verifica
// do outro lado, e vice-versa.
//
// A chave do cliente e derivada da JWT_SECRET, nao configurada a parte: o
// sistema precisa subir do zero so com o que ja esta no .env. Derivar tambem
// significa que trocar a JWT_SECRET desconecta todo mundo nos dois lados, que
// e exatamente o que se espera de uma troca de chave.

const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const prisma = require("./prisma");

const VALIDADE = process.env.CLIENTE_JWT_EXPIRES_IN || "30d";

function chave() {
  const base = process.env.JWT_SECRET;
  if (!base) throw new Error("JWT_SECRET nao configurada.");

  return crypto.createHmac("sha256", base).update("conta-do-cliente-da-loja").digest("hex");
}

function gerarToken(cliente) {
  return jwt.sign({ clienteId: cliente.id, tipo: "cliente" }, chave(), { expiresIn: VALIDADE });
}

/**
 * Senha minima: oito caracteres.
 *
 * Nao se exige simbolo nem maiuscula de proposito. Regra complicada leva a
 * senha curta com um "1!" no fim e anotada num papel; comprimento e o que
 * realmente dificulta.
 */
function senhaFraca(senha) {
  const texto = String(senha || "");

  if (texto.length < 8) return "A senha precisa ter ao menos 8 caracteres.";
  if (texto.length > 200) return "A senha e longa demais.";
  if (!/\D/.test(texto)) return "Use mais que numeros na senha.";

  return "";
}

const cifrar = (senha) => bcrypt.hash(String(senha), 12);
const confere = (senha, hash) => bcrypt.compare(String(senha || ""), String(hash || ""));

/**
 * Exige um cliente logado.
 *
 * Responde 401 sem dizer por que falhou: token vencido, assinado com a chave
 * do painel ou de uma conta apagada dao a mesma resposta. Quem esta tentando
 * adivinhar nao ganha dica nenhuma, e para quem e dono da conta a saida e a
 * mesma em todos os casos - entrar de novo.
 */
async function exigirCliente(req, res, next) {
  const cabecalho = String(req.headers.authorization || "");
  const token = cabecalho.startsWith("Bearer ") ? cabecalho.slice(7).trim() : "";

  if (!token) return res.status(401).json({ message: "Entre na sua conta para continuar." });

  let dados;
  try {
    dados = jwt.verify(token, chave());
  } catch {
    return res.status(401).json({ message: "Sua sessao expirou. Entre de novo." });
  }

  if (dados.tipo !== "cliente" || !dados.clienteId) {
    return res.status(401).json({ message: "Sua sessao expirou. Entre de novo." });
  }

  const cliente = await prisma.customer.findUnique({ where: { id: dados.clienteId } });

  // Conta sem senha e conta que nao existe mais dao no mesmo: a pessoa nao
  // entra. Um cadastro criado no PDV nunca vira sessao por acidente.
  if (!cliente || !cliente.passwordHash) {
    return res.status(401).json({ message: "Sua sessao expirou. Entre de novo." });
  }

  req.cliente = cliente;
  return next();
}

module.exports = { gerarToken, senhaFraca, cifrar, confere, exigirCliente };
