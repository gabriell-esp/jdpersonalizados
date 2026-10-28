-- AlterTable
ALTER TABLE "Integration" ADD COLUMN     "accessToken" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "accountLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "refreshToken" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tokenExpiresAt" TIMESTAMP(3);
