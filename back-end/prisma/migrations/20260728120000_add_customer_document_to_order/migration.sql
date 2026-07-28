-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "customerType" TEXT NOT NULL DEFAULT 'cpf',
ADD COLUMN     "customerDocument" TEXT NOT NULL DEFAULT '';
