-- AlterTable
ALTER TABLE "StoreConfig" ADD COLUMN     "cartRecoveryEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cartRecoveryMessage" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "cartRecoveryMinutes" INTEGER NOT NULL DEFAULT 60;
