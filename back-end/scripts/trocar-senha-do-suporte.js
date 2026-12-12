// Troca a senha do login master de suporte.
//
// Essa senha nao fica no banco: ela e um hash bcrypt no .env do servidor
// (SUPPORT_MASTER_PASSWORD_HASH). E de proposito - e o acesso que permite
// subir o sistema do zero, sem nenhum usuario cadastrado, entao ele nao pode
// depender do banco nem de uma tela de "esqueci minha senha". Perder essa
// senha nao tem recuperacao: tem troca, que e o que este script faz.
//
//   node scripts/trocar-senha-do-suporte.js             (troca no .env)
//   node scripts/trocar-senha-do-suporte.js --mostrar   (so imprime o hash)
//
// A senha e digitada aqui, sem aparecer na tela. Nao vai por argumento nem
// por variavel de ambiente de proposito: argumento aparece no historico do
// shell e na lista de processos da maquina.
//
// O hash tem cifroes, e no .env isso exige aspas simples - escrever a mao e
// onde isso costuma dar errado. Por isso o script grava a linha ele mesmo.

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const bcrypt = require("bcryptjs");

const SO_MOSTRAR = process.argv.includes("--mostrar");
const CAMPO = "SUPPORT_MASTER_PASSWORD_HASH";
const ARQUIVO = path.resolve(__dirname, "..", ".env");

/** Minimo honesto: e a chave da casa, nao a senha do wi-fi. */
const MINIMO = 10;

/**
 * Pergunta as duas senhas sem ecoar o que e digitado.
 *
 * As respostas sao colhidas pelo evento "line" em vez de um question()
 * dentro do outro. Encadeado, o script so funcionava num terminal de
 * verdade: com a entrada vinda de um cano (printf | node, ou qualquer
 * automacao), as duas linhas chegam juntas, a segunda e entregue antes de a
 * segunda pergunta existir e some - o script entao dizia "nada foi digitado"
 * e saia sem trocar coisa nenhuma, tendo recebido as duas senhas.
 *
 * Enquanto a pessoa digita, a saida fica silenciada - a senha nao aparece na
 * tela nem fica no rolar do terminal depois.
 */
function perguntarSenhas() {
  return new Promise((pronto) => {
    const leitor = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });

    const escrever = process.stdout.write.bind(process.stdout);
    let escondendo = false;

    process.stdout.write = (pedaco, ...resto) => (escondendo ? true : escrever(pedaco, ...resto));

    const respostas = [];
    let terminou = false;

    const devolver = (valor) => {
      // "line" da segunda senha e "close" do fim da entrada podem chegar os
      // dois: quem chega primeiro decide, o outro nao faz nada.
      if (terminou) return;
      terminou = true;

      escondendo = false;
      process.stdout.write = escrever;
      leitor.close();
      pronto(valor);
    };

    escrever("Nova senha do suporte: ");
    escondendo = true;

    leitor.on("line", (linha) => {
      respostas.push(linha);
      escondendo = false;

      if (respostas.length === 1) {
        escrever("\nRepita a senha: ");
        escondendo = true;
        return;
      }

      escrever("\n");
      devolver({ primeira: respostas[0], segunda: respostas[1] });
    });

    // Entrada fechada antes das duas respostas: melhor dizer isso do que
    // ficar pendurado para sempre.
    leitor.on("close", () => devolver(null));
  });
}

/** Troca (ou acrescenta) a linha do campo, mexendo so nela. */
function gravarNoEnv(hash) {
  if (!fs.existsSync(ARQUIVO)) {
    throw new Error(`Nao encontrei o .env em ${ARQUIVO}. Rode este script dentro de back-end/.`);
  }

  const original = fs.readFileSync(ARQUIVO, "utf8");
  const quebra = original.includes("\r\n") ? "\r\n" : "\n";
  const linhas = original.split(/\r?\n/);
  const nova = `${CAMPO}='${hash}'`;

  const posicao = linhas.findIndex((linha) => linha.trimStart().startsWith(`${CAMPO}=`));

  if (posicao >= 0) linhas[posicao] = nova;
  else linhas.push(nova);

  // Grava num temporario e so entao renomeia: se a maquina cair no meio, o
  // .env continua inteiro. Um .env pela metade derruba o sistema.
  const temporario = `${ARQUIVO}.novo`;
  fs.writeFileSync(temporario, linhas.join(quebra), { mode: 0o600 });
  fs.renameSync(temporario, ARQUIVO);
}

(async () => {
  try {
    const respostas = await perguntarSenhas();

    if (!respostas) {
      console.error("Nada foi digitado. Nada foi alterado.");
      process.exit(1);
    }

    const { primeira, segunda } = respostas;

    if (primeira.length < MINIMO) {
      console.error(`A senha precisa ter ao menos ${MINIMO} caracteres. Nada foi alterado.`);
      process.exit(1);
    }

    if (primeira !== segunda) {
      console.error("As senhas nao sao iguais. Nada foi alterado.");
      process.exit(1);
    }

    const hash = bcrypt.hashSync(primeira, 12);

    if (SO_MOSTRAR) {
      console.log("Cole esta linha no .env do servidor (as aspas simples fazem parte):\n");
      console.log(`${CAMPO}='${hash}'`);
      console.log("\nDepois reinicie a API:  pm2 restart jd-api");
      return;
    }

    gravarNoEnv(hash);

    require("dotenv").config();
    const usuario = process.env.SUPPORT_MASTER_USERNAME || "suporte.master";

    console.log("Senha trocada no .env.");
    console.log(`Usuario: ${usuario}`);
    console.log("\nFalta reiniciar a API para ela valer:");
    console.log("  pm2 restart jd-api");
  } catch (erro) {
    console.error(`Nao deu para trocar a senha: ${erro.message}`);
    process.exit(1);
  }
})();
