-- Cobranca gerada no proprio checkout, e nao mais por e-mail depois.
--
-- paymentProvider e paymentMethod gravam QUEM cobrou e COMO. Ate aqui o
-- pedido guardava so o paymentId, o que bastava com um provedor unico; com
-- Cielo e Asaas convivendo, consultar ou estornar sem saber a origem levaria
-- a pergunta para a conta errada.
--
-- paymentDetails guarda o que o cliente precisa ver para pagar (copia-e-cola
-- e QR do PIX, linha digitavel do boleto). A cobranca e gerada uma vez so:
-- recarregar a pagina nao pode criar outra nem deixar o cliente sem o codigo.
ALTER TABLE "StoreOrder" ADD COLUMN "paymentProvider" TEXT NOT NULL DEFAULT '';
ALTER TABLE "StoreOrder" ADD COLUMN "paymentMethod" TEXT NOT NULL DEFAULT '';
ALTER TABLE "StoreOrder" ADD COLUMN "paymentDetails" JSONB;
ALTER TABLE "StoreOrder" ADD COLUMN "paymentExpiresAt" TIMESTAMP(3);
