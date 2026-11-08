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
const SINCRONIZANDO = "sincronizando"; // pareado, mas o WhatsApp ainda carrega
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
    // Pareado, ainda carregando. Quem decide que esta pronto e o
    // esperarSincronizar, olhando o estado da conexao.
    case "isLogged":
    case "qrReadSuccess":
      return [SINCRONIZANDO, ""];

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

/**
 * Espera o WhatsApp Web terminar de carregar antes de dizer que da para usar.
 *
 * Logo depois de parear, a sessao passa um tempo em SYNCING: existe, responde,
 * e mesmo assim nao consegue mandar mensagem - o erro que sobe e do bundle do
 * proprio WhatsApp e nao explica nada a quem esta no painel. Enquanto nao
 * chega em CONNECTED, a tela mostra "sincronizando" em vez de prometer uma
 * conexao que ainda nao serve.
 *
 * Roda solta: quem pediu para conectar ja recebeu resposta faz tempo.
 */
function esperarSincronizar() {
  const limite = Date.now() + 3 * 60 * 1000;

  const olhar = async () => {
    if (!cliente) return;

    try {
      if ((await cliente.getConnectionState()) === "CONNECTED") {
        if (situacao === SINCRONIZANDO) anotar(CONECTADO);
        return;
      }
    } catch {
      // Navegador fechando no meio: o statusFind cuida de anotar o erro.
      return;
    }

    // Demorou demais, mas a sessao existe: melhor liberar e deixar o envio
    // falhar com mensagem propria do que travar a tela para sempre.
    if (Date.now() > limite) {
      if (situacao === SINCRONIZANDO) anotar(CONECTADO);
      return;
    }

    setTimeout(olhar, 2000);
  };

  setTimeout(olhar, 500);
}

async function conectar() {
  if ((situacao === CONECTADO || situacao === SINCRONIZANDO) && cliente) return estado();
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
      // Pareado nao e pronto: o WhatsApp Web ainda vai carregar contatos e
      // conversas. Mandar mensagem no meio disso falha la dentro, com um
      // erro do proprio WhatsApp ("No LID for user"). A tela diz
      // "sincronizando" ate dar para usar de verdade.
      anotar(SINCRONIZANDO);

      try {
        // getWid, e nao getHostDevice: nesta versao do WhatsApp Web o
        // getHostDevice devolve { id: "1", pushname: "Notifications" } - o
        // contato de sistema, nao a loja. O numero saia errado na tela.
        numero = usuarioDoWid(await cliente.getWid());
      } catch {
        // Conectado mas sem conseguir ler o numero: nao e motivo para dizer
        // que falhou. A tela mostra "conectado" sem o numero.
      }

      esperarSincronizar();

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

/**
 * O numero dentro de um identificador do WhatsApp, seja qual for o formato.
 *
 * O mesmo campo chega ora como objeto ({ user, server }), ora como a string
 * "5551999999999@c.us", ora so como digitos. Tratar os tres aqui evita o
 * "conectado sem numero" que a tela mostrava.
 */
function usuarioDoWid(wid) {
  if (!wid) return "";
  if (typeof wid === "string") return wid.split("@")[0].replace(/\D/g, "");

  return String(wid.user || "").replace(/\D/g, "");
}

/** So digitos, com o 55 na frente. O WhatsApp nao aceita "(51) 99999-9999". */
function numeroDoWhatsApp(telefone) {
  const digitos = String(telefone || "").replace(/\D/g, "");
  if (digitos.length < 10) return "";

  return digitos.startsWith("55") ? digitos : `55${digitos}`;
}

/**
 * Para quem a mensagem vai, no identificador que o WhatsApp aceita hoje.
 *
 * Montar "<numero>@c.us" na mao parou de bastar: o WhatsApp passou a
 * enderecar por LID, e mandar um id cru derruba o envio la dentro com
 * "No LID for user". Perguntar antes resolve duas coisas de uma vez - vem o
 * identificador certo e se sabe se o numero sequer tem WhatsApp, que e o
 * aviso util para quem digitou errado.
 */
async function enderecoDeEnvio(destino) {
  try {
    const perfil = await cliente.checkNumberStatus(`${destino}@c.us`);

    if (perfil && perfil.numberExists === false) {
      throw new Error("Este numero nao tem WhatsApp.");
    }

    const id = perfil?.id?._serialized || (perfil?.id?.user ? `${perfil.id.user}@${perfil.id.server || "c.us"}` : "");
    if (id) return id;
  } catch (falha) {
    if (falha.message === "Este numero nao tem WhatsApp.") throw falha;

    // A consulta falhou por outro motivo (versao do WhatsApp Web, conexao
    // instavel). Nao e motivo para desistir: o formato antigo ainda funciona
    // em boa parte das contas.
    console.error("[whatsapp] nao consegui conferir o numero:", falha.message);
  }

  return `${destino}@c.us`;
}

/**
 * Traduz o que o WhatsApp Web cospe quando o envio falha.
 *
 * O erro vem do bundle deles, com caminho de arquivo e numero de linha
 * ("No LID for user s (https://static.whatsapp.net/...)"). Para quem esta no
 * painel isso nao diz nada e parece defeito do sistema. O que esta por tras,
 * quase sempre, e a sessao ainda carregando ou o aparelho fora do ar.
 */
function explicarFalhaDeEnvio(falha) {
  const bruto = String(falha?.message || falha || "");

  if (/No LID for user|not.*ready|Cannot read.*of undefined/i.test(bruto)) {
    return (
      "O WhatsApp ainda estava carregando a conversa. Espere alguns segundos e " +
      "tente de novo; se continuar, desconecte e leia o codigo outra vez."
    );
  }

  if (/timeout|timed out/i.test(bruto)) {
    return "O WhatsApp demorou demais para responder. Confira a internet do celular.";
  }

  // Erro que nao sabemos traduzir: vai o texto original, sem o endereco do
  // arquivo de onde ele saiu - isso so polui a tela.
  return bruto.split(" (http")[0] || "Nao foi possivel enviar a mensagem.";
}

async function enviar(telefone, texto) {
  if (cliente && situacao === SINCRONIZANDO) {
    throw new Error("O WhatsApp ainda esta sincronizando. Tente de novo em alguns segundos.");
  }

  if (!cliente || situacao !== CONECTADO) {
    throw new Error("O WhatsApp nao esta conectado.");
  }

  const destino = numeroDoWhatsApp(telefone);
  if (!destino) throw new Error("Numero de telefone invalido.");

  const mensagem = String(texto || "").trim();
  if (!mensagem) throw new Error("Mensagem vazia.");

  const para = await enderecoDeEnvio(destino);

  try {
    const resposta = await cliente.sendText(para, mensagem);

    return { id: resposta?.id || "", para: destino };
  } catch (falha) {
    throw new Error(explicarFalhaDeEnvio(falha));
  }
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
