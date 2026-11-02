import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';

const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:3333';

// Rotas do backend expostas atraves deste servidor. Assim o navegador do
// operador nunca precisa falar direto com o backend (funciona em rede/producao).
const BACKEND_ROUTES = ['/api', '/uploads', '/auth', '/users', '/email-config'];

async function proxyToBackend(req: express.Request, res: express.Response) {
  const targetUrl = new URL(req.originalUrl, BACKEND_URL);

  try {
    const headers: Record<string, string> = {};
    if (req.headers['content-type']) headers['content-type'] = String(req.headers['content-type']);
    if (req.headers.authorization) headers.authorization = String(req.headers.authorization);
    if (req.headers.accept) headers.accept = String(req.headers.accept);

    // Quem pediu precisa chegar no back-end. Sem isto, os limites de taxa
    // dele veem o painel inteiro como uma pessoa so: vinte tentativas de
    // login erradas - de qualquer um - trancariam a porta para a equipe
    // toda, e a protecao contra forca bruta deixaria de ser por atacante.
    //
    // Vai o IP que ESTE servidor apurou, sobrescrevendo o que tenha vindo no
    // pedido: ninguem escolhe por qual IP e contado.
    const quemPediu = req.ip || req.socket.remoteAddress || '';
    if (quemPediu) headers['x-forwarded-for'] = quemPediu;
    headers['x-forwarded-proto'] = req.protocol;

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
    console.error('Backend indisponivel.', error);
    res.status(502).json({ message: 'Backend indisponivel.' });
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3001);

  // Atras do Nginx em producao, para o IP real do operador chegar aos limites
  // de taxa do back-end. Fora de producao nao: aqui nao ha Nginx na frente, e
  // acreditar no cabecalho deixaria qualquer um escolher o proprio IP.
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

  // Corpo bruto (Buffer) para repassar qualquer conteudo ao backend,
  // inclusive uploads multipart, sem corromper os dados.
  app.use(BACKEND_ROUTES, express.raw({ type: '*/*', limit: '50mb' }), proxyToBackend);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: { port: 24679 } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Mesma fila de conexoes da loja: o painel e menos movimentado, mas o
  // custo de uma fila maior e zero e o de uma pequena e conexao recusada.
  app.listen(PORT, '0.0.0.0', Number(process.env.BACKLOG || 4096), () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Proxying API requests to ${BACKEND_URL}`);
  });
}

startServer();
