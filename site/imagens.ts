import type express from 'express';
import crypto from 'crypto';
import fsp from 'fs/promises';
import path from 'path';

/**
 * Fotos da loja em WebP, no tamanho em que aparecem.
 *
 * O lojista envia a foto como saiu do celular, e a vitrine mostrava esse
 * arquivo inteiro num cartao de 160px. Aqui ela sai reduzida e em WebP, feita
 * na primeira vez que alguem pede e guardada em disco dali em diante.
 *
 * Sob demanda, e nao no upload, por dois motivos: vale tambem para as fotos
 * que ja estao no ar, sem reprocessar nada, e o original nunca e tocado -
 * mudar tamanho ou qualidade e so apagar a pasta de cache.
 *
 *   GET /img/640?src=/uploads/products/foto.jpg
 */

/** As mesmas de src/Imagem.tsx. Lista fechada: largura livre encheria o disco. */
const LARGURAS = new Set([160, 320, 640, 960, 1600]);
const QUALIDADE = 75;

const PASTA = path.join(process.cwd(), '.cache-imagens');
const MAXIMO_ORIGINAL = 40 * 1024 * 1024;
const TEMPO_LIMITE_MS = 15000;

/** So as pastas publicas da vitrine. Arte de cliente nao passa por aqui. */
const CAMINHO_LOCAL = /^\/uploads\/(products|vitrine)\/[\w-][\w.-]*\.(png|jpe?g|webp)$/i;
const CAMINHO_REMOTO = /\.(png|jpe?g|webp)$/i;

/** Quantas imagens sao geradas ao mesmo tempo: a VPS e a mesma da loja. */
const SIMULTANEAS = 2;

type Opcoes = {
  uploadsUrl: string;
  /** Origem do servidor de arquivos (CDN), ou '' quando desligado. */
  origemDosArquivos: () => string;
};

let vagas = SIMULTANEAS;
const espera: (() => void)[] = [];

async function comVaga<T>(tarefa: () => Promise<T>): Promise<T> {
  if (vagas > 0) vagas -= 1;
  else await new Promise<void>((seguir) => espera.push(seguir));

  try {
    return await tarefa();
  } finally {
    // A vaga passa direto para o proximo da fila, sem voltar ao contador.
    const proximo = espera.shift();
    if (proximo) proximo();
    else vagas += 1;
  }
}

export function servirImagens({ uploadsUrl, origemDosArquivos }: Opcoes): express.RequestHandler {
  // Dez visitantes abrindo a vitrine juntos geram cada foto uma vez so.
  const emAndamento = new Map<string, Promise<Buffer>>();

  /** Endereco de onde baixar o original, ou null quando nao e foto da loja. */
  const enderecoDoOriginal = (src: string): URL | null => {
    if (CAMINHO_LOCAL.test(src)) return new URL(src, uploadsUrl);

    try {
      const url = new URL(src);
      const origem = origemDosArquivos();

      // Fora do servidor de arquivos da loja, nada: sem isto qualquer um
      // usaria este endereco para fazer a VPS buscar o que quisesse.
      return origem && url.origin === origem && !url.search && CAMINHO_REMOTO.test(url.pathname) ? url : null;
    } catch {
      return null;
    }
  };

  const gerar = (original: URL, largura: number, arquivo: string) =>
    comVaga(async () => {
      const resposta = await fetch(original, { signal: AbortSignal.timeout(TEMPO_LIMITE_MS) });
      if (!resposta.ok) throw new Error(`original respondeu ${resposta.status}`);
      if (Number(resposta.headers.get('content-length') || 0) > MAXIMO_ORIGINAL) throw new Error('original grande demais');

      const { default: sharp } = await import('sharp');
      const webp = await sharp(Buffer.from(await resposta.arrayBuffer()))
        // Foto de celular vem deitada com um aviso para girar; o aviso se
        // perde na conversao, entao gira de verdade antes.
        .rotate()
        .resize({ width: largura, withoutEnlargement: true })
        .webp({ quality: QUALIDADE })
        .toBuffer();

      // Grava ao lado e renomeia: ninguem le um arquivo pela metade. Disco
      // cheio nao impede a entrega, so o cache.
      const temporario = `${arquivo}.${crypto.randomUUID()}.tmp`;
      await fsp
        .mkdir(PASTA, { recursive: true })
        .then(() => fsp.writeFile(temporario, webp))
        .then(() => fsp.rename(temporario, arquivo))
        .catch((erro) => console.error('[imagens] sem cache em disco:', erro.message));

      return webp;
    });

  return async (req, res) => {
    const largura = Number(req.params.largura);
    const src = typeof req.query.src === 'string' ? req.query.src : '';
    const original = LARGURAS.has(largura) ? enderecoDoOriginal(src) : null;

    if (!original) {
      res.status(404).type('txt').send('Nao encontrado');
      return;
    }

    const chave = crypto.createHash('sha256').update(`${QUALIDADE}|${largura}|${src}`).digest('hex');
    const arquivo = path.join(PASTA, `${chave}.webp`);

    try {
      let webp = await fsp.readFile(arquivo).catch(() => null);

      if (!webp) {
        let geracao = emAndamento.get(chave);

        if (!geracao) {
          geracao = gerar(original, largura, arquivo).finally(() => emAndamento.delete(chave));
          emAndamento.set(chave, geracao);
        }

        webp = await geracao;
      }

      // O nome do original leva a hora do envio: foto nova, endereco novo.
      res.setHeader('Cache-Control', 'public, max-age=2592000');
      res.type('image/webp').send(webp);
    } catch (erro) {
      // Nao deu para reduzir: a foto original e melhor do que foto nenhuma.
      console.error(`[imagens] ${src}:`, erro instanceof Error ? erro.message : erro);
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(302, src);
    }
  };
}
