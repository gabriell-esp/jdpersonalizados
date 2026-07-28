ALTER TABLE "Product"
ADD COLUMN "isPersonalizable" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ProductPersonalizationArt" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductPersonalizationArt_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ProductPersonalizationArt"
ADD CONSTRAINT "ProductPersonalizationArt_productId_fkey"
FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
