import { EmailIntegrityLevel } from '../../../domain/EmailMessage';
import { escapeHtml } from './html';

/**
 * Rótulos dos e-mails de registro (REQ 10 e 11). Os mesmos textos do selo de integridade da tela,
 * do PDF e do ZIP (D116), repetidos aqui porque o módulo de identidade não importa o de registros (ADR 4).
 */
export const INTEGRITY_LEVEL_EMAIL_LABELS: Record<EmailIntegrityLevel, string> = {
  HIGH: 'Alta integridade (coletada pelo servidor do Veridit)',
  LOW: 'Baixa integridade (coletada no seu navegador)',
};

/** Linha da tabela de dados do registro nos e-mails, com o valor já escapado. */
export function detailRow(label: string, value: string, valueStyle = ''): string {
  return `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;color:#555">${escapeHtml(label)}</td>
        <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:right;${valueStyle}">${escapeHtml(value)}</td>
      </tr>`;
}
