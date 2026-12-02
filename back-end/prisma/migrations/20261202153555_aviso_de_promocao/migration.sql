-- AlterTable
ALTER TABLE "StoreAppearance" ADD COLUMN     "popupButtonLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "popupDays" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "popupEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "popupImageUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "popupMessage" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "popupTarget" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "popupTitle" TEXT NOT NULL DEFAULT '';
