# ✅ JD Personalizados - Setup Completo

**Data:** 2026-12-23  
**Status:** Pronto para Desenvolvimento

## 📋 O que foi configurado

### ✅ Banco de Dados
- **PostgreSQL 16** rodando no container `ecommerce_postgres` (porta 5433)
- **Banco interno**: `ecommerce_db` (usuário `ecommerce_user`)
- **Banco da loja**: `loja_db` (usuário `loja_user`)
- **Migrações**: Todas as 40 migrações do back-end aplicadas ✅
- **Migrações**: Todas as 14 migrações da store-api aplicadas ✅

### ✅ APIs Backend
- **back-end** (3333): API interna - `npm run start`
- **store-api** (3334): API da loja - `npm run start`
- `.env` files criados com secrets gerados

### ✅ Frontends
- **dashboard** (3001): Painel admin - `PORT=3001 npm run dev`
- **site** (3000): Loja virtual - `npm run dev`
- **whatsapp** (3335): Ponte WhatsApp - disponível quando necessário

### ✅ Dependências
- Todos os `npm install` completados
- Node 22.24.0 ✅
- Docker 29.10.2 ✅

---

## 🚀 Como iniciar em desenvolvimento

### Opção 1: Script automático (recomendado)
```bash
cd /root/projects/jd-personalizados
chmod +x START_DEV.sh
./START_DEV.sh
```

Isso inicia todos os 4 serviços em background com PIDs exibidos.

### Opção 2: Manual (melhor para debug)

**Terminal 1 - back-end:**
```bash
cd /root/projects/jd-personalizados/back-end
npm run start
```

**Terminal 2 - store-api:**
```bash
cd /root/projects/jd-personalizados/store-api
npm run start
```

**Terminal 3 - dashboard:**
```bash
cd /root/projects/jd-personalizados/dashboard
PORT=3001 npm run dev
```

**Terminal 4 - site:**
```bash
cd /root/projects/jd-personalizados/site
npm run dev
```

---

## 🌐 Acessos

| Serviço | URL | Descrição |
|---------|-----|-----------|
| **Loja** | http://localhost:3000 | Vitrine pública |
| **Painel** | http://localhost:3001 | Administração |
| **API (interno)** | http://localhost:3333 | Backend (uso interno) |
| **API (loja)** | http://localhost:3334 | Backend (vitrine) |
| **WhatsApp** | http://localhost:3335 | Ponte (opcional) |
| **PostgreSQL** | localhost:5433 | Banco de dados |

---

## 🔐 Credenciais

### Login Master (primeiro acesso)
- **Usuário:** `suporte.master`
- **Senha:** `claudio123`

> ⚠️ Acesso irrestrito ao painel sem nenhum usuário no banco

### Fluxo de primeiro acesso:
1. Entre no painel em http://localhost:3001
2. Use `suporte.master` + `claudio123`
3. Vá para **Usuários** → **Convites**
4. Gere um convite de administrador
5. Envie o link para o cliente (ou abra localmente)
6. Cliente se cadastra e passa a ter acesso próprio

---

## 📁 Estrutura de pastas

```
/root/projects/jd-personalizados/
├── back-end/              # API interna (3333)
│   ├── .env              # ⚠️ SECRETS - Não commitar
│   ├── prisma/
│   │   ├── schema.prisma # Banco interno
│   │   └── store.prisma  # Schema da loja
│   └── src/
├── store-api/            # API da loja (3334)
│   ├── .env              # ⚠️ SECRETS - Não commitar
│   ├── prisma/schema.prisma
│   └── src/
├── dashboard/            # Painel admin (3001)
│   └── src/
├── site/                 # Vitrine (3000)
│   └── src/
├── whatsapp/             # Integração WhatsApp
│   └── src/
└── scripts/              # Utilitários
```

---

## 🔧 Comandos úteis

### Verificar status
```bash
# Ver containers Docker
docker ps | grep ecommerce

# Verificar logs do PostgreSQL
docker logs ecommerce_postgres

# Conectar ao banco
docker exec -it ecommerce_postgres psql -U ecommerce_user -d ecommerce_db
```

### Parar tudo
```bash
# Se usado o script START_DEV.sh:
kill $(pgrep -f "npm run start\|npm run dev")

# Ou manualmente com os PIDs
kill 1234 5678 9012 3456
```

### Reiniciar PostgreSQL
```bash
cd /root/projects/jd-personalizados/back-end
docker compose restart

# Ou reconstruir:
docker compose down && docker compose up -d
```

### Resetar bancos de dados
⚠️ **Isso deletará todos os dados!**
```bash
docker exec -i ecommerce_postgres psql -U ecommerce_user -d postgres << SQL
DROP DATABASE ecommerce_db;
DROP DATABASE loja_db;
DROP USER ecommerce_user;
DROP USER loja_user;
SQL

# Depois refazer o setup do database:
# (seguir as instruções do README.md do projeto)
```

---

## 🔒 Arquitetura de segurança

```
┌─────────────────────────────────────────┐
│         Internet (visitantes)           │
└──────────────────┬──────────────────────┘
                   │
         ┌─────────┴─────────┐
         ▼                   ▼
    site:3000           dashboard:3001
   (Vitrine)            (Painel Admin)
         │                   │
         └─────────┬─────────┘
                   │
              store-api:3334 ◄─── ACESSO LIMITADO
                   │              (apenas catálogo
                   │               e pedidos públicos)
                   ▼
            ┌──────────────┐
            │ loja_db      │  ← Isolado
            │ (loja_user)  │    (sem acesso interno)
            └──────────────┘
                   
      Interno (admin)
         │
      back-end:3333
         │
      ┌──────────────────────┐
      │ ecommerce_db         │
      │ (ecommerce_user)     │
      │                      │
      │ • Usuários admin     │
      │ • Preços de custo    │
      │ • Impostos/CEST      │
      │ • Integracoes        │
      └──────────────────────┘
```

**Segurança:** Se a loja for comprometida, o atacante alcança apenas:
- Catálogo publicado
- Pedidos da vitrine
- **NÃO** tem acesso a: preços de custo, impostos, dados de usuários, credenciais

---

## ⚙️ .env files

### back-end/.env
```
JWT_SECRET=<gerado>
SUPPORT_MASTER_PASSWORD_HASH='<bcryptjs hash>'
INTEGRATIONS_SECRET=<gerado>
STORE_DATABASE_URL="postgresql://loja_user:loja_pass@127.0.0.1:5433/loja_db?schema=public"
```

### store-api/.env
```
STORE_DATABASE_URL="postgresql://loja_user:loja_pass@127.0.0.1:5433/loja_db?schema=public"
STORE_SYNC_TOKEN=<gerado>
```

---

## 📚 Próximos passos

1. **Painel master:** Use `suporte.master` para criar sua primeira conta
2. **Configurar empresa:** Em **SUPORTE › Empresa**
3. **Produtos:** Comece a registrar produtos em **Produtos**
4. **Loja:** Produtos ativos aparecem automaticamente em **site:3000**
5. **Integracoes:** Meios de pagamento, frete, etc. em **SUPORTE › Integrações**

---

## 🐛 Troubleshooting

### Porta 5433 já está em uso
```bash
docker stop claudio-postgres
docker rm claudio-postgres
```

### back-end não conecta ao banco
```bash
# Verificar se PostgreSQL está pronto
docker logs ecommerce_postgres | tail -20

# Testar conexão
docker exec -it ecommerce_postgres psql -U ecommerce_user -d ecommerce_db
```

### npm ERR! peer dep missing
Pode ignorar em desenvolvimento. Se necessário:
```bash
npm install --legacy-peer-deps
```

---

## 📝 Notas importantes

- ✅ Todos os .env files foram criados com secrets aleatórios
- ✅ Banco de dados separado para loja (segurança)
- ✅ Usuário `loja_user` não tem acesso ao banco interno
- ⚠️ Não commitar arquivos `.env` - contêm secrets!
- ⚠️ Em produção, usar variáveis de ambiente seguras

---

**Pronto para desenvolver!** 🎉
