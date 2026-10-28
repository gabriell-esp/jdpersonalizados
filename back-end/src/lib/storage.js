// Armazenamento externo das imagens.
//
// As fotos de produto e as artes dos clientes crescem rapido e, na VPS, disputam
// o mesmo disco do banco. Com o SFTP ligado, o arquivo e gravado aqui, enviado
// para o servidor de arquivos e apagado daqui; o que fica guardado no pedido e
// a URL publica.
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
 * Envia um arquivo ja gravado em disco e devolve a URL publica dele.
 *
 * Devolve null quando o armazenamento esta desligado **ou quando o envio
 * falha**. Os dois casos significam a mesma coisa para quem chama: continue
 * usando o arquivo local. Derrubar o upload porque o servidor de arquivos
 * esta fora do ar perderia a arte do cliente, que e o que menos pode faltar.
 */
async function enviarArquivo(caminhoLocal, nomeRemoto) {
  const config = await configuracaoAtiva();
  if (!config) return null;

  let sftp = null;

  try {
    sftp = await conectar(config);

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
  } catch (error) {
    console.error(`[armazenamento] falha ao enviar ${nomeRemoto}:`, error.message);
    return null;
  } finally {
    if (sftp) await sftp.end().catch(() => undefined);
  }
}

/**
 * Envia e, dando certo, apaga a copia local.
 *
 * Se o envio falhar, o arquivo local permanece e a URL devolvida e a de
 * sempre - o sistema segue funcionando como antes do SFTP existir.
 */
async function enviarEApagarLocal(caminhoLocal, nomeRemoto, urlLocal) {
  const urlRemota = await enviarArquivo(caminhoLocal, nomeRemoto);
  if (!urlRemota) return urlLocal;

  try {
    await fs.unlink(caminhoLocal);
  } catch (error) {
    // Ja esta no servidor de arquivos: nao conseguir limpar a copia local
    // gasta disco, mas nao quebra nada.
    console.error(`[armazenamento] copia local de ${nomeRemoto} nao foi apagada:`, error.message);
  }

  return urlRemota;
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
  conectar,
  configuracaoAtiva,
  enviarArquivo,
  enviarEApagarLocal,
  gravarTemporario,
};
