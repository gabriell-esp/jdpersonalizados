-- Token da Conversions API da Meta, cifrado, e o codigo de teste de eventos.
-- Ambos com valor padrao: a tabela ja existe em producao com linha dentro.
ALTER TABLE "MarketingConfig" ADD COLUMN "conversionsToken" TEXT NOT NULL DEFAULT '';
ALTER TABLE "MarketingConfig" ADD COLUMN "testEventCode" TEXT NOT NULL DEFAULT '';
