#!/usr/bin/env bash
#
# Atualiza o sistema a partir do Git.
#
# Chamado pelo painel (SUPORTE > Atualizacoes) ou direto no terminal. Roda
# solto do processo que o chamou, porque o ultimo passo reinicia a API - se
# fosse filho dela, morreria no meio.
#
# Nao recebe nenhum argumento de proposito: tudo que ele faz e fixo. Assim
# nada que venha de uma requisicao chega a virar comando.

set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ" || exit 1

TRAVA="$RAIZ/.atualizacao.lock"
LOG="$RAIZ/.atualizacao.log"

# Uma atualizacao por vez. Duas ao mesmo tempo deixariam o node_modules e as
# migracoes num estado que ninguem sabe explicar depois.
if [ -e "$TRAVA" ]; then
  echo "Ja existe uma atualizacao em andamento (desde $(cat "$TRAVA" 2>/dev/null))." >&2
  exit 2
fi

date -Iseconds > "$TRAVA"
# A trava sai mesmo se o script morrer no meio.
trap 'rm -f "$TRAVA"' EXIT

exec > >(tee "$LOG") 2>&1

registra() { echo ""; echo "=== $* ==="; }

falhou() {
  echo ""
  echo "### FALHOU: $* ###"
  echo "O sistema continua rodando na versao anterior."
  exit 1
}

echo "Atualizacao iniciada em $(date -Iseconds)"
echo "Pasta: $RAIZ"

# ---------------------------------------------------------------- verificacoes
registra "Conferindo o repositorio"

if ! git rev-parse --git-dir > /dev/null 2>&1; then
  falhou "esta pasta nao e um repositorio Git"
fi

# Alteracao local seria sobrescrita pelo pull. Melhor parar e avisar do que
# apagar em silencio algo que alguem editou no servidor.
if [ -n "$(git status --porcelain)" ]; then
  echo "Ha alteracoes locais nao salvas:"
  git status --short
  falhou "existem alteracoes locais no servidor"
fi

RAMO="$(git rev-parse --abbrev-ref HEAD)"
ANTES="$(git rev-parse HEAD)"
echo "Ramo: $RAMO"
echo "Versao atual: ${ANTES:0:8}"

registra "Buscando novidades"
git fetch --prune origin || falhou "nao foi possivel falar com o Git"

PENDENTES="$(git rev-list --count "HEAD..origin/$RAMO")"

if [ "$PENDENTES" -eq 0 ]; then
  echo "Ja esta na versao mais recente. Nada a fazer."
  exit 0
fi

echo "$PENDENTES atualizacao(oes) para aplicar:"
git log --oneline "HEAD..origin/$RAMO"

# ------------------------------------------------------------------- aplicando
registra "Baixando"
# --ff-only: se o historico divergiu, para em vez de criar um merge no servidor
git pull --ff-only origin "$RAMO" || falhou "o historico local divergiu do Git"

DEPOIS="$(git rev-parse HEAD)"
echo "Nova versao: ${DEPOIS:0:8}"

MUDARAM="$(git diff --name-only "$ANTES" "$DEPOIS")"

# As dependencias so sao reinstaladas quando o package-lock mudou: npm ci nos
# quatro projetos leva minutos, e quase toda atualizacao nao mexe neles.
instala_se_preciso() {
  local projeto="$1"
  if echo "$MUDARAM" | grep -q "^$projeto/package-lock.json$"; then
    registra "Dependencias de $projeto"
    (cd "$RAIZ/$projeto" && npm ci) || falhou "npm ci em $projeto"
  fi
}

instala_se_preciso back-end
instala_se_preciso store-api
instala_se_preciso dashboard
instala_se_preciso site

registra "Banco de dados"
(cd "$RAIZ/back-end" \
  && node_modules/.bin/prisma migrate deploy \
  && node_modules/.bin/prisma generate \
  && node_modules/.bin/prisma generate --schema=prisma/store.prisma) \
  || falhou "migracoes do sistema interno"

(cd "$RAIZ/store-api" \
  && node_modules/.bin/prisma migrate deploy \
  && node_modules/.bin/prisma generate) \
  || falhou "migracoes da loja"

# O painel e a loja sao servidos do dist: sem build, o navegador continua
# recebendo a versao antiga mesmo depois do reinicio.
registra "Compilando o painel"
(cd "$RAIZ/dashboard" && npm run build) || falhou "build do painel"

registra "Compilando a loja"
(cd "$RAIZ/site" && npm run build) || falhou "build da loja"

registra "Reiniciando os servicos"
# A partir daqui a API cai por alguns segundos. Como este script nao e filho
# dela, ele sobrevive e termina de escrever o log.
pm2 restart all --update-env || falhou "reinicio pelo PM2"

registra "Pronto"
echo "Atualizado de ${ANTES:0:8} para ${DEPOIS:0:8} em $(date -Iseconds)"
