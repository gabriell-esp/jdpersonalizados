const express = require("express");
const prisma = require("../lib/prisma");
const authMiddleware = require("../middlewares/authMiddleware");
const roleMiddleware = require("../middlewares/roleMiddleware");

const router = express.Router();

function mapOrder(order) {
  return {
    ...order,
    total: Number(order.total),
    items: Array.isArray(order.items) ? order.items : [],
  };
}

router.get("/", authMiddleware, roleMiddleware(["admin", "seller"]), async (req, res) => {
  const orders = await prisma.order.findMany({
    orderBy: { createdAt: "desc" },
  });

  return res.json(orders.map(mapOrder));
});

router.post("/", async (req, res) => {
  try {
    const { customerName, address, phone, items, total, status } = req.body;

    if (!customerName || !address || !phone || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "Dados do pedido incompletos." });
    }

    const numericTotal = Number(total);

    if (!Number.isFinite(numericTotal) || numericTotal < 0) {
      return res.status(400).json({ message: "Total do pedido invalido." });
    }

    const order = await prisma.order.create({
      data: {
        customerName: String(customerName).trim(),
        address: String(address).trim(),
        phone: String(phone).trim(),
        items,
        total: numericTotal,
        status: status || "pending",
      },
    });

    return res.status(201).json(mapOrder(order));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Erro interno ao criar pedido." });
  }
});

module.exports = router;
