// Ponte do WhatsApp.
//
// Um servico pequeno, so para o Chromium do WPPConnect nao morar dentro da
// API. Escuta apenas em 127.0.0.1: quem fala com ele e a API interna, da
// mesma maquina. Nada disto fica exposto na internet, e mesmo assim toda
// rota pede o token - um processo qualquer no servidor nao manda mensagem
// em nome da loja so por estar do lado de dentro.

const path = require("path");
const dotenv = require("dotenv");

// override: o ambiente de quem iniciou o processo nao manda no .env deste
// servico. Ja aconteceu neste projeto de um PORT herdado subir dois servicos
// na mesma porta.
dotenv.config({ path: path.resolve(__dirname, "..", ".env"), override: true });

const express = require("express");
const sessao = require("./sessao");

const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));

const TOKEN = String(process.env.WHATSAPP_TOKEN || "").trim();

if (!TOKEN) {
  console.error("[whatsapp] WHATSAPP_TOKEN vazio no .env. O servico nao sobe sem ele.");
  process.exit(1);
}

/** Comparacao em tempo constante, para o token nao vazar pelo relogio. */
function tokenConfere(recebido) {
  const crypto = require("crypto");
  const a = Buffer.from(String(recebido || ""));
  const b = Buffer.from(TOKEN);

  if (a.length !== b.length) return false;

  return crypto.timingSafeEqual(a, b);
}

app.get("/health", (req, res) => res.json({ status: "ok", service: "jd-whatsapp" }));

app.use((req, res, next) => {
  const cabecalho = String(req.headers.authorization || "");
  const recebido = cabecalho.startsWith("Bearer ") ? cabecalho.slice(7) : "";

  if (!tokenConfere(recebido)) return res.status(401).json({ message: "Token invalido." });

  return next();
});

app.get("/status", (req, res) => {
  return res.json({ ...sessao.estado(), temSessaoGravada: sessao.temSessaoGravada() });
});

/**
 * Comeca a conexao e responde na hora.
 *
 * Nao espera o QR code aparecer de proposito: subir o Chromium leva dezenas
 * de segundos e uma requisicao pendurada todo esse tempo morre no caminho.
 * A tela pergunta o status a cada par de segundos ate o codigo surgir.
 */
app.post("/conectar", async (req, res) => {
  const estado = await sessao.conectar();
  return res.json(estado);
});

app.post("/desconectar", async (req, res) => {
  const estado = await sessao.desconectar({ esquecer: req.body?.esquecer !== false });
  return res.json(estado);
});

app.post("/enviar", async (req, res) => {
  try {
    const resultado = await sessao.enviar(req.body?.telefone, req.body?.texto);
    return res.json({ enviado: true, ...resultado });
  } catch (falha) {
    return res.status(400).json({ enviado: false, message: falha.message });
  }
});

app.use((erro, req, res, next) => {
  console.error("[whatsapp] erro:", erro.message);
  return res.status(500).json({ message: "Erro interno na ponte do WhatsApp." });
});

const PORTA = Number(process.env.WHATSAPP_PORT || 3335);

const servidor = app.listen(PORTA, "127.0.0.1", () => {
  console.log(`[whatsapp] ponte no ar em 127.0.0.1:${PORTA}`);

  // Tinha sessao gravada? Reconecta sozinho. Depois de um reinicio do
  // servidor, ninguem deveria precisar ler o QR code de novo.
  if (sessao.temSessaoGravada()) {
    console.log("[whatsapp] sessao gravada encontrada: reconectando.");
    sessao.conectar().catch((falha) => console.error("[whatsapp] reconexao falhou:", falha.message));
  }
});

// Fechar o navegador junto. Um Chromium orfao fica comendo memoria do
// servidor ate alguem reparar nele.
for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, () => {
    servidor.close();
    sessao.desconectar({ esquecer: false }).finally(() => process.exit(0));
  });
}
