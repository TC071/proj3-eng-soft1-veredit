import { EmailTemplateData } from '../../../domain/EmailMessage';
import { EmailTemplate } from './EmailTemplate';
import { emailLayout, escapeHtml, formatDateTimeBR } from './html';

type Data = EmailTemplateData['passwordChanged'];

/** REQ 02 (S12): aviso de que a senha foi alterada. Não leva link de redefinição. */
export const passwordChangedTemplate: EmailTemplate<Data> = {
  subject: () => 'Sua senha do Veridit foi alterada',

  text: (data) =>
    [
      `Olá, ${data.name}.`,
      '',
      `A senha da sua conta no Veridit foi alterada em ${formatDateTimeBR(data.changedAt)} (horário de Brasília).`,
      '',
      'Se foi você, não é preciso fazer nada.',
      'Se não foi você, peça uma nova redefinição de senha na tela de login e avise o suporte do Veridit.',
    ].join('\n'),

  html: (data) =>
    emailLayout(
      'Senha alterada',
      `<p style="margin:0 0 16px">Olá, ${escapeHtml(data.name)}.</p>
    <p style="margin:0 0 16px">A senha da sua conta no Veridit foi alterada em
      <strong>${escapeHtml(formatDateTimeBR(data.changedAt))}</strong> (horário de Brasília).</p>
    <p style="margin:0 0 16px">Se foi você, não é preciso fazer nada.</p>
    <p style="margin:0">Se não foi você, peça uma nova redefinição de senha na tela de login e avise o suporte do Veridit.</p>`
    ),

  sensitiveFields: [],
};
