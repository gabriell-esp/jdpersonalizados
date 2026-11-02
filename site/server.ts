import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import { createServer as createViteServer } from 'vite';
import path from 'path';

// O site conversa APENAS com a store-api, que enxerga so o banco da loja.
// Nenhuma credencial do sistema interno passa por aqui.
const STORE_API_URL = process.env.STORE_API_URL || 'http://127.0.0.1:3334';
// As imagens dos produtos continuam servidas pelo sistema interno
const UPLOADS_URL = process.env.UPLOADS_URL || 'http://127.0.0.1:3333';

// Rotas do backend expostas atraves deste servidor (API e imagens de produtos).
const STORE_ROUTES = ['/api'];
const UPLOAD_ROUTES = ['/uploads'];

function proxyTo(baseUrl: string, stripApiPrefix = false) {
  return async (req: express.Request, res: express.Response) => {
    const path = stripApiPrefix ? req.originalUrl.replace(/^\/api/, '') : req.originalUrl;
    const targetUrl = new URL(path, baseUrl);

    try {
      const headers: Record<string, string> = {};
      if (req.headers['content-type']) headers['content-type'] = String(req.headers['content-type']);
      if (req.headers.accept) headers.accept = String(req.headers.accept);

      const hasBody = !['GET', 'HEAD'].includes(req.method) && Buffer.isBuffer(req.body) && req.body.length > 0;

      const response = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: hasBody ? req.body : undefined,
      });

      const contentType = response.headers.get('content-type');
      if (contentType) res.setHeader('content-type', contentType);

      // Sem isto o navegador rebaixava toda imagem de produto a cada visita:
      // o proxy copiava so o content-type e jogava fora o cache-control que
      // vinha do servidor de origem.
      for (const cabecalho of ['cache-control', 'etag', 'last-modified', 'content-disposition']) {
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
  const PORT = Number(process.env.PORT || 3000);
  const producao = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  // Atras de proxy/CDN em producao, para o IP real chegar aos limites de taxa
  if (producao) app.set('trust proxy', 1);

  // Cabecalhos de seguranca da loja publica. A CSP libera apenas o que o site
  // realmente usa; o pixel so e carregado se o visitante consentir.
  app.use(
    helmet({
      contentSecurityPolicy: producao
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'", 'https://connect.facebook.net'],
              connectSrc: ["'self'", 'https://connect.facebook.net', 'https://www.facebook.com'],
              // O site nao busca mais imagem de fora: a do topo saiu e o
              // resto vem do proprio servidor. Menos origem liberada, menos
              // lugar de onde algo inesperado poderia ser carregado.
              imgSrc: ["'self'", 'data:', 'https://www.facebook.com'],
              mediaSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
              fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
              frameSrc: ["'none'"],
              objectSrc: ["'none'"],
              baseUri: ["'self'"],
              formAction: ["'self'"],
              upgradeInsecureRequests: [],
            },
          }
        : false, // em desenvolvimento a CSP barraria o HMR do Vite
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );

  // O pacote do site sai com ~470 KB sem compressao e ~145 KB com ela. Numa
  // rede de celular essa diferenca e o que separa a loja de abrir rapido ou
  // deixar o cliente olhando para uma tela em branco.
  app.use(compression());

  // Corpo bruto (Buffer) para repassar qualquer conteudo ao backend sem corromper.
    // 16mb porque por aqui passa a arte do cliente (ate 12 MB). O mesmo valor
  // esta no client_max_body_size do Nginx.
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
    const CAMINHOS_RESERVADOS = new Set(['checkout', 'pedido-confirmado', 'assets']);
    const VALIDADE_MS = 5 * 60 * 1000;
    const slugsConhecidos = new Map<string, { existe: boolean; em: number }>();

    async function produtoExiste(slug: string) {
      const guardado = slugsConhecidos.get(slug);
      if (guardado && Date.now() - guardado.em < VALIDADE_MS) return guardado.existe;

      try {
        const resposta = await fetch(new URL(`/catalog/products/${encodeURIComponent(slug)}`, STORE_API_URL));
        const existe = resposta.ok;

        slugsConhecidos.set(slug, { existe, em: Date.now() });
        return existe;
      } catch {
        // Loja fora do ar nao e endereco errado: entregamos a pagina e deixamos
        // o site mostrar o proprio aviso, em vez de dizer que o produto sumiu.
        return true;
      }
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Loja (store-api): ${STORE_API_URL}`);
    console.log(`Imagens: ${UPLOADS_URL}`);
  });
}

startServer();
