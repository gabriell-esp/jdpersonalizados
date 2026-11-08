const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");

// O .env deste servico manda, mesmo que o ambiente ja traga a variavel.
//
// Sem `override`, o que foi herdado de quem iniciou o processo vence o
// arquivo. Foi assim que esta API subiu na porta do back-end e o back-end
// nunca mais conseguiu subir: quem iniciou a atualizacao repassou o proprio
// ambiente - com PORT=3333 - para todos os servicos, e o PORT=3334 daqui nao
// teve como se impor.
require("dotenv").config({ override: true });

// --- Ambiente contaminado --------------------------------------------------
//
// Esta API e a exposta na internet e enxerga apenas o banco da loja. Credencial
// do sistema interno nao tem o que fazer aqui, e a separacao dos bancos existe
// justamente para isso. Se mesmo assim chegou - alguem repassando ambiente
// adiante -, some com ela antes que qualquer linha de codigo rode.
//
// Descarta, nao recusa subir: a loja parar de vender por causa disto seria
// trocar um problema por um pior. Nada aqui usa estas variaveis.
const CREDENCIAIS_DE_FORA = [
  "DATABASE_URL",
  "JWT_SECRET",
  "INTEGRATIONS_SECRET",
  "SUPPORT_MASTER_PASSWORD_HASH",
  "SUPPORT_MASTER_USERNAME",
];

const contaminadas = CREDENCIAIS_DE_FORA.filter((nome) => process.env[nome]);

if (contaminadas.length > 0) {
  for (const nome of contaminadas) delete process.env[nome];

  console.error(
    `[store-api] ambiente contaminado: ${contaminadas.join(", ")} chegaram do sistema interno ` +
      "e foram descartadas. Confira quem iniciou este processo - nada daqui deveria ve-las.",
  );
}

const catalogRoutes = require("./routes/catalogRoutes");
const orderRoutes = require("./routes/orderRoutes");
const cartRoutes = require("./routes/cartRoutes");
const artRoutes = require("./routes/artRoutes");

const app = express();

// Esta API e publica: ela enxerga apenas o banco da loja e nunca recebe
// credencial do sistema interno.
app.disable("x-powered-by");

// Esta API nunca e exposta direto: na frente dela ficam o servidor do site e,
// em producao, o Nginx. Sem dizer isso ao Express, o limite de taxa veria
// todos os visitantes como um so - o proxy - e um unico cliente ativo
// derrubaria a loja inteira.
//
// O numero e de quantos saltos confiar: um, o servidor do site, que e o unico
// que fala com esta API. E ele quem apura o IP do visitante e o repassa,
// sobrescrevendo o que o visitante tenha mandado - por isso nao adianta
// inventar um IP aqui para fugir do limite de taxa.
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS || 1));

app.use(helmet());
app.use(express.json({ limit: "1mb" }));

const allowedOrigins = String(process.env.STORE_ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Sem Origin: chamadas servidor-a-servidor (o proxy do site)
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Origem nao autorizada."));
    },
  })
);

// Fora do limite: e por aqui que se pergunta se a loja esta de pe, e nao faz
// sentido a resposta ser "muitas requisicoes".
app.get("/health", (req, res) => res.json({ status: "ok", service: "store-api" }));

// Protege contra varredura e abuso do checkout publico.
//
// O teto e por visitante, e precisa caber uma pessoa navegando de verdade:
// abrir a loja ja sao sete pedidos, e um escritorio inteiro pode chegar pelo
// mesmo IP. Checkout e envio de arte tem limites proprios, bem mais apertados,
// nas rotas deles.
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: Number(process.env.RATE_LIMIT_PER_MINUTE || 300),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Muitas requisicoes. Tente novamente em instantes." },
  })
);

app.use("/catalog", catalogRoutes);
app.use("/orders", orderRoutes);

// Carrinho deixado para tras no checkout. So guarda o que a pessoa
// digitou e so com o consentimento dela; quem manda o lembrete e o
// sistema interno, lendo este banco.
app.use("/cart", cartRoutes);

// Artes que o cliente envia junto do pedido. Ficam aqui so ate o sistema
// interno importar o pedido e leva-las para o armazenamento definitivo.
app.use("/artes", artRoutes);

app.use((error, req, res, next) => {
  console.error("[store-api]", error.message);
  return res.status(500).json({ message: "Erro interno na loja." });
});

const PORT = Number(process.env.PORT || 3334);

// Fila de conexoes esperando para serem aceitas. O padrao do Node sao 511, e
// num pico de gente abrindo a loja junto ela estoura - o visitante leva uma
// conexao recusada, que nem chega a virar pedido nem aparece em log.
const FILA_DE_CONEXOES = Number(process.env.BACKLOG || 4096);

const servidor = app.listen(PORT, "0.0.0.0", FILA_DE_CONEXOES, () => {
  console.log(`store-api rodando na porta ${PORT}`);
  console.log(`Banco da loja: ${String(process.env.STORE_DATABASE_URL || "").replace(/:[^:@]*@/, ":****@")}`);
});

// Porta ocupada ja custou horas de procura uma vez. O recado diz o comando.
servidor.on("error", (erro) => {
  if (erro.code === "EADDRINUSE") {
    console.error(
      `A porta ${PORT} ja esta ocupada por outro processo.\n` +
        `  Veja quem e:  ss -ltnp | grep ':${PORT}'`,
    );
  } else {
    console.error(`Erro ao iniciar a store-api na porta ${PORT}:`, erro.message);
  }

  process.exit(1);
});
