-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "paymentId" TEXT,
ADD COLUMN     "paymentSentAt" TIMESTAMP(3),
ADD COLUMN     "paymentSentTo" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "paymentStatus" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "paymentUrl" TEXT;
