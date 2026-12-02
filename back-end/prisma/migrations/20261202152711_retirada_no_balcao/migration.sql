-- AlterTable
ALTER TABLE "StoreConfig" ADD COLUMN     "pickupAddress" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pickupEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pickupHours" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pickupLabel" TEXT NOT NULL DEFAULT 'Retirar no balcao',
ADD COLUMN     "pickupNote" TEXT NOT NULL DEFAULT '';
