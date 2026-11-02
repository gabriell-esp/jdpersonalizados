// Troca o endereco das imagens que sairam da VPS.
//
// Quando uma imagem sobe para o servidor de arquivos, o endereco antigo
// (/uploads/...) continua funcionando: o back-end encaminha para o CDN. Mas
// encaminhar custa uma ida a VPS por foto, e numa vitrine com vinte produtos
// sao vinte idas que nao precisavam existir. Por isso, assim que o arquivo
// chega la, o endereco guardado vira o do CDN e o navegador do cliente passa
// a ir direto.
//
// O encaminhamento continua de pe como rede de seguranca: endereco antigo que
// tenha escapado daqui - num rascunho, num pedido antigo, num lugar que a
// gente nao mapeou - nao quebra, so da a volta mais longa.

const prisma = require("./prisma");
const { publishAppearance, publishProduct } = require("./publishCatalog");

/**
 * Onde um endereco de imagem do painel pode estar guardado.
 *
 * Esta lista e a parte que envelhece: campo novo que receba upload precisa
 * entrar aqui, senao a foto dele continua dando a volta pelo encaminhamento.
 */
const CAMPOS = [
  { tabela: "product", campo: "mainImageUrl", chave: "id" },
  { tabela: "productImage", campo: "url", chave: "productId" },
  { tabela: "productVariant", campo: "imageUrl", chave: "productId" },
  { tabela: "productPersonalizationArt", campo: "url", chave: "productId" },
];

/** Troca os enderecos nos produtos e diz quais produtos mudaram. */
async function trocarNosProdutos(trocas) {
  const produtos = new Set();

  for (const { de, para } of trocas) {
    for (const alvo of CAMPOS) {
      const tabela = prisma[alvo.tabela];

      // Quem muda e descoberto antes da troca: depois dela o endereco antigo
      // nao existe mais para procurar.
      const linhas = await tabela.findMany({
        where: { [alvo.campo]: de },
        select: { [alvo.chave]: true },
      });

      if (linhas.length === 0) continue;

      for (const linha of linhas) produtos.add(linha[alvo.chave]);

      await tabela.updateMany({ where: { [alvo.campo]: de }, data: { [alvo.campo]: para } });
    }
  }

  return produtos;
}

/** Troca dentro de qualquer estrutura, mexendo so nos textos conhecidos. */
function trocarNoFundo(valor, mapa) {
  if (typeof valor === "string") return mapa.get(valor) ?? valor;
  if (Array.isArray(valor)) return valor.map((item) => trocarNoFundo(item, mapa));

  if (valor && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor).map(([chave, item]) => [chave, trocarNoFundo(item, mapa)]));
  }

  return valor;
}

/**
 * Troca os enderecos da aparencia (topo do site e blocos da vitrine).
 *
 * Os blocos sao um JSON montado pelo lojista, com imagem no bloco e em cada
 * atalho de categoria. Em vez de perseguir cada campo, troca por texto exato
 * no fundo da estrutura: so muda o que for identico a um endereco que acabou
 * de sair da VPS.
 */
async function trocarNaAparencia(mapa) {
  const config = await prisma.storeAppearance.findFirst({ orderBy: { createdAt: "asc" } });
  if (!config) return false;

  const heroVideoUrl = mapa.get(config.heroVideoUrl) ?? config.heroVideoUrl;
  const heroMobileUrl = mapa.get(config.heroMobileUrl) ?? config.heroMobileUrl;

  const blocos = Array.isArray(config.blocks) ? config.blocks : [];
  const novos = trocarNoFundo(blocos, mapa);

  const mudou =
    heroVideoUrl !== config.heroVideoUrl ||
    heroMobileUrl !== config.heroMobileUrl ||
    JSON.stringify(novos) !== JSON.stringify(blocos);

  if (!mudou) return false;

  await prisma.storeAppearance.update({
    where: { id: config.id },
    data: { heroVideoUrl, heroMobileUrl, blocks: novos },
  });

  return true;
}

/**
 * Aplica as trocas e republica so o que mudou.
 *
 * Republicar o catalogo inteiro a cada rodada da fila seria caro a toa: numa
 * migracao de centenas de fotos, a maioria dos produtos nao tem nada a ver
 * com os vinte arquivos daquela rodada.
 */
async function aplicarTrocas(trocas) {
  const lista = (trocas || []).filter((troca) => troca?.de && troca?.para && troca.de !== troca.para);
  if (lista.length === 0) return { produtos: 0, aparencia: false };

  const mapa = new Map(lista.map(({ de, para }) => [de, para]));

  let produtos = new Set();
  let aparencia = false;

  try {
    produtos = await trocarNosProdutos(lista);
    aparencia = await trocarNaAparencia(mapa);
  } catch (error) {
    // A imagem ja esta no CDN e o endereco antigo ainda encaminha para la.
    // Falhar aqui atrasa a troca, nao quebra a vitrine.
    console.error("[arquivos] nao foi possivel trocar os enderecos:", error.message);
  }

  for (const id of produtos) {
    await publishProduct(id).catch((error) =>
      console.error(`[arquivos] produto ${id} nao foi republicado:`, error.message),
    );
  }

  if (aparencia) {
    await publishAppearance().catch((error) =>
      console.error("[arquivos] aparencia nao foi republicada:", error.message),
    );
  }

  if (produtos.size || aparencia) {
    console.log(
      `[arquivos] endereco trocado para o CDN em ${produtos.size} produto(s)${aparencia ? " e na aparencia" : ""}.`,
    );
  }

  return { produtos: produtos.size, aparencia };
}

module.exports = { aplicarTrocas };
