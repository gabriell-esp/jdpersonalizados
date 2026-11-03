// Fila de envio ao servidor de arquivos (SFTP).
//
// Com o SFTP ligado, o lugar definitivo de uma imagem e o servidor de
// arquivos: o arquivo sobe, a copia local e apagada e o endereco gravado no
// produto e o publico de la.
//
// Quando o envio falha - servidor fora do ar, rede caida, chave trocada -, a
// imagem nao pode simplesmente deixar de aparecer. Ela fica no disco da VPS,
// continua sendo servida dali e entra nesta fila, que tenta de novo mais
// tarde, quantas vezes for preciso. No dia em que o envio der certo, a copia
// local e apagada, o endereco guardado passa a ser o do CDN e o endereco
// antigo (/uploads/...) continua encaminhando para la, para o caso de ter
// sobrado alguma referencia fora do nosso alcance.

const fs = require("fs/promises");
const path = require("path");
const prisma = require("./prisma");
const { aplicarTrocas } = require("./enderecoDosArquivos");
const { apagarLocal, conectar, configuracaoAtiva, enviarPelaConexao } = require("./storage");

const PENDENTE = "pendente";
const ENVIADO = "enviado";
/** O arquivo saiu do disco da VPS antes de subir: nao ha mais o que enviar. */
const PERDIDO = "perdido";

// Espera entre tentativas, em minutos. Passado o ultimo degrau, repete de hora
// em hora - a fila nao desiste, so para de insistir de perto.
const ESPERAS_MINUTOS = [1, 2, 5, 15, 30, 60];

/** Quantos arquivos uma rodada tenta. O resto fica para a proxima. */
const POR_RODADA = 20;

// Depois de uma falha, o upload seguinte nem tenta: vai direto para a fila.
// Sem isto, com o servidor de arquivos fora do ar, cada foto enviada no painel
// faria o vendedor esperar o tempo limite da conexao antes de ver a tela
// responder.
const SILENCIO_APOS_FALHA_MS = 60_000;

// Um envio que da certo encerra esse silencio na hora: e a prova de que o
// servidor voltou, e nao faz sentido continuar enfileirando por um minuto.

/** Quantas falhas seguidas encerram a rodada. Conexao morta nao melhora no 4o arquivo. */
const FALHAS_SEGUIDAS_ATE_PARAR = 3;

let ultimaFalhaEm = 0;

const proximaTentativa = (tentativas) => {
  const degrau = ESPERAS_MINUTOS[Math.min(tentativas, ESPERAS_MINUTOS.length) - 1] || 60;
  return new Date(Date.now() + degrau * 60_000);
};

const recado = (erro) => String(erro || "").slice(0, 300);

async function existeNoDisco(caminho) {
  if (!caminho) return false;

  try {
    await fs.access(caminho);
    return true;
  } catch {
    return false;
  }
}

// --- Endereco servido depois que o arquivo sai da VPS ----------------------

const CACHE_MS = 5 * 60_000;
const CACHE_VAZIO_MS = 60_000;
const cache = new Map();

/**
 * Endereco publico de um arquivo que ja nao esta mais no disco, ou "".
 *
 * Chamado para todo pedido de /uploads que nao encontrou arquivo, entao a
 * resposta fica guardada por alguns minutos - inclusive a resposta vazia, ou
 * cada endereco errado viraria uma consulta ao banco.
 */
async function enderecoRemoto(urlLocal) {
  const guardado = cache.get(urlLocal);
  if (guardado && Date.now() < guardado.ate) return guardado.url;

  let url = "";

  try {
    const linha = await prisma.storedUpload.findFirst({
      where: { localUrl: urlLocal, status: ENVIADO },
      select: { remoteUrl: true },
    });

    url = linha?.remoteUrl || "";
  } catch (error) {
    console.error(`[arquivos] nao foi possivel consultar ${urlLocal}:`, error.message);
    return "";
  }

  if (cache.size > 2000) cache.clear();
  cache.set(urlLocal, { url, ate: Date.now() + (url ? CACHE_MS : CACHE_VAZIO_MS) });

  return url;
}

const esquecer = (urlLocal) => cache.delete(urlLocal);

// --- Entrada de arquivos novos ---------------------------------------------

/** Grava (ou atualiza) a linha que diz onde o arquivo esta. */
async function registrar(item, dados) {
  const base = {
    localUrl: item.urlLocal,
    sizeBytes: Number(item.tamanho) || 0,
    mimeType: String(item.mimeType || ""),
    ...dados,
  };

  try {
    await prisma.storedUpload.upsert({
      where: { remoteName: item.nomeRemoto },
      update: base,
      create: { remoteName: item.nomeRemoto, ...base },
    });
  } catch (error) {
    // Esta tabela e controle, nao o arquivo em si: nao conseguir anotar nao
    // pode derrubar o upload que o vendedor acabou de fazer.
    console.error(`[arquivos] nao foi possivel anotar ${item.nomeRemoto}:`, error.message);
  }
}

const enfileirar = (item, erro) =>
  registrar(item, {
    localPath: item.caminhoLocal,
    status: PENDENTE,
    remoteUrl: "",
    sentAt: null,
    attempts: 1,
    lastError: recado(erro),
    nextTryAt: proximaTentativa(1),
  });

const anotarEnvio = (item, url, apagou) =>
  registrar(item, {
    localPath: apagou ? "" : item.caminhoLocal,
    status: ENVIADO,
    remoteUrl: url,
    sentAt: new Date(),
    attempts: 1,
    lastError: apagou ? "" : "Enviado, mas a copia local nao foi apagada.",
    nextTryAt: new Date(),
  });

/**
 * Guarda arquivos recem-enviados e devolve o endereco de cada um, na ordem.
 *
 * Uma conexao serve o lote inteiro: o cadastro de produto sobe doze fotos de
 * uma vez, e doze conexoes SFTP para doze arquivos e desperdicio puro.
 *
 * O endereco devolvido e o do servidor de arquivos quando o envio deu certo e
 * o local quando nao deu. Quem chama nao precisa saber qual dos dois: os dois
 * mostram a imagem.
 */
async function guardarArquivos(itens) {
  const lista = (itens || []).filter(Boolean);
  if (lista.length === 0) return [];

  const config = await configuracaoAtiva();
  // Sem servidor de arquivos configurado, o disco da VPS e o lugar definitivo
  // mesmo - nao ha nada para enviar nem para enfileirar.
  if (!config) return lista.map((item) => item.urlLocal);

  if (Date.now() - ultimaFalhaEm < SILENCIO_APOS_FALHA_MS) {
    for (const item of lista) {
      await enfileirar(item, "Envio adiado: a tentativa anterior falhou.");
    }

    return lista.map((item) => item.urlLocal);
  }

  let sftp = null;

  try {
    sftp = await conectar(config);
  } catch (error) {
    ultimaFalhaEm = Date.now();
    console.error("[arquivos] servidor de arquivos inacessivel:", error.message);

    for (const item of lista) await enfileirar(item, error.message);
    return lista.map((item) => item.urlLocal);
  }

  try {
    const enderecos = [];

    for (const item of lista) {
      try {
        const url = await enviarPelaConexao(sftp, config, item.caminhoLocal, item.nomeRemoto);
        const apagou = await apagarLocal(item.caminhoLocal, item.nomeRemoto);

        await anotarEnvio(item, url, apagou);
        enderecos.push(url);
        ultimaFalhaEm = 0;
      } catch (error) {
        ultimaFalhaEm = Date.now();
        console.error(`[arquivos] falha ao enviar ${item.nomeRemoto}:`, error.message);

        await enfileirar(item, error.message);
        enderecos.push(item.urlLocal);
      }
    }

    return enderecos;
  } finally {
    await sftp.end().catch(() => undefined);
  }
}

/** Um arquivo so. */
async function guardarArquivo(item) {
  const [endereco] = await guardarArquivos([item]);
  return endereco;
}

// --- Novas tentativas ------------------------------------------------------

const adiar = (linha, erro) =>
  prisma.storedUpload
    .update({
      where: { id: linha.id },
      data: {
        attempts: linha.attempts + 1,
        lastError: recado(erro),
        nextTryAt: proximaTentativa(linha.attempts + 1),
      },
    })
    .catch((falha) => console.error(`[arquivos] nao foi possivel adiar ${linha.remoteName}:`, falha.message));

/**
 * Tenta enviar o que esta na fila.
 *
 * Roda sozinha de tempo em tempo, respeitando a espera de cada arquivo, e
 * tambem a pedido pelo botao da tela do suporte. No pedido manual a espera e
 * ignorada: quem acabou de arrumar o servidor de arquivos clicou justamente
 * para nao esperar, e responder "volte em meia hora" seria so teimosia.
 */
async function processarFila({ agora = false } = {}) {
  const config = await configuracaoAtiva();
  if (!config) return { parada: "Servidor de arquivos desligado." };

  const pendentes = await prisma.storedUpload.findMany({
    where: { status: PENDENTE, ...(agora ? {} : { nextTryAt: { lte: new Date() } }) },
    orderBy: { nextTryAt: "asc" },
    take: POR_RODADA,
  });

  if (pendentes.length === 0) return { enviados: 0, falhas: 0, restantes: 0 };

  let sftp = null;

  try {
    sftp = await conectar(config);
  } catch (error) {
    ultimaFalhaEm = Date.now();
    for (const linha of pendentes) await adiar(linha, error.message);

    return { enviados: 0, falhas: pendentes.length, restantes: pendentes.length, erro: recado(error.message) };
  }

  let enviados = 0;
  let falhas = 0;
  let seguidas = 0;

  // Enderecos que mudaram de lugar nesta rodada, para trocar no banco de uma
  // vez so no fim - e nao republicar o mesmo produto a cada foto dele.
  const trocas = [];

  try {
    for (const linha of pendentes) {
      if (!(await existeNoDisco(linha.localPath))) {
        // Nao e falha de envio: nao ha arquivo. Insistir para sempre num
        // arquivo que nao existe entupiria a fila e esconderia o resto.
        await prisma.storedUpload
          .update({
            where: { id: linha.id },
            data: { status: PERDIDO, lastError: "O arquivo nao esta mais no disco da VPS." },
          })
          .catch(() => undefined);

        falhas += 1;
        continue;
      }

      try {
        const url = await enviarPelaConexao(sftp, config, linha.localPath, linha.remoteName);
        const apagou = await apagarLocal(linha.localPath, linha.remoteName);

        await prisma.storedUpload.update({
          where: { id: linha.id },
          data: {
            status: ENVIADO,
            remoteUrl: url,
            sentAt: new Date(),
            attempts: linha.attempts + 1,
            localPath: apagou ? "" : linha.localPath,
            lastError: apagou ? "" : "Enviado, mas a copia local nao foi apagada.",
          },
        });

        // O endereco antigo passa a ser encaminhado: o cache guardava "nao
        // existe" e precisa aprender o novo caminho.
        esquecer(linha.localUrl);
        trocas.push({ de: linha.localUrl, para: url });

        enviados += 1;
        seguidas = 0;
        ultimaFalhaEm = 0;
      } catch (error) {
        ultimaFalhaEm = Date.now();
        await adiar(linha, error.message);

        falhas += 1;
        seguidas += 1;

        // Conexao morta nao melhora no quarto arquivo. O que sobrou mantem a
        // hora marcada e entra na proxima rodada.
        if (seguidas >= FALHAS_SEGUIDAS_ATE_PARAR) break;
      }
    }
  } finally {
    await sftp.end().catch(() => undefined);
  }

  // Agora que as fotos estao no CDN, quem aponta para elas passa a apontar
  // para la - e o navegador do cliente deixa de passar pela VPS.
  await aplicarTrocas(trocas);

  const restantes = await prisma.storedUpload.count({ where: { status: PENDENTE } });

  if (enviados > 0) console.log(`[arquivos] ${enviados} enviado(s) ao servidor de arquivos.`);

  return { enviados, falhas, restantes };
}

// --- O que ja estava na VPS antes do CDN existir ---------------------------

/**
 * Pasta no disco da VPS e o nome dela no servidor de arquivos.
 *
 * So entram as que o CDN publica. O servidor de arquivos serve produtos,
 * categorias e banners; qualquer outro caminho responde 404, entao mandar
 * para la o que nao e publicado seria tirar do disco da VPS um arquivo que
 * ninguem mais conseguiria abrir.
 *
 * "artes" fica de fora por outro motivo, mais serio: e material do cliente -
 * nome, logo, as vezes documento - e tudo o que esta nas pastas publicas e
 * aberto na internet para quem souber o endereco. Arte continua no disco da
 * VPS, entregue pelo painel so a quem esta autenticado.
 */
const PASTAS = [
  { disco: "products", remoto: "produtos" },
  { disco: "vitrine", remoto: "banners" },
];

const TIPOS = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".pdf": "application/pdf",
};

/**
 * Poe na fila o que ja estava no disco da VPS.
 *
 * Ligar o servidor de arquivos nao pode valer so para as fotos de amanha: as
 * que ja estao aqui sao justamente as que ocupam o disco. Elas entram na fila
 * como qualquer outra e sobem aos poucos, sem travar nada - e cada uma que
 * sobe tem o endereco trocado para o CDN.
 *
 * Roda ao ligar a integracao, ao subir o sistema e no botao do suporte. Nao
 * roda a cada rodada da fila: seria varrer o disco inteiro de dois em dois
 * minutos para, quase sempre, nao achar nada novo.
 */
async function adotarOQueJaEstaNaVps() {
  const config = await configuracaoAtiva();
  if (!config) return { adotados: 0 };

  const raiz = path.join(process.cwd(), "uploads");
  let adotados = 0;

  for (const pasta of PASTAS) {
    const caminhoDaPasta = path.join(raiz, pasta.disco);
    let nomes = [];

    try {
      nomes = await fs.readdir(caminhoDaPasta);
    } catch {
      // Pasta que nunca recebeu upload nao existe. Nao e erro.
      continue;
    }

    for (const nome of nomes) {
      const remoteName = `${pasta.remoto}/${nome}`;

      try {
        const jaConhecido = await prisma.storedUpload.findUnique({
          where: { remoteName },
          select: { id: true },
        });

        if (jaConhecido) continue;

        const caminhoLocal = path.join(caminhoDaPasta, nome);
        const info = await fs.stat(caminhoLocal);
        if (!info.isFile()) continue;

        await prisma.storedUpload.create({
          data: {
            remoteName,
            localPath: caminhoLocal,
            localUrl: `/uploads/${pasta.disco}/${nome}`,
            status: PENDENTE,
            attempts: 0,
            sizeBytes: info.size,
            mimeType: TIPOS[path.extname(nome).toLowerCase()] || "",
            nextTryAt: new Date(),
            lastError: "Ja estava na VPS quando o servidor de arquivos foi ligado.",
          },
        });

        adotados += 1;
      } catch (error) {
        console.error(`[arquivos] nao foi possivel adotar ${remoteName}:`, error.message);
      }
    }
  }

  if (adotados > 0) console.log(`[arquivos] ${adotados} arquivo(s) da VPS entraram na fila do CDN.`);

  return { adotados };
}

// --- Leitura para a tela do suporte ----------------------------------------

async function resumo() {
  const [porSituacao, naVps] = await Promise.all([
    prisma.storedUpload.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.storedUpload.aggregate({ _sum: { sizeBytes: true }, where: { status: PENDENTE } }),
  ]);

  const conta = (situacao) => porSituacao.find((linha) => linha.status === situacao)?._count?._all || 0;

  return {
    pendentes: conta(PENDENTE),
    enviados: conta(ENVIADO),
    perdidos: conta(PERDIDO),
    bytesNaVps: naVps._sum.sizeBytes || 0,
  };
}

/** Lista para a tela. Nome de arquivo e endereco publico - nada de segredo aqui. */
async function listar({ status, limite } = {}) {
  const linhas = await prisma.storedUpload.findMany({
    where: [PENDENTE, ENVIADO, PERDIDO].includes(status) ? { status } : undefined,
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: Math.min(Math.max(Number(limite) || 50, 1), 200),
    select: {
      id: true,
      remoteName: true,
      localUrl: true,
      remoteUrl: true,
      status: true,
      attempts: true,
      lastError: true,
      nextTryAt: true,
      sentAt: true,
      sizeBytes: true,
      mimeType: true,
      createdAt: true,
    },
  });

  return linhas;
}

// --- Worker ----------------------------------------------------------------

function iniciarWorker() {
  const segundos = Math.max(Number(process.env.UPLOAD_QUEUE_SECONDS || 120), 30);

  const rodar = () =>
    processarFila().catch((error) => console.error("[arquivos] falha ao processar a fila:", error.message));

  // A varredura do disco e so na partida: se o sistema reiniciou no meio de
  // uma migracao, ela continua de onde parou.
  adotarOQueJaEstaNaVps()
    .catch((error) => console.error("[arquivos] falha ao varrer o disco da VPS:", error.message))
    .finally(rodar);

  setInterval(rodar, segundos * 1000).unref();

  return segundos;
}

module.exports = {
  ENVIADO,
  PENDENTE,
  PERDIDO,
  adotarOQueJaEstaNaVps,
  enderecoRemoto,
  guardarArquivo,
  guardarArquivos,
  iniciarWorker,
  listar,
  processarFila,
  resumo,
};
