-- Como o pedido sai: pela transportadora ou retirado no balcao.
--
-- Na retirada nao ha frete nem etiqueta, e o endereco de entrega deixa de ser
-- obrigatorio. O padrao e "shipping", que e como tudo funcionava ate aqui.
ALTER TABLE "StoreOrder" ADD COLUMN "deliveryMethod" TEXT NOT NULL DEFAULT 'shipping';
