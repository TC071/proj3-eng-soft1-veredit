import { describe, expect, it } from 'vitest';
import {
  renderEmail,
  stripSensitiveData,
  UnknownEmailTemplateError,
} from '../../../src/modules/identity/infra/email/templates';
import { EmailMessage } from '../../../src/modules/identity/domain/EmailMessage';

const resetUrl = 'http://localhost:3000/redefinir-senha?token=abc_DEF-123';

describe('template passwordReset', () => {
  const message: EmailMessage = {
    to: 'maria@exemplo.com.br',
    template: 'passwordReset',
    data: { name: 'Maria', resetUrl, expiresInMinutes: 30 },
  };

  it('traz o assunto, o destinatário, o link e a validade', () => {
    const email = renderEmail(message);
    expect(email.to).toBe('maria@exemplo.com.br');
    expect(email.subject).toBe('Redefinição de senha do Veridit');
    expect(email.text).toContain(resetUrl);
    expect(email.text).toContain('30 minutos');
    expect(email.html).toContain(`href="${resetUrl}"`);
  });

  it('escapa o HTML dos dados do usuário', () => {
    const email = renderEmail({
      ...message,
      data: { ...message.data, name: '<script>alert(1)</script>' },
    } as EmailMessage);
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('não guarda o link no histórico', () => {
    expect(stripSensitiveData('passwordReset', message.data)).toEqual({ name: 'Maria', expiresInMinutes: 30 });
  });
});

describe('template passwordChanged', () => {
  it('mostra a data no horário de Brasília e não traz link', () => {
    const email = renderEmail({
      to: 'maria@exemplo.com.br',
      template: 'passwordChanged',
      data: { name: 'Maria', changedAt: '2026-12-04T18:30:00.000Z' },
    });
    expect(email.subject).toBe('Sua senha do Veridit foi alterada');
    expect(email.text).toContain('4 de dezembro de 2026');
    expect(email.text).toContain('15:30');
    expect(email.html).not.toContain('href=');
  });
});

describe('templates desconhecidos', () => {
  it('recusa renderizar', () => {
    expect(() =>
      renderEmail({ to: 'x@exemplo.com', template: 'naoExiste', data: {} } as unknown as EmailMessage)
    ).toThrow(UnknownEmailTemplateError);
  });

  it('não guarda nenhum dado no histórico', () => {
    expect(stripSensitiveData('naoExiste', { qualquer: 'coisa' })).toEqual({});
  });
});
