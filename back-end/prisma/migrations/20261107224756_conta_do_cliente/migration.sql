-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "marketingOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "passwordHash" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CustomerPasswordReset" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerPasswordReset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerPasswordReset_tokenHash_key" ON "CustomerPasswordReset"("tokenHash");

-- CreateIndex
CREATE INDEX "CustomerPasswordReset_customerId_idx" ON "CustomerPasswordReset"("customerId");

-- AddForeignKey
ALTER TABLE "CustomerPasswordReset" ADD CONSTRAINT "CustomerPasswordReset_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- O email vira login do cliente, entao nao pode se repetir. Nao da para usar
-- @unique do Prisma aqui: a maioria dos cadastros feitos no PDV tem o campo
-- vazio, e vazio repetido e normal. O indice parcial cobre so quem tem email,
-- e ignora maiusculas - "Joao@x.com" e "joao@x.com" sao a mesma pessoa.
--
-- Dentro de um bloco com excecao de proposito: numa base que ja tenha dois
-- cadastros com o mesmo email, criar o indice falharia e derrubaria a
-- atualizacao inteira da loja. A conferencia tambem e feita no codigo antes
-- de gravar; aqui ela e a tranca extra, nao a unica.
DO $$
BEGIN
  CREATE UNIQUE INDEX "Customer_email_unico" ON "Customer" (lower("email")) WHERE "email" <> '';
EXCEPTION
  WHEN unique_violation OR duplicate_table THEN
    RAISE WARNING 'Indice unico de email nao criado: ha clientes com o mesmo email. Resolva os repetidos e rode: CREATE UNIQUE INDEX "Customer_email_unico" ON "Customer" (lower("email")) WHERE "email" <> '''';';
END
$$;
