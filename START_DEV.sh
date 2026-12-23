#!/bin/bash
# Script para iniciar JD Personalizados em modo desenvolvimento

set -e

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

echo "🚀 Iniciando JD Personalizados..."
echo ""

# Verificar Docker
if ! docker ps > /dev/null 2>&1; then
  echo "❌ Docker não está rodando"
  exit 1
fi

# Verificar PostgreSQL
echo "📦 Verificando PostgreSQL..."
if ! docker exec ecommerce_postgres psql -U ecommerce_user -d ecommerce_db -c "SELECT 1" > /dev/null 2>&1; then
  echo "❌ PostgreSQL não está acessível"
  exit 1
fi
echo "✅ PostgreSQL OK"

# Iniciar back-end (3333)
echo "🔧 Iniciando back-end (porta 3333)..."
cd "$PROJECT_DIR/back-end"
npm run start > /tmp/jd-backend.log 2>&1 &
BACKEND_PID=$!
echo "   PID: $BACKEND_PID"

# Aguardar back-end iniciar
sleep 3

# Iniciar store-api (3334)
echo "🔧 Iniciando store-api (porta 3334)..."
cd "$PROJECT_DIR/store-api"
npm run start > /tmp/jd-storeapi.log 2>&1 &
STOREAPI_PID=$!
echo "   PID: $STOREAPI_PID"

# Iniciar dashboard (3001)
echo "🔧 Iniciando dashboard (porta 3001)..."
cd "$PROJECT_DIR/dashboard"
PORT=3001 npm run dev > /tmp/jd-dashboard.log 2>&1 &
DASHBOARD_PID=$!
echo "   PID: $DASHBOARD_PID"

# Iniciar site (3000)
echo "🔧 Iniciando site (porta 3000)..."
cd "$PROJECT_DIR/site"
npm run dev > /tmp/jd-site.log 2>&1 &
SITE_PID=$!
echo "   PID: $SITE_PID"

echo ""
echo "✅ Todos os serviços iniciados!"
echo ""
echo "📍 Acessos:"
echo "   • Loja:      http://localhost:3000"
echo "   • Painel:    http://localhost:3001"
echo "   • API (dev): http://localhost:3333"
echo "   • API (loja): http://localhost:3334"
echo ""
echo "🔐 Credenciais:"
echo "   • Usuário master: suporte.master"
echo "   • Senha: claudio123"
echo ""
echo "📋 Logs:"
echo "   tail -f /tmp/jd-backend.log"
echo "   tail -f /tmp/jd-storeapi.log"
echo "   tail -f /tmp/jd-dashboard.log"
echo "   tail -f /tmp/jd-site.log"
echo ""
echo "Para parar: kill $BACKEND_PID $STOREAPI_PID $DASHBOARD_PID $SITE_PID"
echo ""

# Manter script rodando
wait
