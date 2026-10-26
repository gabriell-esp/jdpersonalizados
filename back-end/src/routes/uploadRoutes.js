const express = require("express");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");

const router = express.Router();
const uploadRoot = path.join(process.cwd(), "uploads", "products");
const artworkRoot = path.join(process.cwd(), "uploads", "artes");

fs.mkdirSync(uploadRoot, { recursive: true });
fs.mkdirSync(artworkRoot, { recursive: true });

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
  (req, res) => {
    const files = req.files || [];

    return res.status(201).json({
      files: files.map((file) => ({
        originalName: file.originalname,
        fileName: file.filename,
        url: `/uploads/products/${file.filename}`,
        size: file.size,
        mimeType: file.mimetype,
      })),
    });
  }
);

// Arte que o vendedor recebe do cliente na rua. Aceita imagem e PDF, que e
// como a arte costuma chegar, e vai para uma pasta separada das fotos do
// catalogo.
const artworkUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, artworkRoot),
    filename: (req, file, cb) => cb(null, nomeSeguro(file.originalname, "arte")),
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

router.post(
  "/artes",
  authMiddleware,
  permissionMiddleware("sales.create"),
  artworkUpload.single("arte"),
  (req, res) => {
    if (!req.file) return res.status(400).json({ message: "Nenhum arquivo recebido." });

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
