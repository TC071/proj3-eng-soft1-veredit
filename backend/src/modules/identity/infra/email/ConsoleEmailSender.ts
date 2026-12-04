import { RenderedEmail } from '../../domain/EmailMessage';
import { IEmailSender } from '../../domain/IEmailSender';

/**
 * C05: "envio" que só escreve o e-mail no terminal. Usado APENAS em NODE_ENV=development
 * sem SMTP_HOST, para rodar o backend sem o Mailpit. Mostra o link de redefinição de senha
 * no terminal: por isso nunca é usado fora do desenvolvimento (config/env.ts impede).
 */
export class ConsoleEmailSender implements IEmailSender {
  public async send(email: RenderedEmail): Promise<void> {
    console.log(
      [
        '',
        '📧 ===== E-mail (ConsoleEmailSender, só em desenvolvimento) =====',
        `Para: ${email.to}`,
        `Assunto: ${email.subject}`,
        '',
        email.text,
        '================================================================',
        '',
      ].join('\n')
    );
  }
}
