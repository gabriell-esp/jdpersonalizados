-- Faixas de preco por quantidade (atacado)
CREATE TABLE "ProductPriceTier" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "minQuantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductPriceTier_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductPriceTier_productId_minQuantity_key" ON "ProductPriceTier"("productId", "minQuantity");

ALTER TABLE "ProductPriceTier" ADD CONSTRAINT "ProductPriceTier_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grade de variacoes (cor/tamanho) com estoque proprio
CREATE TABLE "ProductVariant" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '',
    "size" TEXT NOT NULL DEFAULT '',
    "sku" TEXT,
    "stockQuantity" INTEGER NOT NULL DEFAULT 0,
    "priceDelta" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "imageUrl" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductVariant_productId_color_size_key" ON "ProductVariant"("productId", "color", "size");

ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Converte o preco de varejo unico existente na primeira faixa de quantidade
INSERT INTO "ProductPriceTier" ("id", "productId", "minQuantity", "unitPrice", "position", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, "id", "retailMinQuantity", "retailPrice", 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Product"
WHERE "retailPrice" IS NOT NULL AND "retailMinQuantity" > 1;

-- Converte o JSON de variacoes antigo ({"colors": [...]}) em linhas da grade
INSERT INTO "ProductVariant" ("id", "productId", "color", "size", "stockQuantity", "priceDelta", "position", "createdAt", "updatedAt")
SELECT DISTINCT ON (p."id", cor.value #>> '{}')
    gen_random_uuid()::text, p."id", cor.value #>> '{}', '', 0, 0, (cor.ordinality - 1)::int, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Product" p
CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(p."variations" -> 'colors') = 'array'
         THEN p."variations" -> 'colors'
         ELSE '[]'::jsonb
    END
) WITH ORDINALITY AS cor(value, ordinality)
WHERE p."variations" IS NOT NULL AND COALESCE(cor.value #>> '{}', '') <> '';

-- Campos substituidos pelas novas tabelas
ALTER TABLE "Product" DROP COLUMN "retailPrice";
ALTER TABLE "Product" DROP COLUMN "retailMinQuantity";
ALTER TABLE "Product" DROP COLUMN "variations";

-- GTIN/EAN removido do cadastro
ALTER TABLE "Product" DROP COLUMN "gtin";
