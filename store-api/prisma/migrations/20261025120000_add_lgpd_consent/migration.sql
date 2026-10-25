-- AlterTable
ALTER TABLE "StoreOrder" ADD COLUMN     "documentType" TEXT NOT NULL DEFAULT 'cpf',
ADD COLUMN     "marketingOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3);

