-- AlterTable: preco de varejo por quantidade
ALTER TABLE "Product" ADD COLUMN     "retailPrice" DECIMAL(10,2),
ADD COLUMN     "retailMinQuantity" INTEGER NOT NULL DEFAULT 0;

-- AlterTable: subcategorias
ALTER TABLE "Category" ADD COLUMN     "parentId" TEXT;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Category_parentId_idx" ON "Category"("parentId");
