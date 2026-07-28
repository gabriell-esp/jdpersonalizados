/*
  Warnings:

  - You are about to drop the column `activationToken` on the `User` table. All the data in the column will be lost.
  - You are about to drop the `EmailConfig` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[username]` on the table `User` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "User" DROP COLUMN "activationToken",
ADD COLUMN     "username" TEXT,
ALTER COLUMN "email" DROP NOT NULL;

-- DropTable
DROP TABLE "EmailConfig";

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
