import express from 'express';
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
              imgSrc: ["'self'", 'data:', 'https://images.unsplash.com', 'https://www.facebook.com'],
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
    app.use(express.static(distPath));
    // Express 5: o curinga precisa de nome.
    //
    // A loja e uma SPA: so "/" existe de verdade. Qualquer outro endereco
    // devolve a mesma pagina, mas com status 404 - o visitante ve a tela de
    // "pagina nao encontrada" e o buscador recebe o codigo certo, em vez de
    // um 200 em pagina que nao existe (soft 404). Um caminho com extensao
    // (/foto.png) e arquivo que faltou: devolve 404 seco, sem o HTML.
    app.get('/*splat', (req, res) => {
      const pedido = req.path;
      const pareceArquivo = /\.[a-z0-9]{2,8}$/i.test(pedido);

      if (pareceArquivo) {
        res.status(404).type('txt').send('Nao encontrado');
        return;
      }

      res.status(pedido === '/' ? 200 : 404).sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Loja (store-api): ${STORE_API_URL}`);
    console.log(`Imagens: ${UPLOADS_URL}`);
  });
}

startServer();
