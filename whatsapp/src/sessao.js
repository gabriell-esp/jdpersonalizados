// A sessao do WhatsApp: um navegador de verdade, pareado por QR code.
//
// Tudo aqui mora num processo proprio, separado da API. O WPPConnect sobe um
// Chromium: ele come memoria, trava e cai sozinho de vez em quando. Dentro da
// API, cada queda dessas levaria junto o painel, o PDV e a loja. Aqui a API
// so faz uma chamada HTTP para 127.0.0.1 - se esta ponte estiver fora, o
// pedido de mensagem falha e nada mais.

const fs = require("fs");
const path = require("path");

const PASTA_DE_DADOS = path.resolve(__dirname, "..", process.env.WHATSAPP_DADOS || "dados");

const NOME_DA_SESSAO = "jd";

// O que a tela mostra. Uma palavra so, para o painel nao ter que adivinhar.
const DESLIGADO = "desligado"; // ninguem pediu conexao
const ABRINDO = "abrindo"; // subindo o navegador
const QRCODE = "qrcode"; // esperando a leitura do codigo
const CONECTADO = "conectado";
const ERRO = "erro";

let cliente = null;
let situacao = DESLIGADO;
let qr = "";
let numero = "";
let apelido = "";
let erro = "";
let atualizadoEm = new Date().toISOString();
// Quantas vezes o QR code foi gerado nesta tentativa. Serve para a tela
// dizer que o codigo anterior expirou, em vez de so trocar a imagem.
let leiturasDoQr = 0;
// Uma conexao por vez: dois navegadores na mesma pasta de token brigam pelo
// arquivo e a sessao morre nos dois.
let subindo = null;

function anotar(novaSituacao, detalhe = "") {
  situacao = novaSituacao;
  erro = detalhe;
  atualizadoEm = new Date().toISOString();
}

function estado() {
  return {
    situacao,
    // A imagem do QR code so faz sentido enquanto ele esta valendo.
    qr: situacao === QRCODE ? qr : "",
    leiturasDoQr,
    numero,
    apelido,
    erro,
    atualizadoEm,
  };
}

/** Ja existe token gravado? Entao da para reconectar sem pedir QR de novo. */
function temSessaoGravada() {
  try {
    if (!fs.existsSync(PASTA_DE_DADOS)) return false;

    return fs.readdirSync(PASTA_DE_DADOS).some((nome) => nome.startsWith(NOME_DA_SESSAO));
  } catch {
    return false;
  }
}

/**
 * O que o WPPConnect diz enquanto trabalha, traduzido para as poucas
 * palavras que a tela entende.
 *
 * A lista de situacoes dele e longa e cheia de passo interno ("initBrowser",
 * "connectBrowserWs"); para quem olha o painel, tudo isso e "abrindo".
 */
function traduzirSituacao(situacaoDoWpp) {
  switch (situacaoDoWpp) {
    case "isLogged":
    case "qrReadSuccess":
    case "chatsAvailable":
    case "successChat":
      return [CONECTADO, ""];

    case "notLogged":
    case "waitForLogin":
      return [QRCODE, ""];

    case "qrReadFail":
      return [ERRO, "O QR code expirou antes da leitura. Gere outro."];

    case "browserClose":
    case "noOpenBrowser":
    case "erroPageWhatsapp":
      return [ERRO, "O navegador da sessao fechou. Tente conectar de novo."];

    case "autocloseCalled":
      return [ERRO, "A conexao foi encerrada por demora na leitura do codigo."];

    case "desconnectedMobile":
    case "deviceNotConnected":
      return [ERRO, "O celular saiu do ar. Confira a internet do aparelho."];

    case "deleteToken":
      return [DESLIGADO, ""];

    default:
      return [null, ""];
  }
}

async function conectar() {
  if (situacao === CONECTADO && cliente) return estado();
  if (subindo) return estado();

  fs.mkdirSync(PASTA_DE_DADOS, { recursive: true });

  qr = "";
  leiturasDoQr = 0;
  anotar(ABRINDO);

  // Carregado so agora, e nao no topo do arquivo: a biblioteca puxa o
  // Chromium junto. Se a instalacao dela falhou no servidor, o servico ainda
  // sobe e responde "erro" com o motivo, em vez de nem iniciar.
  let wppconnect;
  try {
    wppconnect = require("@wppconnect-team/wppconnect");
  } catch (falha) {
    anotar(ERRO, `A biblioteca do WPPConnect nao esta instalada: ${falha.message}`);
    return estado();
  }

  subindo = wppconnect
    .create({
      session: NOME_DA_SESSAO,
      folderNameToken: PASTA_DE_DADOS,
      headless: true,
      // Zero: o WPPConnect nao desiste sozinho enquanto o QR code esta na
      // tela. Quem decide parar e quem esta olhando o painel.
      autoClose: 0,
      disableWelcome: true,
      logQR: false,
      updatesLog: false,
      puppeteerOptions: {
        executablePath: process.env.WHATSAPP_CHROME || undefined,
        // Sem isto o Chromium nao sobe como root num servidor Linux, que e
        // exatamente onde isto vai rodar.
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
      },
      catchQR: (imagemBase64) => {
        qr = imagemBase64;
        leiturasDoQr += 1;
        anotar(QRCODE);
      },
      statusFind: (situacaoDoWpp) => {
        const [nova, detalhe] = traduzirSituacao(situacaoDoWpp);
        if (nova) anotar(nova, detalhe);
      },
    })
    .then(async (novoCliente) => {
      cliente = novoCliente;
      qr = "";
      anotar(CONECTADO);

      try {
        const aparelho = await cliente.getHostDevice();
        numero = aparelho?.id?.user || aparelho?.wid?.user || "";
        apelido = aparelho?.pushname || "";
      } catch {
        // Conectado mas sem conseguir ler o numero: nao e motivo para dizer
        // que falhou. A tela mostra "conectado" sem o numero.
      }

      // O celular pode sair do ar depois. Sem isto, a tela continuaria
      // dizendo "conectado" com a sessao morta.
      try {
        cliente.onStateChange((novoEstado) => {
          if (["CONFLICT", "UNPAIRED", "UNLAUNCHED"].includes(novoEstado)) {
            anotar(ERRO, "A sessao foi aberta em outro lugar ou desconectada no celular.");
          }
        });
      } catch {
        /* versao sem onStateChange: segue sem o aviso */
      }

      return estado();
    })
    .catch((falha) => {
      cliente = null;
      anotar(ERRO, falha?.message || "Nao foi possivel abrir a sessao.");
      return estado();
    })
    .finally(() => {
      subindo = null;
    });

  return estado();
}

/** Desconecta de verdade: o aparelho deixa de ver o sistema em dispositivos. */
async function desconectar({ esquecer = true } = {}) {
  const antigo = cliente;
  cliente = null;
  qr = "";
  numero = "";
  apelido = "";

  if (antigo) {
    try {
      if (esquecer) await antigo.logout();
    } catch {
      /* ja estava fora */
    }

    try {
      await antigo.close();
    } catch {
      /* navegador ja fechado */
    }
  }

  if (esquecer) {
    try {
      fs.rmSync(PASTA_DE_DADOS, { recursive: true, force: true });
    } catch {
      /* sem token gravado */
    }
  }

  anotar(DESLIGADO);
  return estado();
}

/** So digitos, com o 55 na frente. O WhatsApp nao aceita "(51) 99999-9999". */
function numeroDoWhatsApp(telefone) {
  const digitos = String(telefone || "").replace(/\D/g, "");
  if (digitos.length < 10) return "";

  return digitos.startsWith("55") ? digitos : `55${digitos}`;
}

async function enviar(telefone, texto) {
  if (!cliente || situacao !== CONECTADO) {
    throw new Error("O WhatsApp nao esta conectado.");
  }

  const destino = numeroDoWhatsApp(telefone);
  if (!destino) throw new Error("Numero de telefone invalido.");

  const mensagem = String(texto || "").trim();
  if (!mensagem) throw new Error("Mensagem vazia.");

  const resposta = await cliente.sendText(`${destino}@c.us`, mensagem);

  return { id: resposta?.id || "", para: destino };
}

module.exports = {
  conectar,
  desconectar,
  enviar,
  estado,
  temSessaoGravada,
  numeroDoWhatsApp,
  NOME_DA_SESSAO,
  PASTA_DE_DADOS,
};
