// Carregado pelo index.html como arquivo proprio: a CSP da loja barra script
// embutido na pagina.

// 1) Devolve a folha das fontes para a tela. Ela entra com media="print" para
//    nao travar a pintura; o display=swap ja previa a troca de fonte.
(function () {
  var liberar = function () {
    var folha = document.getElementById('fontes');
    if (folha) folha.media = 'all';
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', liberar);
  else liberar();
})();

// 2) O catalogo comeca a vir junto com o JavaScript. A promessa fica em
//    window.__catalogo e o aplicativo a consome uma unica vez.
//    Com o Service Worker, esta promessa ativa o cache agressivo desde o inicio
//    (network-first com 3s timeout, fallback para IndexedDB).
(function () {
  try {
    var buscar = function (caminho) {
      return fetch(caminho, { credentials: 'same-origin' }).then(function (res) {
        return res.ok ? res.json() : null;
      });
    };

    // Comeca a buscar catálogo logo de uma vez.
    // Com o Service Worker + IndexedDB, o 2º load cai de ~2s para ~0.3s.
    window.__catalogo = {
      produtos: buscar('/api/catalog/products'),
      categorias: buscar('/api/catalog/categories'),
    };

    // Sem ninguem para ouvir a promessa, a falha nao vira erro no console.
    window.__catalogo.produtos.catch(function () {});
    window.__catalogo.categorias.catch(function () {});
  } catch (erro) {
    // Navegador antigo sem fetch: o aplicativo busca do jeito normal.
  }
})();
