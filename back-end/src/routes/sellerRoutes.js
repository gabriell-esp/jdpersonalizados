const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const permissionMiddleware = require("../middlewares/permissionMiddleware");

const router = express.Router();

// Pedido cancelado nao gera comissao
const STATUS_QUE_CONTAM = ["pending", "processing", "paid", "shipped", "completed"];

function intervalo(query) {
  const hoje = new Date();
  const inicioPadrao = new Date(hoje.getFullYear(), hoje.getMonth(), 1);

  const de = query.from ? new Date(`${query.from}T00:00:00`) : inicioPadrao;
  const ate = query.to ? new Date(`${query.to}T23:59:59.999`) : hoje;

  return {
    from: Number.isNaN(de.getTime()) ? inicioPadrao : de,
    to: Number.isNaN(ate.getTime()) ? hoje : ate,
  };
}

function resumir(pedidos) {
  const vendido = pedidos.reduce((soma, p) => soma + Number(p.total), 0);
  const comissao = pedidos.reduce((soma, p) => soma + Number(p.commissionValue), 0);

  return {
    pedidos: pedidos.length,
    vendido: Number(vendido.toFixed(2)),
    comissao: Number(comissao.toFixed(2)),
    ticketMedio: pedidos.length ? Number((vendido / pedidos.length).toFixed(2)) : 0,
  };
}

/**
 * Resumo do proprio vendedor: quanto vendeu e quanto tem a receber.
 * O filtro e sempre pelo id de quem esta logado - ninguem ve a comissao de
 * outra pessoa por aqui, nem trocando o parametro.
 */
router.get("/me", authMiddleware, permissionMiddleware("seller.module"), async (req, res) => {
  try {
    const { from, to } = intervalo(req.query);

    const pedidos = await prisma.order.findMany({
      where: {
        sellerId: req.user.id,
        status: { in: STATUS_QUE_CONTAM },
        createdAt: { gte: from, lte: to },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    // Mes corrente, para o cartao principal nao depender do filtro
    const agora = new Date();
    const inicioDoMes = new Date(agora.getFullYear(), agora.getMonth(), 1);
    const doMes = await prisma.order.findMany({
      where: {
        sellerId: req.user.id,
        status: { in: STATUS_QUE_CONTAM },
        createdAt: { gte: inicioDoMes },
      },
      select: { total: true, commissionValue: true },
    });

    return res.json({
      vendedor: {
        id: req.user.id,
        name: req.user.name,
        commissionPercent: req.user.commissionPercent,
      },
      periodo: { from: from.toISOString(), to: to.toISOString() },
      resumo: resumir(pedidos),
      mesAtual: resumir(doMes),
      vendas: pedidos.map((p) => ({
        id: p.id,
        createdAt: p.createdAt,
        customerName: p.customerName,
        total: Number(p.total),
        status: p.status,
        paymentMethod: p.paymentMethod,
        commissionPercent: Number(p.commissionPercent),
        commissionValue: Number(p.commissionValue),
        items: Array.isArray(p.items) ? p.items : [],
      })),
    });
  } catch (error) {
    console.error("Falha no resumo do vendedor:", error.message);
    return res.status(500).json({ message: "Nao foi possivel carregar o seu resumo." });
  }
});

/** Comissao de toda a equipe, para quem administra a loja. */
router.get("/comissoes", authMiddleware, permissionMiddleware("commissions.viewAll"), async (req, res) => {
  try {
    const { from, to } = intervalo(req.query);

    const pedidos = await prisma.order.findMany({
      where: {
        sellerId: { not: null },
        status: { in: STATUS_QUE_CONTAM },
        createdAt: { gte: from, lte: to },
      },
      select: {
        sellerId: true,
        sellerName: true,
        total: true,
        commissionValue: true,
      },
    });

    const porVendedor = new Map();

    for (const pedido of pedidos) {
      const atual = porVendedor.get(pedido.sellerId) || {
        sellerId: pedido.sellerId,
        sellerName: pedido.sellerName,
        pedidos: 0,
        vendido: 0,
        comissao: 0,
      };

      atual.pedidos += 1;
      atual.vendido += Number(pedido.total);
      atual.comissao += Number(pedido.commissionValue);
      porVendedor.set(pedido.sellerId, atual);
    }

    const linhas = [...porVendedor.values()]
      .map((linha) => ({
        ...linha,
        vendido: Number(linha.vendido.toFixed(2)),
        comissao: Number(linha.comissao.toFixed(2)),
      }))
      .sort((a, b) => b.comissao - a.comissao);

    return res.json({
      periodo: { from: from.toISOString(), to: to.toISOString() },
      total: {
        vendido: Number(linhas.reduce((s, l) => s + l.vendido, 0).toFixed(2)),
        comissao: Number(linhas.reduce((s, l) => s + l.comissao, 0).toFixed(2)),
      },
      vendedores: linhas,
    });
  } catch (error) {
    console.error("Falha nas comissoes da equipe:", error.message);
    return res.status(500).json({ message: "Nao foi possivel carregar as comissoes." });
  }
});

module.exports = router;
