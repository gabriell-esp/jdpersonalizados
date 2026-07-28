-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "ibptFetchedAt" TIMESTAMP(3),
ADD COLUMN     "ibptImportedTax" DECIMAL(10,4),
ADD COLUMN     "ibptMunicipalTax" DECIMAL(10,4),
ADD COLUMN     "ibptNationalTax" DECIMAL(10,4),
ADD COLUMN     "ibptRaw" JSONB,
ADD COLUMN     "ibptSource" TEXT,
ADD COLUMN     "ibptStateTax" DECIMAL(10,4),
ADD COLUMN     "ibptValidFrom" TIMESTAMP(3),
ADD COLUMN     "ibptValidUntil" TIMESTAMP(3),
ADD COLUMN     "ibptVersion" TEXT;