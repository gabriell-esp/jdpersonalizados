/**
 * Exige uma permissao do cargo de quem esta logado.
 *
 * Vem depois do authMiddleware, que ja deixou as permissoes efetivas em
 * req.user.permissions. Usar isto no lugar de roleMiddleware deixa o acesso
 * nas maos do cargo, que o lojista configura, em vez de ficar preso ao
 * "admin"/"seller" escrito no codigo.
 */
function permissionMiddleware(...required) {
  const exigidas = required.flat().filter(Boolean);

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Usuário não autenticado." });
    }

    const tem = req.user.permissions || [];
    const faltando = exigidas.filter((key) => !tem.includes(key));

    if (faltando.length > 0) {
      return res.status(403).json({
        message: "Seu cargo não permite esta ação.",
      });
    }

    return next();
  };
}

module.exports = permissionMiddleware;
