-- Acima de quantas unidades o frete passa a ser cotado pela loja.
--
-- Zero = sempre pela transportadora, que e como tudo funcionava ate aqui.
-- Quem decide de verdade e a cotacao no sistema interno; este campo existe
-- para a vitrine avisar antes, no carrinho, em vez de surpreender no checkout.
ALTER TABLE "PublishedProduct" ADD COLUMN "freightQuoteAbove" INTEGER NOT NULL DEFAULT 0;
