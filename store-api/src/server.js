const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
require("dotenv").config();

const catalogRoutes = require("./routes/catalogRoutes");
const orderRoutes = require("./routes/orderRoutes");
const artRoutes = require("./routes/artRoutes");

const app = express();

// Esta API e publica: ela enxerga apenas o banco da loja e nunca recebe
// credencial do sistema interno.
app.disable("x-powered-by");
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

// Protege contra varredura e abuso do checkout publico
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Muitas requisicoes. Tente novamente em instantes." },
  })
);

app.get("/health", (req, res) => res.json({ status: "ok", service: "store-api" }));

app.use("/catalog", catalogRoutes);
app.use("/orders", orderRoutes);

// Artes que o cliente envia junto do pedido. Ficam aqui so ate o sistema
// interno importar o pedido e leva-las para o armazenamento definitivo.
app.use("/artes", artRoutes);

app.use((error, req, res, next) => {
  console.error("[store-api]", error.message);
  return res.status(500).json({ message: "Erro interno na loja." });
});

const PORT = Number(process.env.PORT || 3334);

app.listen(PORT, () => {
  console.log(`store-api rodando na porta ${PORT}`);
  console.log(`Banco da loja: ${String(process.env.STORE_DATABASE_URL || "").replace(/:[^:@]*@/, ":****@")}`);
});
