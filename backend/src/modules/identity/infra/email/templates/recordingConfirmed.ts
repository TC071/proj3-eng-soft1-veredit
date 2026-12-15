import { EmailTemplateData } from '../../../domain/EmailMessage';
import { EmailTemplate } from './EmailTemplate';
import { detailRow, INTEGRITY_LEVEL_EMAIL_LABELS } from './evidenceLabels';
import { emailLayout, escapeHtml, formatDateTimeBR } from './html';

type Data = EmailTemplateData['recordingConfirmed'];

/**
 * EM-03 (D122): frase de abertura conforme quem gravou. No envio pelo navegador (CLIENT_UPLOAD) o
 * servidor não gravou nada: o texto diz só que recebeu o vídeo, e a data é a declarada pelo usuário.
 * Sem origem (e-mail enfileirado antes da D122) ou SERVER_CAPTURE (fallback oculto da D98): o texto
 * de antes.
 */
function opening(data: Data): string {
  const when = `${formatDateTimeBR(data.capturedAt)} (horário de Brasília)`;
  switch (data.origin) {
    case 'CLIENT_UPLOAD':
      return `O vídeo que você gravou foi recebido e registrado pelo Veridit. Início da gravação, informado pelo seu navegador: ${when}.`;
    case 'REMOTE_BROWSER':
      return `A gravação feita no navegador do Veridit foi concluída e registrada com integridade. Início da gravação: ${when}.`;
    default:
      return `A gravação de vídeo da página solicitada foi concluída em ${when}.`;
  }
}

function addressLabel(data: Data): string {
  if (data.origin === 'CLIENT_UPLOAD') return 'Endereço declarado';
  if (data.origin === 'REMOTE_BROWSER') return 'Endereço inicial';
  return 'Endereço registrado';
}

function subject(data: Data): string {
  if (data.origin === 'CLIENT_UPLOAD') return `Vídeo registrado no Veridit: ${data.recordTitle}`;
  return `Gravação concluída no Veridit: ${data.recordTitle}`;
}

/**
 * REQ 10 (C05, ADR 8): confirmação de gravação de vídeo concluída.
 * Sem anexos e sem links públicos para download da prova — leva apenas o link
 * autenticado do registro no Portal Web e o hash SHA-256 para conferência.
 */
export const recordingConfirmedTemplate: EmailTemplate<Data> = {
  subject,

  text: (data) =>
    [
      `Olá, ${data.name}.`,
      '',
      opening(data),
      '',
      `Registro: ${data.recordTitle} (ID: ${data.recordId})`,
      `${addressLabel(data)}: ${data.targetUrl}`,
      ...(data.integrityLevel ? [`Nível de integridade: ${INTEGRITY_LEVEL_EMAIL_LABELS[data.integrityLevel]}`] : []),
      `Hash SHA-256 da evidência: ${data.sha256Hash}`,
      '',
      'Por segurança, o vídeo não é enviado em anexo. Acesse o registro autenticado no Veridit:',
      data.recordUrl,
    ].join('\n'),

  html: (data) =>
    emailLayout(
      data.origin === 'CLIENT_UPLOAD' ? 'Vídeo registrado' : 'Gravação concluída',
      `<p style="margin:0 0 16px">Olá, ${escapeHtml(data.name)}.</p>
    <p style="margin:0 0 16px">${escapeHtml(opening(data))}</p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:14px">
      ${detailRow('Título', data.recordTitle, 'font-weight:bold')}
      ${detailRow('Registro', data.recordId, 'font-family:monospace')}
      ${detailRow(addressLabel(data), data.targetUrl, 'word-break:break-all')}
      ${data.integrityLevel ? detailRow('Nível de integridade', INTEGRITY_LEVEL_EMAIL_LABELS[data.integrityLevel]) : ''}
      ${detailRow('SHA-256', data.sha256Hash, 'font-family:monospace;font-size:12px;word-break:break-all')}
    </table>
    <p style="margin:0 0 16px;font-size:13px;color:#555">Por segurança (ADR 8), evidências não são enviadas em anexo.</p>
    <p style="margin:0"><a href="${escapeHtml(data.recordUrl)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Visualizar registro no Veridit</a></p>`
    ),

  sensitiveFields: [],
};
