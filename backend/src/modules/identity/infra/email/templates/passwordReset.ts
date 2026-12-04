import { EmailTemplateData } from '../../../domain/EmailMessage';
import { EmailTemplate } from './EmailTemplate';
import { emailLayout, escapeHtml } from './html';

type Data = EmailTemplateData['passwordReset'];

/** REQ 02 (C04): e-mail com o link de redefinição de senha. */
export const passwordResetTemplate: EmailTemplate<Data> = {
  subject: () => 'Redefinição de senha do Veridit',

  text: (data) =>
    [
      `Olá, ${data.name}.`,
      '',
      'Recebemos um pedido para redefinir a senha da sua conta no Veridit.',
      `Para escolher uma nova senha, abra o link abaixo. Ele vale por ${data.expiresInMinutes} minutos e só pode ser usado uma vez:`,
      '',
      data.resetUrl,
      '',
      'Se você não pediu a redefinição, ignore este e-mail: sua senha continua a mesma.',
    ].join('\n'),

  html: (data) =>
    emailLayout(
      'Redefinição de senha',
      `<p style="margin:0 0 16px">Olá, ${escapeHtml(data.name)}.</p>
    <p style="margin:0 0 16px">Recebemos um pedido para redefinir a senha da sua conta no Veridit.</p>
    <p style="margin:0 0 24px">Para escolher uma nova senha, use o botão abaixo. O link vale por
      <strong>${escapeHtml(data.expiresInMinutes)} minutos</strong> e só pode ser usado uma vez.</p>
    <p style="margin:0 0 24px"><a href="${escapeHtml(data.resetUrl)}" style="display:inline-block;padding:12px 20px;background:#18181b;color:#ffffff;text-decoration:none;border-radius:6px">Redefinir senha</a></p>
    <p style="margin:0 0 16px;font-size:13px;color:#52525b">Se o botão não funcionar, copie este endereço no navegador:<br>
      <span style="word-break:break-all">${escapeHtml(data.resetUrl)}</span></p>
    <p style="margin:0;font-size:13px;color:#52525b">Se você não pediu a redefinição, ignore este e-mail: sua senha continua a mesma.</p>`
    ),

  // O link contém o token de redefinição: não pode ficar no histórico da caixa de saída
  sensitiveFields: ['resetUrl'],
};
