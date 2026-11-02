// Troca a chave que cifra as credenciais guardadas no banco.
//
// As credenciais de servico externo - Asaas, Melhor Envio, servidor de
// arquivos - e as senhas de e-mail ficam cifradas com uma chave derivada do
// INTEGRATIONS_SECRET (ou, quando ele esta vazio, do JWT_SECRET). Trocar essa
// chave sem mais nada tornaria tudo ilegivel de uma vez, e em silencio: o
// sistema so descobriria na hora de cobrar um cliente.
//
// Este script le com a chave antiga e grava com a nova, campo a campo. Nada
// precisa ser recadastrado.
//
//   node scripts/trocar-chave-das-credenciais.js                  (so mostra)
//   node scripts/trocar-chave-das-credenciais.js --aplicar        (grava)
//
// As duas chaves vem do ambiente, nunca de argumento - argumento aparece no
// histórico do shell e na lista de processos da maquina:
//
//   CHAVE_ANTIGA='...' CHAVE_NOVA='...' node scripts/trocar-chave-das-credenciais.js
//
// Nenhum valor decifrado e impresso. O que aparece e o nome do campo e se
// deu certo.

require("dotenv").config();

const prisma = require("../src/lib/prisma");
const { chaveDe, decryptWith, encryptWith } = require("../src/lib/integrations");

const APLICAR = process.argv.includes("--aplicar");

const ANTIGA = process.env.CHAVE_ANTIGA || "";
const NOVA = process.env.CHAVE_NOVA || "";

if (!ANTIGA || !NOVA) {
  console.error(
    "Informe as duas chaves pelo ambiente:\n" +
      "  CHAVE_ANTIGA='valor atual do INTEGRATIONS_SECRET (ou do JWT_SECRET, se aquele estiver vazio)'\n" +
      "  CHAVE_NOVA='valor novo'",
  );
  process.exit(1);
}

if (ANTIGA === NOVA) {
  console.error("As duas chaves sao iguais: nao ha o que trocar.");
  process.exit(1);
}

const chaveAntiga = chaveDe(ANTIGA);
const chaveNova = chaveDe(NOVA);

/** Campos cifrados, por tabela. Campo novo que guarde segredo entra aqui. */
const CAMPOS = {
  integration: ["secret", "accessToken", "refreshToken"],
  emailConfig: ["smtpPassword", "imapPassword"],
};

let lidos = 0;
let trocados = 0;
let vazios = 0;
const problemas = [];

/** Devolve o valor recifrado, ou null quando nao ha o que fazer. */
function recifrar(rotulo, guardado) {
  const valor = String(guardado || "");
  if (!valor) {
    vazios += 1;
    return null;
  }

  lidos += 1;

  let plano;

  try {
    plano = decryptWith(chaveAntiga, valor);
  } catch (erro) {
    // A chave antiga nao abre este valor. Acontece quando ela esta errada -
    // e, nesse caso, gravar por cima destruiria a credencial de vez.
    problemas.push(`${rotulo}: a chave antiga nao decifra (${erro.message})`);
    return null;
  }

  const novo = encryptWith(chaveNova, plano);

  // Confere antes de gravar: recifrar e barato, perder uma credencial nao.
  try {
    if (decryptWith(chaveNova, novo) !== plano) {
      problemas.push(`${rotulo}: a conferencia depois de recifrar nao bateu`);
      return null;
    }
  } catch (erro) {
    problemas.push(`${rotulo}: nao foi possivel reler o que seria gravado (${erro.message})`);
    return null;
  }

  trocados += 1;
  console.log(`  ${APLICAR ? "trocado" : "trocaria"}  ${rotulo}`);

  return novo;
}

async function tratarTabela(tabela, campos, rotuloDe) {
  const linhas = await prisma[tabela].findMany();

  for (const linha of linhas) {
    const dados = {};

    for (const campo of campos) {
      const novo = recifrar(`${rotuloDe(linha)}.${campo}`, linha[campo]);
      if (novo !== null) dados[campo] = novo;
    }

    if (APLICAR && Object.keys(dados).length > 0) {
      await prisma[tabela].update({ where: { id: linha.id }, data: dados });
    }
  }
}

(async () => {
  console.log(APLICAR ? "=== TROCANDO A CHAVE ===" : "=== SIMULACAO (nada sera gravado) ===");
  console.log("");

  try {
    await tratarTabela("integration", CAMPOS.integration, (linha) => linha.provider);
    await tratarTabela("emailConfig", CAMPOS.emailConfig, () => "email");
  } catch (erro) {
    console.error("\nFalhou:", erro.message);
    process.exit(1);
  }

  console.log("");
  console.log(`valores cifrados encontrados: ${lidos}`);
  console.log(`campos vazios (sem nada para trocar): ${vazios}`);
  console.log(`${APLICAR ? "trocados" : "seriam trocados"}: ${trocados}`);

  if (problemas.length > 0) {
    console.log("");
    console.log("### PROBLEMAS ###");
    for (const problema of problemas) console.log(`  ${problema}`);
    console.log("");
    console.log("Nada foi gravado para esses campos. Confira se a CHAVE_ANTIGA e mesmo a que esta em uso.");
    process.exit(1);
  }

  if (!APLICAR && trocados > 0) {
    console.log("");
    console.log("Deu certo na simulacao. Para gravar, repita com --aplicar.");
  }

  if (lidos === 0) {
    console.log("");
    console.log("Nao ha credencial cifrada no banco: pode trocar as chaves no .env sem mais nada.");
  }

  process.exit(0);
})();
