import { RenderedEmail } from './EmailMessage';

/**
 * C05: entrega de um e-mail já renderizado ao provedor (SMTP, ou o terminal em desenvolvimento).
 * Usado só pelo worker da caixa de saída. Deve lançar um erro quando a entrega falha,
 * para que o worker tente de novo.
 *
 * Princípio L (Liskov): SmtpEmailSender e ConsoleEmailSender são intercambiáveis.
 */
export interface IEmailSender {
  send(email: RenderedEmail): Promise<void>;
}
