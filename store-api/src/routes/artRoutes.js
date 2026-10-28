const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");

const router = express.Router();

// A loja guarda a arte do cliente aqui, em disco proprio. E um lugar de
// passagem: quando o sistema interno importa o pedido, ele move o arquivo
// para o armazenamento definitivo e apaga esta copia. A API publica nunca
// recebe credencial do servidor de arquivos.
const pastaDasArtes = path.join(process.cwd(), "uploads", "artes");
fs.mkdirSync(pastaDasArtes, { recursive: true });

const TAMANHO_MAXIMO = 12 * 1024 * 1024;
const TIPOS_ACEITOS = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"];

// So aceitamos nomes gerados por nos: 24 digitos hexadecimais e a extensao.
// Isso fecha a porta para "../" e para qualquer nome vindo do cliente.
const NOME_VALIDO = /^[0-9a-f]{24}\.(png|jpe?g|webp|gif|pdf)$/;

const EXTENSOES = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
};

/**
 * O nome do arquivo e sorteado, nao derivado do que o cliente enviou.
 *
 * O arquivo fica acessivel por HTTP sem login, entao o nome e a unica
 * protecao: um nome previsivel (data e hora, por exemplo) deixaria alguem
 * varrer as artes de outros clientes por tentativa.
 */
const armazenamento = multer.diskStorage({
  destination: (req, file, cb) => cb(null, pastaDasArtes),
  filename: (req, file, cb) => {
    const sorteio = crypto.randomBytes(12).toString("hex");
    cb(null, `${sorteio}${EXTENSOES[file.mimetype] || ".bin"}`);
  },
});

const upload = multer({
  storage: armazenamento,
  limits: { files: 1, fileSize: TAMANHO_MAXIMO },
  fileFilter: (req, file, cb) => {
    if (!TIPOS_ACEITOS.includes(file.mimetype)) {
      cb(new Error("Envie uma imagem (PNG, JPG, WEBP, GIF) ou um PDF."));
      return;
    }
    cb(null, true);
  },
});

// Enviar arquivo custa disco e banda: limite mais apertado que o da vitrine.
const limiteDeEnvio = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Muitos envios seguidos. Aguarde alguns minutos." },
});

router.post("/", limiteDeEnvio, (req, res) => {
  upload.single("arte")(req, res, (erro) => {
    if (erro) {
      const porTamanho = erro.code === "LIMIT_FILE_SIZE";
      return res.status(400).json({
        message: porTamanho ? "A arte passa de 12 MB. Envie um arquivo menor." : erro.message,
      });
    }

    if (!req.file) return res.status(400).json({ message: "Nenhum arquivo recebido." });

    // O caminho vai sem o /api de proposito: e assim que ele fica util tanto
    // para o navegador (que acessa pelo proxy do site) quanto para o sistema
    // interno (que busca direto nesta API).
    return res.status(201).json({
      path: `/artes/${req.file.filename}`,
      name: req.file.originalname,
      size: req.file.size,
    });
  });
});

router.get("/:arquivo", (req, res) => {
  const { arquivo } = req.params;

  if (!NOME_VALIDO.test(arquivo)) {
    return res.status(404).json({ message: "Arquivo nao encontrado." });
  }

  const caminho = path.join(pastaDasArtes, arquivo);
  if (!fs.existsSync(caminho)) {
    return res.status(404).json({ message: "Arquivo nao encontrado." });
  }

  return res.sendFile(caminho);
});

module.exports = router;
module.exports.pastaDasArtes = pastaDasArtes;
module.exports.NOME_VALIDO = NOME_VALIDO;
