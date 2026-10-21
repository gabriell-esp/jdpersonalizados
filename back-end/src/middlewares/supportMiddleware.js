// Restringe a rota ao login master de suporte. Usado na area de tributacao:
// quem opera a loja nao mexe em imposto.
function supportMiddleware(req, res, next) {
  if (!req.user?.supportMaster) {
    return res.status(403).json({ message: "Area restrita ao suporte." });
  }

  return next();
}

module.exports = supportMiddleware;
