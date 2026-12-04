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
#
# Alem do registro em texto, publica o andamento em .atualizacao.estado.json,
# que e o que a barra de progresso do painel le. O numero que aparece la e o
# de passos realmente concluidos - nao um relogio fingindo progresso.

set -uo pipefail

# A raiz pode vir pronta pelo ambiente. Isso existe porque o painel roda uma
# COPIA deste arquivo: o git pull troca o atualizar.sh no meio da execucao, e
# um script que se reescreve enquanto roda e uma aposta que nao precisa
# existir. REPO_ROOT vem do codigo da API, nunca de uma requisicao.
# O caminho deste arquivo, resolvido ANTES do cd. A fase final relanca este
# mesmo script, e um $0 relativo deixaria de existir depois de trocar de
# pasta - o relancamento falhava em silencio e a atualizacao parava onde
# estava.
ESTE_SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

RAIZ="${REPO_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
cd "$RAIZ" || exit 1

TRAVA="$RAIZ/.atualizacao.lock"
LOG="$RAIZ/.atualizacao.log"
ESTADO="$RAIZ/.atualizacao.estado.json"

# A fase final e este mesmo script, chamado de novo para reiniciar os
# servicos fora da arvore de processos da API. Ver entregar_fase_final, la
# embaixo.
FASE_FINAL="${JD_FASE_FINAL:-0}"

# Uma atualizacao por vez. Duas ao mesmo tempo deixariam o node_modules e as
# migracoes num estado que ninguem sabe explicar depois.
#
# A fase final nao entra nesta conta: a trava e dela, escrita pela fase
# anterior justamente para o painel continuar vendo alguem trabalhando.
if [ "$FASE_FINAL" != "1" ] && [ -e "$TRAVA" ]; then
  echo "Ja existe uma atualizacao em andamento (desde $(cat "$TRAVA" 2>/dev/null))." >&2
  exit 2
fi

# A trava guarda quando comecou e QUEM esta trabalhando. O pid e o que permite
# ao painel saber a diferenca entre "demorando" e "morreu": processo que nao
# existe mais nao vai terminar passo nenhum.
if [ "$FASE_FINAL" != "1" ]; then
  printf '%s\n%s\n' "$(date -Iseconds)" "$$" > "$TRAVA"
fi

# Saiu sem concluir nem falhar e porque foi morto no meio: kill, falta de
# memoria, queda da maquina. Sem avisar, o painel ficaria para sempre com a
# barra parada no ultimo passo, sem dizer que nao ha mais ninguem trabalhando.
TERMINOU=0
# Entregou a ultima fase para outro processo: a trava e o estado agora sao
# dele, e sair daqui nao e o fim da atualizacao.
ENTREGUE=0
# Depois do merge, dizer "continua na versao anterior" seria mentira: os
# arquivos novos ja estao no disco.
JA_TROCOU=0

encerramento() {
  [ "$ENTREGUE" -eq 1 ] && return 0

  rm -f "$TRAVA"
  [ "$TERMINOU" -eq 1 ] && return 0

  if [ "$JA_TROCOU" -eq 1 ]; then
    publica_estado "interrompido" "A atualizacao parou depois de baixar a nova versao. Confira os servicos."
  else
    publica_estado "interrompido" "A atualizacao parou no meio. O sistema continua na versao anterior."
  fi
}

# A trava sai mesmo se o script morrer no meio.
trap encerramento EXIT

# A fase final nao redireciona nada: quem a lancou ja mandou a saida dela para
# o fim do registro. Um tee aqui escreveria cada linha duas vezes - e truncar
# apagaria tudo o que a fase anterior deixou escrito.
if [ "$FASE_FINAL" != "1" ]; then
  exec > >(tee "$LOG") 2>&1
fi

INICIO="$(date -Iseconds)"
PASSO=0
# Comeca no maximo e so diminui: assim a barra nunca anda para tras quando
# descobrimos que havia menos trabalho do que o previsto.
TOTAL=15
NOME_ATUAL="Comecando"
FEITOS=""
PASSO_INICIADO_EM=$(date +%s)
PASSO_ABERTO=0

# Escreve num arquivo temporario e so entao renomeia. O painel le a cada dois
# segundos: sem isto, uma leitura pegaria o arquivo pela metade.
publica_estado() {
  local situacao="$1"
  local detalhe="${2:-}"

  {
    printf '{'
    printf '"passo":%d,' "$PASSO"
    printf '"total":%d,' "$TOTAL"
    printf '"nome":"%s",' "$NOME_ATUAL"
    printf '"situacao":"%s",' "$situacao"
    printf '"detalhe":"%s",' "$detalhe"
    printf '"inicio":"%s",' "$INICIO"
    printf '"atualizadoEm":"%s",' "$(date -Iseconds)"
    printf '"passos":[%s]' "$FEITOS"
    printf '}'
  } > "$ESTADO.tmp" 2>/dev/null && mv -f "$ESTADO.tmp" "$ESTADO"
}

# Fecha o passo anterior na lista e abre o proximo.
registra() {
  encerra_passo "ok"

  PASSO=$((PASSO + 1))
  NOME_ATUAL="$1"
  PASSO_INICIADO_EM=$(date +%s)
  PASSO_ABERTO=1

  echo ""
  echo "=== [$PASSO/$TOTAL] $NOME_ATUAL ==="
  publica_estado "rodando"
}

# Anota o passo aberto na lista e o fecha. A marca PASSO_ABERTO existe para
# que fechar duas vezes (por exemplo, dispensar algo logo depois de terminar
# um passo) nao registre o mesmo passo duas vezes.
encerra_passo() {
  [ "$PASSO_ABERTO" -eq 0 ] && return 0

  local resultado="$1"
  local segundos=$(( $(date +%s) - PASSO_INICIADO_EM ))

  anota_na_lista "$NOME_ATUAL" "$resultado" "$segundos"
  PASSO_ABERTO=0
}

anota_na_lista() {
  [ -n "$FEITOS" ] && FEITOS="$FEITOS,"
  FEITOS="$FEITOS{\"nome\":\"$1\",\"estado\":\"$2\",\"segundos\":$3}"
}

# Passo que nao precisou acontecer. Sai da conta para a barra nao prometer
# trabalho que nao existe, e entra na lista como dispensado - para o registro
# mostrar que a decisao foi tomada, e nao que o passo foi esquecido.
#
# Fecha antes o passo que estiver aberto, senao a lista sairia fora de ordem
# e o passo aberto herdaria o nome errado.
dispensa_passo() {
  encerra_passo "ok"

  TOTAL=$((TOTAL - 1))
  anota_na_lista "$1" "dispensado" 0

  echo "    ($1 dispensado: $2)"
  publica_estado "rodando"
}

falhou() {
  encerra_passo "falhou"
  TERMINOU=1
  publica_estado "falhou" "$1"

  echo ""
  echo "### FALHOU: $1 ###"
  echo "O sistema continua rodando na versao anterior."
  exit 1
}

concluiu() {
  encerra_passo "ok"
  PASSO="$TOTAL"
  NOME_ATUAL="Concluido"
  TERMINOU=1
  publica_estado "concluido" "${1:-}"
}

# ----------------------------------------------------------- fase final
#
# Chegou aqui com JD_FASE_FINAL=1: este processo foi lancado pela fase
# anterior so para reiniciar os servicos. Ele continua a contagem de onde
# ela parou, em vez de comecar a barra do zero.
fase_final() {
  PASSO="${JD_PASSO:-0}"
  TOTAL="${JD_TOTAL:-15}"
  FEITOS="${JD_FEITOS:-}"
  ANTES="${JD_ANTES:-}"
  DEPOIS="${JD_DEPOIS:-}"
  INICIO="${JD_INICIO:-$(date -Iseconds)}"
  JA_TROCOU=1

  # A trava passa a apontar para ESTE processo, e isso e a primeira coisa
  # que se faz. O pai espera por esta linha antes de sair: enquanto a trava
  # tiver um pid morto, o painel declara a atualizacao interrompida no
  # segundo seguinte. Escrever aqui tambem resolve o setsid, que fica entre
  # os dois e tem um pid proprio que morre na hora.
  printf '%s\n%s\n' "$INICIO" "$$" > "$TRAVA"

  # Espera o pai morrer. Enquanto ele viver, este processo ainda e neto da
  # API - e o `pm2 restart` derruba a arvore inteira do app que reinicia.
  # Orfao, o sistema nos adota e saimos daquela arvore.
  #
  # O pid do pai vem pelo ambiente, e nao de `ps`: a fase anterior sabe o
  # proprio numero, e `kill -0` responde "ainda esta ai?" em qualquer
  # sistema. Nao da para perguntar ao proprio shell - o $PPID do bash e
  # lido na partida e nao muda quando o processo e adotado.
  local pai="${JD_PAI:-0}"
  local espera=0

  while [ "$pai" != "0" ] && kill -0 "$pai" 2>/dev/null; do
    sleep 1
    espera=$((espera + 1))

    # Nao espera para sempre: um pai preso seguraria a atualizacao inteira.
    if [ "$espera" -ge 30 ]; then
      echo "    (a fase anterior ainda nao saiu depois de 30s; seguindo assim mesmo)"
      break
    fi
  done

  echo ""
  echo "=== Fase final (pid $$, fora da arvore da API) ==="

  registra "Reiniciando os servicos"
  # A partir daqui a API cai por alguns segundos. Como este script nao e filho
  # dela, ele sobrevive e termina de escrever o log.
  # Sem --update-env, e de proposito.
  #
  # Esse sinalizador copia o ambiente de quem rodou este script para dentro de
  # TODOS os apps. Rodando pelo painel, quem roda e o back-end: a store-api, o
  # painel e a loja recebiam o PORT=3333 dele - e subiam na porta errada, uma
  # por cima da outra - alem do DATABASE_URL do banco interno, do JWT_SECRET e
  # do INTEGRATIONS_SECRET, justamente no servico exposto na internet.
  #
  # Cada servico le o proprio .env na partida, entao reiniciar ja basta para
  # pegar configuracao nova. O que o --update-env acrescentava era so o
  # vazamento.
  pm2 restart all || falhou "reinicio pelo PM2"

  # ------------------------------------------------------- ponte do WhatsApp
  # Servico opcional e novo: pode ainda nao existir no PM2 deste servidor. Em
  # vez de obrigar a entrar na maquina para registrar a mao, registra aqui - e
  # so quando ha .env, porque sem o token ele sai na partida e o PM2 ficaria
  # tentando subir para sempre.
  #
  # O `env -u` nao e firula: o pm2 start copia o ambiente de quem o chamou para
  # dentro do app, e quem chama este script e a API interna. Sem isto, a ponte
  # nasceria com o PORT, o DATABASE_URL e as chaves do back-end - exatamente o
  # vazamento que ja derrubou servico neste projeto.
  registra "Ponte do WhatsApp"

  if [ ! -s "$RAIZ/whatsapp/.env" ]; then
    dispensa_passo "Ponte do WhatsApp" "whatsapp/.env nao existe neste servidor"
  elif pm2 describe jd-whatsapp > /dev/null 2>&1; then
    echo "    ja registrada no PM2 (reiniciada junto com as demais)"
  else
    echo "    registrando jd-whatsapp no PM2"
    (cd "$RAIZ/whatsapp" && env -u PORT -u DATABASE_URL -u STORE_DATABASE_URL -u JWT_SECRET       -u INTEGRATIONS_SECRET -u PAINEL_PORT -u SITE_PORT       pm2 start src/server.js --name jd-whatsapp)     || echo "    NAO SUBIU: veja com 'pm2 logs jd-whatsapp'"
    pm2 save > /dev/null 2>&1 || true
  fi

  # --------------------------------------------------------------- conferindo
  # Reiniciar nao e o mesmo que voltar. Sem esta conferencia, uma atualizacao
  # que derrubou um servico terminaria dizendo "pronto" e o lojista so
  # descobriria pelo cliente reclamando.
  registra "Conferindo os servicos"

  confere_porta() {
    local nome="$1"
    local porta="$2"
    local tentativa=0

    while [ "$tentativa" -lt 20 ]; do
      if curl -sf -o /dev/null --max-time 3 "http://127.0.0.1:$porta/" 2>/dev/null \
        || curl -s -o /dev/null --max-time 3 -w '%{http_code}' "http://127.0.0.1:$porta/" 2>/dev/null | grep -qE '^[2-4]'; then
        echo "    $nome (porta $porta): no ar"
        return 0
      fi

      tentativa=$((tentativa + 1))
      sleep 1
    done

    echo "    $nome (porta $porta): NAO RESPONDEU"
    return 1
  }

  FORA=""
  confere_porta "API interna" 3333 || FORA="$FORA API-interna"
  confere_porta "API da loja" 3334 || FORA="$FORA API-da-loja"
  confere_porta "Painel" 3001     || FORA="$FORA Painel"
  confere_porta "Loja" 3000       || FORA="$FORA Loja"

  if [ -n "$FORA" ]; then
    echo ""
    echo "Servicos que nao voltaram:$FORA"
    echo "Veja o motivo com: pm2 logs --lines 50"
    falhou "a atualizacao foi aplicada, mas nem todo servico voltou"
  fi

  # Porta respondendo nao prova que o servico voltou. Um processo da versao
  # anterior que nao morreu continua segurando a porta: a conferencia acima
  # passa, o PM2 fica tentando subir o novo e falhando com "address already in
  # use", e a atualizacao termina dizendo "pronto" com o servico fora. Ja
  # aconteceu - por isso agora tambem se pergunta ao PM2 o que ele acha.
  # A ponte do WhatsApp sai desta conta de proposito: ela e opcional e carrega
  # um Chromium, que e o que mais falha num servidor apertado. Mensagem parada
  # e um aborrecimento; derrubar a atualizacao inteira da loja por causa dela
  # seria pior. Vira aviso, logo abaixo.
  LISTA_PM2="$(pm2 jlist 2>/dev/null)"

  fora_do_ar_no_pm2() {
    printf '%s' "$LISTA_PM2" | node -e "
  const opcional = process.argv[1] === 'opcional';
  let entrada = '';
  process.stdin.on('data', (pedaco) => { entrada += pedaco; });
  process.stdin.on('end', () => {
    try {
      const fora = JSON.parse(entrada)
        .filter((proc) => proc.pm2_env && proc.pm2_env.status !== 'online')
        .filter((proc) => (proc.name === 'jd-whatsapp') === opcional)
        .map((proc) => proc.name + ' (' + proc.pm2_env.status + ')');
      if (fora.length) console.log(fora.join(', '));
    } catch (erro) {
      /* sem PM2 ou saida inesperada: a conferencia de portas ja passou */
    }
  });
  " "$1" 2>/dev/null
  }

  AVISO_WHATSAPP="$(fora_do_ar_no_pm2 opcional)"
  PARADOS="$(fora_do_ar_no_pm2 essencial)"

  if [ -n "$AVISO_WHATSAPP" ]; then
    echo ""
    echo "Aviso: a ponte do WhatsApp nao esta de pe ($AVISO_WHATSAPP)."
    echo "O resto do sistema nao depende dela. Veja o motivo com:"
    echo "  pm2 logs jd-whatsapp --lines 50"
  fi

  if [ -n "$PARADOS" ]; then
    echo ""
    echo "O PM2 nao conseguiu manter de pe: $PARADOS"
    echo "Se o motivo for 'address already in use', sobrou um processo da versao"
    echo "anterior segurando a porta. Veja quem e e encerre:"
    echo "  ss -ltnp | grep -E ':(3000|3001|3333|3334)'"
    falhou "a atualizacao foi aplicada, mas o PM2 tem servico fora do ar"
  fi

  concluiu "Atualizado de ${ANTES:0:8} para ${DEPOIS:0:8}"

  echo ""

  echo ""
  echo "=== Pronto ==="
  echo "Atualizado de ${ANTES:0:8} para ${DEPOIS:0:8} em $(date -Iseconds)"
}

if [ "$FASE_FINAL" = "1" ]; then
  fase_final
  exit 0
fi

echo "Atualizacao iniciada em $INICIO"
echo "Pasta: $RAIZ"
publica_estado "rodando"

# ---------------------------------------------------------------- verificacoes
registra "Conferindo o repositorio"

if ! git rev-parse --git-dir > /dev/null 2>&1; then
  falhou "esta pasta nao e um repositorio Git"
fi

# Arquivo VERSIONADO alterado seria sobrescrito pelo pull. Melhor parar e
# avisar do que apagar em silencio algo que alguem editou no servidor.
#
# Arquivo nao versionado nao entra nesta conta: um .env.bak ao lado do .env
# nao corre risco nenhum, e barrar a atualizacao por causa dele so obrigava
# a entrar no servidor para mexer a mao. O caso em que ele atrapalha de
# verdade - a atualizacao trazer um arquivo com o mesmo caminho - e conferido
# depois do fetch, que e quando se sabe o que vem.
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Ha alteracoes em arquivos versionados:"
  git status --short --untracked-files=no
  falhou "existem alteracoes locais no servidor"
fi

RAMO="$(git rev-parse --abbrev-ref HEAD)"
ANTES="$(git rev-parse HEAD)"
echo "Ramo: $RAMO"
echo "Versao atual: ${ANTES:0:8}"

registra "Buscando novidades"
# Com tempo limite: um ssh que trava deixa o fetch pendurado para sempre, e
# com ele a atualizacao inteira - barra parada na tela sem nada acontecendo.
# Melhor falhar em quinze segundos e dizer o que houve.
export GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh -o ConnectTimeout=15}"

if ! git fetch --prune origin; then
  # "nao foi possivel falar com o Git" sozinho manda procurar no escuro. O
  # que resolve e saber por qual endereco ele tentou e com qual chave - e a
  # causa mais comum aqui e o ssh oferecer varias chaves antes da certa, ate
  # o GitHub cansar e recusar. Dai funcionar numa vez e falhar na seguinte.
  echo ""
  echo "Endereco configurado: $(git remote get-url origin 2>/dev/null || echo '(nenhum)')"
  echo ""
  echo "Para ver o que o ssh esta fazendo:"
  echo "  ssh -T $(git remote get-url origin 2>/dev/null | sed 's/:.*//')"
  echo ""
  echo "Se falhar oferecendo chave errada, acrescente ao bloco em ~/.ssh/config:"
  echo "  IdentitiesOnly yes"

  falhou "nao foi possivel falar com o Git"
fi

PENDENTES="$(git rev-list --count "HEAD..origin/$RAMO")"

if [ "$PENDENTES" -eq 0 ]; then
  echo "Ja esta na versao mais recente. Nada a fazer."
  TOTAL=2
  concluiu "Ja estava na versao mais recente."
  exit 0
fi

echo "$PENDENTES atualizacao(oes) para aplicar:"
git log --oneline "HEAD..origin/$RAMO"

# O git recusa o checkout quando a atualizacao traz um arquivo que ja existe
# na pasta sem estar versionado. Prefiro dizer qual e, aqui, a deixar o pull
# falhar com uma mensagem que nao aponta o culpado.
COLIDEM="$(
  git diff --name-only "HEAD..origin/$RAMO"     | sort > /tmp/.jd-vem-ai.$$
  git ls-files --others --exclude-standard | sort > /tmp/.jd-soltos.$$
  comm -12 /tmp/.jd-vem-ai.$$ /tmp/.jd-soltos.$$
  rm -f /tmp/.jd-vem-ai.$$ /tmp/.jd-soltos.$$
)"

if [ -n "$COLIDEM" ]; then
  echo "Estes arquivos existem na pasta sem estar no Git, e a atualizacao traz"
  echo "arquivos com o mesmo caminho:"
  echo "$COLIDEM" | sed 's/^/  /'
  falhou "arquivo solto no caminho de um arquivo da atualizacao"
fi

# ------------------------------------------------------------------- aplicando
registra "Baixando a nova versao"
# Merge local, e nao "git pull": o fetch do passo anterior ja trouxe tudo, e o
# pull faria a mesma viagem a rede de novo. Essa segunda ida ja falhou num
# servidor onde o remoto usa um apelido do ~/.ssh/config - o fetch foi pelo
# apelido e o pull tentou o endereco direto, sem a chave certa. Aqui nao ha
# rede: o que vale e o que o fetch ja deixou em origin/<ramo>.
#
# --ff-only: se o historico divergiu, para em vez de criar um merge no servidor.
git merge --ff-only "origin/$RAMO" || falhou "o historico local divergiu do Git"

DEPOIS="$(git rev-parse HEAD)"
JA_TROCOU=1
echo "Nova versao: ${DEPOIS:0:8}"

MUDARAM="$(git diff --name-only "$ANTES" "$DEPOIS")"

# As dependencias sao reinstaladas quando o package-lock mudou OU quando a
# pasta node_modules nem existe. O segundo caso e o que derrubava a loja
# depois de um projeto novo entrar no repositorio: o lock nao "mudou" para
# quem nunca o instalou, e o servico subia sem as bibliotecas.
precisa_instalar() {
  local projeto="$1"

  [ ! -d "$RAIZ/$projeto/node_modules" ] && return 0
  echo "$MUDARAM" | grep -q "^$projeto/package-lock.json$" && return 0

  return 1
}

instala_se_preciso() {
  local projeto="$1"

  if ! precisa_instalar "$projeto"; then
    dispensa_passo "Dependencias de $projeto" "nada mudou em $projeto/package-lock.json"
    return 0
  fi

  registra "Dependencias de $projeto"
  (cd "$RAIZ/$projeto" && npm ci) || falhou "npm ci em $projeto"
}

instala_se_preciso back-end
instala_se_preciso store-api
instala_se_preciso dashboard
instala_se_preciso site

# A ponte do WhatsApp e opcional: quem nao preencheu o .env dela nao tem o
# servico, e nao ha por que baixar um Chromium inteiro para deixar parado.
if [ -s "$RAIZ/whatsapp/.env" ]; then
  instala_se_preciso whatsapp
else
  dispensa_passo "Dependencias de whatsapp" "whatsapp/.env nao existe neste servidor"
fi

registra "Banco do sistema interno"
(cd "$RAIZ/back-end" \
  && node_modules/.bin/prisma migrate deploy \
  && node_modules/.bin/prisma generate \
  && node_modules/.bin/prisma generate --schema=prisma/store.prisma) \
  || falhou "migracoes do sistema interno"

registra "Banco da loja"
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

# ------------------------------------------------------- entrega da fase final
#
# Daqui para a frente o trabalho e reiniciar os servicos - e um deles e a
# API que ABRIU este script. O PM2 derruba a arvore de processos do app que
# reinicia, e "arvore" vai pelo pai: mesmo com sessao propria, este script
# continua sendo descendente da API e morria junto, deixando a barra parada
# nos 80% com "parou no meio" - depois de ja ter feito todo o trabalho.
#
# A saida e simples: a ultima fase roda num processo ORFAO. Lancamos o
# proprio script de novo, em sessao nova, e saimos imediatamente. Com o pai
# morto, o sistema adota o filho e ele deixa de estar na arvore da API -
# entao o `pm2 restart` nao o alcanca.
#
# O estado da contagem vai pelo ambiente: a fase final continua de onde esta,
# em vez de recomecar a barra.
entregar_fase_final() {
  # Fecha o passo que estava aberto ("Compilando a loja"). Sem isto ele nao
  # entra na lista: quem anota um passo e o inicio do SEGUINTE, e o seguinte
  # acontece noutro processo, que recebe a lista ja pronta.
  encerra_passo "ok"

  echo ""
  echo "=== Reiniciando os servicos (fase final, fora da arvore da API) ==="

  export JD_FASE_FINAL=1
  export JD_PASSO="$PASSO"
  export JD_TOTAL="$TOTAL"
  export JD_FEITOS="$FEITOS"
  export JD_ANTES="$ANTES"
  export JD_DEPOIS="$DEPOIS"
  export JD_INICIO="$INICIO"
  export JD_PAI="$$"
  export REPO_ROOT="$RAIZ"

  # O setsid e um reforco, nao o truque: quem tira o processo da arvore da
  # API e a saida deste aqui logo abaixo. Onde ele nao existe, segue sem.
  local lancar="bash"
  command -v setsid >/dev/null 2>&1 && lancar="setsid bash"

  if [ ! -f "$ESTE_SCRIPT" ]; then
    falhou "nao encontrei o proprio script para a fase final ($ESTE_SCRIPT)"
  fi

  $lancar "$ESTE_SCRIPT" >> "$LOG" 2>&1 &

  # Espera o filho assumir a trava antes de sair. Nao se pode usar o pid
  # daqui ($!): com setsid no meio, ele e de um processo que morre na hora,
  # e o painel leria "ninguem trabalhando" e daria a atualizacao por morta.
  local meu="$$"
  local tentativas=0

  while [ "$(sed -n 2p "$TRAVA" 2>/dev/null | tr -d ' ')" = "$meu" ]; do
    sleep 1
    tentativas=$((tentativas + 1))

    if [ "$tentativas" -ge 20 ]; then
      falhou "a fase final nao assumiu a atualizacao em 20s"
    fi
  done

  # Sair daqui NAO e o fim da atualizacao, entao o encerramento nao apaga a
  # trava nem anuncia interrupcao.
  ENTREGUE=1
  exit 0
}

entregar_fase_final

echo ""
echo "=== Pronto ==="
echo "Atualizado de ${ANTES:0:8} para ${DEPOIS:0:8} em $(date -Iseconds)"
