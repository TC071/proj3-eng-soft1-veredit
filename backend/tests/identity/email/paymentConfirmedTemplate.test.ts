import { describe, expect, it } from 'vitest';
import { renderEmail, stripSensitiveData } from '../../../src/modules/identity/infra/email/templates';

describe('Template paymentConfirmed (REQ 07, ADR 8)', () => {
  it('renderiza assunto, texto e HTML com créditos, saldo, referência e link autenticado', () => {
    const rendered = renderEmail({
      to: 'advogado@veridit.local',
      template: 'paymentConfirmed',
      data: {
        name: 'Dra. Ana <Silva>',
        amountCredits: 10,
        newBalance: 15,
        paymentReference: 'Pacote Médio #123',
        confirmedAt: '2026-12-10T15:00:00.000Z',
        walletUrl: 'http://localhost:3000/carteira',
      },
    });

    expect(rendered.to).toBe('advogado@veridit.local');
    expect(rendered.subject).toContain('+10 créditos');
    expect(rendered.text).toContain('10 créditos');
    expect(rendered.text).toContain('15 créditos');
    expect(rendered.text).toContain('Pacote Médio #123');
    expect(rendered.text).toContain('http://localhost:3000/carteira');
    expect(rendered.html).toContain('Dra. Ana &lt;Silva&gt;');
    expect(rendered.html).toContain('Abrir carteira no Veridit');
  });

  it('usa singular para 1 crédito e mantém histórico sem remoção de dados não sensíveis', () => {
    const data = {
      name: 'Carlos',
      amountCredits: 1,
      newBalance: 1,
      paymentReference: 'PIX Avulso',
      confirmedAt: '2026-12-10T15:00:00.000Z',
      walletUrl: 'http://localhost:3000/carteira',
    };

    const rendered = renderEmail({ to: 'c@v.local', template: 'paymentConfirmed', data });
    expect(rendered.subject).toContain('+1 crédito ');
    expect(stripSensitiveData('paymentConfirmed', data)).toEqual(data);
  });
});
