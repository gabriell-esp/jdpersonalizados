import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ShoppingCart, X, ChevronRight, ArrowRight, Upload, Trash2, CheckCircle2, Check, ChevronLeft, ChevronDown, Clock, CreditCard, Pencil, Menu, User, Truck, MapPin, ZoomIn } from 'lucide-react';
import { cn } from './lib/utils';
import { Imagem } from './Imagem';
import { Product, CartItem, OfertaDoProduto, ProductVariant, RetiradaNaLoja } from './types';
import companyLogo from './assets/brand/logo-jd.png';
import {
  CompanyLegal,
  LegalPageKey,
  formatAddress,
  formatCnpj,
  formatPhone,
  legalDocuments,
  legalPageTitles,
} from './legal';
import { ConsentChoice, readConsent, saveConsent } from './consent';
import { ContaDoCliente, PaginaDaConta, useConta } from './conta';

type MarketingConfig = {
  facebookPixelId?: string;
  pixelEnabled?: boolean;
};

/**
 * Categoria do menu, com as subcategorias dentro dela.
 *
 * A loja publica a arvore pronta, em dois niveis. Antes o menu era montado a
 * partir dos produtos, e por isso so via a categoria final de cada um: as
 * subcategorias ocupavam a fila de cima e as categorias nao apareciam.
 */
type StoreCategory = { name: string; slug: string; children?: StoreCategory[] };

// O endereco de um produto e o dominio mais o slug dele, sem prefixo. Entao
// qualquer palavra solta na raiz pode ser um produto - menos estas, que o
// site ja usa para outra coisa.
const CAMINHOS_RESERVADOS = new Set(['checkout', 'pedido-confirmado', 'minha-conta', 'conta', 'api', 'uploads', 'artes', 'assets']);

/** Slug do produto no endereco atual, ou vazio quando nao e pagina de produto. */
const slugDaUrl = () => {
  try {
    const partes = window.location.pathname.split('/').filter(Boolean);
    if (partes.length !== 1) return '';

    const slug = decodeURIComponent(partes[0]).toLowerCase();
    return CAMINHOS_RESERVADOS.has(slug) ? '' : slug;
  } catch {
    return '';
  }
};

const assetUrl = (url?: string | null) => {
  if (!url) return '';
  // Caminhos relativos (/uploads/...) passam pelo proxy do proprio site.
  return url.startsWith('http') || url.startsWith('data:') ? url : url;
};

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

// Preco unitario pela mesma regra do servidor (store-api): promocao vence o
// preco cheio, faixa por quantidade vence a promocao se for menor, e a
// variacao escolhida soma seu acrescimo. Assim a vitrine nunca anuncia um
// valor diferente do que sera cobrado (CDC art. 30).
/**
 * Duas entradas do carrinho sao a MESMA linha?
 *
 * Mesmo produto nao basta: variacao diferente e outro produto na pratica, e
 * gravacao diferente e outra peca - somar quantidade ali juntaria encomendas
 * que nao sao iguais. Mas duas entradas identicas viradas duas linhas
 * parecem erro da loja, entao essas somam.
 */
const temGravacao = (item: { personalization?: CartItem['personalization'] }) =>
  Boolean(
    item.personalization?.text?.trim() ||
      item.personalization?.artworkPath ||
      item.personalization?.predefinedArtName
  );

const mesmaLinhaDoCarrinho = (a: CartItem, b: CartItem) =>
  // Peca gravada nunca se junta com outra, nem com uma gravacao identica:
  // cada peca tem a sua, e somar quantidade apagaria a diferenca entre
  // "duas iguais" e "a segunda gravacao se perdeu".
  !temGravacao(a) &&
  !temGravacao(b) &&
  a.id === b.id &&
  (a.variantId || null) === (b.variantId || null) &&
  (a.personalization?.text || '') === (b.personalization?.text || '') &&
  (a.personalization?.artworkPath || '') === (b.personalization?.artworkPath || '') &&
  (a.personalization?.predefinedArtName || '') === (b.personalization?.predefinedArtName || '');

// Cookie do pixel (_fbp / _fbc). Sem o pixel carregado nao existe, e entao
// a compra e avisada a Meta so com o que o pedido ja tem.
const lerCookie = (nome: string) => {
  const achado = document.cookie.split('; ').find((parte) => parte.startsWith(`${nome}=`));
  return achado ? decodeURIComponent(achado.slice(nome.length + 1)) : '';
};

const unitPrice = (product: Product, quantity = 1, variant?: ProductVariant | null) => {
  const base =
    product.promotionalPrice !== null && product.promotionalPrice !== undefined
      ? Number(product.promotionalPrice)
      : Number(product.price);

  const faixa = (product.priceTiers || [])
    .filter((tier) => Number(tier.minQuantity) > 0)
    .sort((a, b) => Number(a.minQuantity) - Number(b.minQuantity))
    .reduce<number | null>(
      (escolhida, tier) => (quantity >= Number(tier.minQuantity) ? Number(tier.unitPrice) : escolhida),
      null
    );

  const escolhido = faixa !== null && faixa < base ? faixa : base;
  return Number((escolhido + Number(variant?.priceDelta || 0)).toFixed(2));
};

/** So os produtos, sem a gravacao. E este valor que decide a isencao. */
const itemTotal = (item: CartItem) =>
  Number((unitPrice(item, item.quantity, (item.variants || []).find((v) => v.id === item.variantId)) * item.quantity).toFixed(2));

const cartTotal = (items: CartItem[]) => items.reduce((soma, item) => soma + itemTotal(item), 0);

/**
 * Quanto se cobra para gravar esta peca. Zero se ela nao leva gravacao.
 *
 * A taxa vem do catalogo publicado, ja resolvida (produto, senao
 * categoria). A loja so mostra; quem cobra e o servidor, que refaz a mesma
 * conta no fechamento do pedido.
 */
const taxaDoItem = (item: CartItem) =>
  temGravacao(item) ? Math.max(0, Number(item.personalizationFee || 0)) * item.quantity : 0;

/**
 * A sacola chegou no valor que isenta a gravacao?
 *
 * Compara o subtotal dos PRODUTOS, sem as taxas. Somar as taxas seria
 * circular: elas empurrariam a sacola por cima do limite, a isencao as
 * tiraria, e o total ficaria piscando entre dois valores. Mesma regra do
 * servidor, em taxaDePersonalizacao.js.
 */
const isentaDeGravacao = (items: CartItem[], limite: number) =>
  limite > 0 && cartTotal(items) >= limite;

const totalDasGravacoes = (items: CartItem[], limite: number) =>
  isentaDeGravacao(items, limite) ? 0 : Number(items.reduce((soma, item) => soma + taxaDoItem(item), 0).toFixed(2));

// --- Shared Components ---

/**
 * Substitui o AnimatePresence onde o filho pode simplesmente deixar de
 * existir.
 *
 * Nesta versao do motion o elemento que sai roda a animacao mas NAO e
 * removido do DOM. Numa troca de telas isso prende a tela anterior: clicar
 * em "Voltar para o Catalogo" trocava o endereco e nao trocava a pagina.
 * Renderizacao condicional simples desmonta na hora - perde-se a animacao de
 * saida, que e um preco barato por uma tela que responde.
 *
 * O mesmo ja foi feito no painel; ver o Presence de dashboard/src/App.tsx.
 */
function Presence({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

const Button = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'outline' | 'ghost' }>(
  ({ className, variant = 'primary', ...props }, ref) => {
    const variants = {
      primary: 'bg-brand-accent text-[#001529] hover:bg-brand-accent/90 shadow-[0_0_30px_rgba(255,194,0,0.3)]',
      secondary: 'bg-white text-black hover:bg-white/90',
      outline: 'border border-brand-accent/30 hover:border-brand-accent/100 text-brand-accent glass',
      ghost: 'hover:bg-white/10 text-white',
    };
    return (
      <button
        ref={ref}
        className={cn(
          'px-6 py-4 rounded-xl font-black uppercase text-sm transition-all active:scale-95 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2 cursor-pointer',
          variants[variant],
          className
        )}
        {...props}
      />
    );
  }
);

const SectionHeading = ({ title, subtitle, centered = false }: { title: string; subtitle?: string; centered?: boolean }) => (
  <div className={cn('mb-12', centered && 'text-center')}>
    <h2 className="text-4xl md:text-5xl font-bold mb-4">
      {title}
    </h2>
    {subtitle && (
      <p className="text-gray-400 text-lg max-w-2xl mx-auto">
        {subtitle}
      </p>
    )}
  </div>
);

/**
 * O visitante deixa rastrear agora?
 *
 * Fica fora do React de proposito: `rastrear` e chamada de dentro de
 * funcoes soltas pela loja toda, longe de qualquer componente, e precisa
 * poder perguntar isto sem receber a resposta por parametro em cada uma.
 */
let marketingLiberado = false;

/**
 * Manda um evento para o pixel, se ele estiver de pe.
 *
 * Silenciosa de proposito: sem consentimento de marketing o pixel nem carrega,
 * e nesse caso nada aqui pode estourar no meio de uma compra. Estatistica
 * perdida e barato; carrinho quebrado nao.
 *
 * `eventId` existe para a desduplicacao: a compra e avisada por dois caminhos
 * (daqui e do nosso servidor, pela Conversions API) e a Meta so entende que e
 * a mesma venda quando os dois mandam o mesmo id. Usamos a referencia do
 * pedido nos dois lados.
 */
const rastrear = (evento: string, dados?: Record<string, unknown>, eventId?: string) => {
  try {
    // O consentimento vem antes do pixel existir, e nao depois.
    //
    // Conferir so o `window.fbq` nao bastava: quem revoga pelo rodape nao
    // faz o script sumir da pagina, entao a loja continuava mandando tudo
    // para a Meta depois de o visitante ter dito que nao. A politica de
    // privacidade promete o contrario, no mesmo site.
    if (typeof window === 'undefined' || !marketingLiberado || !window.fbq) return;

    // Sem id, a chamada vai com tres argumentos e nao quatro: um quarto
    // argumento indefinido e ruido que nao precisa existir.
    if (eventId) window.fbq('track', evento, dados || {}, { eventID: eventId });
    else window.fbq('track', evento, dados || {});
  } catch {
    // Pixel quebrado nao derruba a loja.
  }
};

/** Os itens do jeito que a Meta espera. */
const conteudoDoPixel = (itens: { id: string; quantity: number; price: number }[]) => ({
  content_type: 'product',
  content_ids: itens.map((item) => item.id),
  contents: itens.map((item) => ({ id: item.id, quantity: item.quantity, item_price: item.price })),
});

// O pixel so carrega com consentimento de marketing. Sem isso, nenhum script
// de terceiro entra na pagina.
//
// `rota` e qual pagina da loja esta aberta. A vitrine troca de pagina sem
// recarregar, entao sem este aviso o pixel contaria uma visita por sessao em
// vez de uma por pagina.
const FacebookPixel = ({
  allowed,
  rota,
  produto,
}: {
  allowed: boolean;
  rota: string;
  /** O produto aberto agora, se houver. Dispara o ViewContent. */
  produto: Product | null;
}) => {
  const [config, setConfig] = useState<MarketingConfig | null>(null);
  const [pronto, setPronto] = useState(false);
  const ultimaRota = useRef('');
  const ultimoProduto = useRef('');

  // Primeiro efeito de proposito: os outros dependem deste valor ja estar
  // certo quando rodarem, e os efeitos rodam na ordem em que aparecem.
  useEffect(() => {
    marketingLiberado = allowed;

    // A Meta tem o proprio aviso para isto, e ele segura ate o que o
    // fbevents.js mandaria por conta propria - coisa que um `if` nosso
    // nunca alcancaria.
    if (window.fbq) window.fbq('consent', allowed ? 'grant' : 'revoke');
  }, [allowed]);

  useEffect(() => {
    if (!allowed) return;

    fetch('/api/catalog/settings/marketing')
      .then((response) =>
        response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))
      )
      .then((data) => setConfig(data))
      .catch((erro) => {
        // Um aviso no console, e so. Sem ele, "pixel desligado" e "nao
        // consegui ler a configuracao" ficavam identicos - silencio - e nao
        // dava para saber qual dos dois era sem abrir o banco.
        console.warn('[pixel] nao foi possivel ler a configuracao de marketing:', erro);
        setConfig(null);
      });
  }, [allowed]);

  // Monta o pixel, uma vez so.
  useEffect(() => {
    if (!allowed || !config?.pixelEnabled || !config.facebookPixelId) return;

    if (window.fbq) {
      setPronto(true);
      return;
    }

    // O snippet oficial da Meta, na ordem dela. A ordem importa: a fila
    // precisa existir ANTES de o script entrar na pagina, senao um
    // fbevents.js que venha do cache do navegador pode rodar antes de achar
    // onde pegar os eventos.
    const fbq: NonNullable<Window['fbq']> = function (...args: unknown[]) {
      fbq.callMethod ? fbq.callMethod(...args) : fbq.queue.push(args);
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    window.fbq = fbq;
    // O snippet oficial tambem define este apelido, e o fbevents.js o
    // consulta. Faltava, e e por ele que varias ferramentas da Meta
    // procuram o pixel na pagina.
    if (!window._fbq) window._fbq = fbq;

    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(script);

    window.fbq('init', config.facebookPixelId);
    setPronto(true);

    // Nao ha limpeza de proposito: o pixel vive enquanto a pagina viver.
    //
    // Antes havia, e ela removia o <script> do cabecalho. Em qualquer
    // remontagem deste componente o pixel ia embora para sempre: a volta
    // caia na guarda `window.fbq`, que ja estava preenchida, e nunca
    // recarregava o script. Sobrava um fbq de mentira empilhando eventos
    // que ninguem mandava - e nenhum pixel para a extensao da Meta achar.
  }, [allowed, config]);

  // Uma visita por pagina, nem mais nem menos.
  //
  // O init nao dispara PageView junto de proposito: existe um caminho so
  // para este evento. Antes existiam dois, e todo carregamento da loja
  // contava a visita em dobro.
  useEffect(() => {
    if (!pronto || ultimaRota.current === rota) return;

    ultimaRota.current = rota;
    rastrear('PageView');
  }, [pronto, rota]);

  // Uma visita de produto por produto aberto.
  //
  // Segue o que esta na tela em vez de ficar pendurado no clique da vitrine.
  // Pendurado no clique, o evento so existia para quem navegava por dentro
  // da loja: quem chegava direto pelo link do anuncio - que e justamente o
  // trafego que se paga - nao contava nada, e o botao voltar do navegador
  // tambem nao. Aqui todo caminho que abre um produto conta, inclusive o
  // visitante que aceitou os cookies depois de ja estar na pagina dele.
  useEffect(() => {
    // Saiu do produto: esquece qual era. Sem isto, quem volta para a
    // vitrine e entra de novo na mesma peca nao contava a segunda visita -
    // e duas visitas ao mesmo produto sao duas visitas.
    if (!produto?.id) {
      ultimoProduto.current = '';
      return;
    }

    if (!pronto || ultimoProduto.current === String(produto.id)) return;

    ultimoProduto.current = String(produto.id);
    rastrear('ViewContent', {
      currency: 'BRL',
      value: unitPrice(produto),
      content_name: produto.name,
      ...conteudoDoPixel([{ id: String(produto.id), quantity: 1, price: unitPrice(produto) }]),
    });
  }, [pronto, produto]);

  return null;
};

declare global {
  interface Window {
    fbq?: {
      (...args: unknown[]): void;
      callMethod?: (...args: unknown[]) => void;
      push: unknown;
      loaded: boolean;
      version: string;
      queue: unknown[];
    };
    /** O apelido que o snippet oficial da Meta tambem define. */
    _fbq?: Window['fbq'];
  }
}

// --- Sistema em atualizacao ---

/**
 * Avisa quando o sistema esta sendo atualizado.
 *
 * Pergunta a este mesmo servidor, e nao a API: durante a atualizacao e a API
 * que esta fora do ar, e perguntar a quem nao pode responder e como a loja
 * acabaria mostrando produto sumindo e carrinho falhando sem explicar nada.
 *
 * Quando a resposta nao vem - o proprio site tambem reinicia por alguns
 * segundos -, vale a ultima que veio. Nao se inventa aviso por causa de uma
 * pergunta perdida.
 */
const useAtualizacaoDoSistema = () => {
  const [atualizando, setAtualizando] = useState(false);

  useEffect(() => {
    let valendo = true;
    let anterior = false;

    const perguntar = async () => {
      try {
        const resposta = await fetch('/estado-do-sistema', { cache: 'no-store' });
        if (!resposta.ok || !valendo) return;

        const dados = (await resposta.json()) as { atualizando?: boolean };
        const agora = Boolean(dados?.atualizando);

        // Acabou de terminar: recarrega para pegar a versao nova da loja em
        // vez de seguir com os arquivos antigos que ja estao na memoria.
        if (anterior && !agora) {
          window.location.reload();
          return;
        }

        anterior = agora;
        setAtualizando(agora);
      } catch {
        // Servidor reiniciando. A proxima pergunta responde.
      }
    };

    void perguntar();
    const relogio = window.setInterval(perguntar, 15_000);

    return () => {
      valendo = false;
      window.clearInterval(relogio);
    };
  }, []);

  return atualizando;
};

/**
 * O que o cliente ve enquanto o sistema atualiza.
 *
 * Sem prazo inventado e sem porcentagem: para quem esta do lado de fora, o
 * que importa e que vai voltar e que nao precisa fazer nada. O numero de
 * passos interessa a quem esta atualizando, nao a quem quer comprar uma cuia.
 */
const TelaDeAtualizacao = () => (
  <div className="flex min-h-screen flex-col items-center justify-center bg-brand-bg px-6 text-center text-white">
    <img src={companyLogo} width={328} height={324} alt="JD Personalizações" className="h-20 w-auto object-contain" />

    <h1 className="mt-8 text-2xl font-black uppercase tracking-tight sm:text-3xl">Voltamos em instantes</h1>

    <p className="mt-4 max-w-md text-sm font-medium leading-relaxed text-white/55">
      Estamos atualizando a loja. Leva poucos minutos, e esta página volta sozinha assim que terminar — você não
      precisa recarregar nem fazer nada.
    </p>

    <div className="mt-10 h-1.5 w-48 overflow-hidden rounded-full bg-white/10" role="status" aria-live="polite">
      <div className="h-full w-full animate-pulse rounded-full bg-brand-accent" />
      <span className="sr-only">Atualização em andamento</span>
    </div>
  </div>
);

// --- Navbar ---

const Navbar = ({
  cartCount,
  nomeDoCliente,
  onAbrirConta,
  onOpenCart,
  onNavigate,
  onIrParaInicio,
  currentPage,
  categories,
  onSelectCategory,
  activeCategory,
}: {
  cartCount: number;
  nomeDoCliente: string;
  onAbrirConta: () => void;
  onOpenCart: () => void;
  onNavigate: (page: string) => void;
  onIrParaInicio: () => void;
  currentPage: string;
  categories: StoreCategory[];
  onSelectCategory: (slug: string) => void;
  activeCategory: string;
}) => {
  const [scrolled, setScrolled] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  /** Escolher no celular filtra e fecha: o painel cobre a vitrine. */
  const escolher = (slug: string) => {
    onSelectCategory(slug);
    setMenuAberto(false);
  };

  const estaAtiva = (categoria: StoreCategory) =>
    activeCategory === categoria.slug ||
    (categoria.children || []).some((filha) => filha.slug === activeCategory);

  return (
    <nav className={cn(
      'fixed top-0 left-0 right-0 z-50 transition-all duration-500 py-4 px-6 md:px-12 flex items-center justify-between',
      scrolled || menuAberto ? 'bg-black/50 backdrop-blur-md border-b border-white/10 py-3' : 'bg-transparent'
    )}>
      {/* A logo volta para o inicio de verdade. Antes ela so trocava a
          pagina, sem limpar o produto aberto nem o endereco: de dentro de um
          produto, clicar nela nao saia do lugar. */}
      <button
        type="button"
        onClick={onIrParaInicio}
        aria-label="Ir para a pagina inicial"
        className="rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
      >
        <img src={companyLogo} width={328} height={324} alt="JD Personalizacoes - pagina inicial" className="h-14 w-auto object-contain" />
      </button>

      {/* Categorias vindas do catalogo publicado: antes eram nomes fixos com
          href="#", que levavam a lugar nenhum. As subcategorias ficam dentro
          da categoria delas - o lugar de cima e das categorias. */}
      {categories.length > 0 && (
        <div className="hidden items-center gap-8 text-sm font-medium md:flex">
          <button
            type="button"
            onClick={() => onSelectCategory('')}
            aria-current={activeCategory === '' ? 'true' : undefined}
            className={cn(
              'rounded text-sm font-bold uppercase tracking-widest transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent',
              activeCategory === '' ? 'text-brand-accent' : 'text-white/70'
            )}
          >
            Todos
          </button>
          {categories.map((item) => {
            const filhas = item.children || [];

            return (
              <div key={item.slug} className="group relative">
                <button
                  type="button"
                  onClick={() => onSelectCategory(item.slug)}
                  aria-current={estaAtiva(item) ? 'true' : undefined}
                  aria-haspopup={filhas.length > 0 ? 'true' : undefined}
                  className={cn(
                    'flex items-center gap-1 rounded text-sm font-bold uppercase tracking-widest transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent',
                    estaAtiva(item) ? 'text-brand-accent' : 'text-white/70'
                  )}
                >
                  {item.name}
                  {filhas.length > 0 && <ChevronDown size={12} aria-hidden="true" />}
                </button>

                {filhas.length > 0 && (
                  // O `pt-3` e ponte: sem ele, descer o mouse do nome ate a
                  // lista passa por um vao sem hover e a lista fecha na cara
                  // de quem ia clicar.
                  <div className="invisible absolute left-1/2 top-full z-50 -translate-x-1/2 pt-3 opacity-0 transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                    <div className="flex min-w-[13rem] flex-col gap-1 rounded-2xl border border-white/10 bg-black/90 p-2 backdrop-blur-md">
                      {filhas.map((filha) => (
                        <button
                          key={filha.slug}
                          type="button"
                          onClick={() => onSelectCategory(filha.slug)}
                          aria-current={activeCategory === filha.slug ? 'true' : undefined}
                          className={cn(
                            'rounded-xl px-3 py-2 text-left text-xs font-bold uppercase tracking-widest transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent',
                            activeCategory === filha.slug ? 'text-brand-accent' : 'text-white/70'
                          )}
                        >
                          {filha.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-4">
        {/* No celular o menu nao cabia na barra e simplesmente nao existia:
            quem entrava pelo telefone nao tinha como navegar por categoria. */}
        {categories.length > 0 && (
          <button
            type="button"
            onClick={() => setMenuAberto((aberto) => !aberto)}
            aria-expanded={menuAberto}
            aria-label={menuAberto ? 'Fechar o menu de categorias' : 'Abrir o menu de categorias'}
            className="rounded-full p-2 transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent md:hidden"
          >
            {menuAberto ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        )}

        {/* Entrar ou minha conta. Quem ja entrou ve o proprio nome: e o sinal
            mais curto de que a loja o reconheceu. No celular so o icone cabe. */}
        <button
          type="button"
          onClick={onAbrirConta}
          aria-label={nomeDoCliente ? `Minha conta, ${nomeDoCliente}` : 'Entrar na minha conta'}
          className="flex items-center gap-2 rounded-full px-2 py-2 text-xs font-bold uppercase tracking-widest text-white/70 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent sm:px-3"
        >
          <User size={20} aria-hidden="true" />
          <span className="hidden sm:inline">{nomeDoCliente ? nomeDoCliente.split(' ')[0] : 'Entrar'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenCart}
          aria-label={cartCount > 0 ? `Abrir carrinho com ${cartCount} item(ns)` : 'Abrir carrinho, vazio'}
          className="relative rounded-full p-2 transition-colors hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
        >
          <ShoppingCart size={20} aria-hidden="true" />
          {cartCount > 0 && (
            <span className="absolute -top-1 -right-1 bg-brand-accent text-brand-bg text-[10px] font-bold w-5 h-5 rounded-full flex items-center justify-center">
              {cartCount}
            </span>
          )}
        </button>
      </div>

      {menuAberto && categories.length > 0 && (
        <div className="absolute left-0 right-0 top-full max-h-[70vh] overflow-y-auto border-b border-white/10 bg-black/95 px-6 py-5 backdrop-blur-md md:hidden">
          <button
            type="button"
            onClick={() => escolher('')}
            aria-current={activeCategory === '' ? 'true' : undefined}
            className={cn(
              'block w-full rounded-xl py-3 text-left text-xs font-bold uppercase tracking-widest transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent',
              activeCategory === '' ? 'text-brand-accent' : 'text-white/70'
            )}
          >
            Todos
          </button>

          {categories.map((item) => (
            <div key={item.slug} className="border-t border-white/5 py-1">
              <button
                type="button"
                onClick={() => escolher(item.slug)}
                aria-current={estaAtiva(item) ? 'true' : undefined}
                className={cn(
                  'block w-full rounded-xl py-3 text-left text-xs font-bold uppercase tracking-widest transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent',
                  estaAtiva(item) ? 'text-brand-accent' : 'text-white/70'
                )}
              >
                {item.name}
              </button>

              {/* Subcategoria recuada: o desenho do menu e que diz de quem
                  ela e filha, sem precisar repetir o nome da categoria. */}
              {(item.children || []).map((filha) => (
                <button
                  key={filha.slug}
                  type="button"
                  onClick={() => escolher(filha.slug)}
                  aria-current={activeCategory === filha.slug ? 'true' : undefined}
                  className={cn(
                    'block w-full rounded-xl py-2 pl-5 text-left text-[11px] font-medium tracking-wide transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent',
                    activeCategory === filha.slug ? 'text-brand-accent' : 'text-white/45'
                  )}
                >
                  {filha.name}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </nav>
  );
};

// --- Hero ---

/** Largura em que o topo troca para a peca em pe. E o `sm` do Tailwind. */
const TELA_DE_CELULAR = '(max-width: 639px)';

/**
 * Verdadeiro na largura de celular.
 *
 * A escolha da midia do topo e feita aqui, e nao por CSS, para o navegador
 * baixar so a peca que vai aparecer: um video escondido com `hidden` continua
 * sendo baixado, e isso dobraria o peso da primeira tela na rede do cliente.
 */
const useTelaDeCelular = () => {
  const [celular, setCelular] = useState(() => window.matchMedia(TELA_DE_CELULAR).matches);

  useEffect(() => {
    const media = window.matchMedia(TELA_DE_CELULAR);
    // O `resize` entra junto porque nem todo navegador dispara o `change` da
    // consulta quando a janela muda de tamanho - girar o celular e o caso
    // comum. Reavaliar duas vezes nao custa nada: o valor repetido nao
    // redesenha a tela.
    const conferir = () => setCelular(media.matches);

    conferir();
    media.addEventListener('change', conferir);
    window.addEventListener('resize', conferir);

    return () => {
      media.removeEventListener('change', conferir);
      window.removeEventListener('resize', conferir);
    };
  }, []);

  return celular;
};

/**
 * Topo do site.
 *
 * A coluna da direita trazia uma foto de banco de imagens vinda de fora, que
 * nao carregava e ocupava metade da primeira tela. Saiu junto com a etiqueta
 * flutuante que a acompanhava.
 *
 * No lugar entra, quando o lojista configura, um video (ou foto) de fundo
 * atras do proprio titulo - os produtos em uso, por tras das palavras. Sem
 * nada configurado o topo fica so com o texto, centrado e inteiro.
 *
 * Sao duas pecas, uma para cada destino: o corte deitado do computador vira
 * uma tira no meio da tela do celular, e o em pe do celular fica recortado no
 * computador. O lojista envia as duas no painel; aqui so escolhemos.
 */
const Hero = ({
  onShopNow,
  midiaUrl,
  midiaUrlCelular,
}: {
  onShopNow: () => void;
  midiaUrl?: string;
  midiaUrlCelular?: string;
}) => {
  const celular = useTelaDeCelular();

  // Faltando a peca de um dos lados, vale a do outro: uma foto no formato
  // errado ainda e melhor do que a primeira tela vazia.
  const midia = (celular ? midiaUrlCelular || midiaUrl : midiaUrl || midiaUrlCelular) || '';

  const temMidia = Boolean(midia);
  const ehVideo = /\.(mp4|webm)(\?|$)/i.test(midia);

  return (
    // Altura em vez de tela cheia: com `min-h-screen` o visitante chegava e
    // via so o topo, tendo que rolar para descobrir que ha produtos. Agora a
    // vitrine ja aparece na primeira tela, que e o que faz vender.
    <section className="relative flex min-h-[52vh] items-center overflow-hidden pt-32 pb-10 sm:min-h-[58vh]">
      {/* Fundo: ou o video do lojista, ou os circulos de luz de sempre */}
      {temMidia ? (
        <div className="absolute inset-0 z-0">
          {ehVideo ? (
            <video
              src={assetUrl(midia)}
              // Mudo, em repeticao, sem controles: e cenario, nao filme.
              // `playsInline` impede o celular de abrir em tela cheia sozinho.
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              aria-hidden="true"
              className="h-full w-full object-cover"
            />
          ) : (
            <Imagem
              src={assetUrl(midia)}
              larguras={[640, 960, 1600]}
              sizes="100vw"
              alt=""
              aria-hidden="true"
              loading="eager"
              fetchPriority="high"
              className="h-full w-full object-cover"
            />
          )}

          {/* O texto precisa ser legivel sobre qualquer imagem. Esta camada
              e o que garante isso - sem ela, um video claro apaga o titulo. */}
          <div className="absolute inset-0 bg-brand-bg/70" />
          <div className="absolute inset-0 bg-gradient-to-t from-brand-bg via-brand-bg/40 to-brand-bg/70" />
        </div>
      ) : (
        <div className="absolute inset-0 z-0">
          <div className="absolute left-1/4 top-1/4 h-[500px] w-[500px] rounded-full bg-brand-accent/10 blur-[120px]" />
          <div className="absolute bottom-1/4 right-1/4 h-[400px] w-[400px] rounded-full bg-brand-accent/5 blur-[100px]" />
        </div>
      )}

      <div className="container relative z-10 mx-auto px-6">
        <div className="max-w-3xl">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-brand-accent/30 bg-brand-accent/5 px-3 py-1 text-xs font-bold uppercase tracking-widest text-brand-accent">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-accent opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-brand-accent" />
            </span>
            Feito sob medida
          </div>

          <h1 className="mb-8 text-4xl font-black uppercase leading-[0.9] sm:text-6xl md:text-8xl">
            Sua Essência <br />
            <span className="text-brand-accent">Personalizada</span>
          </h1>

          <p className="mb-10 max-w-xl text-lg leading-relaxed text-gray-300 md:text-xl">
            Produtos feitos sob medida para quem não abre mão da exclusividade. Grave seu nome, sua marca ou sua
            história em peças escolhidas uma a uma.
          </p>

          <Button onClick={onShopNow}>
            Explorar Catálogo <ArrowRight size={18} />
          </Button>
        </div>
      </div>
    </section>
  );
};

// --- Product Listing ---

/**
 * O que esta variacao aceita personalizar.
 *
 * O produto manda: desligado nele, nada e personalizavel. A variacao so
 * restringe - pode recusar a personalizacao, ou aceitar um tipo mais
 * estreito que o do produto. Modo vazio na variacao herda o do produto.
 */
const personalizacaoDe = (product: Product, variante?: ProductVariant | null) => {
  if (!product.isPersonalizable) return { aceita: false, nome: false, logo: false };
  if (variante && variante.isPersonalizable === false) return { aceita: false, nome: false, logo: false };

  const doProduto = product.personalizationMode || 'ambos';
  const daVariacao = variante?.personalizationMode || doProduto;

  // Vale o que os dois aceitam. Uma variacao pedindo logo num produto que so
  // grava nome nao libera o logo.
  const nome = (doProduto === 'nome' || doProduto === 'ambos') && (daVariacao === 'nome' || daVariacao === 'ambos');
  const logo = (doProduto === 'logo' || doProduto === 'ambos') && (daVariacao === 'logo' || daVariacao === 'ambos');

  return { aceita: nome || logo, nome, logo };
};

const estoqueDisponivel = (product: Product) => {
  const variants = product.variants || [];
  if (variants.length > 0) {
    return variants.reduce((soma, option) => soma + Number(option.stockQuantity || 0), 0);
  }
  return Number(product.available ?? product.stock ?? 0);
};

/** Tamanho de apresentacao do produto, escolhido no painel. */
type TamanhoDoCartao = 'compacto' | 'medio' | 'grande';

/**
 * Como o cartao encolhe.
 *
 * Diminuir so a largura da coluna nao resolve: o recheio continua em tamanho
 * grande e corta o nome, o preco e o resumo. Entao cada tamanho traz as suas
 * medidas - borda, respiro, tipografia, selo - e no compacto o nome deixa de
 * dividir a linha com o preco, porque em 165px de largura nenhum dos dois
 * cabe ao lado do outro.
 */
const ESTILO_DO_CARTAO: Record<
  TamanhoDoCartao,
  {
    raio: string;
    recheio: string;
    nome: string;
    preco: string;
    resumo: string;
    selo: string;
    acao: string;
    respiroDaAcao: string;
    /**
     * Teto do bloco de texto.
     *
     * O recorte de duas linhas corta o que aparece, mas em alguns navegadores
     * de celular a caixa guarda a altura do texto inteiro - o cartao fica
     * comprido, com um vao vazio embaixo do resumo. O teto fecha esse vao.
     * Fica com folga sobre a altura real, para nunca cortar linha legitima.
     */
    tetoDoTexto: string;
    precoNaLinhaDeBaixo: boolean;
  }
> = {
  compacto: {
    raio: 'rounded-2xl',
    recheio: 'p-3',
    nome: 'text-sm leading-snug',
    preco: 'text-base sm:text-lg',
    resumo: 'text-[11px] sm:text-xs',
    selo: 'right-2 top-2 px-2 py-0.5 text-[9px]',
    acao: 'px-2 py-2 text-[11px]',
    respiroDaAcao: 'px-3 pb-3',
    tetoDoTexto: 'max-h-36 sm:max-h-40',
    precoNaLinhaDeBaixo: true,
  },
  medio: {
    raio: 'rounded-2xl sm:rounded-3xl',
    recheio: 'p-3 sm:p-4',
    nome: 'text-sm leading-snug sm:text-base',
    preco: 'text-lg sm:text-xl',
    resumo: 'text-sm',
    selo: 'right-4 top-4 px-3 py-1 text-[10px]',
    acao: 'px-6 py-3 text-sm',
    respiroDaAcao: 'px-3 pb-3 sm:px-4 sm:pb-4',
    tetoDoTexto: 'max-h-48',
    precoNaLinhaDeBaixo: false,
  },
  grande: {
    raio: 'rounded-2xl sm:rounded-[2rem]',
    recheio: 'p-4 sm:p-5',
    nome: 'text-base leading-snug sm:text-lg',
    preco: 'text-xl sm:text-2xl',
    resumo: 'text-base',
    selo: 'right-5 top-5 px-4 py-1.5 text-xs',
    acao: 'px-8 py-4 text-base',
    respiroDaAcao: 'px-4 pb-4 sm:px-5 sm:pb-5',
    tetoDoTexto: 'max-h-56',
    precoNaLinhaDeBaixo: false,
  },
};

const ProductCard: React.FC<{
  product: Product;
  onSelect: (p: Product) => void;
  tamanho?: TamanhoDoCartao;
  /** Compra direto da vitrine. Ausente, o cartao so abre o produto. */
  onAdicionarRapido?: (p: Product) => void;
  /** A loja oferece retirada no balcao: o cartao avisa que da para nao pagar frete. */
  retiradaGratis?: boolean;
}> = ({ product, onSelect, tamanho = 'medio', onAdicionarRapido, retiradaGratis = false }) => {
  const atual = unitPrice(product);
  const cheio = Number(product.price);
  const descontoPct = Number.isFinite(cheio) && cheio > atual ? Math.round((1 - atual / cheio) * 100) : 0;
  const rotuloDaAcao = product.isPersonalizable ? 'Personalizar' : 'Ver opcoes';
  const emEstoque = estoqueDisponivel(product) > 0;
  const foto = assetUrl(product.images?.[0]);
  const estilo = ESTILO_DO_CARTAO[tamanho];
  const [adicionado, setAdicionado] = useState(false);

  // So da para comprar daqui o que nao exige escolha: produto gravado precisa
  // do texto ou da arte, e produto com variacao precisa saber qual. Nesses, o
  // cartao continua levando para a pagina, que e onde a escolha acontece.
  const compraDireta =
    Boolean(onAdicionarRapido) &&
    emEstoque &&
    !personalizacaoDe(product).aceita &&
    (product.variants || []).length === 0;

  const adicionarRapido = (evento: React.MouseEvent) => {
    // Sem isto o clique sobe para o botao do cartao e abre o produto - o
    // oposto do que este botao existe para fazer.
    evento.stopPropagation();
    onAdicionarRapido?.(product);
    setAdicionado(true);
    window.setTimeout(() => setAdicionado(false), 1600);
  };

  return (
    <article
      whileHover={{ y: -4 }}
      className={cn('group relative glass flex h-full flex-col overflow-hidden', estilo.raio)}
    >
      {/* Um botao de verdade: funciona com Enter, Espaco e leitor de tela.
          Ele preenche o cartao inteiro, e nao so a altura do proprio conteudo.
          A vitrine estica cada cartao ate a altura do mais alto da linha; sem
          isto, a sobra ficava entre o fim do botao e a borda do cartao - uma
          faixa de vidro vazia no pe, que era o que parecia cartao esticado. */}
      <button
        type="button"
        onClick={() => onSelect(product)}
        className="flex flex-1 w-full flex-col text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
        aria-label={`${product.isPersonalizable ? 'Personalizar' : 'Ver'} ${product.name}`}
      >
        {/* shrink-0: a foto tem proporcao fixa e nao participa da esticada.
            Quem cresce e o bloco de texto, logo abaixo. */}
        <div className="relative aspect-[4/5] shrink-0 overflow-hidden bg-white/5">
          {foto ? (
            <Imagem
              src={foto}
              larguras={[320, 640]}
              sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
              alt={product.name}
              width={640}
              height={800}
              className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs uppercase tracking-widest text-gray-400">
              Foto em breve
            </div>
          )}
          {/* Desconto em destaque no canto: e a primeira coisa que o olho
              procura num cartao. So aparece quando ha preco cheio maior -
              selo de oferta sem desconto real seria enganoso. */}
          {descontoPct > 0 && (
            <span className="absolute left-2 top-2 rounded-lg bg-red-600 px-2 py-1 text-[11px] font-black uppercase leading-none text-white shadow-lg sm:left-3 sm:top-3">
              -{descontoPct}%
            </span>
          )}

          {/* O selo segue o estoque real: anunciar pronta entrega sem ter e
              oferta enganosa (CDC art. 37) */}
          <div
            className={cn(
              'absolute rounded-full border font-bold uppercase backdrop-blur-md',
              estilo.selo,
              emEstoque
                ? 'border-brand-accent/30 bg-brand-accent/20 text-brand-accent'
                : 'border-white/20 bg-black/40 text-gray-200'
            )}
          >
            {emEstoque ? 'Pronta entrega' : 'Sob encomenda'}
          </div>
        </div>

        {/* Ordem pensada para a decisao: nome, PRECO em destaque e logo
            abaixo o frete - custo escondido e o maior motivo de abandono.
            A descricao saiu do cartao: quem quer ler abre o produto, e o
            cartao fica mais baixo, cabendo mais produtos na tela. */}
        <div className={cn('flex flex-1 flex-col gap-1.5', estilo.recheio)}>
          <h3 className={cn('line-clamp-2 h-[2lh] font-semibold text-gray-100', estilo.nome)}>{product.name}</h3>

          <PrecoDoProduto
            produto={product}
            // Preco cheio riscado sempre na linha de cima: lado a lado ele
            // quebrava em alguns cartoes e nao em outros, e a vitrine ficava
            // desalinhada.
            className={cn('flex-col items-start gap-0 font-black leading-tight text-brand-accent', estilo.preco)}
          />

          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <Truck size={13} aria-hidden="true" className="shrink-0" />
            <span className="line-clamp-1">
              {retiradaGratis ? 'Retire gratis na loja' : 'Calcule o frete'}
            </span>
          </p>
        </div>
      </button>

      {/* CTA sempre visivel e da largura do cartao. Antes ficava escondido
          ate passar o mouse - no celular, que e a maior parte das visitas,
          o cartao nao tinha botao nenhum. Fora do botao do cartao de
          proposito: botao dentro de botao nao e HTML valido. */}
      <div className={cn('pt-0', estilo.respiroDaAcao)}>
        <button
          type="button"
          onClick={compraDireta ? adicionarRapido : () => onSelect(product)}
          aria-label={
            compraDireta ? `Adicionar ${product.name} ao carrinho` : `${rotuloDaAcao} ${product.name}`
          }
          className={cn(
            'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-3 text-xs font-black uppercase tracking-wide transition-all active:scale-[0.97] sm:text-sm',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-white',
            adicionado
              ? 'bg-emerald-400 text-[#001529]'
              : 'bg-brand-accent text-[#001529] hover:brightness-110',
          )}
        >
          {adicionado ? (
            <>
              <Check size={18} strokeWidth={3} aria-hidden="true" /> Adicionado
            </>
          ) : compraDireta ? (
            <>
              <ShoppingCart size={16} aria-hidden="true" /> Comprar
            </>
          ) : (
            rotuloDaAcao
          )}
        </button>
      </div>
    </article>
  );
};

// --- Personalizer ---

// --- Aparencia publicada pelo painel --------------------------------------

type BlocoVitrine =
  | {
      id: string;
      type: 'categorias';
      title?: string;
      subtitle?: string;
      items: { label: string; categorySlug: string; imageUrl: string; mobileImageUrl?: string }[];
    }
  | {
      id: string;
      type: 'banner';
      title?: string;
      subtitle?: string;
      mediaType: 'imagem' | 'video';
      mediaUrl: string;
      ctaLabel?: string;
      categorySlug?: string;
    };

type Aparencia = {
  productCardSize: 'compacto' | 'medio' | 'grande';
  blocks: BlocoVitrine[];
  /** Aviso de promocao na abertura. Null quando o lojista nao ligou. */
  popup?: AvisoDePromocao | null;
};

/**
 * Aviso de promocao na abertura da loja.
 *
 * Null quando o lojista nao ligou. `versao` muda a cada edicao: e o que
 * permite mostrar a campanha NOVA para quem ja tinha fechado a anterior.
 */
type AvisoDePromocao = {
  titulo: string;
  mensagem: string;
  imagem: string;
  botao: string;
  destino: string;
  dias: number;
  versao: string;
};

const APARENCIA_PADRAO: Aparencia = {
  productCardSize: 'medio',
  blocks: [],
  popup: null,
};


/** Quantas colunas a vitrine usa, conforme o escolhido no painel. */
const gradeDaVitrine = (tamanho: Aparencia['productCardSize']) => {
  // Duas colunas no celular em todos os tamanhos: uma coluna so mostrava um
  // produto e meio por tela, e quem compra pelo celular compara rolando.
  if (tamanho === 'compacto') return 'grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-5 lg:gap-5';
  if (tamanho === 'grande') return 'grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-3 lg:gap-8';
  return 'grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4 lg:gap-6';
};

/**
 * Esqueleto da vitrine, enquanto o catalogo nao chegou.
 *
 * Antes a loja mostrava "o catalogo esta sendo atualizado" durante o
 * carregamento - que e o mesmo texto de quando nao ha produto nenhum. Quem
 * chegava lia que a loja estava vazia e ia embora, no segundo em que o
 * catalogo estava a caminho.
 *
 * O esqueleto tem a forma exata do cartao, entao a pagina nao pula quando os
 * produtos chegam: o que estava cinza vira produto no mesmo lugar.
 */
/**
 * Catalogo guardado no navegador, para a volta ser instantanea.
 *
 * Vale por poucos minutos e e so um adiantamento: a loja mostra o que estava
 * guardado e, em paralelo, confere com o servidor e troca. Preco velho na
 * tela por um instante e aceitavel; o que nao e aceitavel e tela cinza a cada
 * visita.
 *
 * sessionStorage, e nao localStorage: dura a aba, nao o aparelho. Um cliente
 * que volta amanha merece o catalogo de amanha.
 */
const CATALOGO_GUARDADO = 'jd_catalogo';
const VALIDADE_DO_CATALOGO_MS = 5 * 60 * 1000;

const lerCatalogoGuardado = (): { produtos: Product[]; categorias: StoreCategory[] } | null => {
  try {
    const bruto = sessionStorage.getItem(CATALOGO_GUARDADO);
    if (!bruto) return null;

    const dados = JSON.parse(bruto);
    if (Date.now() - dados.em > VALIDADE_DO_CATALOGO_MS) return null;
    if (!Array.isArray(dados.produtos) || dados.produtos.length === 0) return null;

    return { produtos: dados.produtos, categorias: Array.isArray(dados.categorias) ? dados.categorias : [] };
  } catch {
    // Aba anonima, armazenamento bloqueado, conteudo estragado: segue sem.
    return null;
  }
};

const guardarCatalogo = (produtos: Product[], categorias: StoreCategory[]) => {
  try {
    sessionStorage.setItem(CATALOGO_GUARDADO, JSON.stringify({ em: Date.now(), produtos, categorias }));
  } catch {
    // Sem espaco ou sem permissao: o catalogo continua vindo da rede.
  }
};

const EsqueletoDaVitrine = ({ tamanho }: { tamanho: Aparencia['productCardSize'] }) => (
  <div className={gradeDaVitrine(tamanho)} aria-hidden="true">
    {Array.from({ length: 10 }).map((_, i) => (
      <div key={i} className="glass animate-pulse overflow-hidden rounded-2xl">
        <div className="aspect-[4/5] bg-white/[0.07]" />
        <div className="space-y-2 p-3 sm:p-4">
          <div className="h-3 w-5/6 rounded bg-white/10" />
          <div className="h-3 w-2/3 rounded bg-white/10" />
          <div className="h-4 w-1/3 rounded bg-brand-accent/20" />
        </div>
      </div>
    ))}
  </div>
);

/**
 * Carrossel de banners estilo Mercado Livre: rodando automaticamente no topo
 */
const BannerCarousel = ({ blocks }: { blocks: BlocoVitrine[] }) => {
  // Filtra apenas banners do tipo banner
  const banners = blocks.filter((b): b is Extract<BlocoVitrine, { type: 'banner' }> => {
    return b.type === 'banner' && Boolean(b.mediaUrl);
  });

  if (banners.length === 0) return null;

  const [indice, setIndice] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);

  const banner = banners[indice];
  const totalBanners = banners.length;

  useEffect(() => {
    if (!autoPlay || totalBanners <= 1) return;

    const interval = window.setInterval(() => {
      setIndice((prev) => (prev + 1) % totalBanners);
    }, 6000);

    return () => window.clearInterval(interval);
  }, [autoPlay, totalBanners]);

  const irPara = (idx: number) => {
    setIndice(idx % totalBanners);
    setAutoPlay(false);
    // Retoma autoplay após 8 segundos
    const timeout = window.setTimeout(() => setAutoPlay(true), 8000);
    return () => window.clearTimeout(timeout);
  };

  const anterior = () => irPara(indice - 1);
  const proximo = () => irPara(indice + 1);

  return (
    <section className="relative w-full overflow-hidden bg-gradient-to-b from-brand-bg/40 to-brand-bg">
      <div className="relative h-[280px] md:h-[360px] lg:h-[420px] w-full">
        {/* Imagem/Video do banner */}
        {banner.mediaType === 'video' ? (
          <video
            src={assetUrl(banner.mediaUrl)}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            className="h-full w-full object-cover"
          />
        ) : (
          <Imagem
            src={assetUrl(banner.mediaUrl)}
            larguras={[640, 960, 1600]}
            sizes="100vw"
            alt={banner.title || 'Banner'}
            className="h-full w-full object-cover"
          />
        )}

        {/* Overlay com gradiente */}
        <div className="absolute inset-0 bg-gradient-to-r from-brand-bg/70 via-transparent to-brand-bg/70" />

        {/* Texto do banner */}
        {(banner.title || banner.subtitle) && (
          <div className="absolute inset-0 flex flex-col justify-center px-6 md:px-12">
            {banner.title && (
              <h2 className="max-w-2xl text-3xl md:text-5xl font-black uppercase leading-tight mb-3">
                {banner.title}
              </h2>
            )}
            {banner.subtitle && (
              <p className="max-w-2xl text-sm md:text-base text-gray-200">
                {banner.subtitle}
              </p>
            )}
          </div>
        )}

        {/* Setas de navegação */}
        {totalBanners > 1 && (
          <>
            <button
              type="button"
              onClick={anterior}
              className="absolute left-4 top-1/2 -translate-y-1/2 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/20 hover:bg-white/30 text-white transition-all"
              aria-label="Banner anterior"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              onClick={proximo}
              className="absolute right-4 top-1/2 -translate-y-1/2 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/20 hover:bg-white/30 text-white transition-all"
              aria-label="Próximo banner"
            >
              <ChevronRight size={20} />
            </button>
          </>
        )}

        {/* Indicadores de página */}
        {totalBanners > 1 && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex gap-2">
            {banners.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => irPara(idx)}
                className={cn(
                  'h-2 rounded-full transition-all',
                  idx === indice
                    ? 'bg-brand-accent w-8'
                    : 'bg-white/40 hover:bg-white/60 w-2'
                )}
                aria-label={`Ir para banner ${idx + 1}`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

/**
 * Métricas/benefícios da loja estilo Mercado Livre: cards fixos
 */
const MetricasCards = ({ lojaStatus }: { lojaStatus: any }) => {
  const metricas = [
    {
      titulo: 'Frete Grátis',
      descricao: 'Em compras acima de R$ 100',
      ativa: Boolean(lojaStatus.freeShippingAbove),
    },
    {
      titulo: 'Parcelado',
      descricao: 'Até 12x sem juros',
      ativa: true,
    },
    {
      titulo: 'Retirada na Loja',
      descricao: 'Rápido e seguro',
      ativa: Boolean(lojaStatus.pickup),
    },
    {
      titulo: 'Garantia',
      descricao: 'Todos os produtos garantidos',
      ativa: true,
    },
  ].filter((m) => m.ativa);

  if (metricas.length === 0) return null;

  return (
    <section className="border-t border-white/5 bg-white/[0.01] py-12">
      <div className="container mx-auto px-6">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-6">
          {metricas.map((metrica, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] p-4 md:p-6 transition-colors text-center"
            >
              <div className="text-brand-accent text-2xl mb-3">✓</div>
              <h3 className="font-bold text-sm md:text-base text-white mb-1">
                {metrica.titulo}
              </h3>
              <p className="text-xs md:text-sm text-white/60">
                {metrica.descricao}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

/**
 * Blocos montados pelo lojista, acima do catalogo.
 *
 * O conteudo vem do painel ja conferido pelo servidor; aqui so e desenhado.
 * Um bloco sem o que mostrar simplesmente nao aparece - melhor do que uma
 * faixa vazia no meio da loja.
 */
const BlocosDaVitrine = ({
  blocks,
  onSelectCategory,
}: {
  blocks: BlocoVitrine[];
  onSelectCategory: (slug: string) => void;
}) => {
  if (blocks.length === 0) return null;

  return (
    <div className="space-y-16">
      {blocks.map((bloco) => {
        if (bloco.type === 'categorias') {
          const itens = (bloco.items || []).filter((item) => item.categorySlug && item.label);
          if (itens.length === 0) return null;

          return (
            <section key={bloco.id} className="container mx-auto px-6 mt-20">
              {bloco.title && <SectionHeading title={bloco.title} subtitle={bloco.subtitle} centered />}

              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 sm:gap-4 md:gap-6 lg:gap-6">
                {itens.map((item) => {
                  // No mobile, se houver mobileImageUrl, usa ela. Senão, usa a imageUrl
                  const imagemMobile = item.mobileImageUrl || item.imageUrl;

                  return (
                    <button
                      key={`${bloco.id}-${item.categorySlug}`}
                      type="button"
                      onClick={() => onSelectCategory(item.categorySlug)}
                      className="group relative overflow-hidden rounded-[1.5rem] border border-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent md:aspect-[4/3] sm:aspect-[4/3] aspect-square"
                    >
                      {imagemMobile ? (
                        <Imagem
                          src={assetUrl(imagemMobile)}
                          larguras={[320, 640]}
                          sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
                          alt=""
                          className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
                        />
                      ) : (
                        <div className="h-full w-full bg-white/5" />
                      )}

                      <div className="absolute inset-0 flex items-end bg-gradient-to-t from-brand-bg via-brand-bg/30 to-transparent p-4">
                        <span className="text-left text-sm font-black uppercase leading-tight tracking-wide line-clamp-2">
                          {item.label}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        }

        if (!bloco.mediaUrl) return null;

        return (
          <section key={bloco.id} className="container mx-auto px-6 mt-20">
            <div className="relative overflow-hidden rounded-[2rem] border border-white/10">
              {bloco.mediaType === 'video' ? (
                <video
                  src={assetUrl(bloco.mediaUrl)}
                  // Mudo, em repeticao e sem controles: e fundo, nao filme.
                  // `playsInline` e o que impede o celular de abrir em tela
                  // cheia sozinho no meio da navegacao.
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  aria-hidden="true"
                  className="h-[260px] w-full object-cover md:h-[380px]"
                />
              ) : (
                <Imagem
                  src={assetUrl(bloco.mediaUrl)}
                  larguras={[640, 960, 1600]}
                  sizes="100vw"
                  alt={bloco.title || ''}
                  className="h-[260px] w-full object-cover md:h-[380px]"
                />
              )}

              {(bloco.title || bloco.subtitle || bloco.categorySlug) && (
                <div className="absolute inset-0 flex flex-col items-start justify-end gap-3 bg-gradient-to-t from-brand-bg via-brand-bg/40 to-transparent p-8 md:p-12">
                  {bloco.title && (
                    <h2 className="max-w-xl text-3xl font-black uppercase leading-tight md:text-5xl">
                      {bloco.title}
                    </h2>
                  )}
                  {bloco.subtitle && <p className="max-w-xl text-sm text-gray-200 md:text-base">{bloco.subtitle}</p>}
                  {bloco.categorySlug && (
                    <Button className="mt-2" onClick={() => onSelectCategory(bloco.categorySlug as string)}>
                      {bloco.ctaLabel || 'Ver produtos'} <ArrowRight size={16} />
                    </Button>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
};

/**
 * Atalho flutuante do WhatsApp.
 *
 * So na pagina do produto: e ali que aparece a duvida que segura a compra
 * ("cabe o meu logo?", "quanto tempo leva?"). Na vitrine ele seria mais um
 * elemento flutuante competindo com o catalogo.
 *
 * Sem telefone cadastrado nao aparece nada - um botao que abre o WhatsApp
 * sem numero e pior do que botao nenhum.
 */
const WhatsAppFlutuante = ({ company, produto }: { company: CompanyLegal; produto: Product }) => {
  const numero = String(company.phone || '').replace(/\D/g, '');
  if (!numero) return null;

  const texto = `Ola! Tenho uma duvida sobre o produto ${produto.name}.`;
  const destino = `https://wa.me/55${numero}?text=${encodeURIComponent(texto)}`;

  return (
    <a
      href={destino}
      target="_blank"
      rel="noopener noreferrer"
      // pb-safe nao existe por padrao: o respiro extra embaixo e para o
      // atalho nao cair sob a barra do navegador no celular.
      className="fixed bottom-28 right-4 z-40 flex items-center gap-3 rounded-full bg-[#25D366] px-5 py-4 font-black uppercase tracking-widest text-[#06301a] shadow-[0_10px_40px_rgba(37,211,102,0.45)] transition hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:right-8 lg:bottom-8"
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
        <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.65.08-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.76-1.66-2.06-.17-.3-.02-.46.13-.61.14-.14.3-.35.45-.53.15-.18.2-.3.3-.5.1-.2.05-.38-.02-.53-.08-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.38-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.3 1.26.49 1.69.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2-1.41.25-.69.25-1.29.18-1.41-.07-.12-.27-.2-.57-.35z" />
        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.46 1.33 4.97L2 22l5.25-1.38a9.87 9.87 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm0 18.13h-.01a8.2 8.2 0 0 1-4.18-1.15l-.3-.18-3.11.82.83-3.04-.2-.31a8.17 8.17 0 0 1-1.25-4.36c0-4.54 3.7-8.23 8.24-8.23a8.18 8.18 0 0 1 5.82 2.41 8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.25 8.23z" />
      </svg>
      <span className="hidden text-xs sm:inline">Tirar uma duvida</span>
      <span className="sr-only sm:hidden">Tirar uma duvida no WhatsApp</span>
    </a>
  );
};

/**
 * O nome da oferta ao lado do preco.
 *
 * Preco riscado sem explicacao parece erro de cadastro. Dizendo que e a
 * "Semana do Chimarrao" e ate quando vale, o desconto vira motivo para
 * comprar agora - que e o que uma promocao com prazo deveria fazer.
 */
/**
 * Preco do produto, com o preco cheio riscado quando ha desconto.
 *
 * O cliente so enxerga o tamanho do desconto se os dois valores aparecerem
 * juntos, e o preco anunciado tem de ser claro (CDC art. 6, III). O riscado
 * so sai quando o cadastro tem mesmo um preco cheio maior que o cobrado -
 * sem isso, o "de/por" seria invencao, que e propaganda enganosa.
 *
 * Vale para os dois caminhos de desconto: a campanha com nome e prazo e o
 * preco promocional digitado direto no cadastro do produto. O segundo nao
 * tem selo nenhum para anunciar, e era justamente o que passava despercebido.
 */
function PrecoDoProduto({
  produto,
  variante,
  quantidade = 1,
  className,
  classeDoCheio,
}: {
  produto: Product;
  variante?: ProductVariant | null;
  quantidade?: number;
  className?: string;
  classeDoCheio?: string;
}) {
  const atual = unitPrice(produto, quantidade, variante);
  const cheio = Number(produto.price) + Number(variante?.priceDelta || 0);
  const comDesconto = Number.isFinite(cheio) && cheio > atual;

  return (
    <span className={cn('inline-flex items-baseline gap-2', className)}>
      {comDesconto && (
        <span className={cn('text-[0.7em] font-medium text-white/45 line-through', classeDoCheio)}>
          <span className="sr-only">De </span>
          {moeda.format(cheio)}
        </span>
      )}
      <span>
        <span className="sr-only">{comDesconto ? 'por ' : ''}</span>
        {moeda.format(atual)}
      </span>
    </span>
  );
}

/**
 * Tabela de atacado do produto.
 *
 * O lojista cadastra "a partir de N unidades sai por X", e isso nunca
 * aparecia na loja: o preco so mudava sozinho no carrinho, depois que o
 * cliente ja tinha escolhido a quantidade. Quem nao sabia que havia desconto
 * por volume nao tinha motivo para levar mais.
 *
 * A faixa que vale para a quantidade escolhida fica destacada, para o cliente
 * ver onde esta e quanto falta para a proxima.
 */
function PrecosDeAtacado({
  produto,
  quantidade = 1,
  variante,
}: {
  produto: Product;
  quantidade?: number;
  variante?: ProductVariant | null;
}) {
  // O que o cliente paga hoje por unidade: o promocional, quando ha. A faixa
  // que nao fica abaixo disso nunca vale (o preco cobrado e o menor dos dois),
  // e mostrar "a partir de 10 un. por X" com X maior que o preco de hoje seria
  // anunciar um desconto que nao existe.
  const hoje = unitPrice(produto, 1, null);
  const faixas = (produto.priceTiers || [])
    .filter((faixa) => Number(faixa.minQuantity) > 1 && Number(faixa.unitPrice) > 0 && Number(faixa.unitPrice) < hoje)
    .sort((a, b) => Number(a.minQuantity) - Number(b.minQuantity));

  if (faixas.length === 0) return null;

  const extra = Number(variante?.priceDelta || 0);
  const cheio = hoje + extra;

  return (
    <div className="space-y-2 border-t border-white/10 pt-6">
      <h2 className="text-[10px] font-bold uppercase tracking-widest text-white/65">Leve mais, pague menos</h2>

      <ul className="space-y-1">
        {faixas.map((faixa, indice) => {
          const minimo = Number(faixa.minQuantity);
          const proxima = faixas[indice + 1];
          const valendo = quantidade >= minimo && (!proxima || quantidade < Number(proxima.minQuantity));
          const porUnidade = Number(faixa.unitPrice) + extra;
          const economia = cheio > porUnidade ? Math.round(((cheio - porUnidade) / cheio) * 100) : 0;

          return (
            <li
              key={minimo}
              className={cn(
                'flex items-center justify-between rounded-lg px-3 py-2 text-sm transition',
                valendo ? 'bg-brand-accent/15 text-white' : 'text-gray-300'
              )}
            >
              <span>
                A partir de <strong className="font-bold">{minimo} un.</strong>
              </span>
              <span className="flex items-baseline gap-2">
                <strong className="font-bold">{moeda.format(porUnidade)}</strong>
                <span className="text-xs text-white/50">cada</span>
                {economia > 0 && (
                  <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                    -{economia}%
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      <p className="text-xs text-white/40">O desconto entra sozinho ao atingir a quantidade.</p>
    </div>
  );
}

function SeloDaOferta({ oferta }: { oferta?: OfertaDoProduto | null }) {
  if (!oferta?.nome) return null;

  const termina = oferta.terminaEm ? new Date(oferta.terminaEm) : null;
  const prazoValido = termina && !Number.isNaN(termina.getTime()) && termina > new Date();

  // O preco cheio riscado saiu daqui: quem mostra os dois valores agora e o
  // PrecoDoProduto, que funciona tambem no desconto sem campanha. Aqui fica
  // so o que e da campanha - o nome e o prazo que dao pressa.
  const prazo = [
    prazoValido ? `termina em ${termina!.toLocaleDateString('pt-BR')}` : '',
    oferta.enquantoDurarEstoque ? 'enquanto durar o estoque' : '',
  ].filter(Boolean);

  return (
    <div className="mt-2 space-y-1">
      <p className="inline-flex items-center gap-2 rounded-lg bg-brand-accent px-3 py-1 text-[10px] font-black uppercase tracking-widest text-[#001529]">
        {oferta.nome}
      </p>
      {prazo.length > 0 && <p className="text-xs text-white/50">{prazo.join(' · ')}</p>}
    </div>
  );
}

/**
 * Prazo de personalizacao, em destaque.
 *
 * Produto gravado nao sai no mesmo dia. Esconder isso ate o pedido
 * fechado e o caminho curto para a reclamacao de "ainda nao chegou": o
 * cliente comparou com loja que entrega em dois dias e nao sabia que
 * aqui ha producao no meio. O aviso tem cor forte de proposito.
 *
 * O prazo sai das Configuracoes do painel; zero esconde o aviso.
 */
function PrazoDePersonalizacao({ dias, compacto = false }: { dias: number; compacto?: boolean }) {
  if (!dias || dias < 1) return null;

  const texto = dias === 1 ? "1 dia util" : `${dias} dias uteis`;

  if (compacto) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-brand-accent/30 bg-brand-accent/10 px-4 py-3 text-xs font-bold text-brand-accent">
        <Clock size={14} aria-hidden="true" />
        Personalizacao: {texto} de producao antes do envio.
      </p>
    );
  }

  return (
    <div className="flex items-start gap-4 rounded-2xl border-2 border-brand-accent/50 bg-brand-accent/10 p-5">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-accent text-[#001529]">
        <Clock size={20} aria-hidden="true" />
      </div>
      <div>
        <p className="text-sm font-black uppercase tracking-wide text-brand-accent">
          Produto personalizado: {texto}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-white/60">
          Este e o tempo de producao da personalizacao, contado a partir da confirmacao do pagamento. O prazo
          da transportadora comeca depois disso.
        </p>
      </div>
    </div>
  );
}

const Personalizer = ({
  product,
  onAddToCart,
  onAdicionarSemSair,
  onBack,
  prazoDePersonalizacao,
  isencaoDeGravacao,
  retirada = null,
}: {
  product: Product;
  onAddToCart: (item: CartItem) => void;
  onAdicionarSemSair: (item: CartItem) => void;
  onBack: () => void;
  /** Null quando a loja nao oferece retirada no balcao. */
  retirada?: RetiradaNaLoja | null;
  /** Dias de producao, vindos das Configuracoes. */
  prazoDePersonalizacao: number;
  /** A partir de quanto na sacola a gravacao sai de graca. Zero desliga. */
  isencaoDeGravacao: number;
}) => {
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  // O data URL acima e so a previa. O arquivo de verdade sobe para o servidor
  // e e este caminho que viaja no pedido - sem ele a producao nao recebe arte.
  const [artePath, setArtePath] = useState<string | null>(null);
  const [enviandoArte, setEnviandoArte] = useState(false);
  const [erroArte, setErroArte] = useState('');
  const predefinedArts = product.predefinedPersonalizationArts || product.personalizationArts || [];
  const [selectedPredefinedArt, setSelectedPredefinedArt] = useState(predefinedArts[0] || null);
  const variants = product.variants || [];
  const [variantId, setVariantId] = useState(variants[0]?.id || '');
  const variantSelecionada = variants.find((option) => option.id === variantId) || null;
  const [isDragOver, setIsDragOver] = useState(false);
  // Serve a lista de artes e a miniatura do que foi enviado. Nao desenha mais
  // nada sobre a foto do produto.
  const previewArtUrl = imageUrl || assetUrl(selectedPredefinedArt?.url);
  // Recalculado a cada troca de variacao: o que vale e o cruzamento do
  // produto com a variacao escolhida.
  const permite = personalizacaoDe(product, variantSelecionada);

  // O catalogo publica todas as fotos do produto, mas a tela so mostrava a
  // primeira: as demais ficavam invisiveis para quem estava comprando.
  const fotos = (product.images || []).map(assetUrl).filter(Boolean);
  const [fotoAtual, setFotoAtual] = useState(0);
  const fotoEmExibicao = fotos[Math.min(fotoAtual, fotos.length - 1)] || '';

  const variantLabel = (option: ProductVariant) =>
    [option.color, option.size].filter(Boolean).join(' / ') || 'Padrao';

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // A previa aparece na hora, lendo o arquivo aqui mesmo; o envio corre em
    // seguida. Sao coisas diferentes: uma e para ver, a outra e o que chega
    // na producao.
    const reader = new FileReader();
    reader.onload = (event) => setImageUrl(event.target?.result as string);
    reader.readAsDataURL(file);

    setEnviandoArte(true);
    setErroArte('');
    setArtePath(null);

    try {
      const corpo = new FormData();
      corpo.append('arte', file);

      const resposta = await fetch('/api/artes', { method: 'POST', body: corpo });
      const dados = await resposta.json().catch(() => ({}));

      if (!resposta.ok) throw new Error(dados.message || 'Nao foi possivel enviar a arte.');

      setArtePath(dados.path);
    } catch (erro) {
      // Se o envio falhar, a previa some junto: deixar a imagem na tela faria
      // o cliente acreditar que mandou a arte quando nao mandou.
      setImageUrl(null);
      setArtePath(null);
      setErroArte(erro instanceof Error ? erro.message : 'Nao foi possivel enviar a arte.');
    } finally {
      setEnviandoArte(false);
    }
  };

  /** O item com tudo que foi escolhido nesta tela. */
  const montarItem = (): CartItem => ({
      ...product,
      quantity: 1,
      variantId: variantSelecionada?.id,
      variantLabel: variantSelecionada ? variantLabel(variantSelecionada) : undefined,
      selectedColor: variantSelecionada?.color,
      // So viaja o que esta variacao de fato aceita. Sem isto, trocar para
      // uma variacao sem gravacao deixaria o texto antigo no pedido.
      personalization: {
        text: permite.nome ? text : undefined,
        imageUrl: permite.logo ? previewArtUrl || undefined : undefined,
        artworkPath: permite.logo ? artePath || undefined : undefined,
        predefinedArtName: permite.logo ? selectedPredefinedArt?.name : undefined,
      }
  });

  // O que esta tela cobraria para gravar, e se a pessoa pediu gravacao.
  const taxaDaGravacao = Math.max(0, Number(product.personalizationFee || 0));
  const vaiGravar = temGravacao(montarItem());

  const handleFinish = () => onAddToCart(montarItem());

  // Retorno no proprio botao: o aviso do topo some rapido e fica longe de
  // onde a pessoa clicou. O certo verde e o "foi" que ela procura.
  const [adicionado, setAdicionado] = useState(false);
  const adicionarESeguir = () => {
    onAdicionarSemSair(montarItem());
    setAdicionado(true);
    window.setTimeout(() => setAdicionado(false), 1800);
  };

  const [descricaoAberta, setDescricaoAberta] = useState(false);
  const descricaoLonga = (product.longDescription || product.description || '').trim();
  const resumo = (product.shortDescription || '').trim();

  return (
    <div className="container mx-auto min-h-screen px-4 pb-32 pt-28 sm:px-6 lg:pb-20">
      <Button variant="ghost" onClick={onBack} className="mb-4 pl-0 text-white/80 hover:text-white hover:bg-white/10 transition-colors">
        <ChevronLeft size={18} /> Voltar para o Catálogo
      </Button>

      {/* Duas colunas de 50% no computador: foto de um lado, decisao do
          outro. No celular vira uma coluna so, com a foto primeiro. */}
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        {/* Preview Panel */}
        {/* `sticky` so a partir do lg. Sem o prefixo ele valia tambem no
            celular, onde a grade vira uma coluna so: a foto ficava presa na
            tela e o resto da pagina subia por cima dela ao rolar. */}
        <div className="min-w-0 lg:sticky lg:top-28 lg:self-start">
          <GaleriaComZoom
            foto={fotoEmExibicao}
            alt={
              fotos.length > 1
                ? `${product.name} - foto ${fotoAtual + 1} de ${fotos.length}`
                : `Foto do produto ${product.name}`
            }
          >

             {/* A previa que desenhava a arte e o texto sobre a foto saiu
                 daqui a pedido: a sobreposicao nao representava o resultado
                 da gravacao e criava expectativa errada. Volta quando o
                 metodo for refeito. O que o cliente escolhe continua indo
                 inteiro no pedido - isto era so a ilustracao. */}
          </GaleriaComZoom>

          {/* Miniaturas: so aparecem quando o produto tem mais de uma foto */}
          {fotos.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {fotos.map((foto, indice) => (
                <button
                  key={foto}
                  type="button"
                  onClick={() => setFotoAtual(indice)}
                  aria-label={`Ver foto ${indice + 1} de ${fotos.length}`}
                  aria-current={indice === fotoAtual ? 'true' : undefined}
                  className={cn(
                    'h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent sm:h-20 sm:w-20',
                    indice === fotoAtual ? 'border-brand-accent' : 'border-white/10 opacity-60 hover:opacity-100',
                  )}
                >
                  <Imagem
                    src={foto}
                    larguras={[160, 320]}
                    sizes="80px"
                    alt=""
                    aria-hidden="true"
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Controls Panel */}
        <section className="glass flex min-w-0 flex-col gap-6 rounded-3xl p-5 sm:p-8">
          {/* Acima da dobra fica tudo o que decide a compra: nome, preco,
              o resumo em tres linhas e o frete. O resto vem depois. */}
          <div className="space-y-3">
            <h1 className="text-2xl font-black uppercase leading-tight md:text-[28px]">{product.name}</h1>

            <div>
              <PrecoDoProduto
                produto={product}
                variante={variantSelecionada}
                className="flex-wrap text-[32px] font-black leading-none text-brand-accent"
              />
              <SeloDaOferta oferta={product.promotion} />
            </div>

            {resumo && <p className="line-clamp-3 text-base leading-relaxed text-gray-200">{resumo}</p>}

            {descricaoLonga && (
              <a
                href="#descricao-completa"
                onClick={() => setDescricaoAberta(true)}
                className="inline-block text-sm font-bold text-brand-accent underline-offset-4 hover:underline"
              >
                Ver descricao completa
              </a>
            )}
          </div>

          <FreteNaPagina produto={product} retirada={retirada} />

          <PrecosDeAtacado produto={product} variante={variantSelecionada} />

          <div className="space-y-6">
            {variants.length > 0 && (
              <fieldset>
                <legend className="mb-3 block text-[10px] font-bold uppercase text-white/65">
                  Selecione a variacao
                </legend>
                <div className="flex flex-wrap gap-2">
                  {variants.map((option) => {
                    const semEstoque = Number(option.stockQuantity || 0) < 1;
                    const escolhida = variantId === option.id;

                    return (
                      <button
                        key={option.id}
                        type="button"
                        disabled={semEstoque}
                        aria-pressed={escolhida}
                        onClick={() => setVariantId(option.id)}
                        className={cn(
                          'min-h-11 rounded-xl border px-4 py-2 text-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent',
                          escolhida ? 'border-brand-accent bg-brand-accent/10 text-white' : 'border-white/15 text-gray-300',
                          semEstoque && 'cursor-not-allowed opacity-40'
                        )}
                      >
                        {variantLabel(option)}
                        {semEstoque && <span className="ml-2 text-xs">(sem estoque)</span>}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            {permite.aceita && (
              <>
                {permite.logo && predefinedArts.length > 0 && (
                  <div className="space-y-3">
                    <label className="text-[10px] uppercase font-bold text-white/65 block">Artes disponiveis</label>
                    <div className="grid grid-cols-3 gap-3">
                      {predefinedArts.map((art) => (
                        <button
                          key={art.id || art.url}
                          type="button"
                          onClick={() => {
                            setSelectedPredefinedArt(art);
                            setImageUrl(null);
                            setArtePath(null);
                            setErroArte('');
                          }}
                          className={cn(
                            'aspect-square overflow-hidden rounded-xl border bg-white/5 transition',
                            selectedPredefinedArt?.url === art.url && !imageUrl ? 'border-brand-accent' : 'border-white/10 hover:border-brand-accent/50',
                          )}
                        >
                          <Imagem
                            src={assetUrl(art.url)}
                            larguras={[160, 320]}
                            sizes="(min-width: 1024px) 15vw, 30vw"
                            alt={art.name}
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

            {permite.nome && (
            <div className="space-y-3">
              <label className="text-[10px] uppercase font-bold text-white/65 block">Texto para Gravação</label>
              <input 
                type="text" 
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Ex: Nome ou Frase"
                className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-brand-accent transition-colors"
                maxLength={20}
              />
            </div>
            )}

            {permite.logo && (
            <div className="space-y-3">
              <label className="text-[10px] uppercase font-bold text-white/65 block">Upload de Logotipo</label>
              <div 
                className={cn(
                  'w-full border-2 border-dashed border-white/10 rounded-xl p-6 flex flex-col items-center justify-center gap-2 transition-all cursor-pointer bg-white/2',
                  isDragOver ? 'border-brand-accent bg-brand-accent/5' : 'hover:bg-white/5'
                )}
                onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setIsDragOver(false); handleImageUpload({ target: { files: e.dataTransfer.files } } as any); }}
                onClick={() => document.getElementById('file-upload')?.click()}
              >
                <Upload className="text-white/50 w-6 h-6" />
                <span className="text-[10px] text-white/65 font-bold uppercase">Clique para selecionar arquivo</span>
                <input
                  id="file-upload"
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                  onChange={handleImageUpload}
                />
              </div>
              {enviandoArte && (
                <p className="text-[10px] font-bold uppercase text-white/50">Enviando sua arte...</p>
              )}

              {erroArte && (
                <p role="alert" className="text-[10px] font-bold uppercase text-red-300">
                  {erroArte}
                </p>
              )}

              {imageUrl && (
                <div className="flex items-center gap-4 mt-4 glass p-3 rounded-xl border-brand-accent/20">
                  <div className="w-10 h-10 rounded overflow-hidden">
                    <img src={imageUrl} alt="Pre-visualizacao da arte que voce enviou" className="w-full h-full object-cover" />
                  </div>
                  {/* O texto so diz "enviada" depois que o servidor confirmou:
                      ver a imagem na tela nao significa que ela chegou la. */}
                  <div className="flex-1 text-[10px] font-bold uppercase text-white/60">
                    {artePath ? 'Arte enviada' : 'Enviando...'}
                  </div>
                  <button
                    onClick={() => {
                      setImageUrl(null);
                      setArtePath(null);
                      setErroArte('');
                    }}
                    aria-label="Remover a arte enviada"
                    className="p-2 hover:text-brand-accent transition-colors"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              )}
            </div>
            )}
              </>
            )}

          </div>

          <div className="mt-auto space-y-4">
            {product.isPersonalizable && <PrazoDePersonalizacao dias={prazoDePersonalizacao} />}

            {/* O preco da gravacao aparece aqui, onde a pessoa escolhe
                grava-la, e nao so no carrinho: descobrir a taxa depois de
                escrever o nome e descobrir tarde. Some quando a peca nao
                leva gravacao - ai nao ha taxa nenhuma a cobrar. */}
            {taxaDaGravacao > 0 && (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs font-bold leading-relaxed text-white/70">
                {vaiGravar ? (
                  <>
                    Personalização: <span className="text-brand-accent">+ {moeda.format(taxaDaGravacao)}</span> nesta peça.
                  </>
                ) : (
                  <>Personalizar esta peça custa {moeda.format(taxaDaGravacao)}.</>
                )}
                {isencaoDeGravacao > 0 && (
                  <> Em pedidos a partir de {moeda.format(isencaoDeGravacao)}, sai de graça.</>
                )}
              </div>
            )}

            {/* Dois caminhos, como em qualquer loja grande: quem ja decidiu
                vai para o carrinho, e quem quer levar outra variacao ou so
                continuar olhando guarda esta e fica onde esta. Antes so
                havia o primeiro, entao juntar duas pecas obrigava a voltar
                da vitrine e abrir o produto de novo a cada uma. */}
            <Button
              variant="outline"
              className={cn('h-14 w-full', adicionado && 'border-emerald-400 text-emerald-300')}
              onClick={adicionarESeguir}
            >
              {adicionado ? (
                <>
                  Adicionado ao carrinho <Check size={18} strokeWidth={3} />
                </>
              ) : (
                <>
                  Adicionar ao carrinho <ShoppingCart size={18} />
                </>
              )}
            </Button>

            <Button className="h-16 w-full shadow-[0_0_30px_rgba(6,182,212,0.3)]" onClick={handleFinish}>
              Comprar Agora <ArrowRight size={20} />
            </Button>
            <div className="flex items-center justify-center gap-2 text-[10px] font-bold uppercase tracking-widest text-white/70">
              <CreditCard size={12} aria-hidden="true" /> Pagamento no ambiente do provedor
            </div>
          </div>
        </section>
      </div>

      {/* Descricao completa abaixo da dobra, recolhida: o resumo la em cima
          responde a maioria; quem quer detalhe abre aqui. */}
      {descricaoLonga && (
        <section id="descricao-completa" className="glass mt-8 scroll-mt-28 rounded-3xl p-5 sm:p-8">
          <h2 className="text-lg font-black uppercase tracking-wide">Descricao e especificacoes</h2>
          <div className="relative mt-3">
            <p
              className={cn(
                'whitespace-pre-line text-base leading-relaxed text-gray-300',
                !descricaoAberta && 'max-h-36 overflow-hidden',
              )}
            >
              {descricaoLonga}
            </p>
            {!descricaoAberta && descricaoLonga.length > 280 && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#0b1a2b] to-transparent" />
            )}
          </div>
          {descricaoLonga.length > 280 && (
            <button
              type="button"
              onClick={() => setDescricaoAberta((aberta) => !aberta)}
              aria-expanded={descricaoAberta}
              className="mt-3 flex min-h-12 items-center gap-2 text-sm font-bold text-brand-accent"
            >
              {descricaoAberta ? 'Ver menos' : 'Ver mais'}
              <ChevronDown size={16} className={cn('transition-transform', descricaoAberta && 'rotate-180')} />
            </button>
          )}
        </section>
      )}

      {/* Barra de compra fixa na base do celular. Rolando pela descricao, o
          botao some da tela - e o preco junto. Aqui os dois ficam sempre a
          um toque. Fixa na base, nao flutuante: nao cobre o conteudo. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#07111d]/95 px-4 py-3 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <div className="min-w-0 shrink-0">
            <PrecoDoProduto
              produto={product}
              variante={variantSelecionada}
              className="flex-col gap-0 text-xl font-black leading-tight text-brand-accent"
            />
          </div>
          <button
            type="button"
            onClick={adicionarESeguir}
            aria-label="Adicionar ao carrinho"
            className={cn(
              'flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-2 transition active:scale-95',
              adicionado ? 'border-emerald-400 text-emerald-300' : 'border-brand-accent/60 text-brand-accent',
            )}
          >
            {adicionado ? <Check size={22} strokeWidth={3} /> : <ShoppingCart size={22} />}
          </button>
          <button
            type="button"
            onClick={handleFinish}
            className="flex h-14 flex-1 items-center justify-center gap-2 rounded-xl bg-brand-accent px-4 text-sm font-black uppercase text-[#001529] transition active:scale-[0.98]"
          >
            Comprar agora <ArrowRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * Foto do produto com zoom.
 *
 * No computador a lupa segue o mouse (2,2x sobre o ponto apontado); no toque,
 * um toque liga e desliga. Ver o acabamento de perto e o que substitui pegar
 * a peca na mao - e numa peca gravada e isso que vende.
 */
const GaleriaComZoom = ({ foto, alt, children }: { foto: string; alt: string; children?: React.ReactNode }) => {
  const [zoom, setZoom] = useState(false);
  const [origem, setOrigem] = useState('50% 50%');

  const mover = (evento: React.MouseEvent<HTMLDivElement>) => {
    const caixa = evento.currentTarget.getBoundingClientRect();
    const x = ((evento.clientX - caixa.left) / caixa.width) * 100;
    const y = ((evento.clientY - caixa.top) / caixa.height) * 100;
    setOrigem(`${x}% ${y}%`);
  };

  return (
    <div
      className={cn(
        'product-gradient relative flex aspect-square items-center justify-center overflow-hidden rounded-3xl border border-white/10 bg-white/[0.03]',
        foto && (zoom ? 'cursor-zoom-out' : 'cursor-zoom-in'),
      )}
      onMouseEnter={() => setZoom(true)}
      onMouseLeave={() => setZoom(false)}
      onMouseMove={mover}
      onClick={() => setZoom((ligado) => !ligado)}
    >
      {foto ? (
        <Imagem
          src={foto}
          larguras={[640, 960, 1600]}
          // Ampliada, a foto ocupa 2,2x: so ai o navegador busca a maior.
          sizes={zoom ? '(min-width: 1024px) 110vw, 220vw' : '(min-width: 1024px) 50vw, 100vw'}
          alt={alt}
          loading="eager"
          fetchPriority="high"
          className="h-full w-full object-contain transition-transform duration-200 ease-out"
          style={{ transform: zoom ? 'scale(2.2)' : 'scale(1)', transformOrigin: origem }}
          referrerPolicy="no-referrer"
          draggable={false}
        />
      ) : (
        <span className="text-xs uppercase tracking-widest text-gray-400">Foto em breve</span>
      )}

      {foto && !zoom && (
        <span className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-1 rounded-full bg-black/50 px-3 py-1.5 text-[11px] font-bold text-white/80 backdrop-blur">
          <ZoomIn size={14} aria-hidden="true" /> Ampliar
        </span>
      )}
      {children}
    </div>
  );
};

/**
 * Calculadora de frete na pagina do produto.
 *
 * Custo de entrega descoberto so no checkout e o maior motivo de carrinho
 * abandonado. Aqui a pessoa ve antes de decidir: valor, prazo e, quando a
 * loja oferece, a retirada gratis. A cotacao e a mesma do checkout (mesma
 * rota, mesmo cuidado de esperar o CEP parar de mudar), para uma peca.
 *
 * O CEP fica guardado no aparelho: quem ja digitou nao digita de novo no
 * proximo produto, e o checkout comeca com ele preenchido.
 */
const CEP_GUARDADO = 'jd_cep';

const lerCepGuardado = () => {
  try {
    return formatarCep(localStorage.getItem(CEP_GUARDADO) || '');
  } catch {
    return '';
  }
};

const FreteNaPagina = ({ produto, retirada }: { produto: Product; retirada: RetiradaNaLoja | null }) => {
  const [cep, setCep] = useState(lerCepGuardado);
  const itens = useMemo(() => [{ ...produto, quantity: 1 } as CartItem], [produto]);
  const { opcoes, cotando, erro, sobConsulta } = useCotacaoDeFrete(cep, itens);
  const completo = cep.replace(/\D/g, '').length === 8;

  useEffect(() => {
    if (!completo) return;
    try {
      localStorage.setItem(CEP_GUARDADO, cep.replace(/\D/g, ''));
    } catch {
      // Sem armazenamento: so nao lembra o CEP.
    }
  }, [cep, completo]);

  const maisBarata = opcoes.reduce<OpcaoDeFrete | null>(
    (melhor, opcao) => (!melhor || opcao.preco < melhor.preco ? opcao : melhor),
    null,
  );

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4" aria-live="polite">
      <label htmlFor="frete-cep" className="flex items-center gap-2 text-sm font-bold text-gray-100">
        <Truck size={18} className="text-emerald-300" aria-hidden="true" />
        Calcule o frete e o prazo
      </label>

      <div className="mt-3 flex gap-2">
        <input
          id="frete-cep"
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="Digite seu CEP"
          value={cep}
          onChange={(evento) => setCep(formatarCep(evento.target.value))}
          className="h-12 min-w-0 flex-1 rounded-xl border border-white/15 bg-white/5 px-4 text-base tracking-wider focus:border-brand-accent focus:outline-none"
        />
        <a
          href="https://buscacepinter.correios.com.br/app/endereco/index.php"
          target="_blank"
          rel="noreferrer"
          className="flex h-12 shrink-0 items-center px-2 text-xs font-bold text-white/60 underline-offset-4 hover:underline"
        >
          Nao sei meu CEP
        </a>
      </div>

      {completo && cotando && <p className="mt-3 text-sm text-gray-400">Calculando...</p>}
      {completo && !cotando && erro && <p className="mt-3 text-sm text-amber-200">{erro}</p>}
      {completo && !cotando && sobConsulta.ativo && (
        <p className="mt-3 text-sm text-gray-300">
          <span className="font-bold text-brand-accent">Frete sob consulta. </span>
          {sobConsulta.recado}
        </p>
      )}

      {completo && !cotando && opcoes.length > 0 && (
        <ul className="mt-3 space-y-2">
          {opcoes.map((opcao) => (
            <li
              key={opcao.id}
              className={cn(
                'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm',
                opcao.id === maisBarata?.id ? 'border-emerald-400/40 bg-emerald-400/5' : 'border-white/10',
              )}
            >
              <LogoDaTransportadora opcao={opcao} />
              <span className="min-w-0 flex-1">
                <span className="font-bold">{opcao.empresa}</span> <span className="text-gray-300">{opcao.nome}</span>
                {opcao.prazoEmDias ? (
                  <span className="block text-xs text-gray-400">Chega {prazoEmTexto(opcao.prazoEmDias)}</span>
                ) : null}
              </span>
              <span className="shrink-0 font-black text-emerald-300">
                {opcao.preco <= 0 ? 'Gratis' : moeda.format(opcao.preco)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {retirada && (
        <p className="mt-3 flex items-start gap-2 text-sm text-gray-300">
          <MapPin size={16} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true" />
          <span>
            <span className="font-bold text-emerald-300">Retire gratis</span> em {retirada.endereco}
          </span>
        </p>
      )}

      <p className="mt-2 text-xs text-white/45">Valor para 1 unidade. No carrinho o frete e recalculado com tudo junto.</p>
    </div>
  );
};

// --- Cart ---

/**
 * Envio da arte do cliente.
 *
 * Mora fora da tela de personalizacao porque agora o carrinho tambem envia:
 * a mesma arte, a mesma rota, o mesmo cuidado de nao deixar previa na tela
 * quando o envio falhou.
 */
const enviarArte = async (file: File) => {
  const corpo = new FormData();
  corpo.append('arte', file);

  const resposta = await fetch('/api/artes', { method: 'POST', body: corpo });
  const dados = await resposta.json().catch(() => ({}));

  if (!resposta.ok) throw new Error(dados.message || 'Nao foi possivel enviar a arte.');

  return String(dados.path || '');
};

/** Campo de quantidade: digitavel e com os botoes. */
const QuantidadeCampo = ({
  valor,
  onChange,
  max,
}: {
  valor: number;
  onChange: (q: number) => void;
  max?: number;
}) => {
  // Enquanto o cliente digita, o campo guarda o texto cru - inclusive vazio,
  // que nao e quantidade nenhuma mas e um passo normal de quem vai trocar o
  // numero. So no blur (ou no Enter) ele vira quantidade de verdade.
  const [texto, setTexto] = useState(String(valor));

  useEffect(() => {
    setTexto(String(valor));
  }, [valor]);

  const confirmar = () => {
    const limpo = Number(texto.replace(/\D/g, ''));
    const quantidade = Number.isFinite(limpo) && limpo > 0 ? limpo : 1;
    const limitada = max && max > 0 ? Math.min(quantidade, max) : quantidade;

    setTexto(String(limitada));
    if (limitada !== valor) onChange(limitada);
  };

  return (
    <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1">
      <button
        type="button"
        onClick={() => onChange(Math.max(1, valor - 1))}
        disabled={valor <= 1}
        aria-label="Diminuir quantidade"
        className="flex h-8 w-8 items-center justify-center rounded-md text-lg leading-none transition hover:bg-white/10 hover:text-brand-accent disabled:opacity-30 disabled:hover:bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
      >
        −
      </button>

      <input
        type="text"
        inputMode="numeric"
        value={texto}
        onChange={(e) => setTexto(e.target.value.replace(/\D/g, ''))}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
        aria-label="Quantidade"
        className="h-8 w-12 rounded-md border border-transparent bg-transparent text-center text-sm font-bold focus:border-brand-accent/50 focus:outline-none"
      />

      <button
        type="button"
        onClick={() => onChange(valor + 1)}
        disabled={Boolean(max && max > 0 && valor >= max)}
        aria-label="Aumentar quantidade"
        className="flex h-8 w-8 items-center justify-center rounded-md text-lg leading-none transition hover:bg-white/10 hover:text-brand-accent disabled:opacity-30 disabled:hover:bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
      >
        +
      </button>
    </div>
  );
};

/**
 * Uma linha do carrinho.
 *
 * A personalizacao fica escondida atras do botao "Personalizar": estava so na
 * tela anterior, e quem chegava no carrinho sem ter reparado nela nao tinha
 * mais como voltar atras sem refazer o item.
 */
const CartItemRow: React.FC<{
  item: CartItem;
  index: number;
  onRemove: (index: number) => void;
  onUpdateQuantity: (index: number, q: number) => void;
  onUpdatePersonalization: (index: number, dados: CartItem['personalization']) => void;
}> = ({ item, index, onRemove, onUpdateQuantity, onUpdatePersonalization }) => {
  const [aberto, setAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const artes = item.predefinedPersonalizationArts || item.personalizationArts || [];
  const personalizacao = item.personalization || {};
  // A mesma regra da pagina do produto: o item no carrinho carrega a
  // variacao escolhida, entao da para saber o que ele aceita.
  const permiteNoCarrinho = personalizacaoDe(
    item,
    (item.variants || []).find((v) => v.id === item.variantId),
  );
  const temPersonalizacao = Boolean(
    personalizacao.text || personalizacao.artworkPath || personalizacao.predefinedArtName,
  );

  const mudar = (patch: Partial<NonNullable<CartItem['personalization']>>) =>
    onUpdatePersonalization(index, { ...personalizacao, ...patch });

  const trocarArquivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setEnviando(true);
    setErro('');

    try {
      const caminho = await enviarArte(file);
      // A previa e lida aqui so depois do envio dar certo: mostrar a imagem
      // antes faria o cliente acreditar que mandou a arte quando nao mandou.
      const leitor = new FileReader();
      leitor.onload = (evento) =>
        mudar({ artworkPath: caminho, imageUrl: evento.target?.result as string, predefinedArtName: undefined });
      leitor.readAsDataURL(file);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Nao foi possivel enviar a arte.');
    } finally {
      setEnviando(false);
      e.target.value = '';
    }
  };

  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex gap-4">
        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-white/5">
          {assetUrl(item.images?.[0]) ? (
            <Imagem
              src={assetUrl(item.images[0])}
              larguras={[160, 320]}
              sizes="96px"
              alt={item.name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div aria-hidden="true" className="h-full w-full" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h4 className="font-bold">{item.name}</h4>
            <button
              type="button"
              onClick={() => onRemove(index)}
              aria-label={`Remover ${item.name} do carrinho`}
              className="p-1 text-gray-300 transition hover:text-red-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
            >
              <X size={16} />
            </button>
          </div>

          <div className="mt-1 text-xs font-bold uppercase tracking-widest text-gray-400">
            {item.variantLabel ? `Variacao: ${item.variantLabel}` : 'Variacao padrao'}
          </div>

          {personalizacao.text && (
            <div className="mt-1 text-[10px] font-bold uppercase text-brand-accent">
              Gravação: {personalizacao.text}
            </div>
          )}
          {personalizacao.predefinedArtName && (
            <div className="mt-1 text-[10px] font-bold uppercase text-brand-accent">
              Arte: {personalizacao.predefinedArtName}
            </div>
          )}
          {personalizacao.artworkPath && !personalizacao.predefinedArtName && (
            <div className="mt-1 text-[10px] font-bold uppercase text-brand-accent">Arte enviada</div>
          )}

          <div className="mt-3 flex items-center justify-between gap-2">
            {/* Peca gravada vai uma por linha. Aumentar a quantidade aqui
                multiplicaria a MESMA gravacao, e o pedido chegaria dizendo
                "duas facas" com um nome so - quem produz nao teria como
                saber se sao duas iguais ou se o segundo nome se perdeu. */}
            {temGravacao(item) ? (
              <span className="text-[10px] font-black uppercase tracking-widest text-white/50">
                1 peça gravada
              </span>
            ) : (
              <QuantidadeCampo
                valor={item.quantity}
                onChange={(q) => onUpdateQuantity(index, q)}
                max={estoqueDisponivel(item) || undefined}
              />
            )}
            <div className="text-right">
              <div className="font-bold">{moeda.format(itemTotal(item))}</div>
              {taxaDoItem(item) > 0 && (
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/50">
                  + {moeda.format(taxaDoItem(item))} gravação
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {permiteNoCarrinho.aceita && (
        <>
          <button
            type="button"
            onClick={() => setAberto((atual) => !atual)}
            aria-expanded={aberto}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-brand-accent/30 bg-brand-accent/5 px-4 py-2.5 text-[11px] font-black uppercase tracking-widest text-brand-accent transition hover:bg-brand-accent/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
          >
            <Pencil size={14} />
            {temPersonalizacao ? 'Editar personalização' : 'Personalizar'}
            <ChevronDown size={14} className={cn('transition-transform', aberto && 'rotate-180')} />
          </button>

          {aberto && (
            <div className="mt-3 space-y-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
              {permiteNoCarrinho.nome && (
              <label className="block space-y-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                  Texto da gravação
                </span>
                <input
                  type="text"
                  value={personalizacao.text || ''}
                  onChange={(e) => mudar({ text: e.target.value })}
                  maxLength={60}
                  placeholder="Nome, frase ou data"
                  className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm transition-colors focus:border-brand-accent focus:outline-none"
                />
              </label>
              )}

              {permiteNoCarrinho.logo && artes.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                    Artes prontas
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {artes.map((arte) => {
                      const escolhida = personalizacao.predefinedArtName === arte.name;
                      return (
                        <button
                          key={arte.id || arte.name}
                          type="button"
                          onClick={() =>
                            mudar(
                              escolhida
                                ? { predefinedArtName: undefined, imageUrl: undefined }
                                : {
                                    predefinedArtName: arte.name,
                                    imageUrl: assetUrl(arte.url),
                                    // Escolher arte pronta descarta o arquivo
                                    // enviado: sao duas respostas para a mesma
                                    // pergunta, e as duas juntas confundem a producao.
                                    artworkPath: undefined,
                                  },
                            )
                          }
                          aria-pressed={escolhida}
                          className={cn(
                            'rounded-lg border px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent',
                            escolhida
                              ? 'border-brand-accent bg-brand-accent/20 text-brand-accent'
                              : 'border-white/15 text-gray-300 hover:border-white/40',
                          )}
                        >
                          {arte.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {permiteNoCarrinho.logo && (
              <div className="space-y-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                  Enviar a sua arte
                </span>

                <label
                  className={cn(
                    'flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/25 px-4 py-3 text-xs font-bold uppercase tracking-widest text-gray-300 transition hover:border-brand-accent/60 hover:text-brand-accent',
                    enviando && 'pointer-events-none opacity-60',
                  )}
                >
                  <Upload size={14} />
                  {enviando ? 'Enviando...' : personalizacao.artworkPath ? 'Trocar arquivo' : 'Escolher arquivo'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                    onChange={trocarArquivo}
                    className="hidden"
                  />
                </label>

                {personalizacao.imageUrl && (
                  <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 p-2">
                    <img
                      src={personalizacao.imageUrl}
                      alt="Previa da arte escolhida"
                      className="h-12 w-12 rounded object-contain"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        mudar({ artworkPath: undefined, imageUrl: undefined, predefinedArtName: undefined })
                      }
                      className="text-[10px] font-bold uppercase tracking-widest text-gray-400 transition hover:text-red-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                    >
                      Remover arte
                    </button>
                  </div>
                )}

                {erro && <p className="text-[11px] font-bold text-red-300">{erro}</p>}
              </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

const Cart = ({
  items,
  onRemove,
  onUpdateQuantity,
  onUpdatePersonalization,
  onCheckout,
  onContinueShopping,
  prazoDePersonalizacao,
  isencaoDeGravacao,
}: {
  items: CartItem[];
  onRemove: (index: number) => void;
  onUpdateQuantity: (index: number, q: number) => void;
  onUpdatePersonalization: (index: number, dados: CartItem['personalization']) => void;
  onCheckout: () => void;
  onContinueShopping: () => void;
  /** Dias de producao, vindos das Configuracoes. */
  prazoDePersonalizacao: number;
  /** A partir de quanto na sacola a gravacao sai de graca. Zero desliga. */
  isencaoDeGravacao: number;
}) => {
  const produtos = cartTotal(items);
  const gravacoes = totalDasGravacoes(items, isencaoDeGravacao);
  const isento = isentaDeGravacao(items, isencaoDeGravacao);
  const cobrariaGravacao = items.reduce((soma, item) => soma + taxaDoItem(item), 0);
  const faltaParaIsentar = isencaoDeGravacao > 0 ? isencaoDeGravacao - produtos : 0;
  const total = produtos + gravacoes;
  // Basta um item gravado para o pedido inteiro esperar a producao.
  const temPersonalizado = items.some((item) => item.personalization?.text || item.personalization?.imageUrl);
  // Acima do limite do cadastro a loja cota a entrega ela mesma. O aviso
  // aparece aqui, onde a quantidade e escolhida, e nao so no checkout: o
  // cliente nao deveria descobrir isso depois de preencher o endereco.
  const freteSeraCotado = items.some(
    (item) => Number(item.freightQuoteAbove || 0) > 0 && item.quantity > Number(item.freightQuoteAbove),
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-8 pb-4 pt-8">
        <h2 className="text-2xl font-bold uppercase">Meu Carrinho</h2>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto px-8">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-gray-300">
            <ShoppingCart size={48} strokeWidth={1} />
            <p>Seu carrinho está vazio</p>
            <Button variant="outline" onClick={onContinueShopping}>
              Ver produtos
            </Button>
          </div>
        ) : (
          items.map((item, idx) => (
            <CartItemRow
              key={`${item.id}-${idx}`}
              item={item}
              index={idx}
              onRemove={onRemove}
              onUpdateQuantity={onUpdateQuantity}
              onUpdatePersonalization={onUpdatePersonalization}
            />
          ))
        )}
      </div>

      <div className="space-y-4 border-t border-white/10 p-8">
        {temPersonalizado && <PrazoDePersonalizacao dias={prazoDePersonalizacao} compacto />}

        {freteSeraCotado && (
          <p className="rounded-xl border border-brand-accent/30 bg-brand-accent/10 px-4 py-3 text-xs font-bold leading-relaxed text-brand-accent">
            Nesta quantidade o frete e cotado pela loja, direto com a transportadora, para sair mais barato.
            Combinamos a entrega com voce depois do pedido.
          </p>
        )}

        {/* A gravacao so vira linha propria quando existe. Embutida no
            total ela viraria "o preco subiu e eu nao sei por que". */}
        {cobrariaGravacao > 0 && (
          <>
            <div className="flex items-center justify-between text-sm font-bold text-white/70">
              <span>Produtos</span>
              <span>{moeda.format(produtos)}</span>
            </div>
            <div className="flex items-center justify-between text-sm font-bold text-white/70">
              <span>Personalização</span>
              {isento ? (
                <span className="text-emerald-300">
                  <span className="mr-2 text-white/40 line-through">{moeda.format(cobrariaGravacao)}</span>
                  grátis
                </span>
              ) : (
                <span>{moeda.format(gravacoes)}</span>
              )}
            </div>
          </>
        )}

        {/* Quanto falta para a gravacao sair de graca. So aparece com
            gravacao na sacola: para quem nao esta gravando nada, isto seria
            uma conta sobre um desconto que nao lhe diz respeito. */}
        {cobrariaGravacao > 0 && !isento && faltaParaIsentar > 0 && (
          <p className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-xs font-bold leading-relaxed text-emerald-200">
            Faltam {moeda.format(faltaParaIsentar)} em produtos para a personalização sair de graça.
          </p>
        )}

        <div className="flex items-center justify-between text-xl font-bold">
          <span>Total</span>
          <span className="text-brand-accent">{moeda.format(total)}</span>
        </div>

        <Button className="h-14 w-full" disabled={items.length === 0} onClick={onCheckout}>
          Finalizar Compra <ChevronRight size={18} />
        </Button>

        <Button variant="outline" className="h-12 w-full" onClick={onContinueShopping}>
          <ChevronLeft size={16} /> Continuar comprando
        </Button>
      </div>
    </div>
  );
};

// --- Checkout ---

type CheckoutFormData = {
  name: string;
  email: string;
  phone: string;
  documentType: 'cpf' | 'cnpj';
  document: string;
  address: string;
  city: string;
  zip: string;
  acceptedTerms: boolean;
  marketingOptIn: boolean;
  /** Aceita um lembrete no WhatsApp se nao concluir a compra. */
  reminderConsent: boolean;
  /** Como o pedido sai: entrega pela transportadora ou retirada no balcao. */
  deliveryMethod: 'shipping' | 'pickup';
  /** Frete escolhido. O preco vai junto so para o resumo; quem manda e o servidor. */
  frete?: OpcaoDeFrete | null;
  /** Como vai pagar. Vazio quando a loja nao tem pagamento online ligado. */
  meioDePagamento: MeioDePagamento | '';
  /** Recado do cliente para a loja. Chega inteiro no pedido do painel. */
  observacoes: string;
};

/**
 * Como o cliente paga.
 *
 * "link" e a pagina hospedada do provedor (Asaas), onde ele mesmo escolhe.
 * Na Cielo cada meio e uma chamada propria, entao "pix" e "boleto" sao
 * tratados um a um e a loja desenha a tela de cada um.
 */
type MeioDePagamento = 'pix' | 'boleto' | 'cartao' | 'link';

/** A cobranca, do jeito que a tela precisa dela. */
type CobrancaNaTela = {
  reference: string;
  total: number;
  meio: string;
  situacao: string;
  pagoEm: string | null;
  vence: string | null;
  url: string;
  copiaECola: string;
  qrCodeBase64: string;
  linhaDigitavel: string;
  codigoDeBarras: string;
};

/** Uma opcao de entrega devolvida pela cotacao. */
type OpcaoDeFrete = {
  id: number;
  nome: string;
  empresa: string;
  /** Logo da transportadora. Vazia quando o Melhor Envio nao mandou uma. */
  logo?: string;
  preco: number;
  prazoEmDias: number | null;
};

/**
 * Logo da transportadora, com o nome como reserva.
 *
 * Imagem de terceiro falha: o endereco muda, a rede engasga. Quando falha, o
 * espaco vira a inicial da transportadora em vez de um icone quebrado - quem
 * esta comprando precisa reconhecer quem entrega, e o nome ao lado ja diz.
 */
const LogoDaTransportadora = ({ opcao }: { opcao: OpcaoDeFrete }) => {
  const [falhou, setFalhou] = useState(false);

  if (!opcao.logo || falhou) {
    return (
      <span
        aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-xs font-black text-white/60"
      >
        {opcao.empresa.slice(0, 1).toUpperCase() || '?'}
      </span>
    );
  }

  return (
    <img
      src={opcao.logo}
      alt=""
      aria-hidden="true"
      loading="lazy"
      onError={() => setFalhou(true)}
      className="h-8 w-8 shrink-0 rounded-lg bg-white object-contain p-1"
    />
  );
};

/**
 * CEP sempre no mesmo formato, venha de onde vier.
 *
 * O campo e preenchido de tres jeitos: digitado, colado e pelo
 * autopreenchimento do navegador - e cada um entrega de um jeito. O
 * autopreenchimento ja mandou "89.669-000", com ponto de milhar; o campo
 * tinha limite de nove caracteres e o ponto empurrou o ultimo digito para
 * fora, sobrando "89.669-00". Sete digitos nao sao um CEP, entao a cotacao
 * nunca aparecia - e sem erro nenhum na tela, porque do ponto de vista do
 * sistema o cliente simplesmente nao tinha terminado de digitar.
 *
 * Guardar so os digitos e remontar resolve os tres casos de uma vez. O limite
 * agora e daqui, dos oito digitos, e nao do tamanho do texto - assim nenhum
 * formato de entrada consegue cortar um numero.
 */
const formatarCep = (valor: string) => {
  const digitos = valor.replace(/\D/g, '').slice(0, 8);

  return digitos.length > 5 ? `${digitos.slice(0, 5)}-${digitos.slice(5)}` : digitos;
};

const prazoEmTexto = (dias: number | null) => {
  if (!dias || dias < 1) return '';
  return dias === 1 ? 'em 1 dia util' : `em ate ${dias} dias uteis`;
};

/**
 * Cotacao do frete para o CEP digitado.
 *
 * Pergunta ao sistema interno, nao a loja: e la que mora a credencial do
 * Melhor Envio. Daqui sai apenas o CEP e o que esta no carrinho - medida,
 * peso e preco do produto sao lidos do cadastro, do outro lado.
 *
 * Espera o CEP parar de mudar antes de perguntar: cada cotacao e uma chamada
 * paga a um terceiro, e digitar oito digitos dispararia oito.
 */
const useCotacaoDeFrete = (cep: string, items: CartItem[]) => {
  const [opcoes, setOpcoes] = useState<OpcaoDeFrete[]>([]);
  const [cotando, setCotando] = useState(false);
  const [erro, setErro] = useState('');
  // Acima do limite do cadastro a loja cota a entrega ela mesma. Nao e
  // erro nem falta de transportadora: e uma resposta diferente, e a tela
  // precisa saber a diferenca para nao mostrar aviso de problema.
  const [sobConsulta, setSobConsulta] = useState<{ ativo: boolean; recado: string }>({ ativo: false, recado: '' });

  // O carrinho vira texto para o efeito nao disparar a cada redesenho: o que
  // importa para o frete e produto e quantidade, nada mais.
  const carrinho = items
    .map((item) => `${item.id}:${item.quantity}`)
    .sort()
    .join(',');

  const limpo = cep.replace(/\D/g, '');

  useEffect(() => {
    if (limpo.length !== 8 || !carrinho) {
      setOpcoes([]);
      setErro('');
      setSobConsulta({ ativo: false, recado: '' });
      return;
    }

    let valendo = true;
    setCotando(true);
    setErro('');

    const relogio = window.setTimeout(async () => {
      try {
        const itens = carrinho.split(',').map((parte) => {
          const [produtoId, quantidade] = parte.split(':');
          return { produtoId, quantidade: Number(quantidade) || 1 };
        });

        const resposta = await fetch('/frete/cotar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cep: limpo, itens }),
        });

        const dados = (await resposta.json().catch(() => ({}))) as {
          opcoes?: OpcaoDeFrete[];
          message?: string;
          sobConsulta?: boolean;
        };

        if (!valendo) return;

        if (!resposta.ok) {
          setOpcoes([]);
          setSobConsulta({ ativo: false, recado: '' });
          setErro(dados.message || 'Nao foi possivel calcular o frete agora.');
          return;
        }

        if (dados.sobConsulta) {
          setOpcoes([]);
          setErro('');
          setSobConsulta({ ativo: true, recado: dados.message || '' });
          return;
        }

        setSobConsulta({ ativo: false, recado: '' });
        setOpcoes(Array.isArray(dados.opcoes) ? dados.opcoes : []);
        setErro(dados.opcoes?.length === 0 ? dados.message || 'Nenhuma transportadora atende este CEP.' : '');
      } catch {
        if (valendo) {
          setOpcoes([]);
          setSobConsulta({ ativo: false, recado: '' });
          setErro('Nao foi possivel falar com a transportadora. Tente de novo em instantes.');
        }
      } finally {
        if (valendo) setCotando(false);
      }
    }, 700);

    return () => {
      valendo = false;
      window.clearTimeout(relogio);
    };
  }, [limpo, carrinho]);

  return { opcoes, cotando, erro, sobConsulta };
};

const checkoutFieldClass =
  'w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 transition-colors focus:border-brand-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent';

const CheckoutField = ({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) => (
  <div>
    <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-gray-200">
      {label}
    </label>
    {children}
    {hint && (
      <p id={`${id}-hint`} className="mt-1 text-xs text-gray-400">
        {hint}
      </p>
    )}
  </div>
);

const Checkout = ({
  items,
  onComplete,
  onBack,
  company,
  onOpenLegal,
  submitting,
  error,
  formasDePagamento,
  cliente,
  prazoDePersonalizacao,
  isencaoDeGravacao,
  retirada,
}: {
  items: CartItem[];
  onComplete: (formData: CheckoutFormData) => void;
  onBack: () => void;
  company: CompanyLegal;
  onOpenLegal: (page: LegalPageKey) => void;
  submitting: boolean;
  error: string;
  /** Formas liberadas para o site, configuradas no painel. */
  formasDePagamento: string[];
  /** Cliente logado, quando ha um. O checkout nao exige conta. */
  cliente: ContaDoCliente | null;
  /** Dias de producao de item personalizado, vindos das Configuracoes. */
  prazoDePersonalizacao: number;
  /** A partir de quanto na sacola a gravacao sai de graca. Zero desliga. */
  isencaoDeGravacao: number;
  /** Null quando a loja nao oferece retirada no balcao. */
  retirada: RetiradaNaLoja | null;
}) => {
  const temItemPersonalizado = items.some(
    (item) => item.personalization?.text || item.personalization?.imageUrl,
  );
  // Com conta, os campos ja vem preenchidos: foi exatamente para isso que a
  // pessoa deixou os dados cadastrados. Preenchido, nao travado - o endereco
  // de entrega desta compra pode ser outro, e ela pode corrigir qualquer
  // coisa aqui sem passar pela tela da conta.
  const [formData, setFormData] = useState<CheckoutFormData>(() => ({
    name: cliente?.name || '',
    email: cliente?.email || '',
    phone: cliente?.phone || '',
    documentType: (cliente?.type as 'cpf' | 'cnpj') || 'cpf',
    document: cliente?.document || '',
    address: cliente
      ? [cliente.address, cliente.number, cliente.complement, cliente.district].filter(Boolean).join(', ')
      : '',
    city: cliente?.city || '',
    zip: cliente?.cep || lerCepGuardado(),
    acceptedTerms: false,
    marketingOptIn: Boolean(cliente?.marketingOptIn),
    // Marcado por padrao, e com a frase explicando exatamente o que vai
    // acontecer: e um lembrete sobre a compra que a propria pessoa comecou,
    // nao propaganda. Quem nao quiser desmarca aqui mesmo.
    reminderConsent: true,
    deliveryMethod: 'shipping',
    frete: null,
    meioDePagamento: '',
    observacoes: '',
  }));

  const {
    opcoes: opcoesDeFrete,
    cotando: cotandoFrete,
    erro: erroDoFrete,
    sobConsulta: freteSobConsulta,
  } = useCotacaoDeFrete(formData.zip, items);

  /**
   * Guarda o carrinho de quem ainda nao fechou.
   *
   * Espera a digitacao parar: sem isso, cada tecla do campo de telefone
   * viraria uma gravacao no banco da loja. Se o pedido for fechado, o
   * proprio servidor marca o carrinho como recuperado e o lembrete nao sai.
   */
  useEffect(() => {
    const telefone = formData.phone.replace(/\D/g, "");
    if (!formData.reminderConsent || telefone.length < 10 || items.length === 0) return;

    const combinado = window.setTimeout(() => {
      void fetch('/api/cart/abandonado', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          phone: telefone,
          name: formData.name,
          email: formData.email,
          total: Number(cartTotal(items).toFixed(2)),
          items: items.map((item) => ({ name: item.name, quantity: item.quantity })),
          reminderConsent: true,
        }),
      }).catch(() => undefined);
    }, 2500);

    return () => window.clearTimeout(combinado);
  }, [formData.phone, formData.name, formData.email, formData.reminderConsent, items]);

  // Trocar de CEP invalida a escolha anterior: o preco era daquele destino.
  useEffect(() => {
    setFormData((atual) => {
      if (!atual.frete) return atual;
      if (opcoesDeFrete.some((opcao) => opcao.id === atual.frete?.id)) return atual;

      return { ...atual, frete: null };
    });
  }, [opcoesDeFrete]);

  const produtos = cartTotal(items);
  const gravacoes = totalDasGravacoes(items, isencaoDeGravacao);
  const cobrariaGravacao = items.reduce((soma, item) => soma + taxaDoItem(item), 0);
  const gravacaoIsentada = isentaDeGravacao(items, isencaoDeGravacao);
  const subtotal = produtos + gravacoes;
  const total = subtotal + (formData.frete?.preco || 0);
  const isCnpj = formData.documentType === 'cnpj';

  // Quais meios a conta de pagamentos realmente entrega. Perguntar antes de
  // desenhar evita oferecer PIX numa conta que so faz boleto - o cliente so
  // descobriria depois de fechar o pedido.
  const [meiosDisponiveis, setMeiosDisponiveis] = useState<MeioDePagamento[]>([]);
  const [meiosCarregando, setMeiosCarregando] = useState(true);

  useEffect(() => {
    let vivo = true;

    fetch('/pagamento/meios')
      .then((res) => (res.ok ? res.json() : { meios: [] }))
      .then((dados) => {
        if (!vivo) return;
        setMeiosDisponiveis(Array.isArray(dados?.meios) ? dados.meios : []);
      })
      .catch(() => undefined)
      .finally(() => {
        if (vivo) setMeiosCarregando(false);
      });

    return () => {
      vivo = false;
    };
  }, []);

  // Escolhe o primeiro assim que a lista chega: o cliente nao deveria ter de
  // marcar nada quando so ha um caminho, e deixar sem marcar trava o botao.
  useEffect(() => {
    if (meiosDisponiveis.length === 0) return;

    setFormData((atual) =>
      atual.meioDePagamento && meiosDisponiveis.includes(atual.meioDePagamento as MeioDePagamento)
        ? atual
        : { ...atual, meioDePagamento: meiosDisponiveis[0] },
    );
  }, [meiosDisponiveis]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    onComplete(formData);
  };

  const set = <K extends keyof CheckoutFormData>(key: K, value: CheckoutFormData[K]) =>
    setFormData((atual) => ({ ...atual, [key]: value }));

  return (
    <main id="conteudo" className="container mx-auto min-h-screen max-w-4xl px-6 pb-20 pt-32">
      <Button variant="ghost" onClick={onBack} className="mb-6 pl-0 text-white/65 hover:text-white">
        <ChevronLeft size={18} aria-hidden="true" /> Voltar ao carrinho
      </Button>

      <SectionHeading title="Checkout" subtitle="Confirme seus dados para fecharmos o pedido." centered />

      <div className="grid gap-12 md:grid-cols-2">
        <form onSubmit={handleSubmit} className="space-y-8">
          <fieldset className="space-y-4">
            <legend className="mb-4 text-lg font-bold uppercase tracking-widest">Seus dados</legend>

            <CheckoutField id="checkout-nome" label="Nome completo">
              <input
                id="checkout-nome"
                name="name"
                required
                minLength={3}
                autoComplete="name"
                className={checkoutFieldClass}
                value={formData.name}
                onChange={(e) => set('name', e.target.value)}
              />
            </CheckoutField>

            <CheckoutField
              id="checkout-email"
              label="E-mail"
              hint="Para onde enviamos a cobranca, a confirmacao e a nota fiscal."
            >
              <input
                id="checkout-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                aria-describedby="checkout-email-hint"
                className={checkoutFieldClass}
                value={formData.email}
                onChange={(e) => set('email', e.target.value)}
              />
            </CheckoutField>

            <CheckoutField
              id="checkout-telefone"
              label="Telefone / WhatsApp"
              hint="Usamos para falar sobre a personalizacao e a entrega."
            >
              <input
                id="checkout-telefone"
                name="phone"
                type="tel"
                required
                autoComplete="tel"
                inputMode="tel"
                aria-describedby="checkout-telefone-hint"
                className={checkoutFieldClass}
                value={formData.phone}
                onChange={(e) => set('phone', e.target.value)}
              />
            </CheckoutField>

            <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
              <CheckoutField id="checkout-tipo-documento" label="Tipo">
                <select
                  id="checkout-tipo-documento"
                  name="documentType"
                  className={checkoutFieldClass}
                  value={formData.documentType}
                  onChange={(e) => set('documentType', e.target.value === 'cnpj' ? 'cnpj' : 'cpf')}
                >
                  <option value="cpf">CPF</option>
                  <option value="cnpj">CNPJ</option>
                </select>
              </CheckoutField>

              <CheckoutField
                id="checkout-documento"
                label={isCnpj ? 'CNPJ' : 'CPF'}
                hint="Obrigatorio por lei para emitirmos a nota fiscal do pedido."
              >
                <input
                  id="checkout-documento"
                  name="document"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={isCnpj ? 18 : 14}
                  placeholder={isCnpj ? '00.000.000/0000-00' : '000.000.000-00'}
                  aria-describedby="checkout-documento-hint"
                  className={checkoutFieldClass}
                  value={formData.document}
                  onChange={(e) => set('document', e.target.value)}
                />
              </CheckoutField>
            </div>
          </fieldset>

            {/* Receber em casa ou buscar na loja. So aparece quando a loja
                oferece as duas coisas - com uma opcao so, a escolha seria um
                passo a mais sem decisao nenhuma. */}
            {retirada && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <h3 className="mb-3 text-sm font-bold uppercase tracking-widest text-gray-200">Como voce quer receber</h3>

                <div className="grid gap-2 sm:grid-cols-2">
                  {([
                    ['shipping', 'Receber em casa', 'Entrega pela transportadora'],
                    ['pickup', retirada.rotulo, 'Sem frete: voce busca na loja'],
                  ] as const).map(([valor, titulo, detalhe]) => {
                    const escolhido = formData.deliveryMethod === valor;

                    return (
                      <label
                        key={valor}
                        className={cn(
                          'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors',
                          escolhido
                            ? 'border-brand-accent/60 bg-brand-accent/10'
                            : 'border-white/10 hover:border-white/25',
                        )}
                      >
                        <input
                          type="radio"
                          name="entrega"
                          value={valor}
                          checked={escolhido}
                          onChange={() => {
                            set('deliveryMethod', valor);
                            // Trocar para retirada descarta o frete escolhido:
                            // quem busca na loja nao paga transportadora.
                            if (valor === 'pickup') set('frete', null);
                          }}
                          className="mt-1 h-4 w-4 accent-brand-accent"
                        />
                        <span className="text-sm">
                          <span className="block font-bold">{titulo}</span>
                          <span className="block text-xs text-gray-400">{detalhe}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                {formData.deliveryMethod === 'pickup' && (
                  <div className="mt-4 rounded-xl border border-brand-accent/30 bg-brand-accent/[0.07] p-4 text-sm leading-relaxed">
                    <p className="font-bold text-brand-accent">Onde retirar</p>
                    <p className="mt-1 text-gray-200">{retirada.endereco}</p>
                    {retirada.horarios && <p className="mt-1 text-gray-400">{retirada.horarios}</p>}
                    {retirada.observacao && <p className="mt-2 text-xs text-gray-400">{retirada.observacao}</p>}
                    <p className="mt-2 text-xs text-gray-400">
                      Avisamos quando o pedido estiver pronto para retirada.
                    </p>
                  </div>
                )}
              </div>
            )}

          {/* Endereco de entrega so para quem vai receber em casa. Pedir rua
              e CEP de quem disse que vai buscar na loja e pedir duas vezes a
              mesma informacao que a loja ja tem. */}
          {formData.deliveryMethod !== 'pickup' && (
          <fieldset className="space-y-4">
            <legend className="mb-4 text-lg font-bold uppercase tracking-widest">Endereco de entrega</legend>

            <CheckoutField id="checkout-endereco" label="Endereco (rua, numero, bairro)">
              <input
                id="checkout-endereco"
                name="address"
                required
                autoComplete="street-address"
                className={checkoutFieldClass}
                value={formData.address}
                onChange={(e) => set('address', e.target.value)}
              />
            </CheckoutField>

            <div className="grid grid-cols-2 gap-4">
              <CheckoutField id="checkout-cidade" label="Cidade">
                <input
                  id="checkout-cidade"
                  name="city"
                  required
                  autoComplete="address-level2"
                  className={checkoutFieldClass}
                  value={formData.city}
                  onChange={(e) => set('city', e.target.value)}
                />
              </CheckoutField>

              <CheckoutField id="checkout-cep" label="CEP">
                <input
                  id="checkout-cep"
                  name="zip"
                  required
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="00000-000"
                  className={checkoutFieldClass}
                  value={formData.zip}
                  onChange={(e) => set('zip', formatarCep(e.target.value))}
                />
              </CheckoutField>
            </div>

            {/* A cotacao aparece sozinha quando o CEP fica completo. Pedir um
                clique em "calcular" so adiciona um passo: o CEP ja esta ali. */}
            {formData.deliveryMethod !== 'pickup' && formData.zip.replace(/\D/g, '').length === 8 && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5" aria-live="polite">
                <h3 className="mb-3 text-sm font-bold uppercase tracking-widest text-gray-200">Entrega</h3>

                {cotandoFrete && <p className="text-sm text-gray-400">Calculando o frete para este CEP...</p>}

                {!cotandoFrete && erroDoFrete && <p className="text-sm text-amber-200">{erroDoFrete}</p>}

                {/* Nao e problema: e a loja dizendo que consegue um frete
                    melhor do que a cotacao automatica nesta quantidade. */}
                {!cotandoFrete && freteSobConsulta.ativo && (
                  <div className="rounded-xl border border-brand-accent/40 bg-brand-accent/10 p-4">
                    <p className="text-sm font-bold text-brand-accent">Frete sob consulta</p>
                    <p className="mt-1 text-sm leading-relaxed text-gray-300">{freteSobConsulta.recado}</p>
                  </div>
                )}

                {!cotandoFrete && opcoesDeFrete.length > 0 && (
                  <div className="space-y-2">
                    {opcoesDeFrete.map((opcao) => {
                      const escolhida = formData.frete?.id === opcao.id;

                      return (
                        <label
                          key={opcao.id}
                          className={cn(
                            'flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors',
                            escolhida
                              ? 'border-brand-accent/60 bg-brand-accent/10'
                              : 'border-white/10 hover:border-white/25',
                          )}
                        >
                          <input
                            type="radio"
                            name="frete"
                            value={opcao.id}
                            checked={escolhida}
                            onChange={() => set('frete', opcao)}
                            className="h-4 w-4 accent-brand-accent"
                          />

                          <LogoDaTransportadora opcao={opcao} />

                          <span className="flex-1 text-sm">
                            <span className="font-bold">{opcao.empresa}</span>{' '}
                            <span className="text-gray-300">{opcao.nome}</span>
                            {opcao.prazoEmDias ? (
                              <span className="block text-xs text-gray-400">{prazoEmTexto(opcao.prazoEmDias)}</span>
                            ) : null}
                          </span>

                          <span className="font-bold text-brand-accent">{moeda.format(opcao.preco)}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </fieldset>
          )}

          <fieldset className="space-y-4">
            <legend className="mb-4 text-lg font-bold uppercase tracking-widest">Pagamento</legend>

            {meiosCarregando && (
              <div className="glass rounded-2xl p-6 text-sm text-gray-400">Carregando as formas de pagamento...</div>
            )}

            {/* Sem pagamento online ligado a loja nao pode fingir que tem:
                o pedido entra do mesmo jeito e a cobranca vai por fora. */}
            {!meiosCarregando && meiosDisponiveis.length === 0 && (
              <div className="glass rounded-2xl border-brand-accent/30 bg-brand-accent/5 p-6">
                <div className="mb-2 flex items-center gap-3 text-brand-accent">
                  <CreditCard size={20} aria-hidden="true" />
                  <span className="font-bold">
                    {formasDePagamento.length > 0 ? formasDePagamento.join(' · ') : 'Combinado com a loja'}
                  </span>
                </div>
                <p className="text-sm text-gray-300">
                  Depois de confirmar, a loja entra em contato para combinar o pagamento. Nenhum dado de cartao passa
                  por esta loja.
                </p>
              </div>
            )}

            {!meiosCarregando && meiosDisponiveis.length > 0 && (
              <div className="space-y-2">
                {meiosDisponiveis.map((meio) => {
                  const escolhido = formData.meioDePagamento === meio;
                  const textos: Record<MeioDePagamento, { titulo: string; detalhe: string }> = {
                    pix: { titulo: 'PIX', detalhe: 'O codigo aparece na proxima tela. Costuma cair na hora.' },
                    boleto: { titulo: 'Boleto', detalhe: 'Vence em 5 dias. A producao comeca depois da compensacao.' },
                    cartao: { titulo: 'Cartao de credito', detalhe: 'Os dados vao direto para a operadora, nunca para esta loja.' },
                    link: { titulo: 'Pagina de pagamento', detalhe: 'Voce escolhe a forma na pagina segura da operadora.' },
                  };
                  const texto = textos[meio];

                  return (
                    <label
                      key={meio}
                      className={cn(
                        'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors',
                        escolhido ? 'border-brand-accent/60 bg-brand-accent/10' : 'border-white/10 hover:border-white/25',
                      )}
                    >
                      <input
                        type="radio"
                        name="meioDePagamento"
                        value={meio}
                        required
                        checked={escolhido}
                        onChange={() => set('meioDePagamento', meio)}
                        className="mt-1 h-4 w-4 accent-brand-accent"
                      />
                      <span className="flex-1 text-sm">
                        <span className="font-bold">{texto.titulo}</span>
                        <span className="block text-xs text-gray-400">{texto.detalhe}</span>
                      </span>
                    </label>
                  );
                })}

                <p className="pt-1 text-xs text-gray-400">
                  Voce paga na proxima tela, sem sair da loja. Nenhum dado de cartao passa por aqui.
                </p>
              </div>
            )}
          </fieldset>

          {/* Transparencia no tratamento dos dados: LGPD art. 9 */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <h3 className="mb-2 text-sm font-bold uppercase tracking-widest text-gray-200">Uso dos seus dados</h3>
            <p className="text-sm leading-relaxed text-gray-300">
              Pedimos apenas o necessario para executar a compra: identificar voce, emitir a nota fiscal, cobrar e
              entregar o pedido. Nao vendemos seus dados. Voce pode pedir acesso, correcao ou exclusao a qualquer
              momento
              {company.email ? (
                <>
                  {' '}
                  em{' '}
                  <a
                    href={`mailto:${company.email}`}
                    className="rounded underline decoration-brand-accent underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                  >
                    {company.email}
                  </a>
                </>
              ) : null}
              .
            </p>

            {/* Recado do cliente.
                Vai inteiro para o pedido no painel, onde quem produz le antes
                de comecar. Limite igual ao do servidor (500), para o campo
                nao aceitar o que seria cortado depois sem avisar. */}
            <label className="mt-6 block space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/65">
                Observacoes <span className="text-gray-400">(opcional)</span>
              </span>
              <textarea
                value={formData.observacoes}
                onChange={(e) => set('observacoes', e.target.value.slice(0, 500))}
                rows={3}
                maxLength={500}
                placeholder="Algum detalhe sobre o pedido? Cor, prazo, referencia, ponto de entrega..."
                className="w-full resize-y rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-brand-accent"
              />
              <span className="block text-right text-[11px] text-white/35">
                {formData.observacoes.length}/500
              </span>
            </label>

            <div className="mt-4 space-y-3">
              {/* Os links ficam fora do <label>: dentro dele, o clique no link
                  marcaria o checkbox e o leitor de tela perdia o nome do campo */}
              <div className="flex items-start gap-3 text-sm text-gray-200">
                <input
                  id="checkout-aceite"
                  type="checkbox"
                  required
                  aria-label="Li e aceito os Termos de Servico, a Politica de Privacidade e a Politica de Troca e Reembolso"
                  checked={formData.acceptedTerms}
                  onChange={(e) => set('acceptedTerms', e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-brand-accent"
                />
                <p id="checkout-aceite-texto">
                  <label htmlFor="checkout-aceite" className="cursor-pointer">
                    Li e aceito
                  </label>{' '}
                  os{' '}
                  <button
                    type="button"
                    onClick={() => onOpenLegal('termos')}
                    className="rounded underline decoration-brand-accent underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                  >
                    Termos de Servico
                  </button>
                  , a{' '}
                  <button
                    type="button"
                    onClick={() => onOpenLegal('privacidade')}
                    className="rounded underline decoration-brand-accent underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                  >
                    Politica de Privacidade
                  </button>{' '}
                  e a{' '}
                  <button
                    type="button"
                    onClick={() => onOpenLegal('trocas')}
                    className="rounded underline decoration-brand-accent underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                  >
                    Politica de Troca e Reembolso
                  </button>
                  . <span className="text-gray-400">(obrigatorio)</span>
                </p>
              </div>

              {/* Marketing e finalidade distinta da compra: consentimento separado e opcional */}
              <div className="flex items-start gap-3 text-sm text-gray-200">
                <input
                  id="checkout-marketing"
                  type="checkbox"
                  checked={formData.marketingOptIn}
                  onChange={(e) => set('marketingOptIn', e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-brand-accent"
                />
                <label htmlFor="checkout-marketing" className="cursor-pointer">
                  Quero receber novidades e promocoes por e-mail ou WhatsApp.{' '}
                  <span className="text-gray-400">(opcional, pode cancelar quando quiser)</span>
                </label>
              </div>

              {/* Lembrete do carrinho: finalidade distinta da propaganda, e
                  por isso tem aceite proprio. A frase diz exatamente o que
                  vai acontecer - "podemos te chamar" sem explicar por que e
                  o tipo de consentimento que nao vale nada. */}
              <div className="flex items-start gap-3 text-sm text-gray-200">
                <input
                  id="checkout-lembrete"
                  type="checkbox"
                  checked={formData.reminderConsent}
                  onChange={(e) => set('reminderConsent', e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-brand-accent"
                />
                <label htmlFor="checkout-lembrete" className="cursor-pointer">
                  Se eu nao concluir agora, podem me mandar uma mensagem no WhatsApp lembrando do carrinho.{' '}
                  <span className="text-gray-400">(uma unica mensagem)</span>
                </label>
              </div>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200"
            >
              {error}
            </p>
          )}

          <Button type="submit" className="h-14 w-full" disabled={submitting}>
            {submitting ? 'Enviando pedido...' : 'Confirmar pedido'}
          </Button>
        </form>

        <div className="space-y-6">
          <div className="glass sticky top-32 rounded-[2rem] p-8">
            <h2 className="mb-6 text-lg font-bold uppercase tracking-widest">Resumo do pedido</h2>

            {/* Ultimo momento em que o prazo ainda e informacao, e nao
                reclamacao: depois daqui o pedido esta fechado. */}
            {temItemPersonalizado && (
              <div className="mb-6">
                <PrazoDePersonalizacao dias={prazoDePersonalizacao} compacto />
              </div>
            )}
            <ul className="mb-6 max-h-[300px] space-y-4 overflow-y-auto">
              {items.map((item, idx) => (
                <li key={idx} className="flex justify-between text-sm">
                  <span className="text-gray-300">
                    {item.quantity}x {item.name}
                  </span>
                  <span className="font-bold">{moeda.format(itemTotal(item))}</span>
                </li>
              ))}
            </ul>
            <div className="space-y-2 border-t border-white/10 pt-6">
              <div className="flex justify-between text-sm text-gray-300">
                <span>Produtos</span>
                <span className="font-bold">{moeda.format(produtos)}</span>
              </div>

              {/* Linha propria: o cliente tem de ver o que esta pagando
                  pela gravacao antes de confirmar, e nao so um total maior
                  do que ele esperava. */}
              {cobrariaGravacao > 0 && (
                <div className="flex justify-between text-sm text-gray-300">
                  <span>Personalização</span>
                  {gravacaoIsentada ? (
                    <span className="font-bold text-emerald-300">
                      <span className="mr-2 font-normal text-gray-500 line-through">
                        {moeda.format(cobrariaGravacao)}
                      </span>
                      grátis
                    </span>
                  ) : (
                    <span className="font-bold">{moeda.format(gravacoes)}</span>
                  )}
                </div>
              )}

              <div className="flex justify-between text-sm text-gray-300">
                <span>Frete</span>
                <span className="font-bold text-brand-accent">
                  {formData.deliveryMethod === 'pickup'
                    ? 'Retirada na loja'
                    : freteSobConsulta.ativo
                    ? 'Sob consulta'
                    : formData.frete
                    ? moeda.format(formData.frete.preco)
                    : cotandoFrete
                      ? 'Calculando...'
                      : 'Informe o CEP'}
                </span>
              </div>
              {formData.frete && (
                <p className="text-xs text-gray-400">
                  {formData.frete.empresa} {formData.frete.nome} {prazoEmTexto(formData.frete.prazoEmDias)}
                </p>
              )}
              <div className="flex justify-between pt-2 text-2xl font-bold">
                <span>Total</span>
                <span className="text-brand-accent">{moeda.format(total)}</span>
              </div>
              <p className="pt-2 text-xs text-gray-400">
                Este e o valor final, frete incluido. Nada e cobrado alem do que esta aqui.
              </p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
};

/** Botao de copiar com resposta visivel: sem ela ninguem sabe se copiou. */
function BotaoCopiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (!copiado) return;
    const t = window.setTimeout(() => setCopiado(false), 2500);
    return () => window.clearTimeout(t);
  }, [copiado]);

  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          ?.writeText(texto)
          .then(() => setCopiado(true))
          .catch(() => undefined);
      }}
      className="rounded-xl border border-brand-accent/50 bg-brand-accent/10 px-4 py-2 text-sm font-bold text-brand-accent transition-colors hover:bg-brand-accent/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
    >
      {copiado ? 'Copiado!' : rotulo}
    </button>
  );
}

/**
 * Pagamento com cartao de credito, pelo Silent Order Post da Cielo.
 *
 * O numero do cartao NUNCA passa pelo servidor da loja. O script da propria
 * Cielo le os campos aqui no navegador, manda os dados direto para eles e
 * devolve um token de uso unico; so esse token volta para o nosso lado, que
 * autoriza a venda com ele. E por isso que a loja nao entra no escopo pesado
 * do PCI-DSS - e por isso que os campos nao tem `value` controlado pelo
 * React: quem le o conteudo deles e o script da Cielo, nao nos.
 *
 * As classes bp-sop-* sao o contrato com esse script: e por elas que ele
 * encontra cada campo. O CVV leva as duas grafias porque a documentacao da
 * Cielo e o exemplo oficial deles discordam de qual e a certa.
 */
function CartaoDeCredito({
  reference,
  phone,
  total,
  onPago,
}: {
  reference: string;
  phone: string;
  total: number;
  onPago: () => void;
}) {
  const [sessao, setSessao] = useState<{ accessToken: string; ambiente: string; script: string } | null>(null);
  const [erro, setErro] = useState('');
  const [avisos, setAvisos] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [parcelas, setParcelas] = useState(1);
  const [carregando, setCarregando] = useState(true);

  // Em quantas vezes da para dividir sem cair abaixo do minimo que vale a
  // pena cobrar. Parcela de cinco reais e tarifa maior que a parcela.
  const maximoDeParcelas = Math.max(1, Math.min(12, Math.floor(total / 20)));

  useEffect(() => {
    let vivo = true;

    fetch('/pagamento/cartao/sessao', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference, phone }),
    })
      .then(async (res) => {
        const dados = await res.json().catch(() => ({}));
        if (!vivo) return;

        if (!res.ok) {
          setErro(dados.message || 'Nao foi possivel abrir o pagamento com cartao.');
          return;
        }

        // O script e carregado so agora e so uma vez: antes disso nao ha o
        // que tokenizar, e duas copias registram o mesmo handler duas vezes.
        if (!document.querySelector(`script[src="${dados.script}"]`)) {
          const tag = document.createElement('script');
          tag.src = dados.script;
          tag.async = true;
          tag.onerror = () => setErro('Nao foi possivel carregar o formulario seguro de cartao.');
          document.body.appendChild(tag);
        }

        setSessao(dados);
      })
      .catch(() => {
        if (vivo) setErro('Falha de conexao ao abrir o pagamento com cartao.');
      })
      .finally(() => {
        if (vivo) setCarregando(false);
      });

    return () => {
      vivo = false;
    };
  }, [reference, phone]);

  const cobrar = (paymentToken: string, bandeira: string) => {
    fetch('/pagamento/cartao', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference, phone, paymentToken, parcelas, bandeira }),
    })
      .then(async (res) => {
        const dados = await res.json().catch(() => ({}));

        if (res.ok && (dados.cobranca?.situacao === 'paid' || dados.jaPago)) {
          onPago();
          return;
        }

        // Recusa do emissor nao e erro da loja: o cliente tenta outro cartao
        // na mesma tela, sem refazer o pedido.
        setErro(dados.message || 'O cartao foi recusado. Tente outro.');
        setEnviando(false);
      })
      .catch(() => {
        setErro('Falha de conexao ao cobrar o cartao.');
        setEnviando(false);
      });
  };

  const enviar = () => {
    const sop = (window as unknown as { bpSop_silentOrderPost?: (opcoes: unknown) => void })
      .bpSop_silentOrderPost;

    if (!sessao || typeof sop !== 'function') {
      setErro('O formulario seguro ainda esta carregando. Tente de novo em instantes.');
      return;
    }

    setErro('');
    setAvisos([]);
    setEnviando(true);

    sop({
      accessToken: sessao.accessToken,
      environment: sessao.ambiente,
      language: 'PT',
      enableBinQuery: true,
      cvvRequired: true,
      cvvrequired: true,
      onSuccess: (resposta: { PaymentToken?: string; Brand?: string }) => {
        if (!resposta?.PaymentToken) {
          setErro('Nao foi possivel validar o cartao. Confira os dados.');
          setEnviando(false);
          return;
        }

        cobrar(resposta.PaymentToken, resposta.Brand || '');
      },
      onError: (resposta: { Code?: string; Message?: string }) => {
        setErro(resposta?.Message || 'Nao foi possivel validar o cartao. Confira os dados.');
        setEnviando(false);
      },
      onInvalid: (invalidos: Array<{ Field?: string; Message?: string }>) => {
        setAvisos((invalidos || []).map((item) => item?.Message || '').filter(Boolean));
        setEnviando(false);
      },
    });
  };

  if (carregando) {
    return <div className="glass rounded-2xl p-6 text-center text-sm text-gray-300">Abrindo o pagamento seguro...</div>;
  }

  const campo =
    'w-full rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-white placeholder:text-white/30 focus:border-brand-accent/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent';

  return (
    <div className="glass rounded-2xl p-6 text-left">
      <p className="mb-4 text-sm font-bold uppercase tracking-widest text-brand-accent">Cartao de credito</p>

      <div className="space-y-3">
        <div>
          <label htmlFor="cartao-nome" className="mb-1 block text-xs uppercase tracking-widest text-gray-400">
            Nome impresso no cartao
          </label>
          <input id="cartao-nome" className={`${campo} bp-sop-cardholdername`} autoComplete="cc-name" />
        </div>

        <div>
          <label htmlFor="cartao-numero" className="mb-1 block text-xs uppercase tracking-widest text-gray-400">
            Numero do cartao
          </label>
          <input
            id="cartao-numero"
            inputMode="numeric"
            autoComplete="cc-number"
            className={`${campo} bp-sop-cardnumber`}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="cartao-validade" className="mb-1 block text-xs uppercase tracking-widest text-gray-400">
              Validade (MM/AAAA)
            </label>
            <input
              id="cartao-validade"
              placeholder="12/2030"
              inputMode="numeric"
              autoComplete="cc-exp"
              className={`${campo} bp-sop-cardexpirationdate`}
            />
          </div>
          <div>
            <label htmlFor="cartao-cvv" className="mb-1 block text-xs uppercase tracking-widest text-gray-400">
              Codigo de seguranca
            </label>
            <input
              id="cartao-cvv"
              inputMode="numeric"
              autoComplete="cc-csc"
              className={`${campo} bp-sop-cardcvv bp-sop-cardcvvc`}
            />
          </div>
        </div>

        {/* O script le o tipo por aqui. Fica escondido: nao e escolha do
            cliente, a loja so aceita credito. */}
        <input type="hidden" className="bp-sop-cardtype" value="CreditCard" readOnly />

        {maximoDeParcelas > 1 && (
          <div>
            <label htmlFor="cartao-parcelas" className="mb-1 block text-xs uppercase tracking-widest text-gray-400">
              Parcelas
            </label>
            <select
              id="cartao-parcelas"
              className={campo}
              value={parcelas}
              onChange={(e) => setParcelas(Number(e.target.value))}
            >
              {Array.from({ length: maximoDeParcelas }, (_, i) => i + 1).map((vezes) => (
                <option key={vezes} value={vezes}>
                  {vezes}x de {moeda.format(total / vezes)} sem juros
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {avisos.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm text-amber-200">
          {avisos.map((aviso) => (
            <li key={aviso}>{aviso}</li>
          ))}
        </ul>
      )}

      {erro && (
        <p role="alert" className="mt-4 text-sm text-amber-200">
          {erro}
        </p>
      )}

      <button
        type="button"
        onClick={enviar}
        disabled={enviando}
        className="mt-5 w-full rounded-xl bg-brand-accent px-5 py-3 font-bold text-[#001529] transition-opacity hover:opacity-90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
      >
        {enviando ? 'Processando...' : `Pagar ${moeda.format(total)}`}
      </button>

      <p className="mt-3 text-xs text-gray-400">
        Os dados do cartao vao direto para a operadora, em conexao propria. Esta loja nao os recebe nem os guarda.
      </p>
    </div>
  );
}

/**
 * Tela de pagamento do pedido.
 *
 * Ate aqui a loja registrava o pedido e prometia um link por e-mail. Quem
 * saiu do site sem pagar em boa parte nao volta, entao a cobranca passa a
 * nascer no mesmo instante e o cliente paga sem sair da pagina.
 *
 * O pedido ja esta gravado antes desta tela abrir, de proposito: se o
 * provedor estiver fora do ar, a venda nao se perde - ela aparece no painel
 * sem cobranca, e a loja combina o pagamento por fora.
 *
 * A cobranca e gerada UMA vez. Recarregar devolve a mesma, porque o servidor
 * guarda o que foi criado; duas chamadas nao viram dois boletos.
 */
function PagamentoDoPedido({
  reference,
  phone,
  meio,
  total,
  onPago,
}: {
  reference: string;
  phone: string;
  meio: MeioDePagamento;
  total: number;
  onPago: () => void;
}) {
  const [cobranca, setCobranca] = useState<CobrancaNaTela | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(meio !== 'cartao');
  const [cartaoPago, setCartaoPago] = useState(false);

  const pago = cobranca?.situacao === 'paid' || cartaoPago;

  const marcarCartaoPago = useCallback(() => setCartaoPago(true), []);

  // Gera a cobranca uma vez, ao abrir a tela. O cartao nao passa por aqui:
  // nele a cobranca so existe depois que o cliente digita o cartao, e quem
  // conduz isso e o CartaoDeCredito.
  useEffect(() => {
    if (meio === 'cartao') return;

    let vivo = true;

    fetch('/pagamento/cobrar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference, phone, meio }),
    })
      .then(async (res) => {
        const dados = await res.json().catch(() => ({}));
        if (!vivo) return;

        if (!res.ok) {
          setErro(dados.message || 'Nao foi possivel gerar a cobranca.');
          return;
        }

        setCobranca(dados.cobranca || null);
      })
      .catch(() => {
        if (vivo) setErro('Falha de conexao ao gerar a cobranca.');
      })
      .finally(() => {
        if (vivo) setCarregando(false);
      });

    return () => {
      vivo = false;
    };
  }, [reference, phone, meio]);

  // Enquanto nao pagou, pergunta de tempos em tempos. O PIX costuma cair em
  // segundos e o cliente esta olhando a tela: esperar o e-mail seria pior.
  // Para sozinho depois de meia hora - passou disso, ninguem esta mais ali.
  useEffect(() => {
    if (!cobranca || pago || meio === 'cartao') return;

    const comecou = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - comecou > 30 * 60 * 1000) {
        window.clearInterval(timer);
        return;
      }

      fetch(`/pagamento/situacao?reference=${encodeURIComponent(reference)}&phone=${encodeURIComponent(phone)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((dados) => {
          if (dados?.cobranca) setCobranca(dados.cobranca);
        })
        .catch(() => undefined);
    }, 6000);

    return () => window.clearInterval(timer);
  }, [cobranca, pago, reference, phone, meio]);

  useEffect(() => {
    if (pago) onPago();
  }, [pago, onPago]);

  if (pago) {
    return (
      <div className="rounded-2xl border border-emerald-400/40 bg-emerald-400/10 p-6 text-center">
        <CheckCircle2 size={40} className="mx-auto mb-3 text-emerald-300" aria-hidden="true" />
        <p className="text-lg font-bold text-emerald-200">Pagamento confirmado</p>
        <p className="mt-1 text-sm text-gray-200">Ja estamos preparando seu pedido.</p>
      </div>
    );
  }

  if (meio === 'cartao') {
    return <CartaoDeCredito reference={reference} phone={phone} total={total} onPago={marcarCartaoPago} />;
  }

  if (carregando) {
    return (
      <div className="glass rounded-2xl p-6 text-center text-sm text-gray-300">Gerando a cobranca...</div>
    );
  }

  if (erro) {
    return (
      <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-6 text-left">
        <p className="text-sm font-bold text-amber-200">Pagamento online indisponivel</p>
        <p className="mt-1 text-sm leading-relaxed text-gray-200">{erro}</p>
        <p className="mt-2 text-sm leading-relaxed text-gray-300">
          Seu pedido <span className="font-mono font-bold text-brand-accent">{reference}</span> esta registrado. A loja
          entra em contato para combinar o pagamento.
        </p>
      </div>
    );
  }

  if (!cobranca) return null;

  return (
    <div className="glass rounded-2xl p-6 text-left">
      {/* Mantem o leitor de tela a par: a confirmacao chega sozinha, sem
          recarregar, e sem aviso ela passaria em silencio. */}
      <p aria-live="polite" className="sr-only">
        Aguardando a confirmacao do pagamento.
      </p>

      {cobranca.meio === 'pix' && (
        <div className="space-y-4">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-accent">Pague com PIX</p>

          {cobranca.qrCodeBase64 && (
            <img
              src={`data:image/png;base64,${cobranca.qrCodeBase64}`}
              alt="QR Code do PIX para pagamento"
              className="mx-auto h-56 w-56 rounded-xl bg-white p-2"
            />
          )}

          <div>
            <p className="mb-2 text-xs uppercase tracking-widest text-gray-400">Ou use o copia-e-cola</p>
            <p className="break-all rounded-xl border border-white/10 bg-white/[0.03] p-3 font-mono text-xs text-gray-300">
              {cobranca.copiaECola}
            </p>
          </div>

          <BotaoCopiar texto={cobranca.copiaECola} rotulo="Copiar codigo PIX" />

          <p className="text-xs text-gray-400">
            Assim que o banco confirmar, esta tela muda sozinha. Pode deixar aberta.
          </p>
        </div>
      )}

      {cobranca.meio === 'boleto' && (
        <div className="space-y-4">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-accent">Boleto gerado</p>

          {cobranca.linhaDigitavel && (
            <div>
              <p className="mb-2 text-xs uppercase tracking-widest text-gray-400">Linha digitavel</p>
              <p className="break-all rounded-xl border border-white/10 bg-white/[0.03] p-3 font-mono text-sm text-gray-200">
                {cobranca.linhaDigitavel}
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            {cobranca.linhaDigitavel && <BotaoCopiar texto={cobranca.linhaDigitavel} rotulo="Copiar linha digitavel" />}
            {cobranca.url && (
              <a
                href={cobranca.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl bg-brand-accent px-4 py-2 text-sm font-bold text-[#001529] transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
              >
                Abrir o boleto
              </a>
            )}
          </div>

          {cobranca.vence && (
            <p className="text-xs text-gray-400">
              Vence em {new Date(cobranca.vence).toLocaleDateString('pt-BR')}. A producao comeca depois da compensacao,
              que leva ate tres dias uteis.
            </p>
          )}
        </div>
      )}

      {cobranca.meio === 'link' && (
        <div className="space-y-4">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-accent">Finalize o pagamento</p>
          <p className="text-sm text-gray-300">
            O pagamento acontece na pagina segura da operadora, onde voce escolhe a forma.
          </p>
          {cobranca.url && (
            <a
              href={cobranca.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block rounded-xl bg-brand-accent px-5 py-3 text-sm font-bold text-[#001529] transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
            >
              Ir para o pagamento
            </a>
          )}
          <p className="text-xs text-gray-400">Depois de pagar, esta tela se atualiza sozinha.</p>
        </div>
      )}
    </div>
  );
}

// --- Pedido confirmado ---

const PedidoConfirmado = ({
  pedido,
  company,
  onVoltar,
}: {
  pedido: {
    reference: string;
    total: number;
    phone: string;
    meio: MeioDePagamento | '';
    itens: { id: string; quantity: number; price: number }[];
  };
  company: CompanyLegal;
  onVoltar: () => void;
}) => {
  const [pago, setPago] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  // Estavel: o PagamentoDoPedido chama isto de dentro de um efeito, e uma
  // funcao nova a cada render faria o efeito rodar em loop.
  //
  // O evento de compra sai daqui, e so uma vez: quem avisa o efeito la dentro
  // pode chamar de novo a cada mudanca de dependencia, e venda contada duas
  // vezes estraga o custo por conversao da campanha. O `eventID` e a
  // referencia do pedido, igual ao que o servidor manda pela Conversions API
  // - e assim que a Meta entende que os dois avisos sao a mesma venda.
  const jaAvisouACompra = React.useRef(false);

  const marcarPago = useCallback(() => {
    setPago(true);

    if (jaAvisouACompra.current) return;
    jaAvisouACompra.current = true;

    rastrear(
      'Purchase',
      {
        currency: 'BRL',
        value: pedido.total,
        ...conteudoDoPixel(pedido.itens || []),
      },
      pedido.reference
    );
  }, [pedido.total, pedido.itens, pedido.reference]);

  return (
    <main id="conteudo" className="container mx-auto min-h-screen max-w-2xl px-6 pb-20 pt-32">
      <div className="glass rounded-[2rem] p-8 text-center md:p-12">
        <CheckCircle2 size={56} className="mx-auto mb-6 text-brand-accent" aria-hidden="true" />

        <h1 className="text-3xl font-bold md:text-4xl">{pago ? 'Pedido confirmado' : 'Pedido registrado'}</h1>
        <p className="mt-4 leading-relaxed text-gray-300">
          {pago
            ? 'Pagamento confirmado e pedido em producao. A nota fiscal chega por e-mail.'
            : pedido.meio
            ? 'Falta so o pagamento, logo abaixo. A nota fiscal chega por e-mail depois da confirmacao.'
            : 'Recebemos seu pedido. A loja entra em contato para combinar o pagamento. A nota fiscal chega por e-mail depois da confirmacao.'}
        </p>

        {/* O pagamento vem antes dos dados do pedido: e o que falta fazer. */}
        {pedido.meio && (
          <div className="mt-8">
            <PagamentoDoPedido
              reference={pedido.reference}
              phone={pedido.phone}
              meio={pedido.meio}
              total={pedido.total}
              onPago={marcarPago}
            />
          </div>
        )}

        <dl className="mt-8 space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-left">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-sm text-gray-400">Codigo do pedido</dt>
            <dd className="font-mono text-lg font-bold text-brand-accent">{pedido.reference}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-sm text-gray-400">Total dos produtos</dt>
            <dd className="font-bold">{moeda.format(pedido.total)}</dd>
          </div>
        </dl>

        <p className="mt-6 text-sm text-gray-400">
          Guarde o codigo acima: ele identifica seu pedido no atendimento.
        </p>

        {company.email && (
          <p className="mt-2 text-sm text-gray-400">
            Duvidas?{' '}
            <a
              href={`mailto:${company.email}`}
              className="rounded underline decoration-brand-accent underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
            >
              {company.email}
            </a>
          </p>
        )}

        <Button className="mt-8 h-12 w-full sm:w-auto" onClick={onVoltar}>
          Voltar para a loja
        </Button>
      </div>
    </main>
  );
};

// --- Pagina nao encontrada (404) ---

const PaginaNaoEncontrada = ({
  company,
  produtos,
  onIrParaLoja,
  onVerProduto,
  onOpenLegal,
}: {
  company: CompanyLegal;
  produtos: Product[];
  onIrParaLoja: () => void;
  onVerProduto: (p: Product) => void;
  onOpenLegal: (page: LegalPageKey) => void;
}) => {
  // O endereco digitado some da barra depois que o visitante sai daqui,
  // entao guardamos o que ele tentou abrir
  const [tentado] = useState(() => {
    try {
      return window.location.pathname + window.location.search;
    } catch {
      return '';
    }
  });

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  const sugestoes = produtos.slice(0, 3);

  return (
    <main id="conteudo" className="container mx-auto min-h-screen max-w-4xl px-6 pb-20 pt-32">
      <div className="text-center">
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-brand-accent">Erro 404</p>

        <h1 className="mt-4 text-4xl font-bold md:text-5xl">Esta página não existe</h1>

        <p className="mx-auto mt-6 max-w-xl leading-relaxed text-gray-300">
          O endereço pode ter mudado, ou o link que te trouxe aqui está incompleto. Nada se perdeu: seu carrinho
          continua guardado.
        </p>

        {tentado && tentado !== '/' && (
          <p className="mt-4 text-sm text-gray-400">
            Você tentou abrir <span className="break-all font-mono text-gray-300">{tentado}</span>
          </p>
        )}

        <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button className="h-12 w-full sm:w-auto" onClick={onIrParaLoja}>
            Ir para a loja <ArrowRight size={18} aria-hidden="true" />
          </Button>

          {company.phone && (
            <a
              href={`https://wa.me/55${String(company.phone).replace(/\D/g, '')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 w-full items-center justify-center rounded-xl border border-white/15 px-6 text-xs font-bold uppercase tracking-widest text-gray-200 transition hover:border-brand-accent hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent sm:w-auto"
            >
              Falar no WhatsApp
            </a>
          )}
        </div>
      </div>

      {sugestoes.length > 0 && (
        <section className="mt-20">
          <h2 className="mb-8 text-center text-sm font-bold uppercase tracking-widest text-gray-300">
            Talvez você procurasse por isto
          </h2>

          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {sugestoes.map((p) => (
              <ProductCard key={p.id} product={p} onSelect={onVerProduto} />
            ))}
          </div>
        </section>
      )}

      <div className="mt-20 border-t border-white/10 pt-8 text-center text-sm text-gray-400">
        <p>
          Precisa de ajuda?{' '}
          {company.email ? (
            <a
              href={`mailto:${company.email}`}
              className="rounded underline decoration-brand-accent underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
            >
              {company.email}
            </a>
          ) : (
            'fale com o nosso atendimento'
          )}
          .
        </p>

        <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2">
          {(Object.keys(legalPageTitles) as LegalPageKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => onOpenLegal(key)}
              className="rounded text-xs text-gray-400 underline decoration-white/20 underline-offset-2 transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
            >
              {legalPageTitles[key]}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
};

// --- Footer ---

// --- Consentimento de cookies ---

const CookieBanner = ({
  onDecide,
  onOpenPolicy,
}: {
  onDecide: (choice: { analytics: boolean; marketing: boolean }) => void;
  onOpenPolicy: (page: LegalPageKey) => void;
}) => {
  const [showDetails, setShowDetails] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="cookie-title"
      className="fixed inset-x-0 bottom-0 z-[200] border-t border-brand-accent/30 bg-[#001018] p-4 shadow-2xl sm:p-6"
    >
      <div className="container mx-auto max-w-4xl">
        <h2 id="cookie-title" className="text-base font-bold text-white">
          Sua privacidade
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-gray-300">
          Usamos cookies necessários para a loja funcionar. Cookies de análise e de marketing só são ativados se
          você autorizar.{' '}
          <button
            type="button"
            onClick={() => onOpenPolicy('cookies')}
            className="rounded underline decoration-brand-accent underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
          >
            Ler a Política de Cookies
          </button>
        </p>

        {showDetails && (
          <fieldset className="mt-4 space-y-3 rounded-xl border border-white/10 p-4">
            <legend className="px-2 text-xs font-bold uppercase tracking-widest text-gray-300">
              Escolha o que autoriza
            </legend>

            <label className="flex items-start gap-3 text-sm text-gray-300">
              <input type="checkbox" checked disabled className="mt-1 h-4 w-4 accent-brand-accent" />
              <span>
                <strong className="text-white">Necessários</strong> — mantêm o carrinho e a sua escolha de cookies.
                Sempre ativos.
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 text-sm text-gray-300">
              <input
                type="checkbox"
                checked={analytics}
                onChange={(event) => setAnalytics(event.target.checked)}
                className="mt-1 h-4 w-4 accent-brand-accent"
              />
              <span>
                <strong className="text-white">Análise</strong> — medem o uso das páginas, de forma agregada.
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 text-sm text-gray-300">
              <input
                type="checkbox"
                checked={marketing}
                onChange={(event) => setMarketing(event.target.checked)}
                className="mt-1 h-4 w-4 accent-brand-accent"
              />
              <span>
                <strong className="text-white">Marketing</strong> — medem anúncios e podem compartilhar dados com
                plataformas de terceiros.
              </span>
            </label>
          </fieldset>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
          {/* Recusar precisa ser tao facil quanto aceitar */}
          <Button
            variant="outline"
            className="h-11 w-full sm:w-auto"
            onClick={() => onDecide({ analytics: false, marketing: false })}
          >
            Recusar todos
          </Button>

          {showDetails ? (
            <Button className="h-11 w-full sm:w-auto" onClick={() => onDecide({ analytics, marketing })}>
              Salvar escolha
            </Button>
          ) : (
            <Button variant="outline" className="h-11 w-full sm:w-auto" onClick={() => setShowDetails(true)}>
              Personalizar
            </Button>
          )}

          <Button
            className="h-11 w-full sm:w-auto"
            onClick={() => onDecide({ analytics: true, marketing: true })}
          >
            Aceitar todos
          </Button>
        </div>
      </div>
    </div>
  );
};

// --- Paginas legais ---

const LegalPage = ({
  page,
  company,
  onNavigate,
}: {
  page: LegalPageKey;
  company: CompanyLegal;
  onNavigate: (destino: LegalPageKey | null) => void;
}) => {
  const doc = legalDocuments[page](company);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [page]);

  return (
    <main id="conteudo" className="min-h-screen pt-32 pb-20">
      <div className="container mx-auto max-w-3xl px-6">
        <Button variant="ghost" className="mb-8 h-11 px-4" onClick={() => onNavigate(null)}>
          <ChevronLeft size={18} aria-hidden="true" /> Voltar para a loja
        </Button>

        <h1 className="text-3xl font-bold md:text-4xl">{doc.title}</h1>
        <p className="mt-2 text-sm text-gray-400">Última atualização: {doc.updatedAt}</p>
        <p className="mt-6 leading-relaxed text-gray-300">{doc.intro}</p>

        <div className="mt-10 space-y-10">
          {doc.sections.map((section) => (
            <section key={section.heading || section.paragraphs[0]}>
              {section.heading && <h2 className="mb-3 text-xl font-bold text-white">{section.heading}</h2>}

              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="mb-3 leading-relaxed text-gray-300">
                  {paragraph}
                </p>
              ))}

              {section.list && (
                <ul className="mt-3 space-y-2">
                  {section.list.map((item) => (
                    <li key={item} className="flex gap-3 leading-relaxed text-gray-300">
                      <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-accent" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <div className="mt-12 border-t border-white/10 pt-6">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-widest text-gray-300">Outros documentos</h2>
          <div className="flex flex-wrap gap-3">
            {(Object.keys(legalPageTitles) as LegalPageKey[])
              .filter((key) => key !== page)
              .map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onNavigate(key)}
                  className="rounded-lg border border-white/15 px-3 py-2 text-xs font-bold text-gray-300 transition hover:border-brand-accent hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                >
                  {legalPageTitles[key]}
                </button>
              ))}
          </div>
        </div>
      </div>
    </main>
  );
};

const Footer = ({
  company,
  onOpenLegal,
  onReviewCookies,
}: {
  company: CompanyLegal;
  onOpenLegal: (page: LegalPageKey) => void;
  onReviewCookies: () => void;
}) => {
  const endereco = formatAddress(company);

  return (
    <footer className="border-t border-white/10 pb-10 pt-20">
      <div className="container mx-auto px-6">
        <div className="mb-16 grid gap-12 md:grid-cols-4">
          <div className="col-span-1 md:col-span-2">
            <img
              src={companyLogo}
              width={328}
              height={324}
              alt={`Logotipo da ${company.tradeName || 'JD Personalizacoes'}`}
              className="mb-6 h-24 w-auto object-contain"
            />
            <p className="mb-8 max-w-sm text-gray-300">
              Brindes e produtos personalizados, produzidos sob medida para o seu nome, a sua marca ou a sua história.
            </p>
          </div>

          <nav aria-label="Documentos e políticas">
            <h2 className="mb-6 text-sm font-bold uppercase tracking-widest">Documentos</h2>
            <ul className="space-y-4 text-sm text-gray-300">
              {(Object.keys(legalPageTitles) as LegalPageKey[]).map((key) => (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => onOpenLegal(key)}
                    className="rounded text-left transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                  >
                    {legalPageTitles[key]}
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={onReviewCookies}
                  className="rounded text-left transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                >
                  Preferências de cookies
                </button>
              </li>
            </ul>
          </nav>

          <div>
            <h2 className="mb-6 text-sm font-bold uppercase tracking-widest">Atendimento</h2>
            <ul className="space-y-4 text-sm text-gray-300">
              {company.email && (
                <li>
                  <a
                    href={`mailto:${company.email}`}
                    className="rounded transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                  >
                    {company.email}
                  </a>
                </li>
              )}
              {company.phone && (
                <li>
                  <a
                    href={`tel:+55${String(company.phone).replace(/\D/g, '')}`}
                    className="rounded transition hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                  >
                    {formatPhone(company.phone)}
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* Identificacao do fornecedor: obrigatoria no comercio eletronico
            (Decreto 7.962/2013, art. 2o, I) */}
        <div className="border-t border-white/5 pt-8 text-xs leading-relaxed text-gray-400">
          {/* O CNPJ sai sozinho quando a razao social nao estiver preenchida:
              os gateways de pagamento cobram o CNPJ visivel na loja. */}
          {(company.legalName || company.cnpj) && (
            <p>
              {company.legalName && <span className="text-gray-300">{company.legalName}</span>}
              {company.cnpj && (
                <span>
                  {company.legalName ? ' — ' : ''}CNPJ {formatCnpj(company.cnpj)}
                </span>
              )}
            </p>
          )}
          {endereco && <p className="mt-1">{endereco}</p>}
          <p className="mt-4 text-[11px] uppercase tracking-widest text-gray-300">
            © {new Date().getFullYear()} {company.tradeName || company.legalName || 'JD Personalizacoes'}. Todos os
            direitos reservados.
          </p>
        </div>
      </div>
    </footer>
  );
};

/**
 * Faixa de indicacoes abaixo do produto.
 *
 * Quem chegou ate aqui ja se interessou por alguma coisa; mostrar o que
 * combina e o momento em que a loja ainda tem a atencao dela. As indicacoes
 * sao escolhidas a mao no cadastro - quem conhece a loja sabe que bomba
 * combina com qual cuia melhor do que qualquer regra por categoria.
 */
function ProdutosRelacionados({
  produto,
  onAbrir,
}: {
  produto: Product;
  onAbrir: (slug: string) => void;
}) {
  const indicados = (produto.related || []).filter((item) => item && item.slug);

  if (indicados.length === 0) return null;

  return (
    <section className="mx-auto max-w-7xl px-6 pb-24">
      <h2 className="mb-2 text-2xl font-bold md:text-3xl">Voce tambem pode gostar</h2>
      <p className="mb-8 text-sm text-gray-400">Combina com o que voce esta vendo.</p>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {indicados.map((indicado) => {
          const promocional =
            indicado.promotionalPrice !== null && indicado.promotionalPrice !== undefined
              ? Number(indicado.promotionalPrice)
              : null;
          const valor = promocional !== null && promocional < Number(indicado.price) ? promocional : Number(indicado.price);

          return (
            <button
              key={indicado.slug}
              type="button"
              onClick={() => onAbrir(indicado.slug)}
              className="glass group overflow-hidden rounded-2xl text-left transition-all hover:border-brand-accent/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
            >
              <div className="aspect-square overflow-hidden bg-white/5">
                {indicado.image ? (
                  <Imagem
                    src={indicado.image}
                    larguras={[320, 640]}
                    sizes="(min-width: 1024px) 25vw, 50vw"
                    alt={indicado.name}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[10px] font-bold uppercase tracking-widest text-white/25">
                    Foto em breve
                  </div>
                )}
              </div>

              <div className="p-4">
                {/* Altura fixa, e nao line-clamp: no Safari do iPhone a caixa
                    do line-clamp guarda a altura do texto inteiro e os cartoes
                    da linha saem de tamanhos diferentes. */}
                <p className="h-[2lh] overflow-hidden text-sm font-bold leading-snug">{indicado.name}</p>
                <p className="mt-2 inline-flex items-baseline gap-2 font-bold text-brand-accent">
                  {valor < Number(indicado.price) && (
                    <span className="text-[0.7em] font-medium text-white/45 line-through">
                      <span className="sr-only">De </span>
                      {moeda.format(Number(indicado.price))}
                    </span>
                  )}
                  {moeda.format(valor)}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Aviso de promocao na abertura da loja.
 *
 * Interrompe quem acabou de chegar, entao tem regra para nao irritar:
 * espera a loja desenhar antes de aparecer, fecha pelo X, pelo fundo e
 * pelo Esc, e nao volta pelos dias que o lojista escolheu. Quem fechou uma
 * campanha ainda ve a proxima, porque a marca guardada leva a versao do
 * aviso junto.
 */
function AvisoDePromocaoModal({
  aviso,
  aoAbrirDestino,
}: {
  aviso: AvisoDePromocao | null;
  aoAbrirDestino: (slug: string) => void;
}) {
  const [aberto, setAberto] = useState(false);

  const chave = aviso ? `jd_aviso_${aviso.versao}` : '';

  useEffect(() => {
    if (!aviso) return;

    let guardado = null as string | null;
    try {
      guardado = localStorage.getItem(chave);
    } catch {
      // Navegador sem armazenamento: mostra, e nao volta nesta visita.
    }

    if (guardado && Number(guardado) > Date.now()) return;

    // Um instante depois da loja desenhar. Abrir junto com a pagina pega o
    // visitante antes de ele ver onde caiu.
    const relogio = window.setTimeout(() => setAberto(true), 1200);
    return () => window.clearTimeout(relogio);
  }, [aviso, chave]);

  const fechar = () => {
    setAberto(false);

    if (!aviso) return;

    try {
      // Zero dias = volta na proxima visita; so se guarda quando ha prazo.
      if (aviso.dias > 0) {
        localStorage.setItem(chave, String(Date.now() + aviso.dias * 24 * 60 * 60 * 1000));
      }
    } catch {
      // Sem armazenamento, volta na proxima visita. Nada a fazer.
    }
  };

  useEffect(() => {
    if (!aberto) return;

    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [aberto]);

  if (!aviso || !aberto) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={aviso.titulo || "Promocao"}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={fechar}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md overflow-hidden rounded-[1.75rem] border border-brand-accent/30 bg-brand-bg shadow-[0_20px_60px_rgba(0,0,0,0.6)]"
      >
        <button
          type="button"
          onClick={fechar}
          aria-label="Fechar o aviso"
          className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white/80 transition hover:bg-black/80 hover:text-white"
        >
          <X size={18} aria-hidden="true" />
        </button>

        {aviso.imagem && (
          <Imagem
            src={aviso.imagem}
            larguras={[640, 960]}
            sizes="(min-width: 640px) 512px, 100vw"
            alt=""
            loading="eager"
            className="max-h-72 w-full object-cover"
          />
        )}

        <div className="p-6 text-center">
          {aviso.titulo && <h2 className="text-2xl font-bold leading-tight">{aviso.titulo}</h2>}
          {aviso.mensagem && (
            <p className="mt-3 text-sm leading-relaxed text-gray-300">{aviso.mensagem}</p>
          )}

          <div className="mt-6 space-y-2">
            {aviso.botao && (
              <Button
                className="w-full"
                onClick={() => {
                  fechar();
                  if (aviso.destino) aoAbrirDestino(aviso.destino);
                }}
              >
                {aviso.botao}
              </Button>
            )}

            <button
              type="button"
              onClick={fechar}
              className="w-full py-2 text-xs font-bold uppercase tracking-widest text-white/40 transition hover:text-white"
            >
              Continuar na loja
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// --- Main App ---

export default function App() {
  // O servidor devolve o index.html em qualquer endereco (a loja e uma SPA),
  // entao e aqui que decidimos se a rota existe
  const [currentPage, setCurrentPage] = useState(() => {
    try {
      if (window.location.pathname === '/') return 'home';
      if (window.location.pathname.startsWith('/minha-conta')) return 'minha-conta';
      // Com slug no endereco a pagina so se decide depois da busca: ate la
      // nao da para saber se o produto existe.
      return slugDaUrl() ? 'home' : 'nao-encontrada';
    } catch {
      return 'home';
    }
  });
  // Produto pedido direto pelo endereco, ainda sendo buscado. Sem isto a
  // vitrine aparecia por um instante antes do produto, piscando na cara de
  // quem abriu o link.
  const [carregandoProduto, setCarregandoProduto] = useState(() => {
    try {
      return Boolean(slugDaUrl());
    } catch {
      return false;
    }
  });
  // Quem esta comprando, quando tem conta. A loja funciona igual sem ela: a
  // conta poupa digitacao e mostra o historico, nunca e obrigatoria.
  const conta = useConta();
  const [cartOpen, setCartOpen] = useState(false);
  /** Nome do ultimo produto posto no carrinho pela vitrine, para o aviso. */
  const [avisoDoCarrinho, setAvisoDoCarrinho] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  // Separado de "products vazio": sem isto nao da para distinguir a loja
  // carregando da loja sem produto, e as duas mostravam a mesma frase.
  const [carregandoCatalogo, setCarregandoCatalogo] = useState(true);
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const salvo = localStorage.getItem('lux_cart');
      const itens = salvo ? JSON.parse(salvo) : [];
      return Array.isArray(itens) ? itens : [];
    } catch {
      return [];
    }
  });
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [company, setCompany] = useState<CompanyLegal>({});
  const [categories, setCategories] = useState<StoreCategory[]>([]);
  const [activeCategory, setActiveCategory] = useState('');
  const [mostrarTodosProdutos, setMostrarTodosProdutos] = useState(false);
  const [lojaStatus, setLojaStatus] = useState<{
    salesEnabled: boolean;
    closedTitle?: string;
    closedMessage?: string;
    /** Dias de producao de produto personalizado, vindos do painel. */
    personalizationDays?: number;
    personalizationFreeAbove?: number;
    /** Null quando a loja nao oferece retirada no balcao. */
    pickup?: RetiradaNaLoja | null;
  }>({ salesEnabled: true });
  const [formasDePagamento, setFormasDePagamento] = useState<string[]>([]);
  const [aparencia, setAparencia] = useState<Aparencia>(APARENCIA_PADRAO);
  const [legalPage, setLegalPage] = useState<LegalPageKey | null>(null);
  const sistemaAtualizando = useAtualizacaoDoSistema();
  const [consent, setConsent] = useState<ConsentChoice | null>(() => readConsent());
  const [askConsent, setAskConsent] = useState(() => readConsent() === null);
  const [enviandoPedido, setEnviandoPedido] = useState(false);
  const [erroPedido, setErroPedido] = useState('');
  const [pedidoConfirmado, setPedidoConfirmado] = useState<{
    reference: string;
    total: number;
    phone: string;
    meio: MeioDePagamento | '';
    /** O que foi comprado, so para o evento de compra do pixel. */
    itens: { id: string; quantity: number; price: number }[];
  } | null>(null);

  /** A escolhida, seja ela uma categoria de cima ou uma subcategoria. */
  const categoriaAtual =
    categories.find((item) => item.slug === activeCategory) ||
    categories.flatMap((item) => item.children || []).find((filha) => filha.slug === activeCategory) ||
    null;

  // Escolher uma categoria traz tambem o que esta nas subcategorias dela: o
  // produto mora na subcategoria, e a categoria de cima quase nunca tem
  // produto direto - filtrar so pelo slug dela mostraria uma vitrine vazia.
  const slugsVisiveis = (() => {
    if (!activeCategory) return null;

    const raiz = categories.find((item) => item.slug === activeCategory);
    if (!raiz) return [activeCategory];

    return [activeCategory, ...(raiz.children || []).map((filha) => filha.slug)];
  })();

  const produtosFiltrados = slugsVisiveis
    ? products.filter((p) => p.categorySlug && slugsVisiveis.includes(p.categorySlug))
    : products;

  // Mostrar 1-2 produtos de cada categoria na primeira tela, com opção de "Ver todos"
  const PRODUTOS_POR_CATEGORIA = 2;

  // Agrupar produtos por categoria quando estamos vendo "Todos"
  const agruparPorCategoria = (prods: Product[]) => {
    const grupos = new Map<string, Product[]>();

    prods.forEach((produto) => {
      const cat = produto.categorySlug || 'sem-categoria';
      if (!grupos.has(cat)) {
        grupos.set(cat, []);
      }
      grupos.get(cat)!.push(produto);
    });

    return Array.from(grupos.entries()).map(([slug, items]) => ({
      slug,
      produtos: items.slice(0, PRODUTOS_POR_CATEGORIA),
      totalDaCategoria: items.length,
    }));
  };

  // Embaralhar e intercalar produtos de cada categoria em um único grid
  const produtosInteracalados = (() => {
    if (activeCategory || !produtosFiltrados.length) return [];

    const grupos = new Map<string, Product[]>();

    produtosFiltrados.forEach((produto) => {
      const cat = produto.categorySlug || 'sem-categoria';
      if (!grupos.has(cat)) {
        grupos.set(cat, []);
      }
      grupos.get(cat)!.push(produto);
    });

    const intercalados: Product[] = [];
    let temMais = true;

    // Pega até 2 produtos de cada categoria e intercala
    for (let i = 0; i < PRODUTOS_POR_CATEGORIA && temMais; i++) {
      temMais = false;
      for (const [, items] of grupos) {
        if (i < items.length) {
          intercalados.push(items[i]);
          temMais = true;
        }
      }
    }

    return intercalados;
  })();

  // Lógica para "Todos": grid único intercalado; para categoria específica: usa normal
  const categoriasComProdutos = !activeCategory ? agruparPorCategoria(produtosFiltrados) : [];
  const produtosVisiveis = mostrarTodosProdutos
    ? produtosFiltrados
    : !activeCategory
      ? produtosInteracalados
      : produtosFiltrados.slice(0, PRODUTOS_POR_CATEGORIA);

  // O titulo da aba sai de um lugar so, a partir do que esta na tela: antes
  // cada pagina escrevia o seu e ninguem devolvia ao sair, entao a aba ficava
  // presa em "Pagina nao encontrada" depois de voltar para a loja.
  useEffect(() => {
    const marca = company.tradeName || 'JD Personalizações';

    const titulo = legalPage
      ? `${legalPageTitles[legalPage]} | ${marca}`
      : selectedProduct
        ? `${selectedProduct.name} | ${marca}`
        : currentPage === 'nao-encontrada'
          ? `Página não encontrada | ${marca}`
          : currentPage === 'checkout'
            ? `Checkout | ${marca}`
            : currentPage === 'pedido-confirmado'
              ? `Pedido registrado | ${marca}`
              : currentPage === 'minha-conta'
                ? `Minha conta | ${marca}`
                : marca;

    document.title = titulo;
  }, [currentPage, legalPage, selectedProduct, company.tradeName]);

  // Qual pagina da loja esta aberta, em uma palavra so.
  //
  // E o que diz ao pixel que o visitante mudou de pagina. A vitrine troca de
  // tela sem recarregar, entao o navegador nao avisa ninguem; sai daqui, das
  // mesmas coisas que decidem o titulo da aba.
  const rotaAtual = legalPage
    ? `legal:${legalPage}`
    : selectedProduct
      ? `produto:${selectedProduct.slug}`
      : currentPage;

  /** Abre a pagina do produto e poe o endereco dele na barra. */
  const abrirProduto = (produto: Product) => {
    const destino = produto.slug ? `/${produto.slug}` : '/';
    if (window.location.pathname !== destino) window.history.pushState(null, '', destino);

    setSelectedProduct(produto);
    setLegalPage(null);
    setCurrentPage('home');
    window.scrollTo({ top: 0 });

    // O ViewContent nao sai daqui: quem o dispara e o proprio FacebookPixel,
    // olhando o produto que esta aberto. Assim vale para todo caminho que
    // abre um produto, e nao so para o clique na vitrine.
  };

  /** Volta para a vitrine, na raiz. */
  const irParaVitrine = () => {
    if (window.location.pathname !== '/') window.history.pushState(null, '', '/');

    setSelectedProduct(null);
    setLegalPage(null);
    setCurrentPage('home');
  };

  /** Vai para a conta e poe o endereco dela na barra, como qualquer pagina. */
  const abrirConta = () => {
    if (window.location.pathname !== '/minha-conta') window.history.pushState(null, '', '/minha-conta');

    setSelectedProduct(null);
    setLegalPage(null);
    setCartOpen(false);
    setCurrentPage('minha-conta');
    window.scrollTo({ top: 0 });
  };

  /**
   * Abre um produto indicado.
   *
   * O cartao da faixa carrega so o slug - o produto inteiro nao atravessa
   * para dentro de outro produto. Se ele ja estiver no catalogo carregado,
   * abre na hora; senao busca, que e o mesmo caminho de quem chega por link.
   */
  const abrirProdutoPorSlug = (slug: string) => {
    const jaCarregado = products.find((produto) => produto.slug === slug);
    if (jaCarregado) {
      abrirProduto(jaCarregado);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    window.history.pushState(null, "", `/${slug}`);
    setCarregandoProduto(true);
    window.scrollTo({ top: 0 });

    fetch(`/api/catalog/products/${encodeURIComponent(slug)}`)
      .then((resposta) => (resposta.ok ? resposta.json() : Promise.reject(new Error("sem produto"))))
      .then((produto: Product) => {
        setSelectedProduct(produto);
        setCurrentPage("home");
      })
      .catch(() => setCurrentPage("nao-encontrada"))
      .finally(() => setCarregandoProduto(false));
  };

  const abrirLegal = (page: LegalPageKey) => {
    setLegalPage(page);
    setSelectedProduct(null);
    setCartOpen(false);
  };

  const decidirCookies = (escolha: { analytics: boolean; marketing: boolean }) => {
    setConsent(saveConsent(escolha));
    setAskConsent(false);
  };

  useEffect(() => {
    // Dados legais publicados pelo sistema interno
    fetch('/api/catalog/settings/company')
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => setCompany(data || {}))
      .catch(() => setCompany({}));

    // Estado da loja: com as vendas suspensas o site continua no ar, mas sem
    // catalogo e sem checkout
    fetch('/api/catalog/settings/status')
      .then((res) => (res.ok ? res.json() : {}))
      .then(
        (data: {
          salesEnabled?: boolean;
          closedTitle?: string;
          closedMessage?: string;
          personalizationDays?: number;
          personalizationFreeAbove?: number;
          pickup?: RetiradaNaLoja | null;
        }) =>
          setLojaStatus({
            salesEnabled: data?.salesEnabled !== false,
            closedTitle: data?.closedTitle,
            closedMessage: data?.closedMessage,
            personalizationDays: Number(data?.personalizationDays ?? 0),
            personalizationFreeAbove: Number(data?.personalizationFreeAbove ?? 0),
            pickup: data?.pickup || null,
          }),
      )
      .catch(() => undefined);

    // Aparencia montada no painel: tamanho do produto e blocos da vitrine
    fetch('/api/catalog/settings/appearance')
      .then((res) => (res.ok ? res.json() : {}))
      .then((data: Partial<Aparencia>) =>
        setAparencia({
          productCardSize: data?.productCardSize || 'medio',
          blocks: Array.isArray(data?.blocks) ? data.blocks : [],
          popup: data?.popup || null,
        }),
      )
      .catch(() => undefined);

    // Formas de pagamento liberadas para o site
    fetch('/api/catalog/settings/payments')
      .then((res) => (res.ok ? res.json() : {}))
      .then((data: { methods?: { name: string }[] }) => {
        const lista = Array.isArray(data?.methods) ? data.methods : [];
        setFormasDePagamento(lista.map((m) => m.name).filter(Boolean));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    // Mostra na hora o que ja veio numa visita anterior, e so entao confere
    // com o servidor. Quem volta a loja ve a vitrine imediatamente em vez de
    // esperar a rede de novo; quem chega pela primeira vez ve o esqueleto.
    const guardado = lerCatalogoGuardado();

    if (guardado) {
      setProducts(guardado.produtos);
      setCategories(guardado.categorias);
      setCarregandoCatalogo(false);
    }

    // O /inicio.js ja comecou a busca junto com a pagina. A promessa e usada
    // uma vez so: depois dela (ou sem ela) o fetch normal vale.
    const adiantado = (window as unknown as {
      __catalogo?: { produtos: Promise<unknown>; categorias: Promise<unknown> };
    }).__catalogo;
    delete (window as unknown as { __catalogo?: unknown }).__catalogo;

    Promise.all([
      adiantado?.produtos ?? fetch('/api/catalog/products').then((res) => (res.ok ? res.json() : null)),
      adiantado?.categorias ?? fetch('/api/catalog/categories').then((res) => (res.ok ? res.json() : null)),
    ])
      .then(([lista, menu]) => {
        const produtos = Array.isArray(lista) ? lista : [];
        const categorias = Array.isArray(menu) ? menu : [];

        setProducts(produtos);
        setCategories(categorias);
        guardarCatalogo(produtos, categorias);
      })
      .catch(() => {
        // Sem rede: fica o que ja estava guardado, se houver. Apagar a
        // vitrine por causa de uma falha de rede seria trocar uma loja
        // levemente desatualizada por uma loja vazia.
        if (!guardado) setProducts([]);
      })
      .finally(() => setCarregandoCatalogo(false));
  }, []);

  // Quem chegou por um link de produto precisa ver o produto, nao a vitrine.
  // A busca e pelo slug, direto na store-api: o catalogo inteiro pode ainda
  // nem ter chegado.
  useEffect(() => {
    const slug = slugDaUrl();
    if (!slug) return;

    let valendo = true;

    fetch(`/api/catalog/products/${encodeURIComponent(slug)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((produto: Product | null) => {
        if (!valendo) return;

        if (produto?.id) {
          setSelectedProduct(produto);
        } else {
          setCurrentPage('nao-encontrada');
        }
      })
      .catch(() => {
        if (valendo) setCurrentPage('nao-encontrada');
      })
      .finally(() => {
        if (valendo) setCarregandoProduto(false);
      });

    return () => {
      valendo = false;
    };
  }, []);

  // Voltar e avancar do navegador tem de funcionar como em qualquer site.
  useEffect(() => {
    const aoVoltar = () => {
      const slug = slugDaUrl();

      if (!slug) {
        setSelectedProduct(null);
        setCurrentPage(window.location.pathname === '/' ? 'home' : 'nao-encontrada');
        return;
      }

      const conhecido = products.find((p) => p.slug === slug);
      if (conhecido) {
        setSelectedProduct(conhecido);
        setCurrentPage('home');
        return;
      }

      fetch(`/api/catalog/products/${encodeURIComponent(slug)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((produto: Product | null) =>
          produto?.id ? setSelectedProduct(produto) : setCurrentPage('nao-encontrada'),
        )
        .catch(() => setCurrentPage('nao-encontrada'));
    };

    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, [products]);

  useEffect(() => {
    try {
      localStorage.setItem('lux_cart', JSON.stringify(cart));
    } catch {
      // navegador sem armazenamento: o carrinho vale so para esta visita
    }
  }, [cart]);

  // Resetar "Ver todos os produtos" quando a categoria mudar
  useEffect(() => {
    setMostrarTodosProdutos(false);
  }, [activeCategory]);

  const addToCart = (item: CartItem) => {
    setCart([...cart, item]);
    setCartOpen(true);
    irParaVitrine();

    rastrear('AddToCart', {
      currency: 'BRL',
      value: itemTotal(item),
      content_name: item.name,
      ...conteudoDoPixel([{ id: String(item.id), quantity: item.quantity, price: unitPrice(item) }]),
    });
  };

  /**
   * Compra direto da vitrine, sem tirar a pessoa de onde ela esta.
   *
   * De proposito nao abre a gaveta do carrinho nem troca de pagina: quem esta
   * escolhendo produtos continua escolhendo. O retorno e o contador do carrinho
   * subindo no topo, o aviso rapido, e o certo verde no proprio cartao.
   *
   * Item igual soma quantidade em vez de virar uma segunda linha - duas linhas
   * do mesmo produto no carrinho parecem erro da loja.
   */
  const adicionarDaVitrine = (produto: Product) => {
    const limite = estoqueDisponivel(produto);

    // Mesmo teto do seletor de quantidade do carrinho: clicar varias vezes nao
    // pode passar do estoque, senao o pedido so seria barrado no fechamento.
    const naLinha = cart.find(
      (item) => item.id === produto.id && !item.variantId && !item.personalization?.text && !item.personalization?.artworkPath
    );

    if (naLinha && limite > 0 && naLinha.quantity >= limite) {
      setAvisoDoCarrinho(`Estoque de ${produto.name} ja esta todo no carrinho`);
      window.setTimeout(() => setAvisoDoCarrinho(''), 2200);
      return;
    }

    setCart((atual) => {
      const igual = atual.findIndex(
        (item) => item.id === produto.id && !item.variantId && !item.personalization?.text && !item.personalization?.artworkPath
      );

      if (igual >= 0) {
        return atual.map((item, i) =>
          i === igual ? { ...item, quantity: limite > 0 ? Math.min(item.quantity + 1, limite) : item.quantity + 1 } : item
        );
      }

      return [...atual, { ...produto, quantity: 1 }];
    });

    setAvisoDoCarrinho(`${produto.name} no carrinho`);
    window.setTimeout(() => setAvisoDoCarrinho(''), 2200);

    rastrear('AddToCart', {
      currency: 'BRL',
      value: unitPrice(produto),
      content_name: produto.name,
      ...conteudoDoPixel([{ id: String(produto.id), quantity: 1, price: unitPrice(produto) }]),
    });
  };

  /**
   * Adiciona pela pagina do produto sem tirar a pessoa de la.
   *
   * O "Comprar agora" ao lado leva para o carrinho, que e o que faz sentido
   * para quem ja decidiu. Mas quem quer levar duas variacoes, ou so guardar
   * esta e continuar olhando, era obrigado a voltar da vitrine e abrir o
   * produto de novo a cada peca.
   *
   * Diferente do botao da vitrine, aqui a escolha ja foi feita na tela -
   * variacao e gravacao vem prontas no item.
   */
  const adicionarSemSair = (item: CartItem) => {
    const limite = estoqueDisponivel(item);
    const naLinha = cart.find((atual) => mesmaLinhaDoCarrinho(atual, item));

    if (naLinha && limite > 0 && naLinha.quantity >= limite) {
      setAvisoDoCarrinho(`Estoque de ${item.name} ja esta todo no carrinho`);
      window.setTimeout(() => setAvisoDoCarrinho(''), 2200);
      return;
    }

    setCart((atual) => {
      const igual = atual.findIndex((linha) => mesmaLinhaDoCarrinho(linha, item));

      if (igual >= 0) {
        return atual.map((linha, i) =>
          i === igual
            ? {
                ...linha,
                quantity: limite > 0 ? Math.min(linha.quantity + item.quantity, limite) : linha.quantity + item.quantity,
              }
            : linha
        );
      }

      return [...atual, item];
    });

    setAvisoDoCarrinho(`${item.name} no carrinho`);
    window.setTimeout(() => setAvisoDoCarrinho(''), 2200);

    rastrear('AddToCart', {
      currency: 'BRL',
      value: itemTotal(item),
      content_name: item.name,
      ...conteudoDoPixel([{ id: String(item.id), quantity: item.quantity, price: unitPrice(item) }]),
    });
  };

  const removeFromCart = (index: number) => {
    setCart((atual) => atual.filter((_, i) => i !== index));
  };

  const updateQuantity = (index: number, q: number) => {
    setCart((atual) => atual.map((item, i) => (i === index ? { ...item, quantity: q } : item)));
  };

  // A personalizacao pode mudar depois do item ja estar no carrinho. O que
  // viaja no pedido continua sendo so o caminho da arte no servidor; a previa
  // fica aqui para o cliente ver o que escolheu.
  const updatePersonalization = (index: number, dados: CartItem['personalization']) => {
    setCart((atual) =>
      atual.flatMap((item, i) => {
        if (i !== index) return [item];

        const gravado = { ...item, personalization: dados };

        // Linha com varias pecas que acabou de ganhar gravacao: ela se
        // reparte, uma peca por linha. O cliente pediu tres e continua com
        // tres, mas agora pode dar um nome diferente a cada uma - que e o
        // que ele ia querer ao gravar. Deixar as tres juntas mandaria para
        // a producao "tres facas, um nome so".
        if (item.quantity > 1 && temGravacao(gravado)) {
          return Array.from({ length: item.quantity }, () => ({ ...gravado, quantity: 1 }));
        }

        return [gravado];
      })
    );
  };

  const handleCheckoutComplete = async (checkoutData: CheckoutFormData) => {
    setErroPedido('');
    setEnviandoPedido(true);

    // O preco quem decide e o servidor, a partir do catalogo publicado:
    // daqui vao so o produto, a variacao, a quantidade e a personalizacao
    const order = {
      customerName: checkoutData.name,
      customerEmail: checkoutData.email,
      phone: checkoutData.phone,
      documentType: checkoutData.documentType,
      document: checkoutData.document,
      address: `${checkoutData.address}, ${checkoutData.city} - CEP ${checkoutData.zip}`,
      // O CEP tambem vai separado: e com ele que o sistema interno reconfere o
      // frete antes de cobrar, e nao da para garimpar isso do texto acima.
      postalCode: checkoutData.zip,
      city: checkoutData.city,
      items: cart.map((item) => ({
        productId: item.id,
        quantity: item.quantity,
        variantId: item.variantId,
        personalization: [
          item.personalization?.text,
          item.personalization?.predefinedArtName && `Arte: ${item.personalization.predefinedArtName}`,
        ]
          .filter(Boolean)
          .join(' | '),
        // O arquivo ja esta no servidor desde a tela de personalizacao; aqui
        // vai so o caminho dele.
        artworkUrl: item.personalization?.artworkPath,
      })),
      acceptedTerms: checkoutData.acceptedTerms,
      marketingOptIn: checkoutData.marketingOptIn,
      // Recado do cliente. O servidor corta em 500 e e ele quem manda.
      notes: checkoutData.observacoes,
      // Para o aviso de venda que o servidor manda a Meta. O mesmo
      // consentimento que liga o pixel aqui no navegador decide se o
      // servidor pode avisar: sem ele nada sai daqui para a Meta, nem o
      // e-mail cifrado. Os cookies _fbp/_fbc, alias, so existem se a pessoa
      // aceitou - quem recusou manda vazio de qualquer jeito.
      marketingConsent: Boolean(consent?.marketing),
      sourceUrl: window.location.href,
      fbp: lerCookie('_fbp'),
      fbc: lerCookie('_fbc'),
      // Receber em casa ou buscar no balcao. A loja confere se a retirada
      // esta mesmo liberada antes de aceitar.
      deliveryMethod: checkoutData.deliveryMethod,
      // So qual opcao foi escolhida. O preco vai junto para o registro, mas
      // quem decide quanto custa e o servidor - o que vem do navegador nunca
      // define valor a cobrar.
      shipping: checkoutData.frete
        ? {
            serviceId: checkoutData.frete.id,
            company: checkoutData.frete.empresa,
            service: checkoutData.frete.nome,
            price: checkoutData.frete.preco,
            deadline: checkoutData.frete.prazoEmDias,
          }
        : null,
    };

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(order),
      });

      const dados = await res.json().catch(() => ({}));

      if (!res.ok) {
        setErroPedido(dados.message || 'Nao foi possivel registrar o pedido. Tente novamente.');
        return;
      }

      // Carregado so agora, e sem travar a confirmacao se falhar: confete
      // que nao vem nao e motivo para o cliente achar que o pedido deu errado.
      import('canvas-confetti')
        .then(({ default: confetti }) =>
          confetti({
            particleCount: 150,
            spread: 70,
            origin: { y: 0.6 },
            colors: ['#FFC200', '#ffffff', '#002244'],
          }),
        )
        .catch(() => undefined);

      // Lidos antes do setCart([]): depois dele o carrinho esta vazio e o
      // evento de compra iria sem nenhum produto dentro.
      const itensComprados = cart.map((item) => ({
        id: String(item.id),
        quantity: item.quantity,
        price: unitPrice(item),
      }));

      setCart([]);
      setPedidoConfirmado({
        itens: itensComprados,
        reference: dados.reference,
        total: Number(dados.total) || 0,
        // Telefone e meio seguem junto: a tela de pagamento prova com eles
        // que o pedido e de quem esta olhando, e sabe o que desenhar.
        phone: checkoutData.phone,
        meio: checkoutData.meioDePagamento,
      });
      setCurrentPage('pedido-confirmado');
    } catch {
      setErroPedido('Falha de conexao. Confira sua internet e tente novamente.');
    } finally {
      setEnviandoPedido(false);
    }
  };

  // Antes de qualquer outra coisa: com o sistema atualizando, a loja nao tem
  // como responder direito, e mostrar a vitrine seria prometer o que nao da
  // para cumprir.
  if (sistemaAtualizando) return <TelaDeAtualizacao />;

  return (
    <div className="bg-brand-bg text-white selection:bg-brand-accent selection:text-brand-bg">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[300] focus:rounded-lg focus:bg-brand-accent focus:px-4 focus:py-2 focus:font-bold focus:text-brand-bg"
      >
        Pular para o conteudo
      </a>

      <FacebookPixel allowed={Boolean(consent?.marketing)} rota={rotaAtual} produto={selectedProduct} />

      {/* Aviso de "foi para o carrinho".
          Fica no rodape para nao tapar a vitrine: quem comprou da vitrine
          continua olhando produtos, e uma caixa no meio da tela atrapalharia
          justamente o que este botao veio facilitar. */}
      <Presence>
        {avisoDoCarrinho && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-5 py-3 text-sm font-bold text-emerald-100 shadow-[0_18px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl"
          >
            <Check size={16} strokeWidth={3} />
            <span className="max-w-[60vw] truncate">{avisoDoCarrinho}</span>
            <button
              type="button"
              onClick={() => {
                setAvisoDoCarrinho('');
                setCartOpen(true);
              }}
              className="rounded-full bg-emerald-400 px-3 py-1 text-xs font-black uppercase text-[#001529] transition hover:brightness-110"
            >
              Ver
            </button>
          </div>
        )}
      </Presence>

      {askConsent && <CookieBanner onDecide={decidirCookies} onOpenPolicy={abrirLegal} />}

      {/* Aviso de promocao. Espera a escolha de cookies: duas caixas na cara
          de quem acabou de chegar e uma a mais do que qualquer um aguenta. */}
      {!askConsent && !legalPage && (
        <AvisoDePromocaoModal
          aviso={aparencia.popup || null}
          aoAbrirDestino={(slug) => {
            // O destino pode ser uma categoria ou um produto. Tenta a
            // categoria primeiro; nao sendo, abre como produto.
            const categoria =
              categories.find((c) => c.slug === slug) ||
              categories.flatMap((c) => c.children || []).find((f) => f.slug === slug);

            if (categoria) {
              setActiveCategory(slug);
              irParaVitrine();
              document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' });
              return;
            }

            abrirProdutoPorSlug(slug);
          }}
        />
      )}

      <Navbar
        cartCount={cart.length}
        nomeDoCliente={conta.cliente?.name || ''}
        onAbrirConta={abrirConta}
        onOpenCart={() => setCartOpen(true)}
        onNavigate={setCurrentPage}
        onIrParaInicio={() => {
          setActiveCategory('');
          irParaVitrine();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        currentPage={currentPage}
        categories={categories}
        activeCategory={activeCategory}
        onSelectCategory={(slug) => {
          setActiveCategory(slug);
          irParaVitrine();
          document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' });
        }}
      />

      {legalPage && (
        <LegalPage
          page={legalPage}
          company={company}
          onNavigate={(destino) => setLegalPage(destino)}
        />
      )}

      <Presence>
        {!legalPage && currentPage === 'home' && !selectedProduct && !carregandoProduto && (
          <div key="home">
            {/* Carrossel de banners no topo (estilo Mercado Livre) */}
            {lojaStatus.salesEnabled && (
              <BannerCarousel blocks={aparencia.blocks} />
            )}

            {/* Métricas/benefícios da loja */}
            {lojaStatus.salesEnabled && (
              <MetricasCards lojaStatus={lojaStatus} />
            )}

            {/* Montados pelo lojista em Configuracoes > Aparencia da loja.
                Saem de cena junto com o catalogo quando as vendas param: sao
                vitrine, e vitrine fechada nao anuncia. */}
            {lojaStatus.salesEnabled && (
              <div className="pt-12">
                <BlocosDaVitrine
                  blocks={aparencia.blocks}
                  onSelectCategory={(slug) => {
                    setActiveCategory(slug);
                    irParaVitrine();
                    document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                />
              </div>
            )}

            <section id="shop" className="container mx-auto px-6 pt-32 pb-24">
              {/* Vendas suspensas: o site segue no ar, com o recado no lugar
                  do catalogo. Nada foi apagado - e so o sistema interno que
                  parou de entregar os produtos. */}
              {!lojaStatus.salesEnabled ? (
                <div className="mx-auto max-w-2xl rounded-[2rem] border border-white/10 bg-white/[0.03] px-8 py-14 text-center">
                  <h2 className="text-3xl font-bold md:text-4xl">
                    {lojaStatus.closedTitle || 'Estamos preparando novidades'}
                  </h2>

                  <p className="mt-6 leading-relaxed text-gray-300">
                    {lojaStatus.closedMessage ||
                      'Nossa loja esta em manutencao e volta em breve.'}
                  </p>

                  {company.phone && (
                    <a
                      href={`https://wa.me/55${String(company.phone).replace(/\D/g, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-8 inline-flex h-12 items-center justify-center rounded-xl border border-brand-accent/40 bg-brand-accent/10 px-6 text-xs font-bold uppercase tracking-widest text-brand-accent transition hover:bg-brand-accent/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent"
                    >
                      Falar no WhatsApp
                    </a>
                  )}
                </div>
              ) : (
                <>
                  <SectionHeading
                    title={categoriaAtual ? categoriaAtual.name : 'Nossos produtos'}
                    subtitle={
                      categoriaAtual
                        ? `Pecas da categoria ${categoriaAtual.name}, prontas para receber a sua personalizacao.`
                        : 'Pecas feitas sob medida para o seu nome, a sua marca ou a sua historia.'
                    }
                  />

                  {/* Carregando e catalogo vazio sao coisas diferentes, e
                      antes diziam a mesma frase: quem chegava lia que a loja
                      estava sem produtos justamente enquanto eles vinham. */}
                  {carregandoCatalogo && products.length === 0 ? (
                    <EsqueletoDaVitrine tamanho={aparencia.productCardSize} />
                  ) : !activeCategory && categoriasComProdutos.length === 0 ? (
                    <p className="text-center text-gray-300">
                      {products.length === 0
                        ? 'Nosso catalogo esta sendo atualizado. Volte em instantes.'
                        : 'Nenhum produto por enquanto.'}
                    </p>
                  ) : activeCategory && produtosVisiveis.length === 0 ? (
                    <p className="text-center text-gray-300">
                      Nenhum produto nesta categoria por enquanto.
                    </p>
                  ) : !activeCategory && !mostrarTodosProdutos ? (
                    // Grid único com produtos intercalados de todas as categorias
                    <>
                      <div className={gradeDaVitrine(aparencia.productCardSize)}>
                        {produtosInteracalados.map((p) => (
                          <ProductCard
                            key={p.id}
                            product={p}
                            onSelect={abrirProduto}
                            tamanho={aparencia.productCardSize}
                            onAdicionarRapido={adicionarDaVitrine}
                            retiradaGratis={Boolean(lojaStatus.pickup)}
                          />
                        ))}
                      </div>
                      {produtosFiltrados.length > produtosInteracalados.length && (
                        <div className="mt-12 flex justify-center">
                          <Button
                            onClick={() => setMostrarTodosProdutos(true)}
                            variant="outline"
                          >
                            Ver todos os produtos <ArrowRight size={18} />
                          </Button>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className={gradeDaVitrine(aparencia.productCardSize)}>
                        {produtosVisiveis.map((p) => (
                          <ProductCard key={p.id} product={p} onSelect={abrirProduto} tamanho={aparencia.productCardSize} onAdicionarRapido={adicionarDaVitrine} retiradaGratis={Boolean(lojaStatus.pickup)} />
                        ))}
                      </div>
                      {!mostrarTodosProdutos && produtosFiltrados.length > PRODUTOS_POR_CATEGORIA && (
                        <div className="mt-12 flex justify-center">
                          <Button
                            onClick={() => setMostrarTodosProdutos(true)}
                            variant="outline"
                          >
                            Ver todos os produtos <ArrowRight size={18} />
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
            
            <Footer
              company={company}
              onOpenLegal={abrirLegal}
              onReviewCookies={() => setAskConsent(true)}
            />
          </div>
        )}

        {selectedProduct && (
          <div key="personalize">
            <Personalizer
              product={selectedProduct}
              onBack={irParaVitrine}
              onAddToCart={addToCart}
              onAdicionarSemSair={adicionarSemSair}
              prazoDePersonalizacao={Number(lojaStatus.personalizationDays || 0)}
              isencaoDeGravacao={Number(lojaStatus.personalizationFreeAbove || 0)}
              retirada={lojaStatus.pickup || null}
            />
            <ProdutosRelacionados produto={selectedProduct} onAbrir={abrirProdutoPorSlug} />
            <WhatsAppFlutuante company={company} produto={selectedProduct} />
          </div>
        )}

        {currentPage === 'nao-encontrada' && (
          <div key="nao-encontrada">
            <PaginaNaoEncontrada
              company={company}
              produtos={products}
              onIrParaLoja={irParaVitrine}
              onVerProduto={abrirProduto}
              onOpenLegal={abrirLegal}
            />
          </div>
        )}

        {currentPage === 'pedido-confirmado' && pedidoConfirmado && (
          <div key="pedido-confirmado">
            <PedidoConfirmado
              pedido={pedidoConfirmado}
              company={company}
              onVoltar={() => {
                setPedidoConfirmado(null);
                setCurrentPage('home');
              }}
            />
          </div>
        )}

        {currentPage === 'minha-conta' && !legalPage && (
          <div key="minha-conta">
            <PaginaDaConta conta={conta} aoVoltar={irParaVitrine} aoComprarDeNovo={irParaVitrine} />
          </div>
        )}

        {currentPage === 'checkout' && (
          <div key="checkout">
            <Checkout
              items={cart}
              onBack={() => setCurrentPage('home')}
              onComplete={handleCheckoutComplete}
              company={company}
              onOpenLegal={abrirLegal}
              submitting={enviandoPedido}
              error={erroPedido}
              formasDePagamento={formasDePagamento}
              cliente={conta.cliente}
              prazoDePersonalizacao={Number(lojaStatus.personalizationDays || 0)}
              isencaoDeGravacao={Number(lojaStatus.personalizationFreeAbove || 0)}
              retirada={lojaStatus.pickup || null}
            />
          </div>
        )}
      </Presence>

      {/* Cart Drawer */}
      <Presence>
        {cartOpen && (
          <>
            <div
              onClick={() => setCartOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60]"
            />
            <div
              className="fixed top-0 right-0 h-full w-full max-w-md bg-brand-bg border-l border-white/10 z-[70] shadow-2xl"
            >
              <Cart
                items={cart}
                onRemove={removeFromCart}
                onUpdateQuantity={updateQuantity}
                onUpdatePersonalization={updatePersonalization}
                prazoDePersonalizacao={Number(lojaStatus.personalizationDays || 0)}
              isencaoDeGravacao={Number(lojaStatus.personalizationFreeAbove || 0)}
                onCheckout={() => {
                  setCartOpen(false);
                  setCurrentPage('checkout');

                  rastrear('InitiateCheckout', {
                    currency: 'BRL',
                    value: cartTotal(cart),
                    num_items: cart.reduce((soma, item) => soma + item.quantity, 0),
                    ...conteudoDoPixel(
                      cart.map((item) => ({ id: String(item.id), quantity: item.quantity, price: unitPrice(item) }))
                    ),
                  });
                }}
                onContinueShopping={() => {
                  setCartOpen(false);
                  irParaVitrine();
                }}
              />
            </div>
          </>
        )}
      </Presence>
    </div>
  );
}


