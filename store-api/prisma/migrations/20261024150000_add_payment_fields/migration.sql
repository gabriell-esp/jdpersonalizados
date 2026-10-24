ALTER TABLE "StoreOrder"
  ADD COLUMN "paymentId" TEXT,
  ADD COLUMN "paymentUrl" TEXT,
  ADD COLUMN "paymentStatus" TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN "paidAt" TIMESTAMP(3),
  ADD COLUMN "invoiceId" TEXT,
  ADD COLUMN "invoiceUrl" TEXT,
  ADD COLUMN "invoiceStatus" TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN "emailsSent" JSONB;

CREATE INDEX "StoreOrder_paymentStatus_idx" ON "StoreOrder"("paymentStatus");
