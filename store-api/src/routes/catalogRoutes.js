// Vitrine publica: o que o site mostra ao visitante.
//
// Tudo aqui e leitura do que o sistema interno publicou, e e igual para todo
// mundo - entao e guardado por alguns segundos em vez de perguntar ao banco a
// cada visita. Numa promocao com mil pessoas na mesma pagina, a diferenca e
// entre o banco responder mil vezes a mesma pergunta ou responder uma.

const crypto = require("crypto");
const express = require("express");
const prisma = require("../lib/prisma");
const { lembrar } = require("../lib/cache");
const { storeStatus } = require("../lib/storeStatus");

const router = express.Router();

// Validade do que fica guardado. Curta o bastante para uma troca de preco
// aparecer logo, longa o bastante para o banco nao sentir a hora do pico.
const VITRINE_MS = 60_000;
const PRODUTO_MS = 60_000;
const MENU_MS = 120_000;
const AJUSTES_MS = 120_000;

/**
 * O pixel tem validade curta porque e o unico ajuste que alguem fica
 * ligando e desligando e conferindo na hora, com a extensao da Meta aberta.
 *
 * Com os mesmos dois minutos dos outros, ligar o pixel e nao ver nada por
 * quatro minutos - dois aqui, dois no navegador - parece exatamente o
 * mesmo que o pixel estar quebrado. Quem esta configurando desiste antes
 * de o cache vencer. Sao dois campos de texto por visita: guardar por
 * quinze segundos ja protege o banco de qualquer pico.
 */
const PIXEL_MS = 15_000;

/**
 * Ajustes que a vitrine pode pedir.
 *
 * Lista fechada de proposito: esta rota e publica, e sem ela qualquer coisa
 * que o sistema interno venha a publicar na loja - hoje ou daqui a um ano -
 * ficaria ao alcance de quem souber adivinhar o nome.
 */
const AJUSTES_PUBLICOS = new Set([
  "appearance",
  "company",
  "marketing",
  "payments",
  "status",
  "storage",
]);

/** Diz ao navegador (e ao CDN) que pode guardar isto pelo mesmo tempo. */
const guardavel = (res, validadeMs) =>
  res.setHeader("Cache-Control", `public, max-age=${Math.floor(validadeMs / 1000)}`);

/**
 * Resposta pronta: o texto JSON e a etiqueta dele, guardados juntos.
 *
 * Uma vitrine com duzentos produtos da uns 400 KB de JSON. Montar esse texto
 * - e calcular a etiqueta dele - a cada visita e o tipo de trabalho que nao
 * aparece em teste pequeno e derruba o servidor no pico: e sempre o mesmo
 * texto. Aqui ele e montado uma vez por validade e so copiado depois.
 */
const prontaParaEnviar = (chave, validadeMs, carregar) =>
  lembrar(chave, validadeMs, async () => {
    const texto = JSON.stringify(await carregar());
    const resumo = crypto.createHash("sha1").update(texto).digest("base64");

    return { texto, etag: `W/"${texto.length.toString(16)}-${resumo}"` };
  });

/**
 * Envia a resposta pronta, com 304 para quem ja tem esta versao.
 *
 * Com a etiqueta vinda do cache, o Express nao precisa calcular o resumo do
 * corpo de novo - e quem volta a loja recebe uma resposta vazia em vez de
 * 400 KB.
 */
function responder(req, res, pronta, validadeMs) {
  guardavel(res, validadeMs);
  res.setHeader("ETag", pronta.etag);

  if (req.headers["if-none-match"] === pronta.etag) return res.status(304).end();

  res.type("application/json");
  return res.send(pronta.texto);
}

function mapProduct(product) {
  return {
    ...product,
    price: Number(product.price),
    promotionalPrice: product.promotionalPrice === null ? null : Number(product.promotionalPrice),
    weight: Number(product.weight),
  };
}

/**
 * Menu de categorias publicado pelo sistema interno, em dois niveis.
 *
 * Quando ainda nao foi publicado - sistema antigo, primeira subida -, cai no
 * jeito velho: a lista achatada tirada dos produtos. Menu sem hierarquia e
 * pior, mas e melhor do que loja sem menu nenhum.
 */
const arvoreDeCategorias = () =>
  lembrar("categorias", MENU_MS, async () => {
    const publicado = await prisma.storeSetting.findUnique({ where: { key: "categories" } });
    const lista = publicado?.value?.categories;

    if (Array.isArray(lista)) return lista;

    const products = await prisma.publishedProduct.findMany({
      select: { categoryName: true, categorySlug: true },
    });

    const categories = new Map();
    for (const product of products) {
      if (product.categorySlug) {
        categories.set(product.categorySlug, {
          name: product.categoryName,
          slug: product.categorySlug,
          children: [],
        });
      }
    }

    return Array.from(categories.values());
  });

/** A categoria pedida mais as subcategorias dela. */
async function ramoDaCategoria(slug) {
  const arvore = await arvoreDeCategorias();
  const raiz = arvore.find((categoria) => categoria.slug === slug);

  if (!raiz) return [slug];

  return [slug, ...(raiz.children || []).map((filho) => filho.slug)];
}

/** Slug que pode virar chave de consulta. Barra o resto antes do banco. */
const slugValido = (valor) => /^[a-z0-9][a-z0-9-]{0,118}[a-z0-9]$|^[a-z0-9]$/.test(valor);

// Vitrine: apenas o que foi publicado pelo sistema interno.
// Com as vendas suspensas a vitrine fica vazia - o catalogo continua gravado,
// so deixa de ser entregue.
router.get("/products", async (req, res) => {
  const status = await storeStatus();
  if (!status.salesEnabled) return res.json([]);

  const categorySlug = String(req.query.category || "").trim().toLowerCase();
  if (categorySlug && !slugValido(categorySlug)) return res.json([]);

  // Suporta paginacao: limit (padrão 30) e skip (padrão 0)
  // Sem limite maximo pela API, mas o navegador rejeita 304 se o cache mudar de tamanho
  const limit = Math.min(Math.max(1, Number(req.query.limit) || 30), 100);
  const skip = Math.max(0, Number(req.query.skip) || 0);

  // Chave do cache leva em conta paginacao
  const cacheKey = `vitrine:${categorySlug}:${skip}:${limit}`;

  const pronta = await prontaParaEnviar(cacheKey, VITRINE_MS, async () => {
    const where = {};

    if (categorySlug) {
      // Pedir uma categoria traz tambem o que esta nas subcategorias dela.
      // Uma categoria de cima quase nunca tem produto direto: filtrar so pelo
      // slug dela devolveria uma vitrine vazia.
      const ramo = await ramoDaCategoria(categorySlug);
      where.categorySlug = ramo.length > 1 ? { in: ramo } : categorySlug;
    }

    const linhas = await prisma.publishedProduct.findMany({
      where,
      orderBy: { publishedAt: "desc" },
      take: limit,
      skip: skip,
    });

    return linhas.map(mapProduct);
  });

  return responder(req, res, pronta, VITRINE_MS);
});

router.get("/products/:slug", async (req, res) => {
  const status = await storeStatus();
  if (!status.salesEnabled) return res.status(404).json({ message: "Produto nao encontrado." });

  const slug = String(req.params.slug || "").toLowerCase();
  if (!slugValido(slug)) return res.status(404).json({ message: "Produto nao encontrado." });

  // O nao-encontrado tambem fica guardado, e de proposito: quem varre a loja
  // chutando enderecos nao pode transformar cada chute numa ida ao banco.
  const pronta = await prontaParaEnviar(`produto:${slug}`, PRODUTO_MS, async () => {
    const linha = await prisma.publishedProduct.findUnique({ where: { slug } });
    return linha ? mapProduct(linha) : null;
  });

  if (pronta.texto === "null") return res.status(404).json({ message: "Produto nao encontrado." });

  return responder(req, res, pronta, PRODUTO_MS);
});

router.get("/categories", async (req, res) => {
  const status = await storeStatus();
  if (!status.salesEnabled) return res.json([]);

  const pronta = await prontaParaEnviar("categorias:json", MENU_MS, arvoreDeCategorias);

  return responder(req, res, pronta, MENU_MS);
});

// Configuracoes publicas publicadas pelo sistema interno (ex.: pixel)
router.get("/settings/:key", async (req, res) => {
  const key = String(req.params.key || "");
  if (!AJUSTES_PUBLICOS.has(key)) return res.status(404).json({});

  const validade = key === "marketing" ? PIXEL_MS : AJUSTES_MS;

  const pronta = await prontaParaEnviar(`ajuste:${key}`, validade, async () => {
    const setting = await prisma.storeSetting.findUnique({ where: { key } });
    return setting?.value || {};
  });

  return responder(req, res, pronta, validade);
});

module.exports = router;
