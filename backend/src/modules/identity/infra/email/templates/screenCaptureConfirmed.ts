import { EmailTemplateData } from '../../../domain/EmailMessage';
import { EmailTemplate } from './EmailTemplate';
import { detailRow, INTEGRITY_LEVEL_EMAIL_LABELS } from './evidenceLabels';
import { emailLayout, escapeHtml, formatDateTimeBR } from './html';

type Data = EmailTemplateData['screenCaptureConfirmed'];

/**
 * Frase de abertura conforme a origem (EM-01). Na baixa integridade o servidor não viu a página:
 * o texto diz só que recebeu a captura do usuário, e a data e o endereço são os declarados por ele.
 */
function opening(data: Data): string {
  const when = `${formatDateTimeBR(data.capturedAt)} (horário de Brasília)`;
  if (data.origin === 'CLIENT_UPLOAD') {
    return `A captura que você fez foi recebida e registrada pelo Veridit. Data e hora da captura, informadas pelo seu navegador: ${when}.`;
  }
  return `O Veridit capturou a página solicitada em ${when} e registrou a captura de tela com integridade.`;
}

function addressLabel(data: Data): string {
  return data.origin === 'CLIENT_UPLOAD' ? 'Endereço declarado' : 'Endereço capturado';
}

function httpStatusLine(data: Data): string | undefined {
  if (data.origin !== 'SERVER_CAPTURE' || typeof data.httpStatus !== 'number') return undefined;
  return String(data.httpStatus);
}

/**
 * REQ 11 (C05, ADR 8, EM-01): confirmação de captura de tela concluída, em alta ou baixa integridade.
 * Mesmo formato do `recordingConfirmed`: sem anexos e sem links públicos da prova, só o link
 * autenticado do registro no Portal Web e o hash SHA-256 para conferência.
 * Princípio O: template novo registrado no índice, sem mudar a fila nem o worker.
 */
export const screenCaptureConfirmedTemplate: EmailTemplate<Data> = {
  subject: (data) => `Captura de tela registrada no Veridit: ${data.recordTitle}`,

  text: (data) => {
    const httpStatus = httpStatusLine(data);
    return [
      `Olá, ${data.name}.`,
      '',
      opening(data),
      '',
      `Registro: ${data.recordTitle} (ID: ${data.recordId})`,
      `${addressLabel(data)}: ${data.targetUrl}`,
      ...(httpStatus ? [`Código HTTP da página: ${httpStatus}`] : []),
      `Nível de integridade: ${INTEGRITY_LEVEL_EMAIL_LABELS[data.integrityLevel]}`,
      `Hash SHA-256 da evidência: ${data.sha256Hash}`,
      '',
      'Por segurança, a captura não é enviada em anexo. Acesse o registro autenticado no Veridit:',
      data.recordUrl,
    ].join('\n');
  },

  html: (data) => {
    const httpStatus = httpStatusLine(data);
    return emailLayout(
      'Captura de tela registrada',
      `<p style="margin:0 0 16px">Olá, ${escapeHtml(data.name)}.</p>
    <p style="margin:0 0 16px">${escapeHtml(opening(data))}</p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:14px">
      ${detailRow('Título', data.recordTitle, 'font-weight:bold')}
      ${detailRow('Registro', data.recordId, 'font-family:monospace')}
      ${detailRow(addressLabel(data), data.targetUrl, 'word-break:break-all')}
      ${httpStatus ? detailRow('Código HTTP', httpStatus) : ''}
      ${detailRow('Nível de integridade', INTEGRITY_LEVEL_EMAIL_LABELS[data.integrityLevel])}
      ${detailRow('SHA-256', data.sha256Hash, 'font-family:monospace;font-size:12px;word-break:break-all')}
    </table>
    <p style="margin:0 0 16px;font-size:13px;color:#555">Por segurança (ADR 8), evidências não são enviadas em anexo.</p>
    <p style="margin:0"><a href="${escapeHtml(data.recordUrl)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;font-size:13px;letter-spacing:0.06em;text-transform:uppercase">Visualizar registro no Veridit</a></p>`
    );
  },

  sensitiveFields: [],
};
