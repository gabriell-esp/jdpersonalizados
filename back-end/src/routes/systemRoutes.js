// Atualizacao do sistema pelo painel.
//
// Area do suporte: quem opera a loja nao publica codigo. Vale registrar o que
// isto significa - com esta tela, a senha do suporte deixa de dar acesso so
// aos dados e passa a dar acesso ao que roda na maquina.
//
// Nenhum comando aqui recebe texto vindo da requisicao. O trabalho pesado esta
// em scripts/atualizar.sh, que tambem nao aceita argumento: o que ele faz e
// sempre o mesmo, decidido no codigo e nao por quem chama.

const { execFile, spawn } = require("child_process");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const supportMiddleware = require("../middlewares/supportMiddleware");

const router = express.Router();

// A API roda a partir de back-end/, entao o repositorio e a pasta acima.
const RAIZ = process.env.REPO_ROOT || path.resolve(process.cwd(), "..");
const SCRIPT = path.join(RAIZ, "scripts", "atualizar.sh");
// Copia que roda de fato. O git pull reescreve o scripts/atualizar.sh no
// meio da atualizacao; o bash le o arquivo conforme executa, entao rodar o
// original e contar com a sorte de o git trocar o inode em vez de gravar por
// cima. A copia fica fora do Git (ignorada), para nao disparar a checagem de
// arvore limpa.
const COPIA = path.join(RAIZ, "scripts", ".atualizacao-em-curso.sh");
const TRAVA = path.join(RAIZ, ".atualizacao.lock");
const LOG = path.join(RAIZ, ".atualizacao.log");
// Andamento publicado pelo script, passo a passo. E daqui que sai a barra de
// progresso: sao passos de verdade concluidos, nao um relogio.
const ESTADO = path.join(RAIZ, ".atualizacao.estado.json");

// Uma atualizacao travada por mais de 30 minutos e uma atualizacao que morreu.
const TRAVA_VENCE_EM_MS = 30 * 60 * 1000;

router.use(authMiddleware, supportMiddleware);

/** Roda um comando git com argumentos fixos. Sem shell, sem interpolacao. */
function git(args, timeout = 15_000) {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd: RAIZ, timeout, windowsHide: true }, (erro, stdout, stderr) => {
      if (erro) return reject(new Error(stderr.trim() || erro.message));
      resolve(stdout.trim());
    });
  });
}

/** Ha uma atualizacao rodando agora? */
async function atualizacaoEmAndamento() {
  try {
    const conteudo = await fsp.readFile(TRAVA, "utf8");
    const inicio = new Date(conteudo.trim());

    if (Number.isNaN(inicio.getTime())) return { rodando: true, desde: null };

    if (Date.now() - inicio.getTime() > TRAVA_VENCE_EM_MS) {
      // Travada ha tempo demais: considero morta, senao ninguem consegue
      // atualizar de novo sem entrar no servidor.
      await fsp.unlink(TRAVA).catch(() => undefined);
      return { rodando: false, desde: null };
    }

    return { rodando: true, desde: inicio.toISOString() };
  } catch {
    return { rodando: false, desde: null };
  }
}

/**
 * Andamento da atualizacao, como o script o deixou.
 *
 * O script grava num temporario e renomeia, entao o arquivo nunca e lido pela
 * metade. Ainda assim ele pode nao existir (primeira atualizacao) - por isso
 * tudo aqui tolera ausencia.
 */
async function lerAndamento() {
  try {
    const dados = JSON.parse(await fsp.readFile(ESTADO, "utf8"));

    const total = Number(dados.total) || 0;
    const passo = Number(dados.passo) || 0;

    return {
      passo,
      total,
      nome: String(dados.nome || ""),
      situacao: String(dados.situacao || ""),
      detalhe: String(dados.detalhe || ""),
      inicio: dados.inicio || null,
      // Calculado aqui para o numero vir de um lugar so.
      percentual: total > 0 ? Math.min(100, Math.round((passo / total) * 100)) : 0,
      passos: Array.isArray(dados.passos) ? dados.passos : [],
    };
  } catch {
    return null;
  }
}

/**
 * Versao instalada agora.
 *
 * Nao vai a rede: responde rapido e serve para a tela abrir ja mostrando algo.
 */
router.get("/version", async (req, res) => {
  try {
    const [commit, data, mensagem, ramo, sujo] = await Promise.all([
      git(["rev-parse", "--short=8", "HEAD"]),
      git(["log", "-1", "--format=%cI"]),
      git(["log", "-1", "--format=%s"]),
      git(["rev-parse", "--abbrev-ref", "HEAD"]),
      git(["status", "--porcelain"]),
    ]);

    const andamento = await atualizacaoEmAndamento();

    return res.json({
      commit,
      data,
      mensagem,
      ramo,
      // Alteracao feita direto no servidor impede o pull. Melhor a tela dizer
      // isso antes do que o script falhar depois.
      alteracoesLocais: sujo ? sujo.split("\n").length : 0,
      atualizando: andamento.rodando,
      atualizandoDesde: andamento.desde,
      scriptDisponivel: fs.existsSync(SCRIPT),
    });
  } catch (error) {
    console.error("[sistema] versao:", error.message);
    return res.status(500).json({ message: "Nao foi possivel ler a versao instalada." });
  }
});

/** Consulta o Git e lista o que ha de novo. Esta vai a rede. */
router.get("/updates", async (req, res) => {
  try {
    const ramo = await git(["rev-parse", "--abbrev-ref", "HEAD"]);

    await git(["fetch", "--prune", "origin"], 45_000);

    const bruto = await git([
      "log",
      "--format=%h%x1f%cI%x1f%s%x1f%an",
      `HEAD..origin/${ramo}`,
    ]);

    const novidades = bruto
      ? bruto.split("\n").map((linha) => {
          const [commit, data, mensagem, autor] = linha.split("\x1f");
          return { commit, data, mensagem, autor };
        })
      : [];

    return res.json({ ramo, pendentes: novidades.length, novidades });
  } catch (error) {
    console.error("[sistema] procurar atualizacoes:", error.message);
    return res.status(502).json({ message: "Nao foi possivel falar com o Git. Confira a conexao do servidor." });
  }
});

/**
 * Dispara a atualizacao.
 *
 * Responde na hora e deixa o script correndo solto: o ultimo passo dele
 * reinicia a API, entao nao existe resposta para esperar.
 */
router.post("/update", async (req, res) => {
  if (!fs.existsSync(SCRIPT)) {
    return res.status(500).json({ message: "O script de atualizacao nao esta no servidor." });
  }

  const andamento = await atualizacaoEmAndamento();
  if (andamento.rodando) {
    return res.status(409).json({ message: "Ja existe uma atualizacao em andamento.", desde: andamento.desde });
  }

  // Limpa o log anterior para a tela nao mostrar a corrida passada como se
  // fosse esta.
  await fsp.writeFile(LOG, `Atualizacao solicitada em ${new Date().toISOString()}\n`).catch(() => undefined);
  // O andamento tambem: sem isto a barra abriria cheia, mostrando o fim da
  // atualizacao anterior como se fosse esta.
  await fsp.rm(ESTADO, { force: true }).catch(() => undefined);

  try {
    // A copia e refeita a cada corrida, a partir do script versionado.
    await fsp.copyFile(SCRIPT, COPIA);

    const processo = spawn("bash", [COPIA], {
      cwd: RAIZ,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      // A raiz vai pelo ambiente porque a copia nao consegue se localizar
      // sozinha. Sai daqui, de uma constante, e nao do corpo da requisicao.
      env: { ...process.env, REPO_ROOT: RAIZ },
    });

    processo.on("error", (erro) => {
      console.error("[sistema] nao foi possivel iniciar a atualizacao:", erro.message);
      fs.appendFileSync(LOG, `\n### FALHOU: nao foi possivel executar o script (${erro.message}) ###\n`);
      fs.rmSync(TRAVA, { force: true });
    });

    // Solta o processo: ele continua depois que a API reiniciar.
    processo.unref();

    return res.status(202).json({ message: "Atualizacao iniciada. Acompanhe pelo registro abaixo." });
  } catch (error) {
    console.error("[sistema] atualizacao:", error.message);
    return res.status(500).json({ message: "Nao foi possivel iniciar a atualizacao." });
  }
});

/** Registro da ultima atualizacao, para a tela acompanhar em tempo real. */
router.get("/update/log", async (req, res) => {
  const andamento = await atualizacaoEmAndamento();
  const progresso = await lerAndamento();

  try {
    const conteudo = await fsp.readFile(LOG, "utf8");
    const linhas = conteudo.split("\n");

    return res.json({
      atualizando: andamento.rodando,
      progresso,
      linhas: linhas.slice(-300),
    });
  } catch {
    return res.json({ atualizando: andamento.rodando, progresso, linhas: [] });
  }
});

module.exports = router;
