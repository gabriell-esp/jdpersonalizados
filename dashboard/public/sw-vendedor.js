// Service worker do modulo do vendedor.
//
// Guarda so a casca do aplicativo (pagina, icones, manifesto), para abrir
// rapido e nao ficar em branco quando o sinal cai na rua. Nada de API aqui:
// preco, estoque e comissao tem que vir do servidor, sempre - uma copia velha
// desses dados faria o vendedor cobrar errado.

const CACHE = "jd-vendedor-v1";
const CASCA = ["/", "/manifest.webmanifest", "/icone-vendedor-192.png", "/icone-vendedor-512.png"];

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CASCA))
      .then(() => self.skipWaiting())
      .catch(() => undefined)
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((nome) => nome !== CACHE).map((nome) => caches.delete(nome))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (evento) => {
  const requisicao = evento.request;

  if (requisicao.method !== "GET") return;

  const url = new URL(requisicao.url);
  if (url.origin !== self.location.origin) return;

  // Dados e uploads nunca saem do cache
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/") ||
      url.pathname.startsWith("/users") || url.pathname.startsWith("/uploads/")) {
    return;
  }

  // Navegacao: tenta a rede e, sem rede, devolve a casca guardada
  if (requisicao.mode === "navigate") {
    evento.respondWith(
      fetch(requisicao).catch(() => caches.match("/").then((resposta) => resposta || Response.error()))
    );
    return;
  }

  // Arquivos da casca: o que esta guardado responde na hora, e a copia e
  // atualizada em segundo plano
  evento.respondWith(
    caches.match(requisicao).then((guardado) => {
      const daRede = fetch(requisicao)
        .then((resposta) => {
          if (resposta && resposta.ok) {
            const copia = resposta.clone();
            caches.open(CACHE).then((cache) => cache.put(requisicao, copia)).catch(() => undefined);
          }
          return resposta;
        })
        .catch(() => guardado);

      return guardado || daRede;
    })
  );
});
