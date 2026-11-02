// Teste de carga da loja, com k6.
//
// Simula gente navegando de verdade: abre a vitrine, carrega o que a pagina
// pede, olha a lista de uma categoria e entra num produto. Nao e um martelo
// numa URL so - o que derruba uma loja e o conjunto, nao um endereco.
//
//   k6 run scripts/carga/vitrine.js
//   k6 run -e VUS=1000 -e ALVO=https://jdpersonalizados.com scripts/carga/vitrine.js
//
// Variaveis:
//   ALVO      endereco da loja (padrao http://127.0.0.1:3100)
//   VUS       quantas pessoas ao mesmo tempo (padrao 100)
//   DURACAO   quanto tempo no pico (padrao 10m)
//
// Cada usuario simulado manda o proprio X-Forwarded-For. Em producao quem
// preenche esse cabecalho e o Nginx, com o IP de quem acessou; aqui ele faz o
// papel de "pessoas diferentes", senao as mil baterim no limite de taxa de um
// visitante so - o que seria um teste do limite, nao da loja.

import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Counter, Rate } from 'k6/metrics';

const ALVO = (__ENV.ALVO || 'http://127.0.0.1:3100').replace(/\/+$/, '');
const VUS = Number(__ENV.VUS || 100);
const DURACAO = __ENV.DURACAO || '10m';

/** Ajustes que a vitrine le ao abrir. Sao os mesmos pedidos do site real. */
const AJUSTES = ['status', 'appearance', 'company', 'marketing', 'payments', 'storage'];

const barrados = new Counter('pedidos_barrados_429');
const erros5xx = new Counter('erros_do_servidor');
const semCache = new Rate('respostas_sem_cache');

export const options = {
  scenarios: {
    vitrine: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: VUS },
        { duration: DURACAO, target: VUS },
        { duration: '20s', target: 0 },
      ],
      gracefulRampDown: '20s',
    },
  },
  thresholds: {
    // Em producao nao pode haver erro: e esta a linha que diz se passou.
    http_req_failed: ['rate<0.01'],
    erros_do_servidor: ['count==0'],
    pedidos_barrados_429: ['count==0'],
    // Meia pagina por segundo ja e lento para uma vitrine; dois segundos e
    // o ponto em que a pessoa desiste.
    http_req_duration: ['p(95)<800', 'p(99)<2000'],
  },
  // O teste e de servidor, nao de rede: sem isto o k6 reaproveitaria conexao
  // de um jeito que nenhum navegador reaproveita.
  noConnectionReuse: false,
  discardResponseBodies: false,
};

/** Um IP de mentira por usuario simulado, para o limite de taxa ver gente diferente. */
const ipDoUsuario = () => `10.${(__VU >> 16) & 255}.${(__VU >> 8) & 255}.${__VU & 255}`;

const cabecalhos = () => ({
  headers: { 'X-Forwarded-For': ipDoUsuario(), 'Accept-Encoding': 'gzip' },
});

/** Confere e contabiliza. Um 429 nao e "falha de rede", mas e falha para nos. */
function conferir(resposta, nome) {
  if (resposta.status === 429) barrados.add(1);
  if (resposta.status >= 500) erros5xx.add(1);

  const ok = check(resposta, {
    [`${nome}: respondeu 200`]: (r) => r.status === 200,
  });

  return ok;
}

export function setup() {
  // Pega o catalogo uma vez para saber em que produtos entrar. Um teste que
  // chuta slug mede o 404, nao a loja.
  const resposta = http.get(`${ALVO}/api/catalog/products`, cabecalhos());

  if (resposta.status !== 200) {
    throw new Error(`A loja nao respondeu o catalogo (HTTP ${resposta.status}). Esta no ar em ${ALVO}?`);
  }

  const produtos = resposta.json();
  const categorias = http.get(`${ALVO}/api/catalog/categories`, cabecalhos()).json();

  if (!Array.isArray(produtos) || produtos.length === 0) {
    throw new Error('A loja respondeu, mas sem nenhum produto publicado: nao ha o que testar.');
  }

  return {
    slugs: produtos.map((p) => p.slug).filter(Boolean),
    categorias: (Array.isArray(categorias) ? categorias : []).map((c) => c.slug).filter(Boolean),
  };
}

export default function (dados) {
  const comum = cabecalhos();

  group('abrir a loja', () => {
    const pagina = http.get(`${ALVO}/`, comum);
    conferir(pagina, 'pagina inicial');

    // O navegador dispara isto tudo junto ao abrir. Em paralelo, como ele faz.
    const respostas = http.batch([
      ['GET', `${ALVO}/api/catalog/products`, null, comum],
      ['GET', `${ALVO}/api/catalog/categories`, null, comum],
      ...AJUSTES.map((chave) => ['GET', `${ALVO}/api/catalog/settings/${chave}`, null, comum]),
    ]);

    for (const resposta of respostas) {
      conferir(resposta, 'dados da vitrine');
      semCache.add(!String(resposta.headers['Cache-Control'] || '').includes('max-age'));
    }
  });

  // Tempo olhando a vitrine antes de clicar em alguma coisa.
  sleep(Math.random() * 3 + 1);

  if (dados.categorias.length > 0) {
    group('filtrar por categoria', () => {
      const categoria = dados.categorias[Math.floor(Math.random() * dados.categorias.length)];
      const resposta = http.get(`${ALVO}/api/catalog/products?category=${categoria}`, comum);
      conferir(resposta, 'produtos da categoria');
    });

    sleep(Math.random() * 2 + 1);
  }

  group('entrar num produto', () => {
    const slug = dados.slugs[Math.floor(Math.random() * dados.slugs.length)];

    const pagina = http.get(`${ALVO}/${slug}`, comum);
    conferir(pagina, 'pagina do produto');

    const produto = http.get(`${ALVO}/api/catalog/products/${slug}`, comum);
    conferir(produto, 'dados do produto');
  });

  sleep(Math.random() * 4 + 2);
}
