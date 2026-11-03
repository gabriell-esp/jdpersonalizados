// Armazenamento externo das imagens.
//
// As fotos de produto e as artes dos clientes crescem rapido e, na VPS, disputam
// o mesmo disco do banco. Com o SFTP ligado, o arquivo e gravado aqui, enviado
// para o servidor de arquivos e apagado daqui; o que fica guardado no pedido e
// a URL publica.
//
// Este modulo e so o encanamento: conectar, enviar, apagar a copia local.
// Quem decide quando enviar, o que fazer quando o envio falha e quando tentar
// de novo e a fila (uploadQueue.js).
//
// As credenciais ficam so neste lado do sistema. A API da loja - que e a
// exposta na internet - nunca as recebe: ela guarda a arte em disco proprio e
// o sistema interno busca de la quando precisa.
//
// A conexao em si (endereco, usuario e chave SSH) vem do .env da VPS, nao do
// painel: quem instala o servidor ja deixa a chave no lugar, e pedir uma chave
// privada num formulario web seria pior em todo sentido - ela passaria pelo
// navegador e ficaria guardada no banco. No painel o suporte informa so o
// endereco publico de leitura, que e o unico pedaco que muda de loja para loja
// e que o navegador do cliente ja ve em cada imagem.

const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const SftpClient = require("ssh2-sftp-client");
const prisma = require("./prisma");

const PROVEDOR = "sftp_storage";
const TEMPO_LIMITE_MS = 20_000;

/** Pasta no servidor de arquivos quando o .env nao diz outra. */
const PASTA_PADRAO = "/storage";

/** As chaves que o proprio ssh procura, na ordem em que ele procura. */
const CHAVES_PADRAO = ["id_ed25519", "id_ecdsa", "id_rsa"];

/** A chave apontada no .env ou, sem ela, a primeira das usuais que existir. */
async function lerChave() {
  const informada = String(process.env.STORAGE_SFTP_KEY || "").trim();

  if (informada) {
    try {
      return { caminho: informada, conteudo: await fs.readFile(informada) };
    } catch (erro) {
      // Caminho apontado a mao e que nao existe: nao vale cair nas chaves
      // usuais em silencio - quem escreveu o caminho quis aquela chave, e
      // usar outra sem avisar daria um erro de permissao la na frente, bem
      // mais longe da causa.
      if (erro.code === "ENOENT") {
        throw new Error(
          `nao existe o arquivo ${informada}. Veja quais chaves existem com "ls -la ~/.ssh/" e ` +
            "aponte uma delas em STORAGE_SFTP_KEY, ou deixe a linha vazia para procurar as usuais.",
        );
      }

      if (erro.code === "EACCES") {
        throw new Error(`sem permissao de leitura em ${informada}. Confira o dono e as permissoes do arquivo.`);
      }

      throw erro;
    }
  }

  for (const nome of CHAVES_PADRAO) {
    const caminho = path.join(os.homedir(), ".ssh", nome);

    try {
      return { caminho, conteudo: await fs.readFile(caminho) };
    } catch {
      // Chave desse tipo nao existe nesta maquina; tenta a proxima.
    }
  }

  return null;
}

/**
 * Dados da conexao, lidos do .env da VPS.
 *
 * Devolve `{ erro }` em vez de null para a tela de teste poder dizer o que
 * falta: "configure o .env" e um problema bem diferente de "o servidor nao
 * respondeu", e quem esta instalando precisa saber qual dos dois e.
 */
async function conexaoDoServidor() {
  const host = String(process.env.STORAGE_SFTP_HOST || "").trim();
  const username = String(process.env.STORAGE_SFTP_USER || "").trim();

  if (!host || !username) {
    return { erro: "Informe STORAGE_SFTP_HOST e STORAGE_SFTP_USER no .env da VPS." };
  }

  let chave;

  try {
    chave = await lerChave();
  } catch (error) {
    return { erro: `A chave SSH nao pode ser lida: ${error.message}` };
  }

  if (!chave) {
    const procurados = CHAVES_PADRAO.map((nome) => path.join(os.homedir(), ".ssh", nome)).join(", ");

    return {
      erro:
        `Nenhuma chave SSH encontrada. Procurei em ${procurados}. ` +
        "Aponte a sua em STORAGE_SFTP_KEY no .env da VPS - lembrando que quem roda o sistema e o " +
        `usuario ${os.userInfo().username}, entao e a chave DELE que vale.`,
    };
  }

  const passphrase = String(process.env.STORAGE_SFTP_PASSPHRASE || "");

  return {
    host,
    port: Number(process.env.STORAGE_SFTP_PORT) || 22,
    username,
    privateKey: chave.conteudo,
    passphrase: passphrase || undefined,
    caminhoDaChave: chave.caminho,
    remoteDir: String(process.env.STORAGE_SFTP_DIR || PASTA_PADRAO).replace(/\/+$/, "") || "/",
  };
}

/**
 * Situacao do armazenamento: a configuracao quando da para usar e, quando
 * nao da, o que falta.
 *
 * Desligado nao e erro, e o estado normal de quem ainda guarda tudo no disco
 * da propria maquina - por isso `aviso` so vem preenchido quando alguem ligou
 * a integracao e algo impede o envio. Sem essa distincao, a tela do suporte
 * diria "desligado em Integracoes" para quem ligou e esqueceu o .env, e
 * mandaria ele procurar no lugar errado.
 */
async function estado() {
  try {
    const row = await prisma.integration.findUnique({ where: { provider: PROVEDOR } });
    if (!row || !row.isActive) return { config: null, aviso: "" };

    const publicBaseUrl = String(row.settings?.publicBaseUrl || "")
      .trim()
      .replace(/\/+$/, "");

    if (!publicBaseUrl) {
      return { config: null, aviso: "Falta o endereco publico do CDN em Integracoes." };
    }

    const conexao = await conexaoDoServidor();
    if (conexao.erro) return { config: null, aviso: conexao.erro };

    return { config: { ...conexao, publicBaseUrl }, aviso: "" };
  } catch (error) {
    console.error("[armazenamento] nao foi possivel ler a configuracao:", error.message);
    return { config: null, aviso: "" };
  }
}

/** Ultimo aviso que foi para o log, para nao repetir o mesmo a cada upload. */
let avisoNoLog = "";

/** Configuracao do armazenamento, ou null quando nao da para enviar. */
async function configuracaoAtiva() {
  const { config, aviso } = await estado();

  // Ligado no painel mas sem conexao: as imagens continuam sendo servidas da
  // VPS, e o log diz uma vez o que falta la.
  if (aviso && aviso !== avisoNoLog) {
    console.error("[armazenamento] ligado em Integracoes, mas sem enviar:", aviso);
  }

  avisoNoLog = aviso;

  return config;
}

/** Abre a conexao SFTP. Quem chama e responsavel por fechar. */
async function conectar(config) {
  const sftp = new SftpClient();

  await sftp.connect({
    host: config.host,
    port: config.port,
    username: config.username,
    privateKey: config.privateKey,
    passphrase: config.passphrase,
    readyTimeout: TEMPO_LIMITE_MS,
  });

  return sftp;
}

/**
 * Envia por uma conexao ja aberta e devolve a URL publica do arquivo.
 *
 * Levanta erro em vez de devolver null: quem chama precisa distinguir "este
 * arquivo deu problema" de "o servidor de arquivos esta fora do ar", e e essa
 * diferenca que decide se vale a pena tentar o proximo da fila.
 */
async function enviarPelaConexao(sftp, config, caminhoLocal, nomeRemoto) {
  // O caminho remoto e sempre com barra normal, mesmo quando o sistema que
  // envia e Windows. O nome pode trazer subpasta ("artes/x.png"), entao
  // quem e criada e a pasta final, nao so a raiz configurada.
  const destino = `${config.remoteDir}/${nomeRemoto}`;
  const pastaDestino = destino.slice(0, destino.lastIndexOf("/")) || "/";

  if (!(await sftp.exists(pastaDestino))) {
    await sftp.mkdir(pastaDestino, true);
  }

  await sftp.fastPut(caminhoLocal, destino);

  return `${config.publicBaseUrl}/${nomeRemoto}`;
}

/**
 * Apaga a copia local de um arquivo que ja esta no servidor de arquivos.
 *
 * Nao conseguir apagar gasta disco, mas nao quebra nada: o arquivo ja esta
 * no lugar definitivo. Por isso aqui so avisa no log.
 */
async function apagarLocal(caminhoLocal, nomeRemoto) {
  try {
    await fs.unlink(caminhoLocal);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return true;
    console.error(`[armazenamento] copia local de ${nomeRemoto} nao foi apagada:`, error.message);
    return false;
  }
}

/** Guarda em disco um conteudo vindo de outro lugar, para depois enviar. */
async function gravarTemporario(pasta, nome, conteudo) {
  await fs.mkdir(pasta, { recursive: true });
  const caminho = path.join(pasta, nome);
  await fs.writeFile(caminho, conteudo);
  return caminho;
}

module.exports = {
  PROVEDOR,
  apagarLocal,
  conectar,
  conexaoDoServidor,
  configuracaoAtiva,
  enviarPelaConexao,
  estado,
  gravarTemporario,
};
