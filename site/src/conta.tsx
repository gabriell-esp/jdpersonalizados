// Conta do cliente na loja.
//
// Tudo o que o visitante faz com a propria conta mora aqui: entrar, criar,
// recuperar a senha, ver os dados e o historico de compras. A loja chama
// `/conta/...`, que o servidor do site repassa ao sistema interno - e la que
// o cadastro do cliente existe, o mesmo que o balcao usa. Por isso quem
// comprou na loja fisica encontra a compra aqui depois de criar a senha.
//
// A sessao fica no localStorage, como o carrinho. Nao e o lugar mais forte do
// mundo, mas e o unico que sobrevive a fechar a aba sem exigir cookie de
// sessao no servidor - e o token so vale para a conta do proprio cliente.

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, LogOut, MapPin, Package, Truck, User as UserIcon, X } from 'lucide-react';
import { cn } from './lib/utils';
import { CartaoDeCredito } from './App';

const GUARDA_DO_TOKEN = 'jd_conta';

export interface ContaDoCliente {
  id: string;
  type: 'cpf' | 'cnpj';
  document: string;
  name: string;
  legalName: string;
  email: string;
  phone: string;
  cep: string;
  address: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  uf: string;
  marketingOptIn: boolean;
  criadaEm: string;
}

export interface PedidoDoCliente {
  id: string;
  referencia: string;
  origem: 'site' | 'loja';
  criadoEm: string;
  total: number;
  situacao: string;
  pagamento: string;
  pagoEm?: string | null;
  rastreio: string;
  /** Pagina publica de rastreio, montada pelo servidor. */
  linkDeRastreio?: string;
  transportadora: string;
  servico?: string;
  prazoEmDias?: number | null;
  itens: { name: string; quantity: number; lineTotal: number; variantLabel: string; personalization: string }[];
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

const situacoes: Record<string, string> = {
  em_analise: 'Em analise',
  pending: 'Aguardando pagamento',
  paid: 'Pago',
  shipped: 'Enviado',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

const lerToken = () => {
  try {
    return localStorage.getItem(GUARDA_DO_TOKEN) || '';
  } catch {
    return '';
  }
};

const guardarToken = (token: string) => {
  try {
    if (token) localStorage.setItem(GUARDA_DO_TOKEN, token);
    else localStorage.removeItem(GUARDA_DO_TOKEN);
  } catch {
    // Navegador sem armazenamento (aba anonima com tudo bloqueado): a sessao
    // vale so enquanto a pagina estiver aberta. Melhor que nao deixar entrar.
  }
};

async function pedir<T>(caminho: string, { metodo = 'GET', corpo, token }: { metodo?: string; corpo?: unknown; token?: string } = {}): Promise<T> {
  const resposta = await fetch(`/conta${caminho}`, {
    method: metodo,
    headers: {
      ...(corpo ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });

  const dados = await resposta.json().catch(() => ({}));

  if (!resposta.ok) throw new Error((dados as { message?: string }).message || 'Nao foi possivel concluir.');

  return dados as T;
}

/** A sessao do cliente, para o resto da loja perguntar quem esta comprando. */
export function useConta() {
  const [token, setToken] = useState(lerToken);
  const [cliente, setCliente] = useState<ContaDoCliente | null>(null);
  const [carregando, setCarregando] = useState(Boolean(lerToken()));

  useEffect(() => {
    if (!token) {
      setCliente(null);
      setCarregando(false);
      return;
    }

    let valendo = true;
    setCarregando(true);

    pedir<ContaDoCliente>('/eu', { token })
      .then((dados) => {
        if (valendo) setCliente(dados);
      })
      .catch(() => {
        // Token vencido ou conta apagada: sai sem drama, a loja continua
        // funcionando para quem nao tem conta.
        if (!valendo) return;
        guardarToken('');
        setToken('');
        setCliente(null);
      })
      .finally(() => {
        if (valendo) setCarregando(false);
      });

    return () => {
      valendo = false;
    };
  }, [token]);

  const entrar = useCallback((novoToken: string, dados: ContaDoCliente) => {
    guardarToken(novoToken);
    setToken(novoToken);
    setCliente(dados);
  }, []);

  const sair = useCallback(() => {
    guardarToken('');
    setToken('');
    setCliente(null);
  }, []);

  return { token, cliente, carregando, entrar, sair, setCliente };
}

const campo =
  'w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition focus:border-brand-accent';

const rotulo = 'mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-white/40';

function Aviso({ texto, tipo }: { texto: string; tipo: 'erro' | 'ok' }) {
  if (!texto) return null;

  return (
    <p
      className={cn(
        'rounded-xl border px-4 py-3 text-xs font-bold leading-relaxed',
        tipo === 'erro'
          ? 'border-red-400/30 bg-red-500/10 text-red-200'
          : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200',
      )}
    >
      {texto}
    </p>
  );
}

/**
 * A pagina da conta, em quatro estados: entrar, criar, recuperar e a conta
 * em si. Uma tela so, porque sao quatro formularios curtos - separar em
 * paginas faria o cliente perder o que digitou a cada troca.
 */
export function PaginaDaConta({
  conta,
  aoVoltar,
  aoComprarDeNovo,
}: {
  conta: ReturnType<typeof useConta>;
  aoVoltar: () => void;
  aoComprarDeNovo: () => void;
}) {
  // O link do email chega como /minha-conta?redefinir=<token>.
  const tokenDeRedefinicao = (() => {
    try {
      return new URLSearchParams(window.location.search).get('redefinir') || '';
    } catch {
      return '';
    }
  })();

  const [modo, setModo] = useState<'entrar' | 'criar' | 'recuperar' | 'redefinir'>(
    tokenDeRedefinicao ? 'redefinir' : 'entrar',
  );
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const limpar = () => {
    setErro('');
    setAviso('');
  };

  const tentar = async (acao: () => Promise<void>) => {
    setOcupado(true);
    limpar();

    try {
      await acao();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel concluir.');
    } finally {
      setOcupado(false);
    }
  };

  if (conta.carregando) {
    return (
      <div className="mx-auto max-w-md px-6 py-32 text-center text-sm text-white/40">Carregando sua conta...</div>
    );
  }

  if (conta.cliente) {
    return <MinhaConta conta={conta} aoVoltar={aoVoltar} aoComprarDeNovo={aoComprarDeNovo} />;
  }

  return (
    <div className="mx-auto max-w-md px-6 py-28">
      <h1 className="mb-2 text-3xl font-bold">
        {modo === 'criar' ? 'Criar conta' : modo === 'recuperar' ? 'Recuperar senha' : modo === 'redefinir' ? 'Nova senha' : 'Entrar'}
      </h1>
      <p className="mb-8 text-sm leading-relaxed text-gray-400">
        {modo === 'criar'
          ? 'Com uma conta voce acompanha seus pedidos e nao precisa digitar seus dados a cada compra.'
          : modo === 'recuperar'
            ? 'Informe o email da sua conta e enviaremos um link para criar uma senha nova.'
            : modo === 'redefinir'
              ? 'Escolha a senha nova da sua conta.'
              : 'Ja comprou com a gente, inclusive na loja? Use seu CPF ou email.'}
      </p>

      <div className="space-y-4">
        <Aviso texto={erro} tipo="erro" />
        <Aviso texto={aviso} tipo="ok" />

        {modo === 'entrar' && (
          <FormularioDeEntrada
            ocupado={ocupado}
            onEnviar={(identificacao, password) =>
              tentar(async () => {
                const dados = await pedir<{ token: string; cliente: ContaDoCliente }>('/entrar', {
                  metodo: 'POST',
                  corpo: { identificacao, password },
                });
                conta.entrar(dados.token, dados.cliente);
              })
            }
          />
        )}

        {modo === 'criar' && (
          <FormularioDeCadastro
            ocupado={ocupado}
            onEnviar={(corpo) =>
              tentar(async () => {
                const dados = await pedir<{ token: string; cliente: ContaDoCliente }>('/cadastro', {
                  metodo: 'POST',
                  corpo,
                });
                conta.entrar(dados.token, dados.cliente);
              })
            }
          />
        )}

        {modo === 'recuperar' && (
          <FormularioDeRecuperacao
            ocupado={ocupado}
            onEnviar={(email) =>
              tentar(async () => {
                const dados = await pedir<{ message: string }>('/recuperar', { metodo: 'POST', corpo: { email } });
                setAviso(dados.message);
              })
            }
          />
        )}

        {modo === 'redefinir' && (
          <FormularioDeNovaSenha
            ocupado={ocupado}
            onEnviar={(senha) =>
              tentar(async () => {
                const dados = await pedir<{ token: string; cliente: ContaDoCliente }>('/redefinir', {
                  metodo: 'POST',
                  corpo: { token: tokenDeRedefinicao, senha },
                });
                window.history.replaceState(null, '', '/minha-conta');
                conta.entrar(dados.token, dados.cliente);
              })
            }
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-white/40">
          {modo !== 'entrar' && (
            <button type="button" onClick={() => { setModo('entrar'); limpar(); }} className="underline hover:text-white">
              Ja tenho conta
            </button>
          )}
          {modo !== 'criar' && modo !== 'redefinir' && (
            <button type="button" onClick={() => { setModo('criar'); limpar(); }} className="underline hover:text-white">
              Criar uma conta
            </button>
          )}
          {modo === 'entrar' && (
            <button type="button" onClick={() => { setModo('recuperar'); limpar(); }} className="underline hover:text-white">
              Esqueci minha senha
            </button>
          )}
        </div>

        <button type="button" onClick={aoVoltar} className="pt-4 text-xs text-white/30 underline hover:text-white">
          Voltar para a loja
        </button>
      </div>
    </div>
  );
}

function FormularioDeEntrada({
  ocupado,
  onEnviar,
}: {
  ocupado: boolean;
  onEnviar: (identificacao: string, senha: string) => void;
}) {
  const [identificacao, setIdentificacao] = useState('');
  const [senha, setSenha] = useState('');

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onEnviar(identificacao, senha);
      }}
    >
      <div>
        <label className={rotulo} htmlFor="conta-identificacao">
          Email ou CPF/CNPJ
        </label>
        <input
          id="conta-identificacao"
          value={identificacao}
          onChange={(e) => setIdentificacao(e.target.value)}
          autoComplete="username"
          className={campo}
        />
      </div>
      <div>
        <label className={rotulo} htmlFor="conta-senha">
          Senha
        </label>
        <input
          id="conta-senha"
          type="password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          autoComplete="current-password"
          className={campo}
        />
      </div>
      <button
        type="submit"
        disabled={ocupado || !identificacao.trim() || !senha}
        className="w-full rounded-xl bg-brand-accent py-3.5 text-sm font-black uppercase text-[#001529] transition hover:bg-brand-accent/90 disabled:opacity-40"
      >
        {ocupado ? 'Entrando' : 'Entrar'}
      </button>
    </form>
  );
}

function FormularioDeCadastro({
  ocupado,
  onEnviar,
}: {
  ocupado: boolean;
  onEnviar: (corpo: Record<string, unknown>) => void;
}) {
  const [dados, setDados] = useState({
    name: '',
    type: 'cpf',
    document: '',
    email: '',
    phone: '',
    password: '',
  });
  const [aceitou, setAceitou] = useState(false);
  const [marketing, setMarketing] = useState(false);

  const mudar = (campoNome: string, valor: string) => setDados((atual) => ({ ...atual, [campoNome]: valor }));

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onEnviar({ ...dados, aceitouTermos: aceitou, marketingOptIn: marketing });
      }}
    >
      <div>
        <label className={rotulo} htmlFor="cadastro-nome">
          Nome completo
        </label>
        <input id="cadastro-nome" value={dados.name} onChange={(e) => mudar('name', e.target.value)} autoComplete="name" className={campo} />
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className={rotulo} htmlFor="cadastro-tipo">
            Tipo
          </label>
          <select id="cadastro-tipo" value={dados.type} onChange={(e) => mudar('type', e.target.value)} className={campo}>
            <option value="cpf">CPF</option>
            <option value="cnpj">CNPJ</option>
          </select>
        </div>
        <div className="col-span-2">
          <label className={rotulo} htmlFor="cadastro-documento">
            {dados.type === 'cnpj' ? 'CNPJ' : 'CPF'}
          </label>
          <input
            id="cadastro-documento"
            value={dados.document}
            onChange={(e) => mudar('document', e.target.value)}
            inputMode="numeric"
            className={campo}
          />
        </div>
      </div>

      <div>
        <label className={rotulo} htmlFor="cadastro-email">
          Email
        </label>
        <input id="cadastro-email" type="email" value={dados.email} onChange={(e) => mudar('email', e.target.value)} autoComplete="email" className={campo} />
      </div>

      <div>
        <label className={rotulo} htmlFor="cadastro-telefone">
          Telefone com DDD
        </label>
        <input id="cadastro-telefone" value={dados.phone} onChange={(e) => mudar('phone', e.target.value)} autoComplete="tel" inputMode="tel" className={campo} />
      </div>

      <div>
        <label className={rotulo} htmlFor="cadastro-senha">
          Senha (ao menos 8 caracteres)
        </label>
        <input
          id="cadastro-senha"
          type="password"
          value={dados.password}
          onChange={(e) => mudar('password', e.target.value)}
          autoComplete="new-password"
          className={campo}
        />
      </div>

      <label className="flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-white/50">
        <input type="checkbox" checked={aceitou} onChange={(e) => setAceitou(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-accent" />
        <span>
          Li e aceito os termos de uso e a politica de privacidade.
        </span>
      </label>

      <label className="flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-white/50">
        <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-accent" />
        <span>Quero receber novidades e promocoes. (opcional)</span>
      </label>

      <button
        type="submit"
        disabled={ocupado}
        className="w-full rounded-xl bg-brand-accent py-3.5 text-sm font-black uppercase text-[#001529] transition hover:bg-brand-accent/90 disabled:opacity-40"
      >
        {ocupado ? 'Criando' : 'Criar conta'}
      </button>
    </form>
  );
}

function FormularioDeRecuperacao({ ocupado, onEnviar }: { ocupado: boolean; onEnviar: (email: string) => void }) {
  const [email, setEmail] = useState('');

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onEnviar(email);
      }}
    >
      <div>
        <label className={rotulo} htmlFor="recuperar-email">
          Email da conta
        </label>
        <input id="recuperar-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={campo} />
      </div>
      <button
        type="submit"
        disabled={ocupado || !email.trim()}
        className="w-full rounded-xl bg-brand-accent py-3.5 text-sm font-black uppercase text-[#001529] transition hover:bg-brand-accent/90 disabled:opacity-40"
      >
        {ocupado ? 'Enviando' : 'Enviar o link'}
      </button>
    </form>
  );
}

function FormularioDeNovaSenha({ ocupado, onEnviar }: { ocupado: boolean; onEnviar: (senha: string) => void }) {
  const [senha, setSenha] = useState('');
  const [repetida, setRepetida] = useState('');
  const confere = senha.length > 0 && senha === repetida;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onEnviar(senha);
      }}
    >
      <div>
        <label className={rotulo} htmlFor="nova-senha">
          Nova senha
        </label>
        <input id="nova-senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" className={campo} />
      </div>
      <div>
        <label className={rotulo} htmlFor="nova-senha-2">
          Repita a senha
        </label>
        <input id="nova-senha-2" type="password" value={repetida} onChange={(e) => setRepetida(e.target.value)} autoComplete="new-password" className={campo} />
        {repetida && !confere && <p className="mt-1.5 text-[11px] text-red-300">As senhas nao sao iguais.</p>}
      </div>
      <button
        type="submit"
        disabled={ocupado || !confere}
        className="w-full rounded-xl bg-brand-accent py-3.5 text-sm font-black uppercase text-[#001529] transition hover:bg-brand-accent/90 disabled:opacity-40"
      >
        {ocupado ? 'Salvando' : 'Salvar a senha'}
      </button>
    </form>
  );
}

function MinhaConta({
  conta,
  aoVoltar,
  aoComprarDeNovo,
}: {
  conta: ReturnType<typeof useConta>;
  aoVoltar: () => void;
  aoComprarDeNovo: () => void;
}) {
  const cliente = conta.cliente!;
  const [aba, setAba] = useState<'pedidos' | 'dados'>('pedidos');
  const [pedidos, setPedidos] = useState<PedidoDoCliente[] | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    pedir<PedidoDoCliente[]>('/pedidos', { token: conta.token })
      .then(setPedidos)
      .catch((e) => setErro(e instanceof Error ? e.message : 'Nao foi possivel carregar seus pedidos.'));
  }, [conta.token]);

  return (
    <div className="mx-auto max-w-3xl px-6 py-28">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-brand-accent">Minha conta</p>
          <h1 className="mt-1 text-3xl font-bold">{cliente.name}</h1>
          <p className="mt-1 text-sm text-gray-400">
            {cliente.email} · {cliente.document}
          </p>
        </div>
        <button
          type="button"
          onClick={conta.sair}
          className="flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-[10px] font-bold uppercase tracking-widest text-white/50 transition hover:border-white/30 hover:text-white"
        >
          <LogOut size={14} /> Sair
        </button>
      </div>

      <div className="mb-8 flex gap-2">
        {([
          ['pedidos', 'Meus pedidos', Package],
          ['dados', 'Meus dados', UserIcon],
        ] as const).map(([chave, texto, Icone]) => (
          <button
            key={chave}
            type="button"
            onClick={() => setAba(chave)}
            className={cn(
              'flex items-center gap-2 rounded-xl px-4 py-2.5 text-[10px] font-bold uppercase tracking-widest transition',
              aba === chave ? 'bg-brand-accent text-[#001529]' : 'border border-white/10 text-white/50 hover:text-white',
            )}
          >
            <Icone size={14} /> {texto}
          </button>
        ))}
      </div>

      {aba === 'pedidos' && <ListaDePedidos pedidos={pedidos} erro={erro} aoComprar={aoComprarDeNovo} clientePhone={cliente.phone} />}
      {aba === 'dados' && <MeusDados conta={conta} />}

      <button type="button" onClick={aoVoltar} className="mt-10 text-xs text-white/30 underline hover:text-white">
        Voltar para a loja
      </button>
    </div>
  );
}

/**
 * Por onde o pedido ja passou.
 *
 * Quatro etapas, nao sete: o cliente quer saber se ja pagou, se ja
 * saiu e se ja chegou. O ciclo da etiqueta - pendente, gerada, paga -
 * e problema da loja, nao dele.
 *
 * Pedido cancelado nao mostra linha do tempo nenhuma: nao ha caminho a
 * percorrer, e desenhar etapas apagadas so confunde.
 */
const ETAPAS = [
  { chave: 'pending', rotulo: 'Pedido feito', icone: Package },
  { chave: 'paid', rotulo: 'Pagamento confirmado', icone: CheckCircle2 },
  { chave: 'shipped', rotulo: 'A caminho', icone: Truck },
  { chave: 'delivered', rotulo: 'Entregue', icone: MapPin },
] as const;

function LinhaDoTempo({ situacao }: { situacao: string }) {
  if (situacao === 'cancelled') {
    return (
      <p className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-xs font-bold text-red-200">
        Este pedido foi cancelado.
      </p>
    );
  }

  if (situacao === 'em_analise') {
    return (
      <p className="rounded-xl border border-amber-300/25 bg-amber-400/10 px-4 py-3 text-xs font-bold text-amber-100">
        Em analise. Avisamos assim que for liberado.
      </p>
    );
  }

  const atual = ETAPAS.findIndex((etapa) => etapa.chave === situacao);
  const chegouAte = atual < 0 ? 0 : atual;

  return (
    <ol className="flex items-start gap-1">
      {ETAPAS.map((etapa, i) => {
        const vencida = i <= chegouAte;
        const Icone = vencida ? etapa.icone : Circle;

        return (
          <li key={etapa.chave} className="flex flex-1 flex-col items-center gap-2 text-center">
            <div className="flex w-full items-center">
              {/* As linhas entre as bolinhas: a primeira e a ultima nao
                  tem vizinho de um dos lados. */}
              <span className={cn('h-px flex-1', i === 0 ? 'bg-transparent' : vencida ? 'bg-brand-accent/60' : 'bg-white/10')} />
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border',
                  vencida ? 'border-brand-accent bg-brand-accent text-[#001529]' : 'border-white/15 text-white/25',
                )}
              >
                <Icone size={14} />
              </span>
              <span
                className={cn('h-px flex-1', i === ETAPAS.length - 1 ? 'bg-transparent' : i < chegouAte ? 'bg-brand-accent/60' : 'bg-white/10')}
              />
            </div>
            <span className={cn('text-[10px] font-bold uppercase leading-tight tracking-wide', vencida ? 'text-white/70' : 'text-white/25')}>
              {etapa.rotulo}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ListaDePedidos({
  pedidos,
  erro,
  aoComprar,
  clientePhone,
}: {
  pedidos: PedidoDoCliente[] | null;
  erro: string;
  aoComprar: () => void;
  clientePhone: string;
}) {
  const [pedidoEmPagamento, setPedidoEmPagamento] = useState<PedidoDoCliente | null>(null);

  if (erro) return <Aviso texto={erro} tipo="erro" />;
  if (!pedidos) return <p className="text-sm text-white/40">Carregando seus pedidos...</p>;

  if (pedidos.length === 0) {
    return (
      <div className="rounded-2xl border border-white/5 bg-white/[0.02] p-10 text-center">
        <p className="text-sm text-white/50">Voce ainda nao tem pedidos por aqui.</p>
        <button
          type="button"
          onClick={aoComprar}
          className="mt-5 rounded-xl bg-brand-accent px-6 py-3 text-xs font-black uppercase text-[#001529] transition hover:bg-brand-accent/90"
        >
          Ver a loja
        </button>
      </div>
    );
  }

  const abrirPagamentoDoPedido = (referencia: string) => {
    // Redireciona para a página de pagamento do pedido
    window.location.href = `/pedido-confirmado?referencia=${encodeURIComponent(referencia)}`;
  };

  return (
    <>
      {/* Modal de pagamento */}
      {pedidoEmPagamento && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-brand-bg p-6 md:p-8">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-2xl font-bold">Finalizar pagamento</h2>
              <button
                type="button"
                onClick={() => setPedidoEmPagamento(null)}
                className="rounded-full p-2 hover:bg-white/10"
              >
                <X size={20} aria-label="Fechar modal" />
              </button>
            </div>

            <ModalPagamentoDoPedido
              pedido={pedidoEmPagamento}
              clientePhone={clientePhone}
              onPago={() => {
                setPedidoEmPagamento(null);
                // Recarrega a lista de pedidos
                window.location.reload();
              }}
              onFechar={() => setPedidoEmPagamento(null)}
            />
          </div>
        </div>
      )}

      <div className="space-y-4">
        {pedidos.map((pedido) => (
        <div key={`${pedido.origem}-${pedido.id}`} className="rounded-2xl border border-white/5 bg-white/[0.02] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold">Pedido {pedido.referencia}</p>
              <p className="mt-0.5 text-[11px] uppercase tracking-widest text-white/35">
                {new Date(pedido.criadoEm).toLocaleDateString('pt-BR')} ·{' '}
                {pedido.origem === 'loja' ? 'Comprado na loja' : 'Comprado no site'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-lg font-bold text-brand-accent">{moeda.format(pedido.total)}</p>
              <p className="text-[11px] uppercase tracking-widest text-white/40">
                {situacoes[pedido.situacao] || pedido.situacao}
              </p>
            </div>
          </div>

          {/* Botão para pagar pendências */}
          {pedido.situacao === 'pending' && (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setPedidoEmPagamento(pedido)}
                className="rounded-xl bg-brand-accent px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-[#001529] transition hover:brightness-110"
              >
                Pagar agora
              </button>
            </div>
          )}

          {/* So para pedido do site: venda de balcao nao tem etapa de
              envio nenhuma, a pessoa saiu da loja com a sacola. */}
          {pedido.origem === 'site' && (
            <div className="mt-5 border-t border-white/5 pt-5">
              <LinhaDoTempo situacao={pedido.situacao} />
            </div>
          )}

          <div className="mt-4 space-y-1 border-t border-white/5 pt-3 text-xs text-white/50">
            {pedido.itens.map((item, i) => (
              <p key={i}>
                {item.quantity}x {item.name}
                {item.variantLabel ? ` (${item.variantLabel})` : ''}
                {item.personalization ? ` · ${item.personalization}` : ''}
              </p>
            ))}
          </div>

          {pedido.transportadora && (
            <p className="mt-3 text-[11px] uppercase tracking-widest text-white/35">
              Entrega por {pedido.transportadora}
              {pedido.servico ? ` · ${pedido.servico}` : ''}
              {pedido.prazoEmDias ? ` · ate ${pedido.prazoEmDias} dia(s) uteis apos a postagem` : ''}
            </p>
          )}

          {pedido.rastreio && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-white/5 bg-white/[0.02] p-3">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-widest text-white/35">Codigo de rastreio</p>
                <p className="truncate font-mono text-sm font-bold text-white/80">{pedido.rastreio}</p>
              </div>

              {/* Pagina publica do Melhor Rastreio: reconhece a
                  transportadora pelo codigo, entao serve para Correios,
                  Jadlog e o resto sem a loja ter que saber qual e. */}
              {pedido.linkDeRastreio && (
                <a
                  href={pedido.linkDeRastreio}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-xl bg-brand-accent px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-[#001529] transition hover:bg-brand-accent/90"
                >
                  <Truck size={14} /> Rastrear
                </a>
              )}
            </div>
          )}
        </div>
      ))}
      </div>
    </>
  );
}

function ModalPagamentoDoPedido({
  pedido,
  clientePhone,
  onPago,
  onFechar,
}: {
  pedido: PedidoDoCliente;
  clientePhone: string;
  onPago: () => void;
  onFechar: () => void;
}) {
  const [meiosDisponiveis, setMeiosDisponiveis] = useState<string[]>([]);
  const [meioSelecionado, setMeioSelecionado] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState('');
  const [cobranca, setCobranca] = useState<any>(null);

  useEffect(() => {
    // Carregar meios de pagamento disponíveis
    fetch('/pagamento/meios')
      .then((res) => (res.ok ? res.json() : { meios: [] }))
      .then((dados) => {
        const meios = Array.isArray(dados?.meios) ? dados.meios : [];
        setMeiosDisponiveis(meios);
        if (meios.length > 0) setMeioSelecionado(meios[0]);
      })
      .catch(() => setErro('Não conseguimos carregar as formas de pagamento'))
      .finally(() => setCarregando(false));
  }, []);

  const gerarCobranca = async () => {
    if (!meioSelecionado) return;

    setProcessando(true);
    setErro('');

    try {
      const payload = {
        reference: pedido.referencia,
        phone: clientePhone,
        meio: meioSelecionado,
      };

      console.log("========================================");
      console.log("[FRONTEND] *** ENVIANDO PAGAMENTO ***");
      console.log("========================================");
      console.log("meioSelecionado state:", meioSelecionado);
      console.log("meiosDisponiveis:", meiosDisponiveis);
      console.log("Payload completo:", payload);
      console.log("========================================");

      const res = await fetch('/pagamento/cobrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const dados = await res.json().catch(() => ({}));

      if (!res.ok) {
        console.error("[FRONTEND] ERRO na resposta:", {
          status: res.status,
          message: dados.message,
          dados
        });
        setErro(dados.message || 'Não foi possível gerar a cobrança');
        setProcessando(false);
        return;
      }

      setCobranca(dados.cobranca);
      setProcessando(false);
    } catch {
      setErro('Falha de conexão');
      setProcessando(false);
    }
  };

  if (carregando) {
    return <div className="text-center text-sm text-gray-300">Carregando opções de pagamento...</div>;
  }

  if (erro && !cobranca) {
    return <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-200">{erro}</div>;
  }

  if (cobranca) {
    // Renderizar tela de pagamento específica
    if (cobranca.meio === 'pix') {
      return (
        <div className="space-y-4">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-accent">Pague com PIX</p>
          {cobranca.qrCodeBase64 && (
            <img
              src={`data:image/png;base64,${cobranca.qrCodeBase64}`}
              alt="QR Code do PIX"
              className="mx-auto h-48 w-48 rounded-xl bg-white p-2"
            />
          )}
          <div>
            <p className="mb-2 text-xs uppercase tracking-widest text-gray-400">Ou use o copia-e-cola</p>
            <p className="break-all rounded-xl border border-white/10 bg-white/[0.03] p-3 font-mono text-xs text-gray-300">
              {cobranca.copiaECola}
            </p>
          </div>
          <p className="text-xs text-gray-400">Assim que confirmar o pagamento, seu pedido será atualizado.</p>
          <button
            type="button"
            onClick={onPago}
            className="w-full rounded-xl bg-emerald-500 py-2 text-xs font-bold uppercase text-white transition hover:bg-emerald-600"
          >
            Já confirmei o pagamento
          </button>
        </div>
      );
    }

    if (cobranca.meio === 'boleto') {
      return (
        <div className="space-y-4">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-accent">Boleto gerado</p>
          {cobranca.linhaDigitavel && (
            <div>
              <p className="mb-2 text-xs uppercase tracking-widest text-gray-400">Linha digitável</p>
              <p className="break-all rounded-xl border border-white/10 bg-white/[0.03] p-3 font-mono text-sm text-gray-200">
                {cobranca.linhaDigitavel}
              </p>
            </div>
          )}
          {cobranca.url && (
            <a
              href={cobranca.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded-xl bg-brand-accent py-2.5 text-center text-xs font-bold uppercase text-[#001529] transition hover:brightness-110"
            >
              Baixar boleto em PDF
            </a>
          )}
          <p className="text-xs text-gray-400">
            Vence em {new Date(cobranca.vence).toLocaleDateString('pt-BR')}
          </p>
          <button
            type="button"
            onClick={onFechar}
            className="w-full rounded-xl border border-white/15 py-2 text-xs font-bold uppercase transition hover:bg-white/10"
          >
            Fechar
          </button>
        </div>
      );
    }

    if (cobranca.meio === 'cartao') {
      return <CartaoDeCredito reference={pedido.referencia} phone={clientePhone} total={pedido.total} onPago={onPago} />;
    }

    if (cobranca.meio === 'link') {
      return (
        <div className="space-y-4">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-accent">Link de Pagamento</p>
          <p className="text-sm text-gray-300">Você será redirecionado para a tela de pagamento segura.</p>
          <a
            href={cobranca.url}
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-xl bg-brand-accent py-3 text-center text-xs font-bold uppercase text-[#001529] transition hover:brightness-110"
          >
            Clique aqui para pagar
          </a>
          <button
            type="button"
            onClick={onFechar}
            className="w-full rounded-xl border border-white/15 py-2 text-xs font-bold uppercase transition hover:bg-white/10"
          >
            Fechar
          </button>
        </div>
      );
    }
  }

  // Tela de seleção de forma de pagamento
  return (
    <div className="space-y-4">
      {meiosDisponiveis.length === 0 ? (
        <p className="text-sm text-gray-400">Nenhuma forma de pagamento disponível no momento</p>
      ) : (
        <>
          <p className="text-sm text-gray-300">Escolha a forma de pagamento:</p>
          <div className="grid gap-2">
            {meiosDisponiveis.map((meio) => (
              <label
                key={meio}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition',
                  meioSelecionado === meio
                    ? 'border-brand-accent/60 bg-brand-accent/10'
                    : 'border-white/10 hover:border-white/25',
                )}
              >
                <input
                  type="radio"
                  name="pagamento"
                  value={meio}
                  checked={meioSelecionado === meio}
                  onChange={(e) => {
                    console.log("[FRONTEND] Selecionando meio:", e.target.value);
                    setMeioSelecionado(e.target.value);
                  }}
                  className="h-4 w-4 accent-brand-accent"
                />
                <span className="text-sm font-bold uppercase">
                  {meio === 'pix' && 'PIX'}
                  {meio === 'boleto' && 'Boleto'}
                  {meio === 'cartao' && 'Cartão de Crédito'}
                  {meio === 'link' && 'Link de Pagamento'}
                </span>
              </label>
            ))}
          </div>

          <button
            type="button"
            onClick={gerarCobranca}
            disabled={processando || !meioSelecionado}
            className="w-full rounded-xl bg-brand-accent py-3 text-xs font-bold uppercase text-[#001529] transition hover:brightness-110 disabled:opacity-50"
          >
            {processando ? 'Processando...' : 'Continuar com ' + meioSelecionado.toUpperCase()}
          </button>

          {erro && <p className="text-xs text-red-300">{erro}</p>}
        </>
      )}
    </div>
  );
}

function MeusDados({ conta }: { conta: ReturnType<typeof useConta> }) {
  const cliente = conta.cliente!;
  const [dados, setDados] = useState({
    name: cliente.name,
    phone: cliente.phone,
    cep: cliente.cep,
    address: cliente.address,
    number: cliente.number,
    complement: cliente.complement,
    district: cliente.district,
    city: cliente.city,
    uf: cliente.uf,
    marketingOptIn: cliente.marketingOptIn,
  });
  const [senhas, setSenhas] = useState({ atual: '', nova: '' });
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const mudar = (chave: string, valor: string | boolean) => setDados((atual) => ({ ...atual, [chave]: valor }));

  const salvar = async () => {
    setOcupado(true);
    setErro('');
    setAviso('');

    try {
      const atualizado = await pedir<ContaDoCliente>('/eu', { metodo: 'PUT', token: conta.token, corpo: dados });
      conta.setCliente(atualizado);
      setAviso('Dados salvos.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel salvar.');
    } finally {
      setOcupado(false);
    }
  };

  const trocarSenha = async () => {
    setOcupado(true);
    setErro('');
    setAviso('');

    try {
      await pedir<{ message: string }>('/senha', { metodo: 'PUT', token: conta.token, corpo: senhas });
      setSenhas({ atual: '', nova: '' });
      setAviso('Senha alterada.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Nao foi possivel trocar a senha.');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="space-y-6">
      <Aviso texto={erro} tipo="erro" />
      <Aviso texto={aviso} tipo="ok" />

      <div className="rounded-2xl border border-white/5 bg-white/[0.02] p-5">
        <p className="mb-4 text-[10px] font-bold uppercase tracking-widest text-white/40">Dados e endereco de entrega</p>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={rotulo}>Nome</label>
            <input value={dados.name} onChange={(e) => mudar('name', e.target.value)} className={campo} />
          </div>
          <div>
            <label className={rotulo}>Telefone</label>
            <input value={dados.phone} onChange={(e) => mudar('phone', e.target.value)} className={campo} />
          </div>
          <div>
            <label className={rotulo}>CEP</label>
            <input value={dados.cep} onChange={(e) => mudar('cep', e.target.value)} inputMode="numeric" className={campo} />
          </div>
          <div className="sm:col-span-2">
            <label className={rotulo}>Rua</label>
            <input value={dados.address} onChange={(e) => mudar('address', e.target.value)} className={campo} />
          </div>
          <div>
            <label className={rotulo}>Numero</label>
            <input value={dados.number} onChange={(e) => mudar('number', e.target.value)} className={campo} />
          </div>
          <div>
            <label className={rotulo}>Complemento</label>
            <input value={dados.complement} onChange={(e) => mudar('complement', e.target.value)} className={campo} />
          </div>
          <div>
            <label className={rotulo}>Bairro</label>
            <input value={dados.district} onChange={(e) => mudar('district', e.target.value)} className={campo} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className={rotulo}>Cidade</label>
              <input value={dados.city} onChange={(e) => mudar('city', e.target.value)} className={campo} />
            </div>
            <div>
              <label className={rotulo}>UF</label>
              <input value={dados.uf} onChange={(e) => mudar('uf', e.target.value)} maxLength={2} className={campo} />
            </div>
          </div>
        </div>

        <label className="mt-4 flex cursor-pointer items-center gap-3 text-xs text-white/50">
          <input
            type="checkbox"
            checked={dados.marketingOptIn}
            onChange={(e) => mudar('marketingOptIn', e.target.checked)}
            className="h-4 w-4 accent-brand-accent"
          />
          Quero receber novidades e promocoes.
        </label>

        <button
          type="button"
          onClick={salvar}
          disabled={ocupado}
          className="mt-5 rounded-xl bg-brand-accent px-6 py-3 text-xs font-black uppercase text-[#001529] transition hover:bg-brand-accent/90 disabled:opacity-40"
        >
          Salvar
        </button>
      </div>

      <div className="rounded-2xl border border-white/5 bg-white/[0.02] p-5">
        <p className="mb-4 text-[10px] font-bold uppercase tracking-widest text-white/40">Trocar a senha</p>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={rotulo}>Senha atual</label>
            <input
              type="password"
              value={senhas.atual}
              onChange={(e) => setSenhas((s) => ({ ...s, atual: e.target.value }))}
              autoComplete="current-password"
              className={campo}
            />
          </div>
          <div>
            <label className={rotulo}>Senha nova</label>
            <input
              type="password"
              value={senhas.nova}
              onChange={(e) => setSenhas((s) => ({ ...s, nova: e.target.value }))}
              autoComplete="new-password"
              className={campo}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={trocarSenha}
          disabled={ocupado || !senhas.atual || !senhas.nova}
          className="mt-5 rounded-xl border border-white/15 px-6 py-3 text-xs font-black uppercase text-white/70 transition hover:border-white/40 hover:text-white disabled:opacity-40"
        >
          Trocar a senha
        </button>
      </div>
    </div>
  );
}
