import { EmailTemplateData } from '../../../domain/EmailMessage';
import { EmailTemplate } from './EmailTemplate';
import { emailLayout, escapeHtml, formatDateTimeBR } from './html';

type Data = EmailTemplateData['creditsGranted'];

const credits = (n: number) => `${n} ${n === 1 ? 'crédito' : 'créditos'}`;

/**
 * E-06 (EM-02, C05, ADR 8): aviso de créditos concedidos manualmente pelo administrador.
 * Não fala em pagamento: a concessão não tem pagamento. Template próprio (S), registrado no índice (O).
 */
export const creditsGrantedTemplate: EmailTemplate<Data> = {
  subject: (data) => `Créditos concedidos: +${credits(data.amountCredits)} no Veridit`,

  text: (data) =>
    [
      `Olá, ${data.name}.`,
      '',
      `Foram concedidos créditos à carteira de ${data.organizationName} em ${formatDateTimeBR(data.grantedAt)} (horário de Brasília).`,
      '',
      `Créditos concedidos: ${credits(data.amountCredits)}`,
      `Saldo atual da organização: ${credits(data.newBalance)}`,
      `Motivo: ${data.reason}`,
      `Concedido por: ${data.grantedBy}`,
      '',
      `Acesse a carteira no Veridit para consultar o extrato: ${data.walletUrl}`,
    ].join('\n'),

  html: (data) => {
    const row = (label: string, value: string) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;color:#555">${label}</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:right;overflow-wrap:anywhere">${value}</td>
      </tr>`;
    return emailLayout(
      'Créditos concedidos',
      `<p style="margin:0 0 16px">Olá, ${escapeHtml(data.name)}.</p>
    <p style="margin:0 0 16px">Foram concedidos créditos à carteira de <strong>${escapeHtml(data.organizationName)}</strong> em
      <strong>${escapeHtml(formatDateTimeBR(data.grantedAt))}</strong> (horário de Brasília).</p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:14px">${row(
      'Créditos concedidos',
      `<strong>+${escapeHtml(credits(data.amountCredits))}</strong>`
    )}${row('Saldo atual', `<strong>${escapeHtml(credits(data.newBalance))}</strong>`)}${row(
      'Motivo',
      escapeHtml(data.reason)
    )}${row('Concedido por', escapeHtml(data.grantedBy))}
    </table>
    <p style="margin:0"><a href="${escapeHtml(data.walletUrl)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Abrir carteira no Veridit</a></p>`
    );
  },

  sensitiveFields: [],
};
