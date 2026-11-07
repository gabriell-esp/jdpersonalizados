const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const { normalizeCustomerDocument, onlyDigits } = require("../lib/documents");
const { consultarCnpj } = require("../lib/cnpj");

const router = express.Router();

function mapCustomer(cliente) {
  return {
    id: cliente.id,
    type: cliente.type,
    document: cliente.document,
    name: cliente.name,
    legalName: cliente.legalName,
    email: cliente.email,
    phone: cliente.phone,
    cep: cliente.cep,
    address: cliente.address,
    number: cliente.number,
    complement: cliente.complement,
    district: cliente.district,
    city: cliente.city,
    uf: cliente.uf,
    notes: cliente.notes,
    source: cliente.source,
    // Se a pessoa criou senha e entra sozinha no site. Vai o fato, nunca o
    // hash: quem opera o painel nao tem por que ver nem o formato da senha.
    temConta: Boolean(cliente.passwordHash),
    ultimoAcesso: cliente.lastLoginAt,
    aceitouMarketing: cliente.marketingOptIn,
    createdAt: cliente.createdAt,
    updatedAt: cliente.updatedAt,
  };
}

/** Campos de endereco e contato, limpos e no tamanho que o banco aceita. */
function camposEditaveis(corpo) {
  const dados = {};
  const texto = (valor, limite) => String(valor ?? "").trim().slice(0, limite);

  if (corpo.name !== undefined) dados.name = texto(corpo.name, 120);
  if (corpo.legalName !== undefined) dados.legalName = texto(corpo.legalName, 160);
  if (corpo.email !== undefined) dados.email = texto(corpo.email, 160).toLowerCase();
  if (corpo.phone !== undefined) dados.phone = texto(corpo.phone, 30);
  if (corpo.cep !== undefined) dados.cep = onlyDigits(corpo.cep).slice(0, 8);
  if (corpo.address !== undefined) dados.address = texto(corpo.address, 160);
  if (corpo.number !== undefined) dados.number = texto(corpo.number, 20);
  if (corpo.complement !== undefined) dados.complement = texto(corpo.complement, 80);
  if (corpo.district !== undefined) dados.district = texto(corpo.district, 80);
  if (corpo.city !== undefined) dados.city = texto(corpo.city, 80);
  if (corpo.uf !== undefined) dados.uf = texto(corpo.uf, 2).toUpperCase();
  if (corpo.notes !== undefined) dados.notes = texto(corpo.notes, 500);

  return dados;
}

/**
 * Busca para o PDV.
 *
 * Um campo so, que aceita o documento, o telefone ou o nome - e o que o
 * vendedor tem em maos quando o cliente esta na frente dele.
 */
router.get("/", authMiddleware, permissionMiddleware("sales.create"), async (req, res) => {
  try {
    const termo = String(req.query.busca || "").trim();
    const digitos = onlyDigits(termo);

    const where = termo
      ? {
          OR: [
            { name: { contains: termo, mode: "insensitive" } },
            { legalName: { contains: termo, mode: "insensitive" } },
            { email: { contains: termo, mode: "insensitive" } },
            ...(digitos.length >= 3
              ? [{ document: { contains: digitos } }, { phone: { contains: digitos } }]
              : []),
          ],
        }
      : {};

    const clientes = await prisma.customer.findMany({
      where,
      orderBy: { name: "asc" },
      take: Math.min(Number(req.query.limite) || 20, 100),
    });

    return res.json(clientes.map(mapCustomer));
  } catch (error) {
    console.error("Falha ao buscar clientes:", error.message);
    return res.status(500).json({ message: "Nao foi possivel buscar os clientes." });
  }
});

/** Procura pelo documento exato: e o que o PDV chama ao sair do campo. */
router.get("/documento/:documento", authMiddleware, permissionMiddleware("sales.create"), async (req, res) => {
  try {
    const digitos = onlyDigits(req.params.documento);
    if (digitos.length < 11) return res.status(400).json({ message: "Documento incompleto." });

    const tipo = digitos.length > 11 ? "cnpj" : "cpf";
    const normalizado = normalizeCustomerDocument(tipo, digitos);
    if (!normalizado.ok) return res.status(400).json({ message: normalizado.message });

    const cliente = await prisma.customer.findUnique({ where: { document: normalizado.document } });
    if (!cliente) return res.status(404).json({ message: "Cliente ainda nao cadastrado." });

    return res.json(mapCustomer(cliente));
  } catch (error) {
    console.error("Falha ao buscar cliente por documento:", error.message);
    return res.status(500).json({ message: "Nao foi possivel buscar o cliente." });
  }
});

/**
 * Consulta de CNPJ na base publica da Receita.
 *
 * Nao grava nada: devolve os dados prontos para o formulario, e quem salva e
 * o vendedor depois de conferir. Se a empresa ja estiver cadastrada aqui,
 * devolve o cadastro local, que pode ter correcoes feitas a mao.
 */
router.get("/cnpj/:cnpj", authMiddleware, permissionMiddleware("sales.create"), async (req, res) => {
  const consulta = await consultarCnpj(req.params.cnpj);

  if (!consulta.ok) {
    return res.status(consulta.status).json({ message: consulta.message });
  }

  const jaCadastrado = await prisma.customer.findUnique({
    where: { document: consulta.cliente.document },
  });

  return res.json({
    cliente: jaCadastrado ? mapCustomer(jaCadastrado) : consulta.cliente,
    jaCadastrado: Boolean(jaCadastrado),
    situacao: consulta.situacao,
    atividade: consulta.atividade,
  });
});

/** Cria ou atualiza pelo documento: o PDV salva sem precisar saber qual e o caso. */
router.post("/", authMiddleware, permissionMiddleware("sales.create"), async (req, res) => {
  try {
    const corpo = req.body || {};
    const tipo = String(corpo.type || "cpf").toLowerCase() === "cnpj" ? "cnpj" : "cpf";

    const documento = normalizeCustomerDocument(tipo, corpo.document);
    if (!documento.ok) return res.status(400).json({ message: documento.message });
    if (!documento.document) return res.status(400).json({ message: "Informe o CPF ou CNPJ do cliente." });

    const dados = camposEditaveis(corpo);
    if (!dados.name || dados.name.length < 3) {
      return res.status(400).json({ message: "Informe o nome do cliente." });
    }

    const cliente = await prisma.customer.upsert({
      where: { document: documento.document },
      update: dados,
      create: {
        ...dados,
        type: documento.type,
        document: documento.document,
        source: String(corpo.source || "manual"),
      },
    });

    return res.status(201).json(mapCustomer(cliente));
  } catch (error) {
    console.error("Falha ao salvar cliente:", error.message);
    return res.status(500).json({ message: "Nao foi possivel salvar o cliente." });
  }
});

router.put("/:id", authMiddleware, permissionMiddleware("sales.create"), async (req, res) => {
  try {
    const cliente = await prisma.customer.findUnique({ where: { id: req.params.id } });
    if (!cliente) return res.status(404).json({ message: "Cliente nao encontrado." });

    const atualizado = await prisma.customer.update({
      where: { id: cliente.id },
      data: camposEditaveis(req.body || {}),
    });

    return res.json(mapCustomer(atualizado));
  } catch (error) {
    console.error("Falha ao atualizar cliente:", error.message);
    return res.status(500).json({ message: "Nao foi possivel atualizar o cliente." });
  }
});

/** Remover cliente mexe em dado pessoal: so quem administra a loja faz isso. */
router.delete("/:id", authMiddleware, permissionMiddleware("users.manage"), async (req, res) => {
  try {
    const cliente = await prisma.customer.findUnique({ where: { id: req.params.id } });
    if (!cliente) return res.status(404).json({ message: "Cliente nao encontrado." });

    // As vendas guardam nome e documento do cliente na epoca, entao o
    // historico fiscal nao se perde
    await prisma.customer.delete({ where: { id: cliente.id } });
    return res.status(204).send();
  } catch (error) {
    console.error("Falha ao remover cliente:", error.message);
    return res.status(500).json({ message: "Nao foi possivel remover o cliente." });
  }
});

module.exports = router;
