import { EmailTemplateData } from '../../../domain/EmailMessage';
import { EmailTemplate } from './EmailTemplate';
import { emailLayout, escapeHtml, formatDateTimeBR } from './html';

type Data = EmailTemplateData['recordingConfirmed'];

/**
 * REQ 10 (C05, ADR 8): confirmação de gravação de vídeo concluída.
 * Sem anexos e sem links públicos para download da prova — leva apenas o link
 * autenticado do registro no Portal Web e o hash SHA-256 para conferência.
 */
export const recordingConfirmedTemplate: EmailTemplate<Data> = {
  subject: (data) => `Gravação concluída no Veridit: ${data.recordTitle}`,

  text: (data) =>
    [
      `Olá, ${data.name}.`,
      '',
      `A gravação de vídeo da página solicitada foi concluída em ${formatDateTimeBR(data.capturedAt)} (horário de Brasília).`,
      '',
      `Registro: ${data.recordTitle} (ID: ${data.recordId})`,
      `Endereço registrado: ${data.targetUrl}`,
      `Hash SHA-256 da evidência: ${data.sha256Hash}`,
      '',
      'Por segurança, o vídeo não é enviado em anexo. Acesse o registro autenticado no Veridit:',
      data.recordUrl,
    ].join('\n'),

  html: (data) =>
    emailLayout(
      'Gravação concluída',
      `<p style="margin:0 0 16px">Olá, ${escapeHtml(data.name)}.</p>
    <p style="margin:0 0 16px">A gravação de vídeo solicitada foi concluída e registrada com integridade em
      <strong>${escapeHtml(formatDateTimeBR(data.capturedAt))}</strong> (horário de Brasília).</p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:14px">
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;color:#555">Título</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:right"><strong>${escapeHtml(data.recordTitle)}</strong></td>
      </tr>
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;color:#555">Registro</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:right;font-family:monospace">${escapeHtml(data.recordId)}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;color:#555">Endereço</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:right;word-break:break-all">${escapeHtml(data.targetUrl)}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;color:#555">SHA-256</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:right;font-family:monospace;font-size:12px;word-break:break-all">${escapeHtml(data.sha256Hash)}</td>
      </tr>
    </table>
    <p style="margin:0 0 16px;font-size:13px;color:#555">Por segurança (ADR 8), evidências não são enviadas em anexo.</p>
    <p style="margin:0"><a href="${escapeHtml(data.recordUrl)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Visualizar registro no Veridit</a></p>`
    ),

  sensitiveFields: [],
};
