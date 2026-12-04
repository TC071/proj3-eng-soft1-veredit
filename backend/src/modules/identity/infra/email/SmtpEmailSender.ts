import nodemailer, { Transporter } from 'nodemailer';
import { RenderedEmail } from '../../domain/EmailMessage';
import { IEmailSender } from '../../domain/IEmailSender';

export interface SmtpConfig {
  host: string;
  port: number;
  /** true para TLS direto (porta 465); false usa STARTTLS quando o servidor oferece */
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
}

/** Tempo máximo de cada etapa da conversa com o servidor SMTP. Bem abaixo do prazo em que
 *  o worker considera um envio "preso", para que o mesmo e-mail não seja enviado duas vezes. */
const SMTP_TIMEOUT_MS = 30_000;

/** C05: entrega por SMTP (Mailpit em desenvolvimento, qualquer provedor em produção). */
export class SmtpEmailSender implements IEmailSender {
  private readonly transporter: Transporter;

  constructor(private readonly config: SmtpConfig) {
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.user ? { user: config.user, pass: config.pass ?? '' } : undefined,
      connectionTimeout: SMTP_TIMEOUT_MS,
      greetingTimeout: SMTP_TIMEOUT_MS,
      socketTimeout: SMTP_TIMEOUT_MS,
    });
  }

  public async send(email: RenderedEmail): Promise<void> {
    await this.transporter.sendMail({
      from: this.config.from,
      to: email.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
  }
}
