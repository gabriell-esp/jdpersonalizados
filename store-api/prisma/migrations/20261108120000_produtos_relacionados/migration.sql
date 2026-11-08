-- Produtos indicados na pagina de cada produto.
--
-- Vao copiados (slug, nome, preco, foto) e nao por referencia: a loja monta a
-- faixa "voce tambem pode gostar" sem uma segunda consulta por produto
-- aberto, que e a pagina mais acessada do site.
ALTER TABLE "PublishedProduct" ADD COLUMN "related" JSONB NOT NULL DEFAULT '[]';
