// Aparencia da vitrine: tamanho do produto e blocos montados pelo lojista.
//
// Tudo o que entra aqui vai parar numa pagina publica, entao nada e gravado
// como veio: cada campo e conferido, cortado no tamanho e, no caso dos
// enderecos de imagem e video, obrigado a ser de um lugar que conhecemos.

const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const { publishAppearance } = require("../lib/publishCatalog");

const router = express.Router();

const TAMANHOS = ["compacto", "medio", "grande"];
const TIPOS_DE_BLOCO = ["categorias", "banner"];
const TIPOS_DE_MIDIA = ["imagem", "video"];

// Limites de quantidade. Nao sao burocracia: a vitrine e uma pagina so, e
// cem blocos nela seriam uma pagina que nao carrega.
const MAX_BLOCOS = 12;
const MAX_ITENS_POR_BLOCO = 12;

/**
 * Endereco de midia aceito.
 *
 * Caminho do proprio servidor (/uploads/...) ou um https de fora. Um
 * `javascript:` ou um `data:` aqui viraria execucao de codigo na loja.
 */
function endereco(valor) {
  const texto = String(valor || "").trim().slice(0, 500);
  if (!texto) return "";

  if (texto.startsWith("/uploads/") || texto.startsWith("/artes/")) return texto;

  try {
    return new URL(texto).protocol === "https:" ? texto : "";
  } catch {
    return "";
  }
}

const texto = (valor, limite) => String(valor || "").trim().slice(0, limite);

/** Slug de categoria: so o que pode virar endereco. */
const slug = (valor) =>
  String(valor || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 80);

function limparBloco(bruto, indice) {
  if (!bruto || typeof bruto !== "object") return null;

  const tipo = TIPOS_DE_BLOCO.includes(bruto.type) ? bruto.type : null;
  if (!tipo) return null;

  const base = {
    // O id serve so para a tela saber qual bloco e qual ao reordenar.
    id: texto(bruto.id, 40) || `bloco-${indice + 1}`,
    type: tipo,
    title: texto(bruto.title, 120),
    subtitle: texto(bruto.subtitle, 240),
  };

  if (tipo === "categorias") {
    const itens = Array.isArray(bruto.items) ? bruto.items.slice(0, MAX_ITENS_POR_BLOCO) : [];

    return {
      ...base,
      items: itens
        .map((item) => ({
          label: texto(item?.label, 60),
          categorySlug: slug(item?.categorySlug),
          imageUrl: endereco(item?.imageUrl),
          mobileImageUrl: endereco(item?.mobileImageUrl),
        }))
        // Um atalho de categoria sem categoria nao leva a lugar nenhum.
        .filter((item) => item.categorySlug && item.label),
    };
  }

  return {
    ...base,
    mediaType: TIPOS_DE_MIDIA.includes(bruto.mediaType) ? bruto.mediaType : "imagem",
    mediaUrl: endereco(bruto.mediaUrl),
    ctaLabel: texto(bruto.ctaLabel, 40),
    categorySlug: slug(bruto.categorySlug),
  };
}

/** Sempre existe uma aparencia: na primeira vez ela nasce no padrao. */
async function loadAppearance() {
  const existente = await prisma.storeAppearance.findFirst({ orderBy: { createdAt: "asc" } });
  if (existente) return existente;

  return prisma.storeAppearance.create({ data: {} });
}

function mapAppearance(config) {
  return {
    id: config.id,
    productCardSize: config.productCardSize,
    heroVideoUrl: config.heroVideoUrl || "",
    heroMobileUrl: config.heroMobileUrl || "",
    blocks: Array.isArray(config.blocks) ? config.blocks : [],
    popupEnabled: config.popupEnabled,
    popupTitle: config.popupTitle || "",
    popupMessage: config.popupMessage || "",
    popupImageUrl: config.popupImageUrl || "",
    popupButtonLabel: config.popupButtonLabel || "",
    popupTarget: config.popupTarget || "",
    popupDays: config.popupDays,
    updatedAt: config.updatedAt,
  };
}

router.get("/", authMiddleware, async (req, res) => {
  try {
    return res.json(mapAppearance(await loadAppearance()));
  } catch (error) {
    console.error("Falha ao carregar a aparencia da loja:", error.message);
    return res.status(500).json({ message: "Nao foi possivel carregar a aparencia da loja." });
  }
});

router.put("/", authMiddleware, permissionMiddleware("settings.manage"), async (req, res) => {
  try {
    const atual = await loadAppearance();
    const dados = {};

    if (req.body?.productCardSize !== undefined) {
      dados.productCardSize = TAMANHOS.includes(req.body.productCardSize) ? req.body.productCardSize : "medio";
    }

    if (req.body?.heroVideoUrl !== undefined) {
      // Passa pela mesma conferencia dos blocos: so caminho daqui ou https.
      dados.heroVideoUrl = endereco(req.body.heroVideoUrl);
    }

    if (req.body?.heroMobileUrl !== undefined) {
      dados.heroMobileUrl = endereco(req.body.heroMobileUrl);
    }

    if (req.body?.blocks !== undefined) {
      const lista = Array.isArray(req.body.blocks) ? req.body.blocks.slice(0, MAX_BLOCOS) : [];
      dados.blocks = lista.map(limparBloco).filter(Boolean);
    }

    if (req.body?.popupTitle !== undefined) dados.popupTitle = texto(req.body.popupTitle, 90);
    if (req.body?.popupMessage !== undefined) dados.popupMessage = texto(req.body.popupMessage, 300);
    if (req.body?.popupButtonLabel !== undefined) dados.popupButtonLabel = texto(req.body.popupButtonLabel, 40);

    // Mesma conferencia dos blocos: caminho daqui ou https. Um
    // "javascript:" aqui viraria execucao de codigo na loja.
    if (req.body?.popupImageUrl !== undefined) dados.popupImageUrl = endereco(req.body.popupImageUrl);

    // Destino so por slug: o botao leva a uma pagina DESTA loja. Aceitar
    // endereco livre aqui deixaria a propria vitrine mandando o cliente
    // para fora, e um popup e o lugar mais visivel do site.
    if (req.body?.popupTarget !== undefined) dados.popupTarget = slug(req.body.popupTarget);

    if (req.body?.popupDays !== undefined) {
      const dias = Number(req.body.popupDays);

      if (!Number.isFinite(dias) || dias < 0 || dias > 90) {
        return res.status(400).json({ message: "O intervalo do aviso deve ser de 0 a 90 dias." });
      }

      dados.popupDays = Math.round(dias);
    }

    // Ligar sem titulo nem imagem abriria uma caixa vazia na cara de quem
    // acabou de entrar na loja.
    if (req.body?.popupEnabled !== undefined) {
      const ligando = Boolean(req.body.popupEnabled);
      const titulo = dados.popupTitle ?? atual.popupTitle;
      const imagem = dados.popupImageUrl ?? atual.popupImageUrl;

      if (ligando && !String(titulo || "").trim() && !String(imagem || "").trim()) {
        return res.status(400).json({ message: "O aviso precisa de um titulo ou de uma imagem." });
      }

      dados.popupEnabled = ligando;
    }

    const config = await prisma.storeAppearance.update({ where: { id: atual.id }, data: dados });
    const publicado = await publishAppearance();

    return res.json({
      ...mapAppearance(config),
      publicado: Boolean(publicado?.published),
      message: publicado?.published
        ? "Aparencia salva e publicada no site."
        : "Aparencia salva. A loja ainda nao esta configurada para receber a publicacao.",
    });
  } catch (error) {
    console.error("Falha ao salvar a aparencia da loja:", error.message);
    return res.status(500).json({ message: "Nao foi possivel salvar a aparencia da loja." });
  }
});

module.exports = router;
module.exports.loadAppearance = loadAppearance;
