const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

// O .env deste servico manda, mesmo que o ambiente ja traga a variavel. Sem
// `override`, o que foi herdado de quem iniciou o processo vence o arquivo -
// e um servico rodando com a configuracao de outro e exatamente o tipo de
// problema que leva horas para ser achado.
require("dotenv").config({ override: true });

const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const productRoutes = require("./routes/productRoutes");
const orderRoutes = require("./routes/orderRoutes");
const invoiceRoutes = require("./routes/invoiceRoutes");
const emailConfigRoutes = require("./routes/emailConfigRoutes");
const ncmRoutes = require("./routes/ncmRoutes");
const marketingConfigRoutes = require("./routes/marketingConfigRoutes");
const companyConfigRoutes = require("./routes/companyConfigRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const taxRoutes = require("./routes/taxRoutes");
const roleRoutes = require("./routes/roleRoutes");
const customerRoutes = require("./routes/customerRoutes");
const paymentMethodRoutes = require("./routes/paymentMethodRoutes");
const storeConfigRoutes = require("./routes/storeConfigRoutes");
const storeAppearanceRoutes = require("./routes/storeAppearanceRoutes");
const sellerRoutes = require("./routes/sellerRoutes");
const integrationRoutes = require("./routes/integrationRoutes");
const systemRoutes = require("./routes/systemRoutes");
const shippingRoutes = require("./routes/shippingRoutes");
const freteRoutes = require("./routes/freteRoutes");
const pagamentoRoutes = require("./routes/pagamentoRoutes");
const webhookRoutes = require("./routes/webhookRoutes");
const storageRoutes = require("./routes/storageRoutes");
const whatsappRoutes = require("./routes/whatsappRoutes");
const contaRoutes = require("./routes/contaRoutes");
const { atualizarRastreios } = require("./lib/rastreio");
const { enviarLembretes } = require("./lib/recuperacaoDeVenda");
const cartRecoveryRoutes = require("./routes/cartRecoveryRoutes");
const promotionRoutes = require("./routes/promotionRoutes");
const { vigiarCalendario } = require("./lib/promocoes");
const { publishAll } = require("./lib/publishCatalog");
const { processInvoices, processPendingOrders } = require("./services/orderFlow");
const { enderecoRemoto, iniciarWorker: iniciarFilaDeArquivos } = require("./lib/uploadQueue");

const app = express();
const isProduction = process.env.NODE_ENV === "production";

// --- Checagens de arranque -------------------------------------------------
// Falhar aqui e melhor do que subir em producao com a chave de exemplo.
const INSECURE_JWT_SECRET = "minha_chave_super_secreta_trocar_depois";

if (!process.env.JWT_SECRET) {
  console.error("JWT_SECRET nao configurado. Defina um valor forte no .env.");
  process.exit(1);
}

if (isProduction && process.env.JWT_SECRET === INSECURE_JWT_SECRET) {
  console.error(
    "JWT_SECRET ainda e o valor de exemplo. Gere outro antes de subir:\n" +
      "  node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
  );
  process.exit(1);
}

if (process.env.JWT_SECRET === INSECURE_JWT_SECRET) {
  console.warn("[aviso] JWT_SECRET e o valor de exemplo. Troque antes de colocar no ar.");
}

// Sem chave propria, as credenciais das integracoes sao cifradas com o
// JWT_SECRET. Isso amarra duas coisas que nao tem nada a ver uma com a outra:
// trocar o JWT_SECRET - que e so uma troca de sessao - tornaria ilegiveis, de
// uma vez e em silencio, o token do Asaas, os do Melhor Envio e as senhas de
// e-mail. Quem descobriria seria o cliente, na hora de pagar.
if (!process.env.INTEGRATIONS_SECRET) {
  console.warn(
    "[aviso] INTEGRATIONS_SECRET vazio: as credenciais das integracoes estao cifradas com o JWT_SECRET.\n" +
      "        Defina uma chave propria antes de trocar o JWT_SECRET, ou elas se perdem junto.\n" +
      "        Para trocar sem perder nada: back-end/scripts/trocar-chave-das-credenciais.js",
  );
}

// --- Seguranca basica ------------------------------------------------------
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

// Em producao, so as origens declaradas conversam com esta API
const allowedOrigins = String(process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Origem nao autorizada."));
    },
  })
);

app.use(express.json({ limit: "2mb" }));

// Login e aceite de convite sao os alvos de forca bruta
app.use(
  ["/auth/login", "/auth/invite"],
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Muitas tentativas. Aguarde alguns minutos e tente novamente." },
  })
);

app.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Muitas requisicoes. Tente novamente em instantes." },
  })
);

app.use("/uploads", express.static(path.join(process.cwd(), "uploads"), { maxAge: "7d" }));

/**
 * Arquivo que ja nao esta mais aqui.
 *
 * Quando o envio ao servidor de arquivos falha, a imagem fica no disco da VPS
 * e o endereco gravado no produto e o local. Se a fila conseguir enviar
 * depois, o arquivo sai daqui - e e este encaminhamento que faz o endereco
 * antigo continuar valendo, sem precisar reescrever nada no banco.
 *
 * 302 e nao 301: o endereco publico do servidor de arquivos pode mudar, e um
 * 301 ficaria guardado para sempre no navegador do cliente.
 */
app.use("/uploads", async (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();

  try {
    const destino = await enderecoRemoto(req.originalUrl.split("?")[0]);
    if (!destino) return next();

    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.redirect(302, destino);
  } catch {
    return next();
  }
});

app.get("/health", (req, res) => res.json({ status: "ok", service: "jd-interno" }));

app.use("/auth", authRoutes);
app.use("/users", userRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/ncm", ncmRoutes);
app.use("/api/marketing-config", marketingConfigRoutes);
app.use("/api/company-config", companyConfigRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/payment-methods", paymentMethodRoutes);
app.use("/api/store-config", storeConfigRoutes);
app.use("/api/store-appearance", storeAppearanceRoutes);
app.use("/api/seller", sellerRoutes);
app.use("/api/taxes", taxRoutes);
app.use("/api/integrations", integrationRoutes);

// Promocoes da loja. Mexe no preco que o cliente paga, entao e area de
// quem administra a loja - a permissao e checada dentro da rota.
app.use("/api/promotions", promotionRoutes);

// Carrinhos deixados para tras e o lembrete que sai deles.
app.use("/api/cart-recovery", cartRecoveryRoutes);

// Controle dos arquivos a caminho do servidor de arquivos. Area do suporte,
// checada dentro da rota.
app.use("/api/storage", storageRoutes);

// Atualizacao do sistema pelo Git. Area do suporte, checada dentro da rota.
app.use("/api/system", systemRoutes);

// Frete e etiquetas. O callback do OAuth mora aqui e e publico de proposito.
app.use("/api/shipping", shippingRoutes);

// Conexao do WhatsApp (QR code) e envio de mensagem. Area do administrador:
// o celular pareado e o da loja, e o pareamento se refaz com frequencia.
app.use("/api/whatsapp", whatsappRoutes);

// Cotacao de frete da loja. Publica de proposito: o token do Melhor Envio
// mora aqui e nao atravessa para o lado exposto. Tem limite proprio, mais
// apertado, porque cada cotacao e uma chamada paga a um terceiro.
app.use("/frete", freteRoutes);

// Pagamento do pedido da loja. Publica pelo mesmo motivo do frete: as
// credenciais da Cielo e da Asaas moram aqui, cifradas, e nao atravessam.
// Quem pede prova ser dono do pedido com referencia + telefone, o mesmo par
// do acompanhamento. Limites proprios ficam dentro do arquivo.
app.use("/pagamento", pagamentoRoutes);

// Conta do cliente da loja. Publica como o frete, e pelo mesmo motivo: o
// cadastro do cliente mora deste lado, e e o mesmo que o PDV usa - duas
// fichas fariam quem compra no balcao nao achar a compra na propria conta.
//
// A sessao daqui e assinada com uma chave propria, derivada da JWT_SECRET:
// token de cliente nao abre o painel, e token de operador nao abre conta de
// cliente. Cada rota de entrada tem limite proprio, dentro do arquivo.
app.use("/conta", contaRoutes);
app.use("/webhooks", webhookRoutes);
app.use("/email-config", emailConfigRoutes);

// Erro inesperado nunca devolve pilha para o cliente
app.use((error, req, res, next) => {
  console.error("[erro]", error.message);
  return res.status(500).json({ message: "Erro interno no servidor." });
});

const PORT = process.env.PORT || 3333;

// Mesma fila de conexoes dos demais. Aqui tambem passam as imagens enquanto
// elas nao migraram para o servidor de arquivos, e uma vitrine cheia pede
// varias de uma vez.
const servidor = app.listen(PORT, "0.0.0.0", Number(process.env.BACKLOG || 4096), () => {
  console.log(`Servidor interno rodando na porta ${PORT}`);
  console.log(`Loja: ${process.env.STORE_DATABASE_URL ? "banco separado configurado" : "nao configurada"}`);

  // O sistema interno puxa os pedidos novos da loja para criar a cobranca.
  // A loja nunca precisa alcancar daqui para dentro.
  if (process.env.STORE_DATABASE_URL) {
    const intervalo = Number(process.env.ORDER_WORKER_SECONDS || 30) * 1000;

    const rodar = () => {
      processPendingOrders().catch((error) =>
        console.error("[pedidos] falha ao processar fila da loja:", error.message)
      );
    };

    rodar();
    setInterval(rodar, intervalo).unref();
    console.log(`Fila de pedidos da loja: a cada ${intervalo / 1000}s`);
  }

  // Nota fiscal: consulta as que estao na SEFAZ (e manda o e-mail quando
  // autorizam) e tenta de novo as vendas pagas que ficaram sem nota.
  if (process.env.STORE_DATABASE_URL) {
    const minutos = Number(process.env.NOTAS_MINUTOS || 5);

    const olharNotas = () => {
      processInvoices().catch((erro) => console.error("[notas] falha no vigia:", erro.message));
    };

    olharNotas();
    setInterval(olharNotas, minutos * 60 * 1000).unref();
    console.log(`Notas fiscais: a cada ${minutos}min`);
  }

  // Lembrete de carrinho abandonado. A fila e pequena e a conversa e com
  // gente: rodar de cinco em cinco minutos ja da a precisao que a espera
  // configurada pelo lojista precisa.
  if (process.env.STORE_DATABASE_URL) {
    const minutos = Number(process.env.RECUPERACAO_MINUTOS || 5);

    const olharCarrinhos = () => {
      enviarLembretes().catch((erro) =>
        console.error("[recuperacao] falha ao enviar lembretes:", erro.message),
      );
    };

    setInterval(olharCarrinhos, minutos * 60 * 1000).unref();
    console.log(`Recuperacao de venda: a cada ${minutos}min`);
  }

  // Promocao marcada para comecar amanha precisa chegar a loja amanha.
  // Salvar republica na hora; o calendario vira sozinho depois, e sem
  // este vigia a oferta ficaria so no painel.
  if (process.env.STORE_DATABASE_URL) {
    const minutos = Number(process.env.PROMOCOES_MINUTOS || 5);

    const olharPromocoes = () => {
      vigiarCalendario(publishAll).catch((erro) =>
        console.error("[promocoes] falha no vigia:", erro.message),
      );
    };

    olharPromocoes();
    setInterval(olharPromocoes, minutos * 60 * 1000).unref();
    console.log(`Calendario das promocoes: a cada ${minutos}min`);
  }

  // Onde esta a encomenda. O cliente ve isso na conta dele, e quem
  // responde e o Melhor Envio - uma chamada paga a terceiro, entao a
  // cadencia e lenta de proposito: encomenda nao muda de cidade a cada
  // trinta segundos. So pergunta pelo que ainda pode mudar.
  if (process.env.STORE_DATABASE_URL) {
    const minutos = Number(process.env.RASTREIO_MINUTOS || 30);

    const olharRastreios = () => {
      atualizarRastreios().catch((erro) =>
        console.error("[rastreio] falha ao atualizar:", erro.message),
      );
    };

    setInterval(olharRastreios, minutos * 60 * 1000).unref();
    console.log(`Rastreio dos envios: a cada ${minutos}min`);
  }

  // Imagem que nao conseguiu subir para o servidor de arquivos fica no disco
  // e e tentada de novo aqui, de tempo em tempo, ate conseguir.
  console.log(`Fila do servidor de arquivos: a cada ${iniciarFilaDeArquivos()}s`);
});

/**
 * Nao subiu. O recado precisa dizer o que fazer, nao so o que houve.
 *
 * "address already in use" ja custou horas de procura uma vez: outro servico
 * estava nesta porta e este aqui ficava reiniciando em silencio. Quem le o
 * log as duas da manha merece o comando pronto.
 */
servidor.on("error", (erro) => {
  if (erro.code === "EADDRINUSE") {
    console.error(
      `A porta ${PORT} ja esta ocupada por outro processo.\n` +
        "  Veja quem e:  ss -ltnp | grep ':" + PORT + "'\n" +
        "  Se for outro servico do JD rodando na porta errada, o .env dele esta sendo\n" +
        "  vencido por uma variavel herdada de quem o iniciou.",
    );
  } else {
    console.error(`Erro ao iniciar servidor na porta ${PORT}:`, erro.message);
  }

  process.exit(1);
});
