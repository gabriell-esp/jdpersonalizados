const express = require("express");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");

const router = express.Router();
const uploadRoot = path.join(process.cwd(), "uploads", "products");

fs.mkdirSync(uploadRoot, { recursive: true });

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

module.exports = router;
