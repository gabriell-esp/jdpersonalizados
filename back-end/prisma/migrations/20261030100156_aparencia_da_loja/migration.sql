-- CreateTable
CREATE TABLE "StoreAppearance" (
    "id" TEXT NOT NULL,
    "productCardSize" TEXT NOT NULL DEFAULT 'medio',
    "blocks" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreAppearance_pkey" PRIMARY KEY ("id")
);
