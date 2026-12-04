import { IEmailSender } from '../../domain/IEmailSender';
import { ConsoleEmailSender } from './ConsoleEmailSender';
import { SmtpEmailSender } from './SmtpEmailSender';

export interface MailConfig {
  smtpHost?: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser?: string;
  smtpPass?: string;
  from: string;
}

/**
 * Escolhe o remetente: SMTP quando há SMTP_HOST; senão, o terminal.
 * config/env.ts só deixa SMTP_HOST vazio em NODE_ENV=development.
 */
export function createEmailSender(config: MailConfig): IEmailSender {
  if (!config.smtpHost) {
    console.warn('⚠️  SMTP_HOST não definido: os e-mails serão escritos no terminal (NODE_ENV=development).');
    return new ConsoleEmailSender();
  }
  return new SmtpEmailSender({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    user: config.smtpUser,
    pass: config.smtpPass,
    from: config.from,
  });
}
