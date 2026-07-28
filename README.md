# JD Personalizações

E-commerce de produtos personalizados, em três aplicações:

| Pasta | O que é | Porta padrão |
|---|---|---|
| `back-end/` | API (Express + Prisma + PostgreSQL) | 3333 |
| `dashboard/` | Painel administrativo (React + Vite) | 3001 |
| `site/` | Loja virtual (React + Vite) | 3000 |

## Requisitos

- Node.js 20 ou superior
- Docker (para o PostgreSQL)

## Subindo do zero em um servidor

### 1. Banco de dados

```bash
cd back-end
docker compose up -d
```

Sobe um PostgreSQL 16 na porta **5433** (usuário/senha/banco definidos no `docker-compose.yml`).

### 2. Back-end (API)

```bash
cd back-end
npm install
cp .env.example .env
```

Edite o `.env` e preencha **obrigatoriamente**:

- `JWT_SECRET` — gere com `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- `SUPPORT_MASTER_PASSWORD_HASH` — hash da senha master, gere com
  `node -e "console.log(require('bcryptjs').hashSync('SUA_SENHA', 12))"`
  (coloque o resultado entre **aspas simples** no .env)

Depois aplique as migrações e inicie:

```bash
npx prisma migrate deploy
npx prisma generate
npm run start
```

### 3. Dashboard (painel administrativo)

```bash
cd dashboard
npm install
PORT=3001 npm run dev
```

No Windows/PowerShell: `$env:PORT=3001; npm run dev`.
Se a API não estiver na mesma máquina, defina também `BACKEND_URL=http://ip-da-api:3333`.

### 4. Site (loja)

```bash
cd site
npm install
npm run dev
```

### 5. Primeiro acesso

O sistema inicia **sem nenhum usuário no banco**. Entre no dashboard com o
login master definido no `.env` do back-end:

- **Usuário:** `suporte.master` (valor de `SUPPORT_MASTER_USERNAME`)
- **Senha:** a senha cujo hash você colocou em `SUPPORT_MASTER_PASSWORD_HASH`

Com esse acesso já dá para cadastrar **categorias** e **produtos** (módulos
liberados nesta fase). Os demais módulos ficam ocultos até serem finalizados.

## Integrações fiscais (opcionais)

- **IBPT (impostos do produto):** preencha `IBPT_API_TOKEN`, `IBPT_COMPANY_CNPJ`
  e `IBPT_COMPANY_UF` no `.env`. Cadastro gratuito em <https://deolhonoimposto.ibpt.org.br>.
  A consulta roda em segundo plano após salvar o produto.
- **Cosmos (CEST automático):** `COSMOS_API_TOKEN` (<https://cosmos.bluesoft.com.br>).
  Sem token, o CEST pode ser digitado manualmente.

## Tabela NCM

A busca de NCM do cadastro usa a tabela oficial completa do Siscomex,
embarcada em `back-end/src/data/ncmTable.json`. Para atualizá-la (ela muda
aproximadamente uma vez por ano):

```bash
cd back-end
node scripts/update-ncm-table.js
```

## Segurança

- O arquivo `.env` **nunca** vai para o Git (está no `.gitignore`). Use o
  `.env.example` como modelo.
- Em produção, gere um `JWT_SECRET` forte e uma senha master própria.
- As imagens enviadas ficam em `back-end/uploads/` (também fora do Git).
