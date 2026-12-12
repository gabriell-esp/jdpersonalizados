-- Taxa de gravacao por unidade, ja resolvida no sistema interno.
--
-- Vem pronta para a loja nao precisar saber que existe heranca de
-- categoria, e a store-api refaz a conta com ela na hora de cobrar, em vez
-- de confiar no valor que o navegador mandar.
--
-- Zero por padrao: a publicacao seguinte preenche o valor certo, e ate la
-- ninguem cobra nada que nao cobrava antes.
ALTER TABLE "PublishedProduct" ADD COLUMN "personalizationFee" DECIMAL(10,2) NOT NULL DEFAULT 0;
