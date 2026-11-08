// Conta do cliente da loja.
//
// Esta e a unica parte do sistema interno que gente de fora usa sem ser
// funcionario, entao as regras sao outras:
//
//   - a sessao e assinada com uma chave propria (lib/clienteAuth), entao um
//     token daqui nunca abre o painel;
//   - a rota responde sempre a mesma coisa quando o email nao existe, para
//     nao virar uma lista de quem e cliente da loja;
//   - toda escrita so alcanca a propria ficha: o id vem do token, nunca da
//     requisicao.
//
// Por que mora no sistema interno e nao na store-api: o cadastro do cliente ja
// existe aqui, e e o mesmo que o PDV usa. Duas fichas - uma do balcao, outra
// do site - significaria o cliente comprando na loja e nao encontrando a
// compra na propria conta. O que atravessa para o lado exposto continua sendo
// nada: a loja so repassa estas chamadas, como ja faz com o frete.

const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");

const prisma = require("../lib/prisma");
const { storeDb } = require("../lib/storeDb");
const { normalizeCustomerDocument, onlyDigits } = require("../lib/documents");
const { cifrar, confere, exigirCliente, gerarToken, senhaFraca } = require("../lib/clienteAuth");
const { linkDeRastreio } = require("../lib/rastreio");
const { sendEmail, recuperacaoDeSenhaDoCliente } = require("../lib/mailer");

const router = express.Router();

const VALIDADE_DO_LINK_MINUTOS = 60;

const hashDoToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const emailValido = (valor) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor);

/**
 * Endereco publico da loja, para o link do email de recuperacao.
 *
 * Nunca sai do que o visitante mandou: um "esqueci a senha" com Host forjado
 * mandaria o cliente para um site clonado com um token valido na mao.
 */
function enderecoDaLoja() {
  const configurado = String(process.env.LOJA_URL || "").trim();
  if (configurado) return configurado.replace(/\/$/, "");

  const painel = String(process.env.DASHBOARD_URL || "").trim();
  const permitidas = String(process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  return (permitidas.find((origem) => origem !== painel) || "http://localhost:3000").replace(/\/$/, "");
}

/** O que o site pode ver da propria conta. Nunca o hash da senha. */
function mapConta(cliente) {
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
    marketingOptIn: cliente.marketingOptIn,
    criadaEm: cliente.createdAt,
  };
}

/** Campos que o proprio cliente edita. Documento e senha ficam de fora. */
function camposDaConta(corpo) {
  const dados = {};
  const texto = (valor, limite) => String(valor ?? "").trim().slice(0, limite);

  if (corpo.name !== undefined) dados.name = texto(corpo.name, 120);
  if (corpo.phone !== undefined) dados.phone = texto(corpo.phone, 30);
  if (corpo.cep !== undefined) dados.cep = onlyDigits(corpo.cep).slice(0, 8);
  if (corpo.address !== undefined) dados.address = texto(corpo.address, 160);
  if (corpo.number !== undefined) dados.number = texto(corpo.number, 20);
  if (corpo.complement !== undefined) dados.complement = texto(corpo.complement, 80);
  if (corpo.district !== undefined) dados.district = texto(corpo.district, 80);
  if (corpo.city !== undefined) dados.city = texto(corpo.city, 80);
  if (corpo.uf !== undefined) dados.uf = texto(corpo.uf, 2).toUpperCase();
  if (corpo.marketingOptIn !== undefined) dados.marketingOptIn = Boolean(corpo.marketingOptIn);

  return dados;
}

/**
 * Limite apertado nas portas de entrada.
 *
 * Cadastro, login e "esqueci a senha" sao as unicas rotas do sistema onde
 * qualquer um na internet pode bater a vontade. Sem teto, dao uma lista de
 * clientes (pelo documento) e uma tentativa de senha atras da outra.
 */
const limiteDeEntrada = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.CONTA_LIMITE_POR_QUARTO_DE_HORA || 20),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Muitas tentativas. Espere alguns minutos e tente de novo." },
});

// ------------------------------------------------------------------ cadastro

router.post("/cadastro", limiteDeEntrada, async (req, res) => {
  try {
    const corpo = req.body || {};
    const tipo = String(corpo.type || "cpf").toLowerCase() === "cnpj" ? "cnpj" : "cpf";

    const documento = normalizeCustomerDocument(tipo, corpo.document);
    if (!documento.ok) return res.status(400).json({ message: documento.message });
    if (!documento.document) return res.status(400).json({ message: "Informe seu CPF ou CNPJ." });

    const email = String(corpo.email || "").trim().toLowerCase().slice(0, 160);
    if (!emailValido(email)) return res.status(400).json({ message: "Informe um email valido." });

    const nome = String(corpo.name || "").trim().slice(0, 120);
    if (nome.length < 3) return res.status(400).json({ message: "Informe seu nome completo." });

    const reclamacao = senhaFraca(corpo.password);
    if (reclamacao) return res.status(400).json({ message: reclamacao });

    if (!corpo.aceitouTermos) {
      return res.status(400).json({ message: "E preciso aceitar os termos e a politica de privacidade." });
    }

    // O email ja e conta de outra pessoa? Barra aqui. O indice do banco
    // tambem cobre isso, mas numa base que ja tenha repetidos antigos ele
    // pode nao existir - ver a migracao conta_do_cliente.
    const comEsseEmail = await prisma.customer.findFirst({
      where: { email, passwordHash: { not: "" }, document: { not: documento.document } },
    });

    if (comEsseEmail) {
      return res.status(409).json({ message: "Ja existe uma conta com este email. Entre com ele ou use outro." });
    }

    const existente = await prisma.customer.findUnique({ where: { document: documento.document } });

    // Documento ja com senha: e conta, nao cadastro novo. Nao se diz "ja
    // existe conta para este CPF" para quem nao provou ser o dono - isso
    // transformaria a tela em consulta de CPF. A mensagem serve para os dois
    // casos: quem e dono sabe o que fazer, quem esta tentando nao descobre
    // nada.
    if (existente?.passwordHash) {
      return res.status(409).json({ message: "Nao foi possivel criar a conta com estes dados. Tente entrar." });
    }

    const dados = {
      ...camposDaConta(corpo),
      name: nome,
      email,
      passwordHash: await cifrar(corpo.password),
      termsAcceptedAt: new Date(),
      lastLoginAt: new Date(),
    };

    // Cadastro que ja existe sem senha ganha a senha: e a mesma pessoa que
    // comprou no balcao. Por isso o upsert pelo documento, e nao um create.
    const cliente = await prisma.customer.upsert({
      where: { document: documento.document },
      update: dados,
      create: { ...dados, type: documento.type, document: documento.document, source: "site" },
    });

    return res.status(201).json({ token: gerarToken(cliente), cliente: mapConta(cliente) });
  } catch (error) {
    console.error("Falha ao criar conta de cliente:", error.message);
    return res.status(500).json({ message: "Nao foi possivel criar sua conta agora." });
  }
});

// --------------------------------------------------------------------- login

router.post("/entrar", limiteDeEntrada, async (req, res) => {
  const recusa = { message: "Email, documento ou senha incorretos." };

  try {
    const identificacao = String(req.body?.identificacao || "").trim().toLowerCase();
    const senha = String(req.body?.password || "");

    if (!identificacao || !senha) return res.status(400).json({ message: "Informe seus dados de acesso." });

    const digitos = onlyDigits(identificacao);
    let cliente = null;

    // Da para entrar pelo email ou pelo documento: quem comprou no balcao
    // lembra do CPF, nem sempre de qual email deixou.
    if (digitos.length === 11 || digitos.length === 14) {
      const documento = normalizeCustomerDocument(digitos.length === 14 ? "cnpj" : "cpf", digitos);
      if (documento.ok && documento.document) {
        cliente = await prisma.customer.findUnique({ where: { document: documento.document } });
      }
    }

    if (!cliente) {
      cliente = await prisma.customer.findFirst({ where: { email: identificacao, passwordHash: { not: "" } } });
    }

    if (!cliente?.passwordHash) return res.status(401).json(recusa);
    if (!(await confere(senha, cliente.passwordHash))) return res.status(401).json(recusa);

    await prisma.customer.update({ where: { id: cliente.id }, data: { lastLoginAt: new Date() } });

    return res.json({ token: gerarToken(cliente), cliente: mapConta(cliente) });
  } catch (error) {
    console.error("Falha no login do cliente:", error.message);
    return res.status(500).json({ message: "Nao foi possivel entrar agora." });
  }
});

// ----------------------------------------------------------------- a propria

router.get("/eu", exigirCliente, (req, res) => res.json(mapConta(req.cliente)));

router.put("/eu", exigirCliente, async (req, res) => {
  try {
    const dados = camposDaConta(req.body || {});

    if (dados.name !== undefined && dados.name.length < 3) {
      return res.status(400).json({ message: "Informe seu nome completo." });
    }

    const atualizado = await prisma.customer.update({ where: { id: req.cliente.id }, data: dados });

    return res.json(mapConta(atualizado));
  } catch (error) {
    console.error("Falha ao atualizar conta:", error.message);
    return res.status(500).json({ message: "Nao foi possivel salvar seus dados." });
  }
});

/** Trocar a senha estando dentro: pede a atual, como em qualquer loja seria. */
router.put("/senha", exigirCliente, async (req, res) => {
  try {
    const atual = String(req.body?.atual || "");
    const nova = String(req.body?.nova || "");

    if (!(await confere(atual, req.cliente.passwordHash))) {
      return res.status(400).json({ message: "A senha atual nao confere." });
    }

    const reclamacao = senhaFraca(nova);
    if (reclamacao) return res.status(400).json({ message: reclamacao });

    await prisma.customer.update({
      where: { id: req.cliente.id },
      data: { passwordHash: await cifrar(nova) },
    });

    // Links de recuperacao pendentes morrem junto: trocou a senha, nada do
    // que foi pedido antes deveria continuar valendo.
    await prisma.customerPasswordReset.updateMany({
      where: { customerId: req.cliente.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    return res.json({ message: "Senha alterada." });
  } catch (error) {
    console.error("Falha ao trocar a senha do cliente:", error.message);
    return res.status(500).json({ message: "Nao foi possivel trocar a senha." });
  }
});

// -------------------------------------------------------- esqueci minha senha

router.post("/recuperar", limiteDeEntrada, async (req, res) => {
  // Mesma resposta sempre: dizer "este email nao existe" entregaria, de
  // graca, quem e cliente da loja e quem nao e.
  const mesmaResposta = {
    message: "Se o email estiver cadastrado, enviaremos as instrucoes em instantes.",
  };

  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!emailValido(email)) return res.status(400).json({ message: "Informe um email valido." });

    const cliente = await prisma.customer.findFirst({ where: { email, passwordHash: { not: "" } } });
    if (!cliente) return res.json(mesmaResposta);

    await prisma.customerPasswordReset.updateMany({
      where: { customerId: cliente.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    const token = crypto.randomBytes(32).toString("hex");

    await prisma.customerPasswordReset.create({
      data: {
        customerId: cliente.id,
        tokenHash: hashDoToken(token),
        expiresAt: new Date(Date.now() + VALIDADE_DO_LINK_MINUTOS * 60 * 1000),
      },
    });

    const link = `${enderecoDaLoja()}/minha-conta?redefinir=${token}`;
    const envio = await sendEmail({
      to: cliente.email,
      subject: "Redefinicao de senha",
      html: recuperacaoDeSenhaDoCliente(cliente.name, link, VALIDADE_DO_LINK_MINUTOS),
    });

    // Sem SMTP o link NAO volta na resposta, ao contrario do painel: ali quem
    // pede e o suporte, autenticado; aqui e qualquer um na internet, e
    // devolver o link seria entregar a conta a quem digitou o email alheio.
    if (!envio.sent) {
      console.error(`[conta] recuperacao de ${cliente.email} nao saiu: ${envio.reason}`);
    }

    return res.json(mesmaResposta);
  } catch (error) {
    console.error("Falha ao pedir recuperacao de senha:", error.message);
    return res.json(mesmaResposta);
  }
});

router.post("/redefinir", limiteDeEntrada, async (req, res) => {
  try {
    const token = String(req.body?.token || "").trim();
    const nova = String(req.body?.senha || "");

    if (!token) return res.status(400).json({ message: "Link invalido." });

    const reclamacao = senhaFraca(nova);
    if (reclamacao) return res.status(400).json({ message: reclamacao });

    const pedido = await prisma.customerPasswordReset.findUnique({
      where: { tokenHash: hashDoToken(token) },
      include: { customer: true },
    });

    if (!pedido || pedido.usedAt || pedido.expiresAt < new Date()) {
      return res.status(400).json({ message: "Este link expirou ou ja foi usado. Peca outro." });
    }

    await prisma.$transaction([
      prisma.customer.update({
        where: { id: pedido.customerId },
        data: { passwordHash: await cifrar(nova), lastLoginAt: new Date() },
      }),
      prisma.customerPasswordReset.update({ where: { id: pedido.id }, data: { usedAt: new Date() } }),
    ]);

    const cliente = await prisma.customer.findUnique({ where: { id: pedido.customerId } });

    return res.json({ token: gerarToken(cliente), cliente: mapConta(cliente) });
  } catch (error) {
    console.error("Falha ao redefinir senha:", error.message);
    return res.status(500).json({ message: "Nao foi possivel redefinir a senha." });
  }
});

// ------------------------------------------------------------- meus pedidos

/**
 * O historico vem dos dois lados: o que a pessoa comprou no site e o que ela
 * comprou no balcao.
 *
 * Sao bancos diferentes - a loja tem os pedidos dela, o sistema interno tem
 * as vendas do PDV - e quem junta e este servidor, que e o unico que enxerga
 * os dois. Para o cliente e uma lista so, que e o que faz sentido para ele.
 *
 * O que amarra as duas pontas e o documento, nunca o que vem na requisicao: o
 * documento sai do token.
 */
router.get("/pedidos", exigirCliente, async (req, res) => {
  const documento = req.cliente.document;
  const digitos = onlyDigits(documento);

  const resumoDosItens = (itens) =>
    (Array.isArray(itens) ? itens : []).map((item) => ({
      name: String(item?.name || ""),
      quantity: Number(item?.quantity || 0),
      lineTotal: Number(item?.lineTotal || 0),
      variantLabel: String(item?.variantLabel || ""),
      personalization: String(item?.personalization || ""),
    }));

  try {
    const doPdv = await prisma.order.findMany({
      where: { customerDocument: documento },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    let daLoja = [];
    const loja = storeDb();

    if (loja && digitos) {
      // O documento e gravado formatado num lado e as vezes so em digitos no
      // outro: procura pelos dois.
      daLoja = await loja.storeOrder.findMany({
        where: { OR: [{ document: documento }, { document: digitos }] },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
    }

    const pedidos = [
      ...daLoja.map((pedido) => ({
        id: pedido.id,
        referencia: pedido.reference,
        origem: "site",
        criadoEm: pedido.createdAt,
        total: Number(pedido.total),
        situacao: pedido.status,
        pagamento: pedido.paymentStatus,
        pagoEm: pedido.paidAt,
        rastreio: pedido.trackingCode || "",
        // Pagina publica do Melhor Rastreio: nao precisa de token nem de
        // conta, e ela mesma reconhece a transportadora pelo codigo.
        linkDeRastreio: linkDeRastreio(pedido.trackingCode),
        transportadora: pedido.shippingCompany || "",
        servico: pedido.shippingService || "",
        prazoEmDias: pedido.shippingDeadline,
        itens: resumoDosItens(pedido.items),
      })),
      ...doPdv.map((pedido) => ({
        id: pedido.id,
        referencia: pedido.id.slice(0, 8).toUpperCase(),
        origem: pedido.channel === "direct" ? "loja" : "site",
        criadoEm: pedido.createdAt,
        total: Number(pedido.total),
        situacao: pedido.status,
        pagamento: "",
        pagoEm: null,
        rastreio: "",
        linkDeRastreio: "",
        transportadora: "",
        servico: "",
        prazoEmDias: null,
        itens: resumoDosItens(pedido.items),
      })),
    ].sort((a, b) => new Date(b.criadoEm).getTime() - new Date(a.criadoEm).getTime());

    return res.json(pedidos);
  } catch (error) {
    console.error("Falha ao listar pedidos do cliente:", error.message);
    return res.status(500).json({ message: "Nao foi possivel carregar seus pedidos." });
  }
});

module.exports = router;
