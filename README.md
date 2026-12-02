# JD Personalizações

Sistema interno (painel) e loja virtual, com **bancos de dados separados** de
propósito: o site nunca recebe credencial do sistema interno.

## Arquitetura

```
  Painel admin                 API interna                 ecommerce_db
  (dashboard :3001)  ───────▶  (back-end :3333)  ────────▶ usuarios, produtos (com custo),
                                      │                     impostos, integracoes, pedidos
                                      │  publicacao (so de ida)
                                      ▼
  Loja (site :3000)  ───────▶  store-api :3334   ────────▶ loja_db
                                                            catalogo publicado, pedidos da loja
```

| Serviço | Pasta | Porta | Enxerga |
|---|---|---|---|
| API interna | `back-end/` | 3333 | `ecommerce_db` + publica em `loja_db` |
| API da loja | `store-api/` | 3334 | **apenas** `loja_db` |
| Painel admin | `dashboard/` | 3001 | API interna |
| Loja | `site/` | 3000 | API da loja (+ imagens da API interna) |
| Ponte do WhatsApp | `whatsapp/` | 3335 (só local) | ninguém: só a API interna fala com ela |

**Por que separado:** se a loja for comprometida, o atacante alcança só o
catálogo público e os pedidos dela. Preço de custo, NCM/CEST, impostos,
usuários e as chaves das integrações ficam fora do alcance. O usuário
`loja_user` não tem nem permissão de `CONNECT` no banco interno.

## Requisitos

- Node.js 20+
- Docker (PostgreSQL)

## Subindo do zero

### 1. Bancos

```bash
cd back-end && docker compose up -d
```

Crie o banco da loja e o usuário dedicado (uma vez só):

```bash
docker exec -i ecommerce_postgres psql -U ecommerce_user -d postgres <<'SQL'
CREATE DATABASE loja_db;
CREATE USER loja_user WITH PASSWORD 'TROQUE_ESTA_SENHA';
GRANT ALL PRIVILEGES ON DATABASE loja_db TO loja_user;
REVOKE CONNECT ON DATABASE ecommerce_db FROM PUBLIC;
SQL
docker exec ecommerce_postgres psql -U ecommerce_user -d loja_db -c "GRANT ALL ON SCHEMA public TO loja_user;"
```

### 2. API interna

```bash
cd back-end
npm install
cp .env.example .env
```

Preencha no `.env` (os três primeiros são **obrigatórios**):

| Variável | Como gerar |
|---|---|
| `JWT_SECRET` | `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `SUPPORT_MASTER_PASSWORD_HASH` | `node -e "console.log(require('bcryptjs').hashSync('SUA_SENHA', 12))"` (entre aspas simples) |
| `INTEGRATIONS_SECRET` | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `DASHBOARD_URL` | endereço público do painel (usado nos links de convite e de senha) |
| `ALLOWED_ORIGINS` | origens liberadas, separadas por vírgula |
| `STORE_DATABASE_URL` | conexão do `loja_db` com o `loja_user` |

> Em produção a API **não sobe** se o `JWT_SECRET` ainda for o de exemplo.

```bash
npx prisma migrate deploy
npx prisma generate
npx prisma generate --schema=prisma/store.prisma
npm run start
```

### 3. API da loja

```bash
cd store-api
npm install
cp .env.example .env     # preencha STORE_DATABASE_URL e STORE_ALLOWED_ORIGINS
npx prisma migrate deploy
npx prisma generate
npm run start
```

### 4. Painel e loja

```bash
cd dashboard && npm install && PORT=3001 npm run dev
cd site && npm install && npm run dev
```

No Windows: `$env:PORT=3001; npm run dev`.

### 5. Primeiro acesso

O sistema sobe **sem nenhum usuário**. Entre no painel com o login master do
`.env` (`SUPPORT_MASTER_USERNAME` + a senha do hash). Com ele:

1. **Usuários** → gere um convite de administrador e envie o link ao cliente
2. O cliente se cadastra pelo link e passa a ter o próprio acesso
3. **SUPORTE › Tributação** e **SUPORTE › Integrações** ficam só com você

### 6. Publicar o catálogo na loja

Produtos ativos e com estoque vão para a vitrine ao serem salvos. Para
republicar tudo (depois de configurar a loja, por exemplo):

```
POST /api/products/publish    (admin)
```

## Produção (VPS)

Em produção os quatro serviços rodam atrás do Nginx, que termina o HTTPS e
encaminha cada domínio para a porta local. Nenhuma porta de aplicação fica
exposta na internet — só a 80 e a 443.

```
  loja.seudominio.com     ──▶ Nginx ──▶ 127.0.0.1:3000   (site)
  painel.seudominio.com   ──▶ Nginx ──▶ 127.0.0.1:3001   (dashboard)
                                 │
                                 └──▶ /api  e  /uploads  são repassados
                                      pelos próprios servidores Node
```

O `site` e o `dashboard` já fazem o proxy interno para as APIs: o Nginx só
precisa enxergar as portas 3000 e 3001.

O Nginx **precisa** repassar o IP de quem acessou — é por ele que o limite de
taxa conta visitante por visitante:

```nginx
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header Host $host;
```

Sem essas linhas, todos os visitantes chegam como um só e o limite de taxa
vira um teto único para a loja inteira: uma pessoa navegando rápido deixaria
todo mundo de fora, e o décimo primeiro pedido do dia seria recusado.

### Diferenças em relação ao ambiente local

| | Local | VPS |
|---|---|---|
| Rodar | `npm run dev` | `npm start` (build servido do `dist/`) |
| Antes de subir | — | `npm ci` e `npm run build` no site e no painel |
| Migrações | `prisma migrate dev` | `prisma migrate deploy` |
| `NODE_ENV` | vazio | `production` |
| Processo | terminal | PM2 (`pm2 startup` + `pm2 save`) |

> Com `NODE_ENV=production` a API **não sobe** se o `JWT_SECRET` ainda for o de
> exemplo. É proposital.

### Ordem de subida

Os serviços dependem uns dos outros nesta ordem:

1. PostgreSQL (`ecommerce_db` e `loja_db`, com o `loja_user` separado)
2. `back-end` (3333) — aplica as migrações dos dois bancos
3. `store-api` (3334)
4. `dashboard` (3001) e `site` (3000)
5. Nginx + certificado

### Atualizações depois do primeiro deploy

**Pelo painel** (SUPORTE › Atualizações, só com o login master): mostra a versão
instalada, lista o que há de novo no Git e aplica tudo com um clique,
acompanhando o registro em tempo real.

O que ele faz por baixo é o `scripts/atualizar.sh`, que também roda direto no
terminal:

```bash
cd /var/www/jd && bash scripts/atualizar.sh
```

Ele baixa, reinstala dependências **só quando o `package-lock.json` mudou**,
aplica as migrações dos dois bancos, recompila painel e loja e reinicia o PM2.
Para antes de tocar em qualquer coisa se houver alteração local no servidor —
sobrescrever em silêncio o que alguém editou na máquina seria pior do que não
atualizar.

> A tela de atualizações significa que a senha do suporte deixa de dar acesso
> só aos dados e passa a publicar código no servidor. Trate-a como credencial
> de servidor, não de aplicação.

As imagens em `back-end/uploads/` não estão no Git: faça backup delas antes de
qualquer coisa.

## Servidor de arquivos (CDN)

Toda imagem enviada no painel sobe para o servidor de arquivos e sai do disco da
VPS; o endereço que fica guardado é o público de lá.

A configuração é em dois lugares, e é de propósito:

| Onde | O que | Por quê |
|---|---|---|
| `.env` da VPS | endereço interno, usuário e chave SSH | a chave vive no disco do servidor; num formulário web ela passaria pelo navegador e ficaria no banco |
| **SUPORTE › Integrações** | só o endereço público (`https://cdn.seudominio.com`) | é o único pedaço que muda de loja para loja, e o navegador do cliente já o vê em cada imagem |

Com a chave já instalada na VPS, ligar o CDN é colar o endereço público, salvar
e usar. O botão **Testar conexão** grava um arquivo de teste e o apaga — e diz
o que falta quando não dá, inclusive quando o que falta é o `.env`.

As imagens vão para subpastas dentro de `STORAGE_SFTP_DIR`: `produtos/` e
`banners/` (topo do site e blocos da vitrine) — os mesmos nomes que o CDN
publica.

**A arte enviada pelo cliente não vai para o CDN**, de propósito: tudo o que
está nas pastas publicadas é aberto na internet para quem souber o endereço, e
arte é material do cliente. Ela fica no disco da VPS, entregue pelo painel só a
quem está autenticado.

Quando o envio falha, a imagem **não some**: fica em `back-end/uploads/`,
continua sendo servida dali e entra numa fila que tenta de novo sozinha (1, 2,
5, 15, 30 e depois 60 em 60 minutos, para sempre).

Assim que o envio dá certo, a cópia local é apagada e **o endereço guardado
passa a ser o do CDN** — no produto, na galeria, nas variações, nas artes e na
aparência (inclusive dentro do JSON dos blocos), e o que mudou é republicado
na loja. O navegador do cliente vai direto ao CDN, sem passar pela VPS.

O endereço antigo (`/uploads/...`) continua redirecionando para o CDN, como
rede de segurança para alguma referência que tenha escapado dessa troca.

**Ligar o CDN migra o que já estava na VPS**: ao salvar a integração (e a cada
partida do sistema) o disco é varrido e todo arquivo ainda não enviado entra na
fila, 20 por rodada. O botão **Tentar agora** faz a mesma varredura na hora.

Para ver a fila: **Configurações › Arquivos no servidor**, visível só para o
suporte. O intervalo do worker vem de `UPLOAD_QUEUE_SECONDS` (padrão 120s).

O endereço público é publicado no banco da loja para o site liberá-lo na
política de segurança de conteúdo. Credencial nenhuma sai do sistema interno —
e o endereço interno do servidor de arquivos também não.

## Frete (Melhor Envio)

A loja cota o frete sozinha assim que o cliente completa o CEP no checkout.

O pedido de cotação vai do site para o **sistema interno** (`/frete/cotar`), não
para a store-api: é no sistema interno que mora o token do Melhor Envio, e ele
não atravessa para o lado exposto. Do navegador sai apenas o CEP e **produto +
quantidade** — medida, peso e preço são lidos do cadastro, deste lado. Aceitar
medidas do navegador seria deixar qualquer um pedir frete de geladeira pagando
preço de caneta.

A rota é pública e tem limite próprio (`FRETE_LIMITE_POR_MINUTO`, padrão 30 por
minuto por visitante), mais apertado que o teto geral: cada cotação é uma
chamada paga a um terceiro.

**Produto sem medida não é cotado.** O comprimento, a largura, a altura e o peso
precisam estar no cadastro; faltando qualquer um, o produto não entra na
cotação e o motivo fica no log, com o nome do produto.

O frete escolhido é gravado no pedido e **reconferido antes de cobrar**: o preço
visto no checkout pode ter envelhecido, e a cobrança é o último lugar onde ainda
dá para acertar. Diferença abaixo de R$ 0,50 não mexe em nada, e falha na
cotação mantém o valor do checkout — pedido parado porque a transportadora está
fora do ar é pior que frete alguns centavos defasado.

O que vem do navegador diz **qual** opção foi escolhida; o preço vai junto só
para o registro do que foi mostrado ao cliente.

No painel, cada pedido da loja mostra a transportadora, o serviço, o valor e o
prazo — quem prepara o pacote precisa saber por onde ele sai.

## WhatsApp (WPPConnect)

O sistema fala com o cliente pelo número da loja, igual ao WhatsApp Web: o
celular lê um QR code uma vez e continua pareado.

Isso roda num **processo próprio** (`whatsapp/`, PM2 `jd-whatsapp`), e não
dentro da API. O WPPConnect sobe um Chromium inteiro — ele come memória, trava
e cai sozinho de vez em quando. Dentro da API, cada queda dessas levaria junto
o painel, o PDV e a loja. Separado, o pior que acontece é a mensagem não sair.

| | |
|---|---|
| Pasta | `whatsapp/` |
| Porta | 3335, **só em 127.0.0.1** |
| Fala com ele | a API interna, pelo `WHATSAPP_URL` |
| Sessão gravada | `whatsapp/dados/` (fora do Git: é a credencial do número) |

### Ligando

```bash
cd whatsapp
npm install
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Ponha o valor gerado em `WHATSAPP_TOKEN` **nos dois** `.env`: o da pasta
`whatsapp/` e o do `back-end/`. Sem esse token o serviço nem sobe, e o painel
mostra o recurso como não configurado — nada mais do sistema é afetado.

Em produção, a atualização pelo painel registra o `jd-whatsapp` no PM2 sozinha
na primeira vez que encontra `whatsapp/.env` preenchido.

### Conectando o aparelho

Painel → **Configurações** → **WhatsApp** → *Conectar o WhatsApp*. O código
aparece na tela em alguns segundos; no celular, **Configurações → Aparelhos
conectados → Conectar um aparelho**.

Quem faz isso é o **administrador**, não o suporte: o número é da loja e o
pareamento cai de tempos em tempos. Depois de um reinício do servidor o serviço
reconecta sozinho, sem pedir o código de novo.

Se o Chromium não existir no servidor, aponte um no `WHATSAPP_CHROME` do `.env`
da pasta; vazio, usa o que o `npm install` baixou junto.

## Conta do cliente

O cliente cria conta no site, entra com **email ou CPF/CNPJ** e vê o histórico
de compras — inclusive o que comprou no balcão.

**É uma ficha só.** O cadastro do cliente mora no banco interno, o mesmo que o
PDV usa. Quem foi cadastrado no balcão e depois cria senha no site não vira um
segundo cadastro: ganha senha na ficha que já existia, e o histórico aparece
junto. Duas bases (uma da loja, outra do balcão) fariam exatamente o contrário.

Por isso as rotas `/conta/*` ficam no **sistema interno**, e o servidor do site
as repassa — como já faz com `/frete`. O que atravessa para o lado exposto
continua sendo nada: nenhuma credencial do sistema interno sai daqui.

### O que separa cliente de operador

A sessão do cliente é assinada com uma **chave própria**, derivada da
`JWT_SECRET` por HMAC. Não é uma conferência no meio do caminho: um token de
cliente simplesmente não verifica no painel, e um token de operador não abre
conta de cliente. Trocar a `JWT_SECRET` desconecta os dois lados, que é o
esperado de uma troca de chave. Não há variável nova para configurar — o
sistema continua subindo do zero só com o que já está no `.env`.

Outras decisões:

- **Cadastro, login e "esqueci a senha" têm limite próprio** (`CONTA_LIMITE_POR_QUARTO_DE_HORA`, padrão 20 por 15 minutos por visitante). São as únicas rotas onde qualquer um na internet bate à vontade.
- **A recuperação responde sempre a mesma coisa**, exista o email ou não — a tela não pode virar uma lista de quem é cliente da loja. E o link **nunca** volta na resposta: vai só para a caixa de entrada (no painel ele volta, porque ali quem pede é o suporte autenticado).
- **Senha de 8 caracteres**, sem exigir símbolo nem maiúscula: regra complicada leva a senha curta anotada num papel.
- **O documento não muda pela conta.** Nome, telefone e endereço sim; CPF/CNPJ não.
- **LGPD**: o aceite dos termos é obrigatório no cadastro e fica gravado com data; o opt-in de marketing é separado e opcional.
- O email vira login, então não pode se repetir. O índice é parcial (só para quem tem email) e **criado dentro de um bloco com exceção**: numa base que já tenha dois cadastros com o mesmo email, criá-lo derrubaria a atualização inteira. A conferência também é feita no código antes de gravar.

No painel, em **Clientes**, quem tem senha aparece com a etiqueta *Conta no
site*.

## Promoções

Em **Configurações → Promoções**: desconto num produto, numa categoria inteira,
em tudo que tenha a mesma tag, ou na loja toda — em porcentagem, em reais ou
fixando o preço final. Com início e fim opcionais e a opção *enquanto durarem
os estoques*, em que o produto sai sozinho ao zerar.

Antes de salvar, **Ver quem entra** lista os produtos atingidos e por quanto
cada um ficaria. Aplicar desconto em lote sem ver antes que aquilo inclui o
item mais caro da loja é o tipo de engano que só aparece depois da primeira
venda.

**O preço promocional do cadastro continua valendo.** Quando os dois se
cruzam, vale o menor: o cliente nunca paga mais do que o menor preço que a
loja anunciou, e ninguém precisa decidir qual promoção ganha de qual.

O preço final é calculado no sistema interno e vai pronto para o banco da
loja, no mesmo campo que a store-api já usava para cobrar. Não existe uma
segunda implementação da regra do outro lado — a vitrine não pode anunciar um
valor e a cobrança sair outro (CDC art. 30).

Salvar republica o catálogo na hora. O calendário vira sozinho depois, então
um vigia roda a cada `PROMOCOES_MINUTOS` (padrão 5) e republica **só quando**
alguma promoção entra ou sai do prazo. A loja serve o catálogo de um cache de
60 s, então a mudança aparece em até um minuto.

## Produtos relacionados

No cadastro do produto, a seção **Produtos relacionados** escolhe o que ele
indica; na loja, a faixa *Você também pode gostar* aparece abaixo do produto
aberto. A escolha é manual de propósito: quem conhece a loja sabe que bomba
combina com qual cuia melhor do que qualquer regra por categoria.

As indicações vão **copiadas** (nome, slug, preço, foto) para o banco da loja,
não por referência: a página de produto é a mais acessada do site e não pode
virar uma consulta por indicado. Indicado inativo ou sem estoque não é
publicado.

## Recuperação de venda

Quem digitou o telefone no checkout e não fechou recebe **uma** mensagem no
WhatsApp lembrando do carrinho. Configurado em **Configurações → Recuperação
de venda**: ligar/desligar, quanto esperar e o texto (com `{nome}`, `{itens}`,
`{total}` e `{link}`).

| | |
|---|---|
| Onde o carrinho fica | `loja_db`, tabela `AbandonedCart` |
| Quem guarda | a store-api, pelo `POST /cart/abandonado` do próprio site |
| Quem manda | o sistema interno, lendo esse banco — o lado exposto nunca alcança o WhatsApp |
| Com que frequência a fila é olhada | `RECUPERACAO_MINUTOS` (padrão 5) |

Três cuidados que a versão ingênua esquece:

- **Uma mensagem por carrinho, nunca duas.** Mensagem repetida é o caminho mais rápido para o cliente bloquear o número da loja. Só marca como avisado quando o envio deu certo; falha fica para a próxima rodada.
- **Quem já comprou não recebe nada.** Fechar o pedido marca o carrinho como recuperado na hora, e antes de enviar confere-se de novo.
- **Só recebe quem autorizou.** O checkout tem um aceite próprio para isso, separado do de marketing, com a frase dizendo exatamente o que vai acontecer. Sem ele o carrinho nem chega a ser guardado. Vem marcado por padrão e o cliente desmarca se quiser — é um lembrete sobre a compra que ele mesmo começou, não propaganda.

No painel, o telefone aparece mascarado e não há como disparar mensagem para
um número escolhido à mão: a tela serve para medir a recuperação, não para
virar agenda.

## Rastreio e acompanhamento do pedido

Na conta do cliente, cada pedido do site mostra por onde já passou (pedido
feito → pagamento confirmado → a caminho → entregue) e, quando há código, um
botão **Rastrear**.

O link é o [Melhor Rastreio](https://www.melhorrastreio.com.br)
(`melhorrastreio.com.br/rastreio/<codigo>`), que é público: não pede token nem
conta e reconhece a transportadora pelo código, então serve para Correios,
Jadlog e o resto sem a loja ter que saber qual é.

A **situação** do envio vem de `POST /me/shipment/tracking` do Melhor Envio,
que é autenticado. Por isso a consulta roda no sistema interno, a cada
`RASTREIO_MINUTOS` (padrão 30), e grava o resultado no pedido — o navegador do
cliente nunca fala com o Melhor Envio. Cadência lenta de propósito: cada
rodada é uma chamada paga a terceiro, e encomenda não muda de cidade a cada
minuto. Só pergunta pelo que ainda pode mudar.

## Venda em análise e cobrança

Venda fechada **no boleto pelo vendedor externo** nasce com o status
`em_analise`: ela não segue sozinha. A decisão vem de quem administra, não de
quem tem interesse na comissão — o servidor recusa a mudança de status feita
por quem não é admin, e o painel nem mostra o botão.

No pedido em análise há um botão: **Aprovar e enviar cobrança**. Ele faz as
duas coisas que antes ninguém ligava — libera a venda *e* gera o boleto,
mandando ao comprador pelo WhatsApp e pelo e-mail da ficha do cliente. Antes
disso o pedido ficava "liberado" sem nada para o cliente pagar, e alguém tinha
que gerar o documento à mão.

Por dentro são dois passos separados, e de propósito:

- **Aprovar** é decisão de quem administra e não pode depender de serviço de terceiro estar no ar. Se a cobrança falhar, a venda segue aprovada e a mensagem diz o que faltou.
- **Cobrar** gera uma vez só. Dois boletos abertos da mesma venda é o tipo de erro que só aparece quando o cliente paga o errado — por isso *Reenviar* reenvia o mesmo link, nunca gera outro.

Fica registrado **quem** liberou e quando (`approvedAt`, `approvedById`): a
análise existe justamente para haver um responsável, e responsável sem nome
não é responsável.

Quem combinou boleto recebe o documento com código de barras
(`billingType: BOLETO`); as demais formas recebem a página de pagamento, onde
dá para escolher PIX, boleto ou cartão. A cobrança sai pela **Asaas**,
configurada em Integrações — sem ela, o botão aprova e avisa que a conta de
pagamentos não está configurada.

## Pagamentos (Cielo e Asaas)

Quem cobra é o provedor que o suporte deixou **ativo** em Integrações. Havendo
os dois, vale a ordem de `back-end/src/lib/cobranca.js` — hoje Cielo, depois
Asaas. Sem nenhum ativo, a cobrança não é gerada e a mensagem diz exatamente
isso. Nenhum palpite, nenhum `if` escondido no meio do fluxo do pedido.

### Cielo e-Commerce (API 3.0)

| | |
|---|---|
| Credenciais | `MerchantKey` (segredo) + `MerchantId` (em settings, como a public key do Mercado Pago) |
| Autenticação | cabeçalhos `MerchantId` e `MerchantKey`. Não há OAuth. |
| Transação (POST/PUT) | `api.cieloecommerce.cielo.com.br` / sandbox `apisandbox...` |
| Consulta (GET) | `apiquery.cieloecommerce.cielo.com.br` / sandbox `apiquerysandbox...` |

**São dois endereços.** Criar, capturar e cancelar vão para o transacional;
consultar vai para o de consulta. Mandar a consulta para o host errado responde
erro sem explicar por quê — por isso `request()` tem o sinalizador `leitura`.

**O valor vai em centavos, inteiro.** A conversão acontece num lugar só
(`emCentavos`), nunca espalhada: um real a mais aqui é cobrança errada no
cartão de alguém. `1.99` vira `199` sem o arredondamento torto do ponto
flutuante.

**`MerchantOrderId` só aceita letra e dígito, até 20 caracteres.** Acima disso
a Cielo troca por um id dela e a conciliação pelo nosso número para de
funcionar.

**Boleto exige endereço do comprador** (`Customer Address is required`, código
221 — confirmado no sandbox). Numa venda de balcão o vendedor nem sempre
pergunta, então o endereço vem da ficha do cliente; faltando, a mensagem diz
para completar a ficha em vez de repetir o erro da Cielo.

O banco do boleto é configurado em Integrações: `Bradesco2` ou
`BancoDoBrasil3`.

### Cartão de crédito: deliberadamente de fora

Receber número de cartão no nosso servidor coloca a loja inteira no escopo do
**PCI-DSS**. O caminho certo é o **Cartão Protegido / Silent Order Post** da
própria Cielo, em que o dado vai do navegador direto para eles e o servidor só
recebe um token. Enquanto isso não existir, a loja cobra por **boleto e PIX**,
que são servidor-a-servidor e não tocam em dado de cartão.

### Notificação (webhook)

`POST /webhooks/cielo`. O corpo que a Cielo manda **não diz o status** — vem só
`PaymentId` e `ChangeType`. Quem quer saber o que houve pergunta à API, e é o
que a rota faz.

Isso também resolve a autenticidade: a Cielo **não assina** a notificação. Como
nada do corpo é aproveitado além do identificador, um aviso forjado consegue no
máximo fazer o sistema perguntar à própria Cielo sobre um pagamento — que
responde a verdade, ou que aquele id não existe. Preenchendo `webhookToken` em
Integrações, o cabeçalho `x-jd-token` também passa a ser exigido, barrando o
ruído antes de gastar uma consulta.

Configure a URL no site da Cielo em **E-commerce → Gestão API E-commerce →
Configurações → URL de notificações** (HTTPS, porta 443, até 255 caracteres);
para o sandbox é preciso pedir por e-mail a `cieloecommerce@cielo.com.br`.

### Sandbox

Transacional `apisandbox.cieloecommerce.cielo.com.br`, consulta
`apiquerysandbox...`. PIX no sandbox fica sempre pendente (status 12) — a
Cielo não simula o pagamento. O *Testar conexão* do painel consulta uma
transação inexistente: credencial boa responde "não encontrei", credencial ruim
responde "não autorizado", e **nada é cobrado**. Erro 120 é IP não liberado,
não credencial errada — por isso tem recado próprio.

## Retirada no balcao

Configurada em **Configuracoes > Vendas**: endereco, horarios e observacao.
Ligar sem endereco e recusado nos dois lados - uma opcao que nao diz onde ir
nao serve.

No checkout a escolha vem ANTES do endereco, e escolher a retirada esconde o
bloco de endereco inteiro. Quem decide se vale e o servidor: a store-api
confere na configuracao publicada, e mesmo que o navegador mande um frete,
a retirada zera.

## Aviso de promocao na abertura

Em **Configuracoes > Aparencia da loja**: imagem, titulo, mensagem e para qual
categoria o botao leva. Aparece uma vez, logo depois da pagina desenhar, e so
depois da escolha de cookies.

A marca guardada no navegador leva a **versao** do aviso: editar faz ele valer
de novo para quem ja tinha fechado o anterior. O destino e so slug de
categoria desta loja - um popup e o lugar mais visivel do site, e aceitar URL
livre ali deixaria a vitrine mandando o cliente para fora.

## Teste de carga

O script fica em `scripts/carga/vitrine.js` e roda com o
[k6](https://k6.io). Ele simula gente navegando: abre a vitrine, carrega o que
a página pede, filtra por categoria e entra num produto.

```bash
k6 run scripts/carga/vitrine.js
k6 run -e VUS=1000 -e ALVO=https://jdpersonalizados.com scripts/carga/vitrine.js
```

| Variável | Para quê | Padrão |
|---|---|---|
| `ALVO` | endereço da loja | `http://127.0.0.1:3100` |
| `VUS` | pessoas ao mesmo tempo | 100 |
| `DURACAO` | tempo no pico | `10m` |

O teste **falha** se houver qualquer erro de servidor, qualquer `429` ou se o
p(95) passar de 800 ms. Rodar contra a loja de verdade mede a loja de verdade;
contra `localhost`, mede o código sem a rede no meio.

Medido em 02/11/2026, contra um catálogo de 200 produtos, com o site e a
store-api em **um processo cada** e o k6 na mesma máquina (i5-12450H):

| Pessoas | Pedidos | Falhas | p(95) | p(99) |
|---|---|---|---|---|
| 100 | 88.706 | 0 | 8,8 ms | 13,9 ms |
| 1000 | 877.406 | 0 | 54,5 ms | 111,4 ms |

A primeira tentativa com 1000 deu 9,78% de falha e p(95) de 1,88 s. Não era
carga: era a fila de conexões do Node (`BACKLOG`, 511 de fábrica) estourando
quando mil pessoas chegavam juntas — conexão recusada antes de virar pedido,
sem aparecer em log. Com 4096, zero falha.

Cada usuário simulado manda o próprio `X-Forwarded-For`, fazendo o papel de
pessoas diferentes — senão todos baterim no limite de taxa de um visitante só,
e o teste mediria o limite, não a loja.

## Cache da vitrine

A vitrine é igual para todo mundo e só muda quando o painel publica, então as
respostas ficam guardadas na memória da store-api por 60 s (produtos) e 120 s
(menu e ajustes). Guardado é o **texto JSON já montado e a etiqueta dele**:
numa vitrine de 200 produtos são 400 KB que, sem isso, seriam remontados a
cada visita.

Cada resposta sai com `Cache-Control` e `ETag`, então o navegador e o CDN
guardam também, e quem volta recebe `304` em vez do catálogo inteiro.

Não há invalidação: o painel publica noutro processo e não teria como avisar.
O pior caso é um preço alguns segundos atrasado.

## Senhas

- **Esqueci minha senha**: `POST /auth/password/forgot` gera um link de 1 hora,
  de uso único. Sem SMTP configurado, o link volta na resposta para o suporte
  entregar por um canal seguro.
- **Trocar senha**: `POST /auth/password/change` (exige a senha atual).
- A senha do suporte não é trocada pelo painel: ela vive no `.env`.

## Backup

Não há rotina automática. O mínimo antes de ir ao ar:

```bash
docker exec ecommerce_postgres pg_dump -U ecommerce_user ecommerce_db > backup-interno.sql
docker exec ecommerce_postgres pg_dump -U ecommerce_user loja_db > backup-loja.sql
tar -czf uploads.tar.gz back-end/uploads
```

As imagens dos produtos ficam em `back-end/uploads/` e **não** estão no Git.

## Tabela NCM

A busca de NCM usa a tabela oficial do Siscomex embarcada. Para atualizar
(muda cerca de uma vez por ano):

```bash
cd back-end && node scripts/update-ncm-table.js
```
