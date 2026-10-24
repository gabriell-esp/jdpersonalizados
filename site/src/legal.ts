// Textos legais da loja.
//
// IMPORTANTE: sao minutas. Antes de publicar, peca a revisao de um advogado -
// principalmente a politica de troca, porque a regra de produto personalizado
// tem interpretacoes diferentes nos tribunais.
//
// Os dados da empresa vem do cadastro (Configuracoes > Empresa) e sao
// publicados junto com o catalogo, para nunca ficarem desatualizados aqui.

export type CompanyLegal = {
  legalName?: string;
  tradeName?: string;
  cnpj?: string;
  stateRegistration?: string;
  email?: string;
  phone?: string;
  cep?: string;
  address?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  uf?: string;
};

export type LegalSection = { heading?: string; paragraphs: string[]; list?: string[] };
export type LegalDocument = { title: string; updatedAt: string; intro: string; sections: LegalSection[] };

export const formatCnpj = (value?: string) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length !== 14) return value || '';
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
};

export const formatPhone = (value?: string) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 11) return digits.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3');
  if (digits.length === 10) return digits.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3');
  return value || '';
};

export const formatCep = (value?: string) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length === 8 ? digits.replace(/^(\d{5})(\d{3})$/, '$1-$2') : value || '';
};

export function formatAddress(company: CompanyLegal) {
  const linha1 = [company.address, company.number].filter(Boolean).join(', ');
  const linha2 = [company.district, company.city && `${company.city}${company.uf ? ` - ${company.uf}` : ''}`]
    .filter(Boolean)
    .join(', ');
  const cep = formatCep(company.cep);

  return [linha1, company.complement, linha2, cep && `CEP ${cep}`].filter(Boolean).join(' - ');
}

/** Identificacao obrigatoria do fornecedor (Decreto 7.962/2013, art. 2o). */
export function companyIdentification(company: CompanyLegal) {
  return [
    company.legalName && `Razao social: ${company.legalName}`,
    company.tradeName && company.tradeName !== company.legalName && `Nome fantasia: ${company.tradeName}`,
    company.cnpj && `CNPJ: ${formatCnpj(company.cnpj)}`,
    company.stateRegistration && `Inscricao estadual: ${company.stateRegistration}`,
    formatAddress(company) && `Endereco: ${formatAddress(company)}`,
    company.email && `E-mail: ${company.email}`,
    company.phone && `Telefone: ${formatPhone(company.phone)}`,
  ].filter(Boolean) as string[];
}

const UPDATED_AT = '24 de outubro de 2026';

export function privacyPolicy(company: CompanyLegal): LegalDocument {
  const contato = company.email || 'o e-mail informado nesta pagina';

  return {
    title: 'Política de Privacidade',
    updatedAt: UPDATED_AT,
    intro:
      'Esta política explica quais dados pessoais coletamos, por que coletamos, com quem compartilhamos e como você pode exercer seus direitos. Ela segue a Lei Geral de Proteção de Dados (Lei 13.709/2018).',
    sections: [
      {
        heading: 'Quem é o controlador dos seus dados',
        paragraphs: ['O controlador dos dados tratados nesta loja é:'],
        list: companyIdentification(company),
      },
      {
        heading: 'Quais dados coletamos',
        paragraphs: ['Coletamos apenas o necessário para concluir sua compra e cumprir obrigações legais:'],
        list: [
          'Nome completo — para identificar o pedido e emitir a nota fiscal.',
          'Telefone/WhatsApp — para falar sobre o pedido e a entrega.',
          'E-mail — para enviar o link de pagamento, a confirmação e a nota fiscal.',
          'CPF ou CNPJ — exigido pela legislação fiscal para a emissão da nota.',
          'Endereço de entrega — para enviar o produto.',
          'Dados de personalização (texto, arte ou imagem enviada) — para produzir o item como você pediu.',
          'Dados de navegação (cookies) — conforme sua escolha no aviso de cookies.',
        ],
      },
      {
        heading: 'Por que tratamos cada dado (base legal)',
        paragraphs: [
          'Nome, telefone, e-mail, endereço e dados de personalização são tratados para a execução do contrato de compra e venda (art. 7º, V, da LGPD).',
          'CPF/CNPJ e os dados da nota fiscal são tratados para cumprimento de obrigação legal e regulatória (art. 7º, II).',
          'Cookies de análise e de marketing dependem do seu consentimento (art. 7º, I), que você pode conceder ou recusar livremente e mudar quando quiser.',
          'Registros de acesso são mantidos por obrigação legal do Marco Civil da Internet (Lei 12.965/2014, art. 15).',
        ],
      },
      {
        heading: 'Com quem compartilhamos',
        paragraphs: ['Compartilhamos o mínimo necessário, apenas com quem participa da operação:'],
        list: [
          'Meio de pagamento — recebe os dados necessários para processar a cobrança. Os dados do cartão são digitados no ambiente do provedor: nós não temos acesso a eles e não os armazenamos.',
          'Transportadora ou serviço de frete — recebe nome, endereço e telefone para entregar o pedido.',
          'Provedor de emissão de nota fiscal — recebe os dados exigidos pela legislação.',
          'Autoridades públicas — quando houver obrigação legal ou ordem judicial.',
        ],
      },
      {
        heading: 'Por quanto tempo guardamos',
        paragraphs: [
          'Dados de pedidos e notas fiscais são mantidos pelo prazo exigido pela legislação fiscal (em regra, 5 anos).',
          'Dados de personalização são mantidos enquanto durar a produção e o prazo de garantia do produto.',
          'Registros de acesso são mantidos por 6 meses, conforme o Marco Civil da Internet.',
          'Encerrados esses prazos, os dados são eliminados ou anonimizados.',
        ],
      },
      {
        heading: 'Seus direitos',
        paragraphs: [
          'A LGPD garante a você, a qualquer momento e sem custo, os direitos de: confirmar que tratamos seus dados; acessá-los; corrigir dados incompletos ou desatualizados; solicitar anonimização, bloqueio ou eliminação de dados desnecessários; pedir a portabilidade; revogar o consentimento; e se opor a um tratamento feito sem consentimento.',
          `Para exercer qualquer desses direitos, escreva para ${contato}. Responderemos no menor prazo possível e, em regra, em até 15 dias.`,
          'A revogação do consentimento para cookies não apaga o que foi tratado licitamente antes dela, e não impede a conclusão de compras já realizadas.',
        ],
      },
      {
        heading: 'Segurança',
        paragraphs: [
          'Adotamos medidas técnicas e administrativas para proteger seus dados, entre elas: controle de acesso por perfil, senhas armazenadas de forma irreversível, credenciais de serviços externos guardadas de forma cifrada e separação entre a base da loja e a base administrativa.',
          'Nenhum sistema é infalível. Se ocorrer um incidente de segurança com risco relevante a você, comunicaremos você e a Autoridade Nacional de Proteção de Dados (ANPD), conforme o art. 48 da LGPD.',
        ],
      },
      {
        heading: 'Crianças e adolescentes',
        paragraphs: [
          'A loja não é direcionada a menores de 18 anos e não coletamos intencionalmente dados de crianças. Se identificarmos um cadastro nessas condições, os dados serão eliminados.',
        ],
      },
      {
        heading: 'Alterações desta política',
        paragraphs: [
          `Esta política pode ser atualizada. A data da última alteração é sempre indicada no topo (${UPDATED_AT}). Mudanças relevantes serão informadas na própria loja.`,
        ],
      },
    ],
  };
}

export function termsOfService(company: CompanyLegal): LegalDocument {
  const nome = company.tradeName || company.legalName || 'a loja';

  return {
    title: 'Termos de Uso',
    updatedAt: UPDATED_AT,
    intro: `Estes termos regem o uso desta loja e a compra de produtos. Ao finalizar um pedido, você declara que leu e concorda com eles.`,
    sections: [
      {
        heading: 'Quem somos',
        paragraphs: ['Esta loja é operada por:'],
        list: companyIdentification(company),
      },
      {
        heading: 'Produtos e personalização',
        paragraphs: [
          'Vendemos brindes e produtos personalizados. Itens personalizados são produzidos sob medida a partir do texto, da arte ou da imagem que você envia.',
          'Você é responsável pelo conteúdo que enviar para personalização e declara ter o direito de usá-lo. Não produzimos peças com conteúdo ilícito, ofensivo, discriminatório ou que viole direitos de terceiros, incluindo marcas e direitos autorais. Nesses casos, o pedido é cancelado e o valor devolvido.',
          'Pequenas variações de cor entre a imagem exibida na tela e o produto físico podem ocorrer, por causa da calibração de cada monitor e das características do material.',
        ],
      },
      {
        heading: 'Preços e pagamento',
        paragraphs: [
          'Os preços exibidos estão em reais e incluem os tributos aplicáveis. O valor final, com frete e eventuais descontos, é apresentado antes da confirmação do pedido.',
          'O pedido só é encaminhado para produção após a confirmação do pagamento.',
          'Em caso de erro evidente de preço, entraremos em contato antes de produzir e você poderá confirmar pelo valor correto ou cancelar com devolução integral.',
        ],
      },
      {
        heading: 'Prazos',
        paragraphs: [
          'O prazo de produção e o prazo de entrega são informados no pedido e começam a contar da confirmação do pagamento e, quando houver personalização, da aprovação da arte.',
          'Prazos de transporte dependem da transportadora e podem ser afetados por eventos fora do nosso controle. Se houver atraso relevante, avisaremos você.',
        ],
      },
      {
        heading: 'Cancelamento, troca e devolução',
        paragraphs: [
          'As regras estão detalhadas na Política de Trocas, Devoluções e Reembolso, que faz parte destes termos.',
        ],
      },
      {
        heading: 'Uso da loja',
        paragraphs: [
          'Você se compromete a fornecer informações verdadeiras e a não utilizar a loja para fins ilícitos, nem tentar obter acesso não autorizado aos nossos sistemas.',
          'O conteúdo da loja (textos, imagens, marca e layout) é protegido e não pode ser reproduzido sem autorização.',
        ],
      },
      {
        heading: 'Limites de responsabilidade',
        paragraphs: [
          'Respondemos pelos vícios e defeitos dos produtos nos termos do Código de Defesa do Consumidor. Nada nestes termos afasta ou limita direitos que a lei garante ao consumidor.',
          'Não respondemos por indisponibilidades temporárias da loja decorrentes de manutenção ou de falhas de terceiros, nem por danos causados por uso do produto em desacordo com sua finalidade.',
        ],
      },
      {
        heading: 'Atendimento',
        paragraphs: [
          `Fale conosco por ${company.email || 'nosso e-mail'}${company.phone ? ` ou pelo telefone ${formatPhone(company.phone)}` : ''}. Registramos seu atendimento e respondemos no menor prazo possível.`,
        ],
      },
      {
        heading: 'Lei aplicável e foro',
        paragraphs: [
          'Estes termos são regidos pela lei brasileira. Fica eleito o foro do domicílio do consumidor para dirimir eventuais controvérsias, conforme o Código de Defesa do Consumidor.',
        ],
      },
    ],
  };
}

export function refundPolicy(company: CompanyLegal): LegalDocument {
  return {
    title: 'Trocas, Devoluções e Reembolso',
    updatedAt: UPDATED_AT,
    intro:
      'Esta política explica quando e como você pode desistir da compra, trocar ou devolver um produto, e como o dinheiro é devolvido. Ela segue o Código de Defesa do Consumidor.',
    sections: [
      {
        heading: 'Direito de arrependimento: 7 dias',
        paragraphs: [
          'Como a compra é feita pela internet, você pode desistir dela em até 7 dias corridos, contados do recebimento do produto, sem precisar justificar o motivo (art. 49 do Código de Defesa do Consumidor).',
          'Esse direito vale também para os produtos personalizados. Pedimos apenas que o produto seja devolvido em boas condições, com os acessórios e a embalagem que o acompanharam.',
          'Nesse caso, devolvemos o valor integral que você pagou, incluindo o frete, e os custos da devolução ficam por nossa conta.',
        ],
      },
      {
        heading: 'Produto com defeito',
        paragraphs: [
          'Se o produto apresentar defeito, você tem 30 dias para reclamar, contados da entrega, quando o produto for não durável, e 90 dias quando for durável (art. 26 do Código de Defesa do Consumidor). Se o defeito só aparecer com o uso, o prazo conta do momento em que ele ficar evidente.',
          'Teremos até 30 dias para resolver. Não resolvido o defeito nesse prazo, você escolhe entre: a troca por outro produto igual, a devolução integral do valor pago com correção, ou o abatimento proporcional do preço.',
        ],
      },
      {
        heading: 'Produto errado ou danificado no transporte',
        paragraphs: [
          'Se receber um produto diferente do que pediu, ou danificado no transporte, avise em até 7 dias do recebimento, de preferência com fotos. A coleta e o reenvio são por nossa conta, sem custo para você.',
        ],
      },
      {
        heading: 'Erro na personalização',
        paragraphs: [
          'Se a personalização sair diferente do que você aprovou, refazemos o produto sem custo ou devolvemos o valor pago, como você preferir.',
          'Se o erro estiver no material enviado por você (por exemplo, um nome digitado errado na hora do pedido), podemos refazer a peça cobrando apenas o custo de produção. Avise o quanto antes: se a produção ainda não tiver começado, o ajuste é gratuito.',
        ],
      },
      {
        heading: 'Como solicitar',
        paragraphs: [
          `Escreva para ${company.email || 'o nosso e-mail'} informando o número do pedido e o motivo. Respondemos com as instruções de devolução e o código de postagem, quando for o caso.`,
          'Você não precisa pagar nada adiantado para devolver um produto com defeito, errado ou dentro do prazo de arrependimento.',
        ],
      },
      {
        heading: 'Prazo e forma do reembolso',
        paragraphs: [
          'O reembolso é feito pelo mesmo meio de pagamento usado na compra.',
          'Pagamentos por PIX ou boleto são devolvidos em até 10 dias úteis após recebermos o produto ou confirmarmos o cancelamento.',
          'Pagamentos por cartão de crédito são estornados junto à administradora; o prazo de aparecer na fatura depende dela e costuma levar de uma a duas faturas.',
          'Em caso de cancelamento antes do envio, o reembolso é integral e independe de devolução.',
        ],
      },
    ],
  };
}

export function cookiePolicy(company: CompanyLegal): LegalDocument {
  return {
    title: 'Política de Cookies',
    updatedAt: UPDATED_AT,
    intro:
      'Cookies são pequenos arquivos que um site guarda no seu navegador. Explicamos abaixo quais usamos e como você controla cada um deles.',
    sections: [
      {
        heading: 'Cookies necessários',
        paragraphs: [
          'São indispensáveis para a loja funcionar: guardam o conteúdo do seu carrinho e a sua escolha sobre os demais cookies.',
          'Por serem essenciais ao serviço que você pediu, não dependem de consentimento e não podem ser desativados.',
        ],
      },
      {
        heading: 'Cookies de análise',
        paragraphs: [
          'Ajudam a entender quais páginas são mais visitadas, de forma agregada, para melhorarmos a loja.',
          'Só são ativados se você autorizar, e você pode mudar de ideia quando quiser.',
        ],
      },
      {
        heading: 'Cookies de marketing',
        paragraphs: [
          'Permitem medir o resultado de anúncios e exibir ofertas mais relevantes, inclusive em plataformas de terceiros.',
          'Só são ativados se você autorizar. Enquanto não houver autorização, nenhum script de rastreamento de terceiros é carregado.',
        ],
      },
      {
        heading: 'Como mudar sua escolha',
        paragraphs: [
          'Use o botão "Preferências de cookies", disponível no rodapé de todas as páginas, para revisar ou revogar sua escolha a qualquer momento.',
          'Você também pode apagar os cookies pelas configurações do seu navegador. Isso pode fazer você perder o conteúdo do carrinho.',
        ],
      },
      {
        heading: 'Dúvidas',
        paragraphs: [
          `Para qualquer dúvida sobre cookies ou dados pessoais, escreva para ${company.email || 'o nosso e-mail'}.`,
        ],
      },
    ],
  };
}

export const legalDocuments = {
  privacidade: privacyPolicy,
  termos: termsOfService,
  trocas: refundPolicy,
  cookies: cookiePolicy,
} as const;

export type LegalPageKey = keyof typeof legalDocuments;

export const legalPageTitles: Record<LegalPageKey, string> = {
  privacidade: 'Política de Privacidade',
  termos: 'Termos de Uso',
  trocas: 'Trocas, Devoluções e Reembolso',
  cookies: 'Política de Cookies',
};
