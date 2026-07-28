ALTER TABLE "CompanyConfig"
ADD COLUMN "cosmosToken" TEXT NOT NULL DEFAULT '',
ADD COLUMN "cosmosApiBaseUrl" TEXT NOT NULL DEFAULT 'https://api.cosmos.bluesoft.com.br';
