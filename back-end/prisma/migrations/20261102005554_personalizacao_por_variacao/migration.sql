-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "personalizationMode" TEXT NOT NULL DEFAULT 'ambos';

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "isPersonalizable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "personalizationMode" TEXT NOT NULL DEFAULT '';
