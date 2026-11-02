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

const fs = require("fs/promises");
const path = require("path");
const SftpClient = require("ssh2-sftp-client");
const prisma = require("./prisma");
const { decryptSecret } = require("./integrations");

const PROVEDOR = "sftp_storage";
const TEMPO_LIMITE_MS = 20_000;

/**
 * Configuracao do armazenamento, ou null quando esta desligado.
 *
 * Desligado nao e erro: e o estado normal de quem ainda guarda tudo no disco
 * da propria maquina.
 */
async function configuracaoAtiva() {
  try {
    const row = await prisma.integration.findUnique({ where: { provider: PROVEDOR } });
    if (!row || !row.isActive) return null;

    const senha = decryptSecret(row.secret);
    const s = row.settings || {};

    if (!s.host || !s.username || !senha || !s.publicBaseUrl) return null;

    return {
      host: String(s.host),
      port: Number(s.port) || 22,
      username: String(s.username),
      password: senha,
      remoteDir: String(s.remoteDir || "/").replace(/\/+$/, "") || "/",
      publicBaseUrl: String(s.publicBaseUrl).replace(/\/+$/, ""),
    };
  } catch (error) {
    console.error("[armazenamento] nao foi possivel ler a configuracao:", error.message);
    return null;
  }
}

/** Abre a conexao SFTP. Quem chama e responsavel por fechar. */
async function conectar(config) {
  const sftp = new SftpClient();

  await sftp.connect({
    host: config.host,
    port: config.port,
    username: config.username,
    password: config.password,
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
  configuracaoAtiva,
  enviarPelaConexao,
  gravarTemporario,
};
