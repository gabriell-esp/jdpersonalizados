-- AlterTable
ALTER TABLE "StoreAppearance" ADD COLUMN     "heroMobileUrl" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "StoredUpload" (
    "id" TEXT NOT NULL,
    "localPath" TEXT NOT NULL,
    "remoteName" TEXT NOT NULL,
    "localUrl" TEXT NOT NULL,
    "remoteUrl" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pendente',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT NOT NULL DEFAULT '',
    "nextTryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "mimeType" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoredUpload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StoredUpload_remoteName_key" ON "StoredUpload"("remoteName");

-- CreateIndex
CREATE INDEX "StoredUpload_status_nextTryAt_idx" ON "StoredUpload"("status", "nextTryAt");

-- CreateIndex
CREATE INDEX "StoredUpload_localUrl_idx" ON "StoredUpload"("localUrl");
