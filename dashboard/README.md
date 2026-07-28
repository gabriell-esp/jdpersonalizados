# Dashboard Admin

Aplicacao interna em React para acompanhar pedidos, estoque e indicadores operacionais.

## Rodar localmente

1. Instale as dependencias:
   `npm install`
2. Inicie o servidor:
   `npm run dev`

O app roda em `http://localhost:3000`.

Se a porta 3000 estiver ocupada, rode em outra porta:
`$env:PORT=3001; npm run dev`

## Consulta de NCM / IBPT

O campo NCM da aba Produtos consulta o backend em `/api/ncm/search?q=...`.

Para ligar essa rota a API do IBPT, configure no ambiente:

- `IBPT_API_BASE_URL`
- `IBPT_API_TOKEN`

Enquanto essas variaveis nao estiverem configuradas, a rota retorna uma lista vazia e o cadastro continua aceitando o NCM digitado manualmente.
