-- Nome e validade da promocao que produziu o preco promocional publicado.
--
-- O preco em si ja esta em promotionalPrice e e o que a loja cobra; isto aqui
-- e so para a vitrine poder dizer "Semana do Chimarrao, ate domingo" em vez de
-- um preco riscado sem explicacao.
ALTER TABLE "PublishedProduct" ADD COLUMN "promotion" JSONB;
