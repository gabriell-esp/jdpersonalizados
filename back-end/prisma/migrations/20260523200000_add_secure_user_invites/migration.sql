UPDATE "User" SET "role" = 'seller' WHERE "role" = 'client';

ALTER TABLE "User"
ADD COLUMN "acceptedAt" TIMESTAMP(3);

UPDATE "User" SET "acceptedAt" = "createdAt" WHERE "isActive" = true AND "acceptedAt" IS NULL;

CREATE TABLE "UserInvite" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "createdById" TEXT,
    "acceptedUserId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserInvite_token_key" ON "UserInvite"("token");
