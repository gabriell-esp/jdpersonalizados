import express from 'express';
import { createServer as createViteServer } from 'vite';
import fsp from 'fs/promises';
import path from 'path';

// --- Aviso de atualizacao --------------------------------------------------
//
// Durante a atualizacao o back-end cai, e o painel precisa dizer isso em vez
// de mostrar erro em cada tela. A leitura e do disco, nao do back-end: ele e
// justamente quem esta fora. Perguntar a quem nao pode responder foi o que ja
// deixou uma atualizacao "em andamento" para sempre.
const RAIZ_DO_REPO = path.resolve(process.cwd(), '..');
const TRAVA_DE_ATUALIZACAO = path.join(RAIZ_DO_REPO, '.atualizacao.lock');
const ESTADO_DA_ATUALIZACAO = path.join(RAIZ_DO_REPO, '.atualizacao.estado.json');

/** Sem sinal de vida por mais que isto, a atualizacao morreu - e o painel volta. */
const SEM_SINAL_MS = 15 * 60 * 1000;

const SITUACOES_ENCERRADAS = ['concluido', 'falhou', 'interrompido'];

type EstadoDaAtualizacao = {
  atualizando: boolean;
  situacao: string;
  passo: number;
  total: number;
  nome: string;
  percentual: number;
};

const PARADO: EstadoDaAtualizacao = {
  atualizando: false,
  situacao: '',
  passo: 0,
  total: 0,
  nome: '',
  percentual: 0,
};

/**
 * Em que pe a atualizacao esta, lido do disco.
 *
 * O arquivo de estado e lido SEMPRE, e a trava decide apenas se ainda ha
 * alguem trabalhando. A ordem importa: a trava e apagada no instante em que o
 * script termina, e ler a trava primeiro fazia o estado final - o "concluido"
 * com os 100% - nunca chegar a ser lido. A barra parava no penultimo passo e
 * ficava la, porque o ultimo que ela conseguiu ver foi esse.
 */
async function lerAtualizacaoDoDisco(): Promise<EstadoDaAtualizacao> {
  let situacao = '';
  let passo = 0;
  let total = 0;
  let nome = '';
  let sinal = 0;

  try {
    const estado = JSON.parse(await fsp.readFile(ESTADO_DA_ATUALIZACAO, 'utf8'));

    situacao = String(estado.situacao || '');
    passo = Number(estado.passo) || 0;
    total = Number(estado.total) || 0;
    nome = String(estado.nome || '');

    const marca = Date.parse(String(estado.atualizadoEm || ''));
    if (!Number.isNaN(marca)) sinal = marca;
  } catch {
    // Nunca houve atualizacao por aqui.
    return PARADO;
  }

  // A trava diz se alguem ainda esta trabalhando. Some quando o script acaba.
  const trava = await fsp.stat(TRAVA_DE_ATUALIZACAO).catch(() => null);
  if (trava) sinal = Math.max(sinal, trava.mtimeMs);

  // Terminou, de um jeito ou de outro: nao esta mais atualizando, mas o
  // resultado continua valendo para a tela mostrar.
  const terminou = !trava || SITUACOES_ENCERRADAS.includes(situacao);

  // Nunca fica preso: passado o tempo sem sinal, a tela volta sozinha.
  const semSinal = sinal > 0 && Date.now() - sinal >= SEM_SINAL_MS;

  return {
    atualizando: !terminou && !semSinal,
    situacao: situacao || 'rodando',
    passo,
    total,
    nome,
    percentual: situacao === 'concluido' ? 100 : total > 0 ? Math.min(100, Math.round((passo / total) * 100)) : 0,
  };
}

let ultimaLeitura = { em: 0, valor: PARADO };

async function estadoDaAtualizacao() {
  if (Date.now() - ultimaLeitura.em < 2000) return ultimaLeitura.valor;

  const valor = await lerAtualizacaoDoDisco();
  ultimaLeitura = { em: Date.now(), valor };

  return valor;
}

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
      // 'manual' para o redirecionamento chegar ao navegador em vez de ser
      // seguido aqui. Dois casos dependem disso:
      //
      // - a volta do OAuth (Melhor Envio) termina num 302 para a tela de
      //   integracoes. Seguido aqui, o navegador recebia a pagina do painel
      //   com status 200 e sem o resultado na URL: a autorizacao acontecia e
      //   parecia nao ter acontecido.
      // - uma imagem que ja migrou para o servidor de arquivos responde 302
      //   apontando para la. Seguir aqui faria o arquivo passar pela VPS de
      //   novo, que e exatamente o que a migracao evita.
      redirect: 'manual',
    });

    const contentType = response.headers.get('content-type');
    if (contentType) res.setHeader('content-type', contentType);

    // Sem repassar estes, o redirecionamento vira uma resposta vazia e a
    // imagem e rebaixada a cada visita: o proxy copiava so o content-type e
    // jogava fora o resto.
    for (const cabecalho of ['location', 'cache-control', 'etag', 'last-modified', 'content-disposition']) {
      const valor = response.headers.get(cabecalho);
      if (valor) res.setHeader(cabecalho, valor);
    }

    const payload = Buffer.from(await response.arrayBuffer());
    res.status(response.status).send(payload);
  } catch (error) {
    console.error('Backend indisponivel.', error);
    res.status(502).json({ message: 'Backend indisponivel.' });
  }
}

async function startServer() {
  const app = express();

  // A porta vem de uma variavel so deste servico, nunca do PORT generico.
  //
  // PORT e lido por todo mundo: back-end, loja, painel. Basta um deles
  // repassar o proprio ambiente adiante - e foi o que a atualizacao fazia -
  // para dois servicos tentarem a mesma porta. O que acontece entao e um
  // deles reiniciando para sempre, e a tela do outro devolvendo 502.
  //
  // O painel nao tem .env proprio para disputar essa variavel, entao a saida
  // e nao disputar: aqui so vale PAINEL_PORT.
  const PORT = Number(process.env.PAINEL_PORT || 3001);

  if (process.env.PORT && Number(process.env.PORT) !== PORT) {
    console.warn(
      `[aviso] PORT=${process.env.PORT} veio no ambiente e foi ignorado: o painel usa ${PORT}. ` +
        'Para mudar, defina PAINEL_PORT.',
    );
  }

  // Atras do Nginx em producao, para o IP real do operador chegar aos limites
  // de taxa do back-end. Fora de producao nao: aqui nao ha Nginx na frente, e
  // acreditar no cabecalho deixaria qualquer um escolher o proprio IP.
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

  // Fica antes do proxy: e deste servidor que a resposta sai, justamente para
  // continuar respondendo quando o back-end estiver fora.
  app.get('/estado-do-sistema', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json(await estadoDaAtualizacao());
  });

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
