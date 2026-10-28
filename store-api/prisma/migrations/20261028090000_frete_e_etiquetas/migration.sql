-- AlterTable
ALTER TABLE "StoreOrder" ADD COLUMN     "city" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "complement" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "district" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "labelStatus" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "labelUrl" TEXT,
ADD COLUMN     "number" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "postalCode" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "shipmentId" TEXT,
ADD COLUMN     "shippingCompany" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "shippingDeadline" INTEGER,
ADD COLUMN     "shippingPrice" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "shippingService" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "shippingServiceId" INTEGER,
ADD COLUMN     "street" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "trackingCode" TEXT,
ADD COLUMN     "uf" TEXT NOT NULL DEFAULT '';

