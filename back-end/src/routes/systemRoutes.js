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

/** O processo de pid informado ainda existe? */
function processoVivo(pid) {
  if (!pid) return null;

  try {
    // Sinal 0 nao envia nada: so pergunta se da para enviar.
    process.kill(pid, 0);
    return true;
  } catch (erro) {
    // EPERM e processo de outro dono - existe, so nao e nosso.
    return erro.code === "EPERM";
  }
}

/**
 * Ha uma atualizacao rodando agora?
 *
 * A trava guarda a hora de inicio e o pid de quem esta trabalhando. O pid e o
 * que separa "demorando" de "morreu": um passo pode levar minutos, mas um
 * processo que nao existe mais nunca vai terminar passo nenhum - e sem essa
 * distincao a tela ficaria esperando para sempre.
 */
async function atualizacaoEmAndamento() {
  try {
    const conteudo = await fsp.readFile(TRAVA, "utf8");
    const [linhaData, linhaPid] = conteudo.trim().split("\n");

    const inicio = new Date(String(linhaData || "").trim());
    const pid = Number(String(linhaPid || "").trim()) || 0;
    const vivo = processoVivo(pid);

    // Trava com pid de um processo que ja morreu: ninguem esta atualizando.
    // Acontece quando a maquina cai no meio, e sem isto a trava ficaria no
    // caminho ate vencer meia hora depois.
    if (pid && vivo === false) {
      await fsp.unlink(TRAVA).catch(() => undefined);
      return { rodando: false, desde: null, pid, morreu: true };
    }

    if (Number.isNaN(inicio.getTime())) return { rodando: true, desde: null, pid };

    if (Date.now() - inicio.getTime() > TRAVA_VENCE_EM_MS) {
      // Travada ha tempo demais: considero morta, senao ninguem consegue
      // atualizar de novo sem entrar no servidor.
      await fsp.unlink(TRAVA).catch(() => undefined);
      return { rodando: false, desde: null, pid, venceu: true };
    }

    return { rodando: true, desde: inicio.toISOString(), pid };
  } catch {
    return { rodando: false, desde: null, pid: 0 };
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

    const atualizadoEm = dados.atualizadoEm || null;
    const marca = atualizadoEm ? new Date(atualizadoEm).getTime() : NaN;

    return {
      passo,
      total,
      nome: String(dados.nome || ""),
      situacao: String(dados.situacao || ""),
      detalhe: String(dados.detalhe || ""),
      inicio: dados.inicio || null,
      atualizadoEm,
      // Ha quanto tempo o script nao da sinal de vida. E com isto que a tela
      // distingue um passo demorado de uma atualizacao que morreu.
      paradoHaSegundos: Number.isNaN(marca) ? null : Math.max(0, Math.round((Date.now() - marca) / 1000)),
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
      // Mesma conta que o atualizar.sh faz para decidir se trava: so
      // arquivo VERSIONADO. Sem o --untracked-files=no a tela acusava
      // bloqueio por causa de um .env.bak ou de um log largado na pasta,
      // que o script deixa passar - e mandava o lojista procurar pelo
      // terminal um problema que nao existia.
      git(["status", "--porcelain", "--untracked-files=no"]),
    ]);

    const andamento = await atualizacaoEmAndamento();

    return res.json({
      commit,
      data,
      mensagem,
      ramo,
      // Alteracao feita direto no servidor impede o pull. Melhor a tela dizer
      // isso antes do que o script falhar depois.
      alteracoesLocais: sujo ? sujo.split("\n").filter(Boolean).length : 0,
      // Quais sao. Dizer "1 arquivo alterado" e mandar resolver pelo
      // terminal, sem dizer qual, obriga a caçar o que o servidor ja sabe.
      // Dez bastam: se for mais que isso, o terminal e o lugar mesmo.
      arquivosAlterados: sujo
        ? sujo
            .split("\n")
            .filter(Boolean)
            .slice(0, 10)
            .map((linha) => linha.slice(3).trim())
        : [],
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

/**
 * Em que pe esta, de verdade.
 *
 * O arquivo de estado diz o que o script escreveu por ultimo - e um script
 * morto deixa "rodando" escrito la para sempre. Por isso a situacao que vai
 * para a tela cruza as duas coisas: o que foi escrito e se ainda ha alguem
 * para escrever o proximo passo. Sem esse cruzamento, a barra fica parada no
 * meio sem nunca dizer que acabou.
 */
function situacaoGeral(andamento, progresso) {
  if (!progresso) return andamento.rodando ? "rodando" : "sem-registro";

  if (["concluido", "falhou", "interrompido"].includes(progresso.situacao)) {
    return progresso.situacao;
  }

  return andamento.rodando ? "rodando" : "interrompido";
}

/** Registro da ultima atualizacao, para a tela acompanhar em tempo real. */
router.get("/update/log", async (req, res) => {
  const andamento = await atualizacaoEmAndamento();
  const progresso = await lerAndamento();
  const situacao = situacaoGeral(andamento, progresso);

  let linhas = [];

  try {
    linhas = (await fsp.readFile(LOG, "utf8")).split("\n").slice(-300);
  } catch {
    linhas = [];
  }

  return res.json({
    atualizando: andamento.rodando,
    // "rodando" | "concluido" | "falhou" | "interrompido" | "sem-registro"
    situacao,
    progresso,
    linhas,
  });
});

module.exports = router;
