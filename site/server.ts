import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import { createServer as createViteServer } from 'vite';
import fsp from 'fs/promises';
import path from 'path';
import { servirImagens } from './imagens';
import { servirImagens } from './imagens';

// --- Aviso de atualizacao --------------------------------------------------
//
// Enquanto o sistema esta sendo atualizado, a loja nao pode fingir que esta
// tudo bem: a API cai no meio, e o visitante veria produto sumindo e carrinho
// falhando sem entender por que.
//
// A leitura e do disco, e nao da API, de proposito: durante a atualizacao a
// API e exatamente o que esta fora do ar. Perguntar a ela seria perguntar a
// quem nao pode responder - foi assim que uma atualizacao ficou "em
// andamento" para sempre.
const RAIZ_DO_REPO = path.resolve(process.cwd(), '..');
const TRAVA_DE_ATUALIZACAO = path.join(RAIZ_DO_REPO, '.atualizacao.lock');
const ESTADO_DA_ATUALIZACAO = path.join(RAIZ_DO_REPO, '.atualizacao.estado.json');

/** Sem sinal de vida por mais que isto, a atualizacao morreu - e a loja volta. */
const SEM_SINAL_MS = 15 * 60 * 1000;

const SITUACOES_ENCERRADAS = ['concluido', 'falhou', 'interrompido'];

async function lerAtualizacaoDoDisco() {
  try {
    const trava = await fsp.stat(TRAVA_DE_ATUALIZACAO);
    let sinal = trava.mtimeMs;
    let situacao = '';

    try {
      const estado = JSON.parse(await fsp.readFile(ESTADO_DA_ATUALIZACAO, 'utf8'));
      situacao = String(estado.situacao || '');

      const marca = Date.parse(String(estado.atualizadoEm || ''));
      if (!Number.isNaN(marca)) sinal = Math.max(sinal, marca);
    } catch {
      // Sem arquivo de estado: vale o que a trava diz.
    }

    if (SITUACOES_ENCERRADAS.includes(situacao)) return false;

    // A loja nunca fica presa no aviso: passado o tempo sem sinal, ela volta
    // sozinha, mesmo que a trava tenha ficado para tras.
    return Date.now() - sinal < SEM_SINAL_MS;
  } catch {
    return false;
  }
}

// A resposta vale por alguns segundos: cada visitante pergunta de tempos em
// tempos, e isto e um acesso a disco.
let ultimaLeitura = { em: 0, valor: false };

async function sistemaEmAtualizacao() {
  if (Date.now() - ultimaLeitura.em < 3000) return ultimaLeitura.valor;

  const valor = await lerAtualizacaoDoDisco();
  ultimaLeitura = { em: Date.now(), valor };

  return valor;
}

// O site conversa APENAS com a store-api, que enxerga so o banco da loja.
// Nenhuma credencial do sistema interno passa por aqui.
const STORE_API_URL = process.env.STORE_API_URL || 'http://127.0.0.1:3334';
// As imagens dos produtos continuam servidas pelo sistema interno
const UPLOADS_URL = process.env.UPLOADS_URL || 'http://127.0.0.1:3333';

// Rotas do backend expostas atraves deste servidor (API e imagens de produtos).
const STORE_ROUTES = ['/api'];
// As imagens, a cotacao de frete, a conta do cliente e o pagamento vem do
// sistema interno, nao da loja. O frete porque e la que mora o token do Melhor
// Envio, e ele nao atravessa para este lado; o pagamento pelo mesmo motivo,
// com as credenciais da Cielo e da Asaas; a conta porque o cadastro do cliente
// e o mesmo que o balcao usa - duas fichas fariam quem compra na loja fisica
// nao encontrar a compra na propria conta. O que passa por aqui continua sendo
// so o que o visitante digitou.
const UPLOAD_ROUTES = ['/uploads', '/frete', '/conta', '/pagamento'];

// Hosts do Silent Order Post da Cielo, usados pelo pagamento com cartao.
// Quem decide qual deles o navegador carrega e o sistema interno, que conhece
// o ambiente; a CSP precisa conhecer todos, porque e montada uma vez so.
const CIELO_SOP = [
  'https://transactionsandbox.pagador.com.br',
  'https://transaction.pagador.com.br',
  'https://transactionscus.pagador.com.br',
  'https://www.pagador.com.br',
];

/**
 * Dominio do servidor de arquivos, quando o suporte liga o SFTP no painel.
 *
 * As fotos passam a vir de fora, e a politica de seguranca de conteudo desta
 * loja libera imagem so do proprio dominio - sem este endereco na lista, o
 * navegador do cliente bloquearia as fotos novas. O sistema interno publica o
 * endereco na loja justamente para o site descobri-lo sozinho, sem ninguem
 * precisar editar arquivo de configuracao na VPS.
 *
 * E so o dominio publico, nunca credencial: usuario, senha e host do SFTP
 * ficam apenas no sistema interno.
 */
let origemDosArquivos = '';

async function lerOrigemDosArquivos() {
  try {
    const resposta = await fetch(new URL('/catalog/settings/storage', STORE_API_URL));
    if (!resposta.ok) return false;

    const dados = (await resposta.json()) as { assetsBaseUrl?: string };
    const bruto = String(dados?.assetsBaseUrl || '').trim();
    // So https, e so a origem: o que entra na CSP e o dominio, nao o caminho.
    const nova = bruto.startsWith('https://') ? new URL(bruto).origin : '';

    const mudou = nova !== origemDosArquivos;
    origemDosArquivos = nova;
    return mudou;
  } catch {
    // Loja fora do ar neste instante: a proxima leitura resolve.
    return false;
  }
}

function proxyTo(baseUrl: string, stripApiPrefix = false) {
  return async (req: express.Request, res: express.Response) => {
    const path = stripApiPrefix ? req.originalUrl.replace(/^\/api/, '') : req.originalUrl;
    const targetUrl = new URL(path, baseUrl);

    try {
      const headers: Record<string, string> = {};
      if (req.headers['content-type']) headers['content-type'] = String(req.headers['content-type']);
      if (req.headers.accept) headers.accept = String(req.headers.accept);
      // Sem isto a conta do cliente nunca entraria: o token fica neste
      // cabecalho, e o proxy jogava fora tudo o que nao estivesse na lista.
      if (req.headers.authorization) headers.authorization = String(req.headers.authorization);

      // Quem pediu precisa chegar do outro lado. Sem isto, a store-api ve
      // todos os visitantes com o IP deste servidor e o limite de taxa dela
      // vira um teto unico para a loja inteira: uma pessoa navegando rapido
      // deixaria todo mundo de fora.
      //
      // Vai o IP que ESTE servidor apurou, sobrescrevendo o que tenha vindo
      // no pedido - um visitante nao escolhe por qual IP ele e contado.
      const quemPediu = req.ip || req.socket.remoteAddress || '';
      if (quemPediu) headers['x-forwarded-for'] = quemPediu;
      headers['x-forwarded-proto'] = req.protocol;

      // Quem ja tem a versao atual pergunta se mudou. Sem repassar isto, a
      // pergunta nunca chega a quem sabe responder e o visitante recebe o
      // catalogo inteiro de novo.
      for (const condicao of ['if-none-match', 'if-modified-since']) {
        const valor = req.headers[condicao];
        if (valor) headers[condicao] = String(valor);
      }

      const hasBody = !['GET', 'HEAD'].includes(req.method) && Buffer.isBuffer(req.body) && req.body.length > 0;

      const response = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: hasBody ? req.body : undefined,
        // 'manual' para o redirecionamento chegar ao navegador em vez de ser
        // seguido aqui. Uma imagem que ja migrou para o servidor de arquivos
        // responde 302 apontando para la: seguir aqui faria o arquivo passar
        // pela VPS de novo, que e exatamente o que a migracao evita.
        redirect: 'manual',
      });

      const contentType = response.headers.get('content-type');
      if (contentType) res.setHeader('content-type', contentType);

      // Sem isto o navegador rebaixava toda imagem de produto a cada visita:
      // o proxy copiava so o content-type e jogava fora o cache-control que
      // vinha do servidor de origem.
      for (const cabecalho of ['cache-control', 'etag', 'last-modified', 'content-disposition', 'location']) {
        const valor = response.headers.get(cabecalho);
        if (valor) res.setHeader(cabecalho, valor);
      }

      const payload = Buffer.from(await response.arrayBuffer());
      res.status(response.status).send(payload);
    } catch (error) {
      console.error('Servico indisponivel.', error);
      res.status(502).json({ message: 'Servico indisponivel no momento.' });
    }
  };
}

async function startServer() {
  const app = express();

  // A porta vem de uma variavel so deste servico, nunca do PORT generico.
  // PORT e lido por todo mundo - back-end, loja, painel -, e basta um deles
  // repassar o proprio ambiente adiante para dois servicos tentarem a mesma
  // porta: um reinicia para sempre e o outro devolve 502. A loja nao tem .env
  // proprio para disputar essa variavel, entao nao disputa.
  const PORT = Number(process.env.SITE_PORT || 3000);

  if (process.env.PORT && Number(process.env.PORT) !== PORT) {
    console.warn(
      `[aviso] PORT=${process.env.PORT} veio no ambiente e foi ignorado: a loja usa ${PORT}. ` +
        'Para mudar, defina SITE_PORT.',
    );
  }
  const producao = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  // Atras de proxy/CDN em producao, para o IP real chegar aos limites de taxa
  if (producao) app.set('trust proxy', 1);

  // Cabecalhos de seguranca da loja publica. A CSP libera apenas o que o site
  // realmente usa; o pixel so e carregado se o visitante consentir.
  app.use(
    helmet({
      // A CSP vem logo abaixo, montada a parte: ela e a unica que depende de
      // configuracao (o dominio do servidor de arquivos).
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );

  // Em desenvolvimento a CSP barraria o HMR do Vite.
  if (producao) {
    const montarCsp = (origem: string) => {
      // Imagem e video vem do proprio dominio e, com o SFTP ligado, tambem do
      // servidor de arquivos. Mais nada: menos origem liberada, menos lugar de
      // onde algo inesperado poderia ser carregado.
      const midia = origem ? ["'self'", origem] : ["'self'"];

      return helmet.contentSecurityPolicy({
        directives: {
          defaultSrc: ["'self'"],
          // O pagamento com cartao carrega o script da propria Cielo: e ele
          // que leva o numero do cartao do navegador direto para la, sem
          // passar por este servidor. Sem estes enderecos liberados o campo
          // de cartao simplesmente nao funciona. Sao quatro hosts porque a
          // Cielo usa um para sandbox, um para producao, e a documentacao
          // deles e o exemplo oficial divergem no de producao.
          scriptSrc: ["'self'", 'https://connect.facebook.net', ...CIELO_SOP],
          connectSrc: [
            "'self'",
            'https://connect.facebook.net',
            'https://www.facebook.com',
            ...CIELO_SOP,
          ],
          // As logos das transportadoras vem do Melhor Envio e aparecem no
          // checkout, ao lado de cada opcao de entrega. Sem este endereco na
          // lista, o navegador do cliente bloquearia todas elas - e o back-end
          // so devolve logo que venha deste dominio, justamente para a lista
          // poder ser curta.
          imgSrc: [...midia, 'data:', 'https://www.facebook.com', 'https://melhorenvio.com.br'],
          mediaSrc: midia,
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
          frameSrc: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: [],
        },
      });
    };

    await lerOrigemDosArquivos();
    let csp = montarCsp(origemDosArquivos);

    // O suporte pode ligar o SFTP depois do site ja estar no ar. Reler de
    // tempo em tempo evita ter que reiniciar o site para as fotos novas
    // aparecerem - e e so uma consulta leve a cada cinco minutos.
    setInterval(() => {
      void lerOrigemDosArquivos().then((mudou) => {
        if (!mudou) return;

        csp = montarCsp(origemDosArquivos);
        console.log(`Servidor de arquivos: ${origemDosArquivos || 'desligado'}`);
      });
    }, 5 * 60 * 1000).unref();

    app.use((req, res, next) => csp(req, res, next));
  }

  // O pacote do site sai com ~470 KB sem compressao e ~145 KB com ela. Numa
  // rede de celular essa diferenca e o que separa a loja de abrir rapido ou
  // deixar o cliente olhando para uma tela em branco.
  app.use(compression());

  // Middleware para cache agressivo de assets
  app.use((req, res, next) => {
    // Service Worker deve ser sempre revalidado
    if (req.path === '/service-worker.js') {
      res.setHeader('Cache-Control', 'max-age=3600, must-revalidate');
      return next();
    }

    // Assets com hash no nome podem ser cacheados para sempre
    if (/\.[a-z0-9]{8,}\.[a-z0-9]+$/i.test(req.path)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return next();
    }

    // Fonts: cache agressivo (1 ano)
    if (/\.woff2?$|\.ttf$|fonts\.googleapis/i.test(req.path)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return next();
    }

    return next();
  });

  // Corpo bruto (Buffer) para repassar qualquer conteudo ao backend sem corromper.
    // 16mb porque por aqui passa a arte do cliente (ate 12 MB). O mesmo valor
  // esta no client_max_body_size do Nginx.
  // A loja pergunta isto de tempos em tempos para saber se deve mostrar o
  // aviso de atualizacao. Fica antes do proxy e do curinga da SPA: e deste
  // servidor que a resposta sai, nao da API.
  app.get('/estado-do-sistema', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ atualizando: await sistemaEmAtualizacao() });
  });

  // Em desenvolvimento a CSP nao e montada, e e ela que descobre esta origem.
  if (!producao) await lerOrigemDosArquivos();
  app.get('/img/:largura', servirImagens({ uploadsUrl: UPLOADS_URL, origemDosArquivos: () => origemDosArquivos }));

  // Em desenvolvimento a CSP nao e montada, e e ela que descobre esta origem.
  if (!producao) await lerOrigemDosArquivos();
  app.get('/img/:largura', servirImagens({ uploadsUrl: UPLOADS_URL, origemDosArquivos: () => origemDosArquivos }));

  app.use(STORE_ROUTES, express.raw({ type: '*/*', limit: '16mb' }), proxyTo(STORE_API_URL, true));
  app.use(UPLOAD_ROUTES, express.raw({ type: '*/*', limit: '2mb' }), proxyTo(UPLOADS_URL));

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: { port: 24680 } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');

    // Os arquivos de /assets levam o hash do conteudo no nome: mudou o
    // conteudo, muda o nome. Entao podem ser guardados para sempre. O
    // index.html nao: e ele que aponta para os nomes novos.
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, caminho) => {
          const comHash = /[.-][a-z0-9_-]{8,}\.[a-z0-9]+$/i.test(path.basename(caminho));
          res.setHeader(
            'Cache-Control',
            comHash ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
          );
        },
      }),
    );

    /**
     * O endereco de um produto e o dominio mais o slug dele. Para o buscador
     * (e para o navegador) esse endereco tem de responder 200; um endereco
     * inventado tem de responder 404. Quem sabe a diferenca e a store-api,
     * entao perguntamos a ela - guardando a resposta por alguns minutos, para
     * nao transformar cada visita em duas viagens.
     */
    const CAMINHOS_RESERVADOS = new Set(['checkout', 'pedido-confirmado', 'minha-conta', 'assets']);
    const VALIDADE_MS = 5 * 60 * 1000;
    // Teto de slugs lembrados: o slug vem da URL, e sem limite quem varre a
    // loja chutando enderecos iria enchendo a memoria deste servidor.
    const MAXIMO_LEMBRADO = 2000;
    const slugsConhecidos = new Map<string, { resposta: Promise<boolean>; ate: number }>();

    function produtoExiste(slug: string) {
      const agora = Date.now();
      const guardado = slugsConhecidos.get(slug);
      if (guardado && agora < guardado.ate) return guardado.resposta;

      // Guarda a promessa, nao o resultado: com mil pessoas abrindo o link do
      // mesmo produto no mesmo instante, a store-api recebe uma pergunta, nao
      // mil.
      const resposta = fetch(new URL(`/catalog/products/${encodeURIComponent(slug)}`, STORE_API_URL))
        .then((r) => r.ok)
        .catch(() => {
          // Loja fora do ar nao e endereco errado: entregamos a pagina e
          // deixamos o site mostrar o proprio aviso, em vez de dizer que o
          // produto sumiu. E nao guardamos esse "sim" de consolo.
          slugsConhecidos.delete(slug);
          return true;
        });

      if (slugsConhecidos.size >= MAXIMO_LEMBRADO) {
        for (const [chave, item] of slugsConhecidos) {
          if (agora >= item.ate) slugsConhecidos.delete(chave);
        }

        if (slugsConhecidos.size >= MAXIMO_LEMBRADO) slugsConhecidos.clear();
      }

      slugsConhecidos.set(slug, { resposta, ate: agora + VALIDADE_MS });
      return resposta;
    }
    // Express 5: o curinga precisa de nome.
    //
    // A loja e uma SPA: so "/" existe de verdade. Qualquer outro endereco
    // devolve a mesma pagina, mas com status 404 - o visitante ve a tela de
    // "pagina nao encontrada" e o buscador recebe o codigo certo, em vez de
    // um 200 em pagina que nao existe (soft 404). Um caminho com extensao
    // (/foto.png) e arquivo que faltou: devolve 404 seco, sem o HTML.
    /**
     * A raiz tem rota propria: o curinga do Express 5 nao casa com "/", e o
     * express.static deixou de servir o index (index: false) para que o HTML
     * saia sempre com revalidacao, nunca com o cache dos arquivos de /assets.
     */
    app.get('/', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });

    app.get('/*splat', async (req, res) => {
      const pedido = req.path;
      const pareceArquivo = /\.[a-z0-9]{2,8}$/i.test(pedido);

      if (pareceArquivo) {
        res.status(404).type('txt').send('Nao encontrado');
        return;
      }

      const entregar = (status: number) => {
        // O HTML sempre revalidado: e ele que aponta para os arquivos novos
        // depois de cada atualizacao do sistema.
        res.setHeader('Cache-Control', 'no-cache');
        res.status(status).sendFile(path.join(distPath, 'index.html'));
      };

      const partes = pedido.split('/').filter(Boolean);
      const slug = partes.length === 1 ? decodeURIComponent(partes[0]).toLowerCase() : '';

      if (!slug || CAMINHOS_RESERVADOS.has(slug)) {
        entregar(slug ? 200 : 404);
        return;
      }

      entregar((await produtoExiste(slug)) ? 200 : 404);
    });
  }

  /**
   * Fila de conexoes esperando para serem aceitas.
   *
   * O padrao do Node sao 511. Quando muita gente abre a loja no mesmo
   * instante - um disparo de e-mail, um post que viralizou -, cada navegador
   * abre varias conexoes de uma vez e essa fila estoura. O visitante nao ve
   * "servidor ocupado": ve a conexao recusada, que e pior, porque nem chega
   * a virar um pedido e nao aparece em log nenhum.
   */
  const FILA_DE_CONEXOES = Number(process.env.BACKLOG || 4096);

  app.listen(PORT, '0.0.0.0', FILA_DE_CONEXOES, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Loja (store-api): ${STORE_API_URL}`);
    console.log(`Imagens: ${UPLOADS_URL}`);
  });
}

startServer();
