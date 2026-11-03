const crypto = require("crypto");
const express = require("express");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");
const { guardarArquivo, guardarArquivos } = require("../lib/uploadQueue");

const router = express.Router();
const uploadRoot = path.join(process.cwd(), "uploads", "products");
const artworkRoot = path.join(process.cwd(), "uploads", "artes");
const vitrineRoot = path.join(process.cwd(), "uploads", "vitrine");

fs.mkdirSync(uploadRoot, { recursive: true });
fs.mkdirSync(artworkRoot, { recursive: true });
fs.mkdirSync(vitrineRoot, { recursive: true });

/** Nome de arquivo previsivel e sem acento, a partir do que o cliente enviou. */
function nomeSeguro(originalname, padrao) {
  const extension = path.extname(originalname).toLowerCase();
  const base =
    path
      .basename(originalname, extension)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase()
      .slice(0, 50) || padrao;

  return `${Date.now()}-${base}${extension}`;
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadRoot);
  },
  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const safeBaseName = path
      .basename(file.originalname, extension)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase()
      .slice(0, 50) || "produto";

    cb(null, `${Date.now()}-${safeBaseName}${extension}`);
  },
});

const upload = multer({
  storage,
  limits: {
    files: 12,
    fileSize: 8 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      cb(new Error("Envie apenas arquivos de imagem."));
      return;
    }

    cb(null, true);
  },
});

router.post(
  "/products",
  authMiddleware,
  roleMiddleware(["admin", "seller"]),
  upload.array("images", 12),
  async (req, res) => {
    const files = req.files || [];

    // Com o SFTP ligado, a URL devolvida ja e a publica do servidor de
    // arquivos; sem ele - ou se o envio falhar e o arquivo entrar na fila -,
    // continua sendo a local. Quem chama nao precisa saber qual dos dois foi:
    // as duas mostram a imagem.
    const enderecos = await guardarArquivos(
      files.map((file) => ({
        caminhoLocal: file.path,
        nomeRemoto: `produtos/${file.filename}`,
        urlLocal: `/uploads/products/${file.filename}`,
        tamanho: file.size,
        mimeType: file.mimetype,
      })),
    );

    const enviados = files.map((file, indice) => ({
      originalName: file.originalname,
      fileName: file.filename,
      url: enderecos[indice],
      size: file.size,
      mimeType: file.mimetype,
    }));

    return res.status(201).json({ files: enviados });
  }
);

// Arte que o vendedor recebe do cliente na rua. Aceita imagem e PDF, que e
// como a arte costuma chegar, e vai para uma pasta separada das fotos do
// catalogo.
const artworkUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, artworkRoot),
    // Nome sorteado, nao derivado do arquivo do cliente: num servidor de
    // arquivos publico, um nome com data e hora deixaria alguem varrer as
    // artes dos outros por tentativa.
    filename: (req, file, cb) =>
      cb(null, `${crypto.randomBytes(12).toString("hex")}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { files: 1, fileSize: 12 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const aceito = file.mimetype.startsWith("image/") || file.mimetype === "application/pdf";
    if (!aceito) {
      cb(new Error("Envie uma imagem ou um PDF."));
      return;
    }

    cb(null, true);
  },
});

// Imagem e video dos blocos da vitrine. Aceita video porque o lojista monta
// banners, e por isso o limite e maior que o das fotos de produto - um video
// curto de banner nao cabe em 8 MB.
//
// Video pesa, e pesa no disco da VPS. Com o servidor de arquivos (SFTP)
// ligado, o arquivo sai daqui assim que sobe.
const VITRINE_ACEITO = ["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm"];

const vitrineUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, vitrineRoot),
    filename: (req, file, cb) => cb(null, nomeSeguro(file.originalname, "vitrine")),
  }),
  limits: { files: 1, fileSize: 40 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!VITRINE_ACEITO.includes(file.mimetype)) {
      cb(new Error("Envie uma imagem (PNG, JPG, WEBP, GIF) ou um video MP4 ou WEBM."));
      return;
    }

    cb(null, true);
  },
});

router.post(
  "/vitrine",
  authMiddleware,
  permissionMiddleware("settings.manage"),
  vitrineUpload.single("arquivo"),
  async (req, res) => {
    if (!req.file) return res.status(400).json({ message: "Nenhum arquivo recebido." });

    return res.status(201).json({
      fileName: req.file.filename,
      url: await guardarArquivo({
        caminhoLocal: req.file.path,
        // "banners" porque e assim que o servidor de arquivos publica: so
        // produtos, categorias e banners sao servidos pelo CDN, e qualquer
        // outra pasta responde 404. O nome local segue "vitrine", que e como
        // o lojista chama a tela.
        nomeRemoto: `banners/${req.file.filename}`,
        urlLocal: `/uploads/vitrine/${req.file.filename}`,
        tamanho: req.file.size,
        mimeType: req.file.mimetype,
      }),
      size: req.file.size,
      mimeType: req.file.mimetype,
    });
  },
);

router.post(
  "/artes",
  authMiddleware,
  permissionMiddleware("sales.create"),
  artworkUpload.single("arte"),
  async (req, res) => {
    if (!req.file) return res.status(400).json({ message: "Nenhum arquivo recebido." });

    // A arte do cliente NAO vai para o CDN, e isto e de proposito.
    //
    // O servidor de arquivos publica tres pastas, e tudo o que esta nelas e
    // aberto na internet para quem souber o endereco. Arte de cliente e
    // material dele: nome, logo, as vezes documento. Fica no disco da VPS, de
    // onde o painel a entrega so para quem esta autenticado.
    //
    // Se um dia precisar sair daqui, o caminho e uma pasta privada no
    // servidor de arquivos - nao uma das publicas.
    return res.status(201).json({
      originalName: req.file.originalname,
      fileName: req.file.filename,
      url: `/uploads/artes/${req.file.filename}`,
      size: req.file.size,
      mimeType: req.file.mimetype,
    });
  }
);

module.exports = router;
