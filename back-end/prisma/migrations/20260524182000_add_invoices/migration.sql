CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'nfe',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "number" TEXT,
    "series" TEXT,
    "accessKey" TEXT,
    "issuerCnpj" TEXT,
    "recipientName" TEXT,
    "recipientDocument" TEXT,
    "total" DECIMAL(10,2),
    "issuedAt" TIMESTAMP(3),
    "authorizedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "danfeUrl" TEXT,
    "xmlUrl" TEXT,
    "focusResponse" JSONB,
    "orderId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Invoice_reference_key" ON "Invoice"("reference");
CREATE INDEX "Invoice_status_idx" ON "Invoice"("status");
CREATE INDEX "Invoice_type_idx" ON "Invoice"("type");
