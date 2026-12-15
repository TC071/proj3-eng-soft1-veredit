import { EmailTemplateData } from '../../../domain/EmailMessage';
import { EmailTemplate } from './EmailTemplate';
import { emailLayout, escapeHtml, formatDateTimeBR } from './html';

type Data = EmailTemplateData['paymentConfirmed'];

const credits = (n: number) => `${n} ${n === 1 ? 'crédito' : 'créditos'}`;

/** Valor em reais a partir dos centavos (ex.: 22500 -> "R$ 225,00"). */
export function formatBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100).replace(/\s/g, ' ');
}

const CONFIRMATION_LABELS: Record<Data['confirmationMethod'], string> = {
  SELF_DECLARED: 'declarado pelo comprador',
};

/**
 * REQ 07 (C05, ADR 8, P6): compra de créditos confirmada. Vai para quem comprou, com o número da
 * compra, o pacote, o valor e a forma de confirmação. Na simulação (P4) o pagamento é declarado
 * pelo próprio comprador, e o e-mail diz isso. Sem anexos e sem links públicos.
 */
export const paymentConfirmedTemplate: EmailTemplate<Data> = {
  subject: (data) => `Compra confirmada: +${credits(data.amountCredits)} no Veridit`,

  text: (data) =>
    [
      `Olá, ${data.name}.`,
      '',
      `Sua compra de créditos foi confirmada em ${formatDateTimeBR(data.confirmedAt)} (horário de Brasília).`,
      '',
      `Compra nº: ${data.purchaseId}`,
      `Pacote: ${data.packageName}`,
      `Créditos adicionados: ${credits(data.amountCredits)}`,
      `Valor: ${formatBRL(data.totalCents)} (PIX)`,
      `Pagamento: ${CONFIRMATION_LABELS[data.confirmationMethod]}`,
      `Saldo atual da organização: ${credits(data.newBalance)}`,
      '',
      `Acesse sua carteira no Veridit para consultar o extrato: ${data.walletUrl}`,
    ].join('\n'),

  html: (data) => {
    const row = (label: string, value: string) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;color:#555">${label}</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:right;overflow-wrap:anywhere">${value}</td>
      </tr>`;
    return emailLayout(
      'Compra confirmada',
      `<p style="margin:0 0 16px">Olá, ${escapeHtml(data.name)}.</p>
    <p style="margin:0 0 16px">Sua compra de créditos foi confirmada em
      <strong>${escapeHtml(formatDateTimeBR(data.confirmedAt))}</strong> (horário de Brasília).</p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:14px">${row(
      'Compra nº',
      `<span style="font-family:monospace">${escapeHtml(data.purchaseId)}</span>`
    )}${row('Pacote', escapeHtml(data.packageName))}${row(
      'Créditos adicionados',
      `<strong>+${escapeHtml(credits(data.amountCredits))}</strong>`
    )}${row('Valor', `${escapeHtml(formatBRL(data.totalCents))} (PIX)`)}${row(
      'Pagamento',
      escapeHtml(CONFIRMATION_LABELS[data.confirmationMethod])
    )}${row('Saldo atual', `<strong>${escapeHtml(credits(data.newBalance))}</strong>`)}
    </table>
    <p style="margin:0 0 16px;font-size:13px;color:#555">Nesta versão do Veridit o pagamento não é conferido
      com o banco: a confirmação foi declarada por quem fez a compra.</p>
    <p style="margin:0"><a href="${escapeHtml(data.walletUrl)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Abrir carteira no Veridit</a></p>`
    );
  },

  sensitiveFields: [],
};
