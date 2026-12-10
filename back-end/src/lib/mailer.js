const nodemailer = require("nodemailer");
const prisma = require("./prisma");
const { decryptSecret } = require("./integrations");

// Envio de e-mail usando o servidor SMTP cadastrado em Configuracoes.
// Sem SMTP configurado nada quebra: a mensagem e registrada no log e o fluxo
// segue, para o pedido nunca ficar preso por causa de e-mail.

function currency(value) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value || 0));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]
  );
}

async function loadTransport() {
  const config = await prisma.emailConfig.findFirst({ orderBy: { createdAt: "desc" } });

  if (!config?.smtpHost || !config?.smtpUser) return null;

  return {
    transporter: nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort || 587,
      secure: Boolean(config.smtpSecure),
      // A senha fica cifrada no banco. Valor antigo, gravado em texto puro,
      // continua sendo lido: decryptSecret devolve como esta quando nao
      // reconhece o formato.
      auth: { user: config.smtpUser, pass: decryptSecret(config.smtpPassword) },
    }),
    from: `"${config.senderName || "JD Personalizacoes"}" <${config.senderEmail || config.smtpUser}>`,
  };
}

/**
 * Confere se o SMTP cadastrado aceita a conexao e o login.
 *
 * Salvar sem testar deixa a falha aparecer so no primeiro pedido, quando o
 * cliente ja esta esperando a confirmacao.
 */
async function verificarSmtp() {
  const transport = await loadTransport();

  if (!transport) {
    throw new Error("Preencha pelo menos o servidor e o usuario SMTP.");
  }

  await transport.transporter.verify();
  return "Conectado ao servidor de e-mail.";
}

async function sendEmail({ to, subject, html }) {
  if (!to) return { sent: false, reason: "Pedido sem e-mail do cliente." };

  const transport = await loadTransport();

  if (!transport) {
    console.log(`[email] SMTP nao configurado. Mensagem nao enviada: "${subject}" para ${to}`);
    return { sent: false, reason: "SMTP nao configurado." };
  }

  try {
    await transport.transporter.sendMail({ from: transport.from, to, subject, html });
    return { sent: true };
  } catch (error) {
    console.error(`[email] Falha ao enviar "${subject}" para ${to}:`, error.message);
    return { sent: false, reason: error.message };
  }
}

function layout(titulo, corpo) {
  return `<!doctype html>
<html lang="pt-BR"><body style="margin:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#0b1a2b">
  <div style="max-width:560px;margin:0 auto;padding:24px">
    <div style="background:#001529;color:#FFC200;padding:20px 24px;border-radius:12px 12px 0 0">
      <strong style="font-size:18px;letter-spacing:1px">JD PERSONALIZACOES</strong>
    </div>
    <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;border:1px solid #e3e8ee;border-top:0">
      <h1 style="margin:0 0 16px;font-size:20px">${escapeHtml(titulo)}</h1>
      ${corpo}
    </div>
    <p style="color:#6b7a8c;font-size:12px;text-align:center;margin-top:16px">
      Este e um e-mail automatico. Em caso de duvida, responda esta mensagem.
    </p>
  </div>
</body></html>`;
}

function itemsTable(items) {
  const linhas = (items || [])
    .map(
      (item) => `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #eef1f5">
          ${escapeHtml(item.quantity)}x ${escapeHtml(item.name)}
          ${item.variantLabel ? `<br><span style="color:#6b7a8c;font-size:12px">${escapeHtml(item.variantLabel)}</span>` : ""}
          ${item.personalization ? `<br><span style="color:#8a6500;font-size:12px">Personalizado: ${escapeHtml(item.personalization)}</span>` : ""}
        </td>
        <td style="padding:8px 0;border-bottom:1px solid #eef1f5;text-align:right;white-space:nowrap">
          ${currency(item.lineTotal)}
        </td>
      </tr>`
    )
    .join("");

  return `<table style="width:100%;border-collapse:collapse;margin:16px 0">${linhas}</table>`;
}

function botao(url, texto) {
  return `<p style="margin:24px 0">
    <a href="${escapeHtml(url)}" style="background:#FFC200;color:#001529;padding:14px 24px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block">
      ${escapeHtml(texto)}
    </a>
  </p>`;
}

/** 1 de 3: pedido registrado, aqui esta o link para pagar. */
function paymentEmail(order) {
  const corpo = `
    <p>Ola, ${escapeHtml(order.customerName)}!</p>
    <p>Recebemos seu pedido <strong>${escapeHtml(order.reference)}</strong>. Para concluir, e so efetuar o pagamento:</p>
    ${itemsTable(order.items)}
    <p style="font-size:18px"><strong>Total: ${currency(order.total)}</strong></p>
    ${order.paymentUrl ? botao(order.paymentUrl, "Pagar agora") : "<p>Em instantes enviaremos o link de pagamento.</p>"}
    <p style="color:#6b7a8c;font-size:13px">Assim que o pagamento for confirmado, avisamos por e-mail.</p>`;

  return { subject: `Pedido ${order.reference} - aguardando pagamento`, html: layout("Falta pouco!", corpo) };
}

/** 2 de 3: pagamento confirmado. */
function confirmationEmail(order) {
  const corpo = `
    <p>Ola, ${escapeHtml(order.customerName)}!</p>
    <p>Seu pagamento do pedido <strong>${escapeHtml(order.reference)}</strong> foi confirmado. Ja comecamos a preparar tudo.</p>
    ${itemsTable(order.items)}
    <p style="font-size:18px"><strong>Total pago: ${currency(order.total)}</strong></p>
    ${order.address ? `<p style="color:#6b7a8c;font-size:13px">Entrega em: ${escapeHtml(order.address)}</p>` : ""}
    <p style="color:#6b7a8c;font-size:13px">A nota fiscal chega em outro e-mail.</p>`;

  return { subject: `Pagamento confirmado - pedido ${order.reference}`, html: layout("Pagamento confirmado", corpo) };
}

/** 3 de 3: nota fiscal emitida. */
function invoiceEmail(order) {
  const corpo = `
    <p>Ola, ${escapeHtml(order.customerName)}!</p>
    <p>A nota fiscal do pedido <strong>${escapeHtml(order.reference)}</strong> foi emitida.</p>
    ${order.invoiceUrl ? botao(order.invoiceUrl, "Baixar nota fiscal") : "<p>A nota estara disponivel em instantes.</p>"}
    <p style="color:#6b7a8c;font-size:13px">Guarde este documento: ele acompanha a garantia do produto.</p>`;

  return { subject: `Nota fiscal do pedido ${order.reference}`, html: layout("Nota fiscal emitida", corpo) };
}

/**
 * Cobranca de uma venda do painel: boleto ou link de pagamento.
 *
 * A venda da rua fechada no boleto nao tinha e-mail nenhum: o vendedor
 * combinava e alguem mandava o documento por fora. Este e o mesmo aviso que
 * o pedido da loja ja recebia, escrito para quem comprou pessoalmente.
 */
function cobrancaDaVenda({ customerName, reference, total, items, link, boleto }) {
  const comoPagar = boleto ? "o boleto" : "o link de pagamento";

  const corpo = [
    `<p>Ola, ${escapeHtml(customerName)}!</p>`,
    `<p>Seu pedido <strong>${escapeHtml(reference)}</strong> foi liberado. Segue ${comoPagar}:</p>`,
    itemsTable(items),
    `<p style="font-size:18px"><strong>Total: ${currency(total)}</strong></p>`,
    botao(link, boleto ? "Abrir o boleto" : "Pagar agora"),
    '<p style="color:#6b7a8c;font-size:13px">Assim que o pagamento for confirmado, avisamos por aqui.</p>',
  ].join("");

  return layout(boleto ? "Boleto do seu pedido" : "Pagamento do seu pedido", corpo);
}

/** Recuperacao de senha da conta do cliente na loja. */
function recuperacaoDeSenhaDoCliente(nome, link, minutos) {
  const corpo = `
    <p>Ola, ${escapeHtml(nome)}!</p>
    <p>Recebemos um pedido para redefinir a senha da sua conta na loja. Se foi voce, e so clicar no botao abaixo:</p>
    ${botao(link, "Criar uma senha nova")}
    <p style="color:#6b7a8c;font-size:13px">
      O link vale ${escapeHtml(minutos)} minutos e so pode ser usado uma vez.
      Se nao foi voce quem pediu, ignore esta mensagem: sua senha atual continua valendo.
    </p>`;

  return layout("Redefinir sua senha", corpo);
}

/**
 * Recuperacao de senha de quem trabalha no painel.
 *
 * Separado do e-mail do cliente de proposito: quem recebe este aqui tem acesso
 * a pedidos, precos e dados de cliente, entao o texto avisa o que fazer quando
 * o pedido nao partiu da pessoa - no da loja isso seria alarme falso.
 */
function recuperacaoDeSenhaDoPainel(nome, link, minutos) {
  const corpo = `
    <p>Ola, ${escapeHtml(nome)}!</p>
    <p>Recebemos um pedido para redefinir a sua senha do painel da JD Personalizacoes. Se foi voce, e so clicar no botao abaixo:</p>
    ${botao(link, "Criar uma senha nova")}
    <p style="color:#6b7a8c;font-size:13px">
      O link vale ${escapeHtml(minutos)} minutos e so pode ser usado uma vez.
      Se nao foi voce quem pediu, ignore esta mensagem: sua senha atual continua
      valendo. Mas avise o responsavel pelo sistema, porque alguem digitou o seu
      e-mail na tela de acesso.
    </p>`;

  return layout("Redefinir sua senha do painel", corpo);
}

module.exports = {
  cobrancaDaVenda,
  confirmationEmail,
  invoiceEmail,
  paymentEmail,
  recuperacaoDeSenhaDoCliente,
  recuperacaoDeSenhaDoPainel,
  sendEmail,
  verificarSmtp,
};
