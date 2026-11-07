// Conversa com a ponte do WhatsApp (projeto `whatsapp/`, PM2 jd-whatsapp).
//
// A ponte roda num processo proprio porque carrega um Chromium inteiro. Daqui
// so saem chamadas HTTP para 127.0.0.1 - nada que o WPPConnect faca derruba a
// API, e a API nunca fica esperando um navegador subir.
//
// Toda chamada tem tempo limite. Uma ponte travada nao pode travar o painel
// junto: o pior que acontece aqui e a tela dizer que nao conseguiu falar com
// o servico do WhatsApp.

const ENDERECO = (process.env.WHATSAPP_URL || "http://127.0.0.1:3335").replace(/\/$/, "");
const TOKEN = String(process.env.WHATSAPP_TOKEN || "").trim();

/** Sem token no .env, o recurso simplesmente nao existe para o painel. */
function configurado() {
  return Boolean(TOKEN);
}

async function chamar(caminho, { metodo = "GET", corpo, segundos = 15 } = {}) {
  if (!configurado()) {
    const erro = new Error(
      "O WhatsApp nao esta configurado neste servidor. Falta WHATSAPP_TOKEN no .env da API.",
    );
    erro.naoConfigurado = true;
    throw erro;
  }

  const desistir = AbortSignal.timeout(segundos * 1000);

  let resposta;
  try {
    resposta = await fetch(`${ENDERECO}${caminho}`, {
      method: metodo,
      signal: desistir,
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        ...(corpo ? { "Content-Type": "application/json" } : {}),
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch (falha) {
    const erro = new Error(
      falha.name === "TimeoutError"
        ? "O servico do WhatsApp demorou demais para responder."
        : "O servico do WhatsApp nao esta no ar neste servidor.",
    );
    erro.foraDoAr = true;
    throw erro;
  }

  const dados = await resposta.json().catch(() => ({}));

  if (!resposta.ok) {
    throw new Error(dados.message || "O servico do WhatsApp recusou a chamada.");
  }

  return dados;
}

const status = () => chamar("/status");
const conectar = () => chamar("/conectar", { metodo: "POST", segundos: 30 });
const desconectar = () => chamar("/desconectar", { metodo: "POST", segundos: 30 });

/**
 * Manda uma mensagem. Quem chama decide se a falha importa.
 *
 * Aviso de pedido nao pode derrubar a venda: o chamador que so quer avisar
 * usa `enviarSemReclamar`, que registra o problema e segue adiante.
 */
const enviar = (telefone, texto) => chamar("/enviar", { metodo: "POST", corpo: { telefone, texto }, segundos: 30 });

async function enviarSemReclamar(telefone, texto) {
  try {
    return await enviar(telefone, texto);
  } catch (falha) {
    console.error("[whatsapp] nao foi possivel enviar:", falha.message);
    return { enviado: false, message: falha.message };
  }
}

module.exports = { configurado, status, conectar, desconectar, enviar, enviarSemReclamar };
