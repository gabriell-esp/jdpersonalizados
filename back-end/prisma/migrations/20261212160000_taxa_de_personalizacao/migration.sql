-- Taxa de gravacao por produto, com a categoria como padrao, e isencao
-- a partir de um valor de sacola.
--
-- As colunas de taxa sao ANULAVEIS de proposito, e nulo nao e zero: nulo
-- quer dizer "usa o da categoria", zero quer dizer "aqui a gravacao e de
-- graca". Sem essa diferenca nao haveria como isentar um produto dentro de
-- uma categoria que cobra, nem distinguir "nao configurei" de "configurei
-- como gratis".
ALTER TABLE "Product" ADD COLUMN "personalizationFee" DECIMAL(10,2);
ALTER TABLE "Category" ADD COLUMN "personalizationFee" DECIMAL(10,2);

-- Zero desliga a isencao, que e o que vale para quem ja tem loja rodando:
-- ninguem passa a ganhar gravacao de graca por causa desta migracao.
ALTER TABLE "StoreConfig" ADD COLUMN "personalizationFreeAbove" DECIMAL(10,2) NOT NULL DEFAULT 0;
