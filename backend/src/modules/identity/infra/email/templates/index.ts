import { EmailMessage, EmailTemplateData, EmailTemplateName, RenderedEmail } from '../../../domain/EmailMessage';
import { EmailTemplate } from './EmailTemplate';
import { passwordChangedTemplate } from './passwordChanged';
import { passwordResetTemplate } from './passwordReset';
import { paymentConfirmedTemplate } from './paymentConfirmed';
import { recordingConfirmedTemplate } from './recordingConfirmed';
import { creditsGrantedTemplate } from './creditsGranted';
import { screenCaptureConfirmedTemplate } from './screenCaptureConfirmed';

/**
 * Registro dos templates do C05. Um template novo entra aqui e em EmailTemplateData,
 * sem mudar a fila nem o worker (princípio O).
 */
const templates: { [K in EmailTemplateName]: EmailTemplate<EmailTemplateData[K]> } = {
  passwordReset: passwordResetTemplate,
  passwordChanged: passwordChangedTemplate,
  paymentConfirmed: paymentConfirmedTemplate,
  recordingConfirmed: recordingConfirmedTemplate,
  creditsGranted: creditsGrantedTemplate,
  screenCaptureConfirmed: screenCaptureConfirmedTemplate,
};

export class UnknownEmailTemplateError extends Error {
  constructor(template: string) {
    super(`Template de e-mail desconhecido: "${template}".`);
    this.name = 'UnknownEmailTemplateError';
  }
}

function findTemplate(template: string): EmailTemplate<any> {
  if (!Object.prototype.hasOwnProperty.call(templates, template)) {
    throw new UnknownEmailTemplateError(template);
  }
  return templates[template as EmailTemplateName];
}

/** Monta o assunto e os corpos (texto e HTML) de um e-mail. */
export function renderEmail(message: EmailMessage): RenderedEmail {
  const template = findTemplate(message.template);
  return {
    to: message.to,
    subject: template.subject(message.data),
    text: template.text(message.data),
    html: template.html(message.data),
  };
}

/**
 * Remove os dados sensíveis do template (ex.: o link de redefinição) para guardar só o
 * restante no histórico. Um template desconhecido tem todos os dados removidos.
 */
export function stripSensitiveData(template: string, data: Record<string, unknown>): Record<string, unknown> {
  if (!Object.prototype.hasOwnProperty.call(templates, template)) return {};
  const sensitive = new Set<string>(templates[template as EmailTemplateName].sensitiveFields);
  return Object.fromEntries(Object.entries(data).filter(([key]) => !sensitive.has(key)));
}
