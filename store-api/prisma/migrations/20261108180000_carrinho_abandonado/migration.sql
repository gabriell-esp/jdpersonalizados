-- Carrinho deixado para tras no checkout.
--
-- Um por telefone: quem volta e tenta de novo atualiza o que ja existia, em
-- vez de gerar uma fila de carrinhos da mesma pessoa e, com ela, uma fila de
-- mensagens.
CREATE TABLE "AbandonedCart" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "items" JSONB NOT NULL,
    "total" DECIMAL(10,2) NOT NULL,
    "reminderConsent" BOOLEAN NOT NULL DEFAULT false,
    "notifiedAt" TIMESTAMP(3),
    "recoveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AbandonedCart_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AbandonedCart_phone_key" ON "AbandonedCart"("phone");
CREATE INDEX "AbandonedCart_notifiedAt_idx" ON "AbandonedCart"("notifiedAt");
CREATE INDEX "AbandonedCart_recoveredAt_idx" ON "AbandonedCart"("recoveredAt");
